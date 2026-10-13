-- A nursery may only see its own tenants row (no cross-tenant enumeration of names/slugs).
-- Platform lookups (slug -> id at login, super-admin console) use the privileged connection.
ALTER TABLE "tenants" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "tenants" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "tenants"
  USING ("id" = nullif(current_setting('app.tenant_id', true), '')::uuid);
