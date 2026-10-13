-- Care program tables: app_user CRUD under forced RLS, like every tenant table (spec §4).
GRANT SELECT, INSERT, UPDATE, DELETE ON "care_programs", "care_program_steps" TO app_user;
--> statement-breakpoint
ALTER TABLE "care_programs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "care_programs" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "care_programs"
  USING ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "care_program_steps" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "care_program_steps" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "care_program_steps"
  USING ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid);
