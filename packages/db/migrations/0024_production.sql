CREATE TABLE "batch_operations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"batch_id" uuid NOT NULL,
	"type" text NOT NULL,
	"op_date" date NOT NULL,
	"status" text DEFAULT 'posted' NOT NULL,
	"movement_group_id" uuid NOT NULL,
	"reversal_group_id" uuid,
	"cancel_reason" text,
	"cancelled_at" timestamp with time zone,
	"good_sachets" integer,
	"damaged_sachets" integer,
	"bag_material_id" uuid,
	"substrate_material_id" uuid,
	"substrate_qty" numeric(14, 3),
	"seed_lot_id" uuid,
	"sachets_sown" integer,
	"seeds_per_sachet" integer,
	"seeds_used" integer,
	"seed_qty" numeric(14, 3),
	"resowing" boolean DEFAULT false NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	CONSTRAINT "batch_operations_type_check" CHECK ("batch_operations"."type" in ('filling', 'sowing')),
	CONSTRAINT "batch_operations_status_check" CHECK ("batch_operations"."status" in ('posted', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "production_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"number" text NOT NULL,
	"species_id" uuid NOT NULL,
	"sachet_type_id" uuid NOT NULL,
	"recipe_id" uuid,
	"planned_sachets" integer NOT NULL,
	"location_id" uuid,
	"status" text DEFAULT 'draft' NOT NULL,
	"expected_ready_date" date,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	CONSTRAINT "production_batches_status_check" CHECK ("production_batches"."status" in ('draft', 'planned', 'in_production', 'growing', 'cancelled')),
	CONSTRAINT "production_batches_planned_sachets_positive" CHECK ("production_batches"."planned_sachets" > 0)
);
--> statement-breakpoint
CREATE TABLE "production_run_inputs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"material_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"lot_id" uuid,
	"qty" numeric(14, 3) NOT NULL,
	"expected_qty" numeric(14, 3),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text
);
--> statement-breakpoint
CREATE TABLE "production_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"number" text NOT NULL,
	"type" text NOT NULL,
	"run_date" date NOT NULL,
	"status" text DEFAULT 'pending_approval' NOT NULL,
	"recipe_id" uuid,
	"output_material_id" uuid NOT NULL,
	"output_location_id" uuid NOT NULL,
	"output_qty" numeric(14, 3) NOT NULL,
	"waste_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"output_lot_id" uuid,
	"out_group_id" uuid,
	"in_group_id" uuid,
	"over_consumption" boolean DEFAULT false NOT NULL,
	"approved_by" text,
	"approved_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	CONSTRAINT "production_runs_type_check" CHECK ("production_runs"."type" in ('sieving', 'mixing')),
	CONSTRAINT "production_runs_status_check" CHECK ("production_runs"."status" in ('pending_approval', 'posted', 'cancelled'))
);
--> statement-breakpoint
ALTER TABLE "stock_movements" DROP CONSTRAINT "stock_movements_type_check";--> statement-breakpoint
ALTER TABLE "batch_operations" ADD CONSTRAINT "batch_operations_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "batch_operations" ADD CONSTRAINT "batch_operations_batch_id_production_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."production_batches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "batch_operations" ADD CONSTRAINT "batch_operations_bag_material_id_materials_id_fk" FOREIGN KEY ("bag_material_id") REFERENCES "public"."materials"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "batch_operations" ADD CONSTRAINT "batch_operations_substrate_material_id_materials_id_fk" FOREIGN KEY ("substrate_material_id") REFERENCES "public"."materials"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "batch_operations" ADD CONSTRAINT "batch_operations_seed_lot_id_material_lots_id_fk" FOREIGN KEY ("seed_lot_id") REFERENCES "public"."material_lots"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_batches" ADD CONSTRAINT "production_batches_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_batches" ADD CONSTRAINT "production_batches_species_id_tree_species_id_fk" FOREIGN KEY ("species_id") REFERENCES "public"."tree_species"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_batches" ADD CONSTRAINT "production_batches_sachet_type_id_sachet_types_id_fk" FOREIGN KEY ("sachet_type_id") REFERENCES "public"."sachet_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_batches" ADD CONSTRAINT "production_batches_recipe_id_soil_recipes_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."soil_recipes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_batches" ADD CONSTRAINT "production_batches_location_id_stock_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."stock_locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_run_inputs" ADD CONSTRAINT "production_run_inputs_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_run_inputs" ADD CONSTRAINT "production_run_inputs_run_id_production_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."production_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_run_inputs" ADD CONSTRAINT "production_run_inputs_material_id_materials_id_fk" FOREIGN KEY ("material_id") REFERENCES "public"."materials"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_run_inputs" ADD CONSTRAINT "production_run_inputs_location_id_stock_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."stock_locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_run_inputs" ADD CONSTRAINT "production_run_inputs_lot_id_material_lots_id_fk" FOREIGN KEY ("lot_id") REFERENCES "public"."material_lots"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_runs" ADD CONSTRAINT "production_runs_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_runs" ADD CONSTRAINT "production_runs_recipe_id_soil_recipes_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."soil_recipes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_runs" ADD CONSTRAINT "production_runs_output_material_id_materials_id_fk" FOREIGN KEY ("output_material_id") REFERENCES "public"."materials"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_runs" ADD CONSTRAINT "production_runs_output_location_id_stock_locations_id_fk" FOREIGN KEY ("output_location_id") REFERENCES "public"."stock_locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_runs" ADD CONSTRAINT "production_runs_output_lot_id_material_lots_id_fk" FOREIGN KEY ("output_lot_id") REFERENCES "public"."material_lots"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "batch_operations_batch_id" ON "batch_operations" USING btree ("batch_id");--> statement-breakpoint
CREATE UNIQUE INDEX "production_batches_tenant_number" ON "production_batches" USING btree ("tenant_id","number");--> statement-breakpoint
CREATE INDEX "production_run_inputs_run_id" ON "production_run_inputs" USING btree ("run_id");--> statement-breakpoint
CREATE UNIQUE INDEX "production_runs_tenant_number" ON "production_runs" USING btree ("tenant_id","number");--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_type_check" CHECK ("stock_movements"."type" in ('opening', 'receipt', 'issue', 'transfer_out', 'transfer_in', 'adjustment', 'scrap', 'reversal', 'production_out', 'production_in'));