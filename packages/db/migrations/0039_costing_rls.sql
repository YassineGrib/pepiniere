-- Costing tables: app_user permissions, tenant isolation RLS and append-only trigger (spec §4, §7, phase 5a).
GRANT SELECT, INSERT, UPDATE, DELETE ON "overhead_months", "overhead_allocation_lines" TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT ON "expenses" TO app_user;
--> statement-breakpoint
ALTER TABLE "expenses" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "expenses" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "expenses"
  USING ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "overhead_months" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "overhead_months" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "overhead_months"
  USING ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "overhead_allocation_lines" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "overhead_allocation_lines" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "overhead_allocation_lines"
  USING ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION expenses_append_only()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'expenses is append-only';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER expenses_no_update_delete
BEFORE UPDATE OR DELETE ON "expenses"
FOR EACH ROW
EXECUTE FUNCTION expenses_append_only();
--> statement-breakpoint
CREATE TRIGGER expenses_no_truncate
BEFORE TRUNCATE ON "expenses"
FOR EACH STATEMENT
EXECUTE FUNCTION expenses_append_only();
