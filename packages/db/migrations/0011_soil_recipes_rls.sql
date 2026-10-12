-- Soil recipe tables: app_user CRUD under forced RLS, like every tenant table (spec §4).
GRANT SELECT, INSERT, UPDATE, DELETE ON "soil_recipes", "soil_recipe_items" TO app_user;
--> statement-breakpoint
ALTER TABLE "soil_recipes" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "soil_recipes" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "soil_recipes"
  USING ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "soil_recipe_items" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "soil_recipe_items" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "soil_recipe_items"
  USING ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid);
