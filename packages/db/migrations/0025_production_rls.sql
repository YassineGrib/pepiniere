-- Production tables: app_user permissions and tenant isolation RLS (spec §3 3a, §6).
-- Note: stock_movements_type_check update is defined directly in packages/db/src/schema.ts
-- so drizzle-kit generate for 0024 incorporates the check constraint change.
GRANT SELECT, INSERT, UPDATE, DELETE ON "production_runs", "production_run_inputs", "production_batches", "batch_operations" TO app_user;
--> statement-breakpoint
ALTER TABLE "production_runs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "production_runs" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "production_runs"
  USING ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "production_run_inputs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "production_run_inputs" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "production_run_inputs"
  USING ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "production_batches" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "production_batches" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "production_batches"
  USING ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "batch_operations" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "batch_operations" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "batch_operations"
  USING ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid);
