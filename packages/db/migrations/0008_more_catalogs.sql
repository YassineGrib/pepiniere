CREATE TABLE "price_lists" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"segment" text NOT NULL,
	"species_id" uuid NOT NULL,
	"age_months" integer,
	"unit_price" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "quality_criteria" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"species_id" uuid NOT NULL,
	"min_age_days" integer,
	"min_height_cm" numeric(6, 1),
	"min_stem_mm" numeric(6, 2),
	"root_criteria" text,
	"hardening_days" integer
);
--> statement-breakpoint
CREATE TABLE "treatment_protocols" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"name" text NOT NULL,
	"material_id" uuid NOT NULL,
	"species_id" uuid,
	"growth_stage" text NOT NULL,
	"dose" numeric(14, 3) NOT NULL,
	"dose_unit" text NOT NULL,
	"dilution" text,
	"approved_by" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "price_lists" ADD CONSTRAINT "price_lists_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_lists" ADD CONSTRAINT "price_lists_species_id_tree_species_id_fk" FOREIGN KEY ("species_id") REFERENCES "public"."tree_species"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quality_criteria" ADD CONSTRAINT "quality_criteria_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quality_criteria" ADD CONSTRAINT "quality_criteria_species_id_tree_species_id_fk" FOREIGN KEY ("species_id") REFERENCES "public"."tree_species"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treatment_protocols" ADD CONSTRAINT "treatment_protocols_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treatment_protocols" ADD CONSTRAINT "treatment_protocols_material_id_materials_id_fk" FOREIGN KEY ("material_id") REFERENCES "public"."materials"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treatment_protocols" ADD CONSTRAINT "treatment_protocols_species_id_tree_species_id_fk" FOREIGN KEY ("species_id") REFERENCES "public"."tree_species"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "price_lists_tenant_segment_species_age" ON "price_lists" USING btree ("tenant_id","segment","species_id",coalesce("age_months", -1));--> statement-breakpoint
CREATE UNIQUE INDEX "quality_criteria_tenant_species" ON "quality_criteria" USING btree ("tenant_id","species_id");--> statement-breakpoint
CREATE UNIQUE INDEX "treatment_protocols_tenant_name_ci" ON "treatment_protocols" USING btree ("tenant_id",lower("name"));