-- Quality & nursery stock tables: app_user permissions and tenant isolation RLS (spec §4–§10, phase 4b).
GRANT SELECT, INSERT, UPDATE, DELETE ON "germination_counts", "quality_checks", "quality_check_losses", "nursery_stock" TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT ON "nursery_stock_movements" TO app_user;
--> statement-breakpoint
ALTER TABLE "germination_counts" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "germination_counts" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "germination_counts"
  USING ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "quality_checks" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "quality_checks" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "quality_checks"
  USING ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "quality_check_losses" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "quality_check_losses" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "quality_check_losses"
  USING ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "nursery_stock" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "nursery_stock" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "nursery_stock"
  USING ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "nursery_stock_movements" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "nursery_stock_movements" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "nursery_stock_movements"
  USING ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION nursery_stock_movements_append_only()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'nursery_stock_movements is append-only';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER nursery_stock_movements_no_update_delete
BEFORE UPDATE OR DELETE ON "nursery_stock_movements"
FOR EACH ROW
EXECUTE FUNCTION nursery_stock_movements_append_only();
--> statement-breakpoint
CREATE TRIGGER nursery_stock_movements_no_truncate
BEFORE TRUNCATE ON "nursery_stock_movements"
FOR EACH STATEMENT
EXECUTE FUNCTION nursery_stock_movements_append_only();
