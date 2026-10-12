CREATE TABLE "materials" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"name" text NOT NULL,
	"category" text NOT NULL,
	"base_unit" text NOT NULL,
	"min_stock" numeric(14, 3),
	"tracks_lots" boolean DEFAULT false NOT NULL,
	"tracks_expiry" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "seed_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"species_id" uuid NOT NULL,
	"seeds_per_kg" integer,
	"expected_germination_pct" numeric(5, 2),
	"seeds_per_sachet" integer,
	"pretreatment" text NOT NULL,
	"pretreatment_cost" bigint,
	"germination_days" integer,
	"thinning_rule" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stock_locations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"name" text NOT NULL,
	"type" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tree_species" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"name_ar" text NOT NULL,
	"name_fr" text NOT NULL,
	"scientific_name" text,
	"category" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wage_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"task" text NOT NULL,
	"basis" text NOT NULL,
	"rate" bigint NOT NULL,
	"pay_on" text NOT NULL,
	"daily_target" numeric(14, 3),
	"min_daily" bigint,
	"bonus_rule" text
);
--> statement-breakpoint
ALTER TABLE "materials" ADD CONSTRAINT "materials_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seed_profiles" ADD CONSTRAINT "seed_profiles_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seed_profiles" ADD CONSTRAINT "seed_profiles_species_id_tree_species_id_fk" FOREIGN KEY ("species_id") REFERENCES "public"."tree_species"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_locations" ADD CONSTRAINT "stock_locations_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tree_species" ADD CONSTRAINT "tree_species_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wage_rules" ADD CONSTRAINT "wage_rules_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "materials_tenant_name_ci" ON "materials" USING btree ("tenant_id",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "seed_profiles_tenant_species" ON "seed_profiles" USING btree ("tenant_id","species_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_locations_tenant_name_ci" ON "stock_locations" USING btree ("tenant_id",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "tree_species_tenant_name_ar_ci" ON "tree_species" USING btree ("tenant_id",lower("name_ar"));--> statement-breakpoint
CREATE UNIQUE INDEX "wage_rules_tenant_task" ON "wage_rules" USING btree ("tenant_id","task");