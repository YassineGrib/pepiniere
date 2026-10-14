-- Care tables: app_user permissions and tenant isolation RLS (spec §5, §6, phase 4a).
GRANT SELECT, INSERT, UPDATE, DELETE ON "care_records", "care_schedules", "care_record_batches" TO app_user;
--> statement-breakpoint
ALTER TABLE "care_records" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "care_records" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "care_records"
  USING ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "care_schedules" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "care_schedules" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "care_schedules"
  USING ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "care_record_batches" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "care_record_batches" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "care_record_batches"
  USING ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid);
