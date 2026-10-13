CREATE TABLE "soil_recipe_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"recipe_id" uuid NOT NULL,
	"material_id" uuid NOT NULL,
	"quantity_g" numeric(14, 3) NOT NULL,
	"position" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "soil_recipes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"name" text NOT NULL,
	"version" integer NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"fertilizer_stage" text NOT NULL,
	"expected_loss_pct" numeric(5, 2),
	"species_id" uuid,
	"notes" text,
	"approved_at" timestamp with time zone,
	"approved_by" text
);
--> statement-breakpoint
ALTER TABLE "soil_recipe_items" ADD CONSTRAINT "soil_recipe_items_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "soil_recipe_items" ADD CONSTRAINT "soil_recipe_items_recipe_id_soil_recipes_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."soil_recipes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "soil_recipe_items" ADD CONSTRAINT "soil_recipe_items_material_id_materials_id_fk" FOREIGN KEY ("material_id") REFERENCES "public"."materials"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "soil_recipes" ADD CONSTRAINT "soil_recipes_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "soil_recipes" ADD CONSTRAINT "soil_recipes_species_id_tree_species_id_fk" FOREIGN KEY ("species_id") REFERENCES "public"."tree_species"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "soil_recipe_items_recipe_material" ON "soil_recipe_items" USING btree ("recipe_id","material_id");--> statement-breakpoint
CREATE UNIQUE INDEX "soil_recipes_family_version" ON "soil_recipes" USING btree ("tenant_id",lower("name"),"version");--> statement-breakpoint
CREATE UNIQUE INDEX "soil_recipes_one_approved" ON "soil_recipes" USING btree ("tenant_id",lower("name")) WHERE status = 'approved';--> statement-breakpoint
CREATE UNIQUE INDEX "soil_recipes_one_draft" ON "soil_recipes" USING btree ("tenant_id",lower("name")) WHERE status = 'draft';