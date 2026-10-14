-- Contracts & labor tables: app_user permissions and tenant isolation RLS (spec §9, phase 3b-2).
GRANT SELECT, INSERT, UPDATE, DELETE ON "wage_contracts", "labor_entries" TO app_user;
--> statement-breakpoint
ALTER TABLE "wage_contracts" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "wage_contracts" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "wage_contracts"
  USING ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "labor_entries" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "labor_entries" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "labor_entries"
  USING ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid);
