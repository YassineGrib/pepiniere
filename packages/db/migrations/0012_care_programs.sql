CREATE TABLE "care_program_steps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"program_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"type" text NOT NULL,
	"start_day" integer NOT NULL,
	"end_day" integer,
	"every_days" integer,
	"method" text,
	"material_id" uuid,
	"treatment_protocol_id" uuid,
	"quantity" numeric(14, 3),
	"quantity_unit" text,
	"notes" text
);
--> statement-breakpoint
CREATE TABLE "care_programs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"name" text NOT NULL,
	"species_id" uuid,
	"growth_stage" text NOT NULL,
	"weather_dependent" boolean DEFAULT false NOT NULL,
	"notes" text
);
--> statement-breakpoint
ALTER TABLE "care_program_steps" ADD CONSTRAINT "care_program_steps_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care_program_steps" ADD CONSTRAINT "care_program_steps_program_id_care_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."care_programs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care_program_steps" ADD CONSTRAINT "care_program_steps_material_id_materials_id_fk" FOREIGN KEY ("material_id") REFERENCES "public"."materials"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care_program_steps" ADD CONSTRAINT "care_program_steps_treatment_protocol_id_treatment_protocols_id_fk" FOREIGN KEY ("treatment_protocol_id") REFERENCES "public"."treatment_protocols"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care_programs" ADD CONSTRAINT "care_programs_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care_programs" ADD CONSTRAINT "care_programs_species_id_tree_species_id_fk" FOREIGN KEY ("species_id") REFERENCES "public"."tree_species"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "care_programs_tenant_name_ci" ON "care_programs" USING btree ("tenant_id",lower("name"));