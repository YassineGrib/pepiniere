GRANT SELECT, INSERT, UPDATE, DELETE ON "q_responses" TO app_user;
--> statement-breakpoint
GRANT UPDATE ("name", "metadata") ON "tenants" TO app_user;
--> statement-breakpoint
ALTER TABLE "q_responses" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "q_responses" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "q_responses"
  USING ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid);
