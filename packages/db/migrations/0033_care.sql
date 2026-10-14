CREATE TABLE "care_record_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"care_record_id" uuid NOT NULL,
	"batch_id" uuid NOT NULL,
	"sachets" integer NOT NULL,
	"share_micro" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "care_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"record_date" date NOT NULL,
	"type" text NOT NULL,
	"water_litres" numeric(14, 3),
	"movement_group_id" uuid,
	"status" text DEFAULT 'posted' NOT NULL,
	"cancel_reason" text,
	"notes" text,
	"idempotency_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	CONSTRAINT "care_records_type_check" CHECK ("care_records"."type" in ('irrigation', 'fertilization', 'treatment', 'weeding', 'root_pruning')),
	CONSTRAINT "care_records_status_check" CHECK ("care_records"."status" in ('posted', 'cancelled')),
	CONSTRAINT "care_records_water_litres_check" CHECK ("care_records"."water_litres" is null or "care_records"."water_litres" >= 0)
);
--> statement-breakpoint
CREATE TABLE "care_schedules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"batch_id" uuid NOT NULL,
	"program_id" uuid NOT NULL,
	"step_id" uuid NOT NULL,
	"type" text NOT NULL,
	"due_date" date NOT NULL,
	"status" text DEFAULT 'due' NOT NULL,
	"postponed_to" date,
	"skip_reason" text,
	"care_record_id" uuid,
	"resowing" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	CONSTRAINT "care_schedules_type_check" CHECK ("care_schedules"."type" in ('irrigation', 'fertilization', 'treatment', 'weeding', 'root_pruning')),
	CONSTRAINT "care_schedules_status_check" CHECK ("care_schedules"."status" in ('due', 'done', 'skipped', 'postponed', 'cancelled'))
);
--> statement-breakpoint
ALTER TABLE "labor_entries" DROP CONSTRAINT "labor_entries_source_type_check";--> statement-breakpoint
ALTER TABLE "care_record_batches" ADD CONSTRAINT "care_record_batches_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care_record_batches" ADD CONSTRAINT "care_record_batches_care_record_id_care_records_id_fk" FOREIGN KEY ("care_record_id") REFERENCES "public"."care_records"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care_record_batches" ADD CONSTRAINT "care_record_batches_batch_id_production_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."production_batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care_records" ADD CONSTRAINT "care_records_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care_schedules" ADD CONSTRAINT "care_schedules_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care_schedules" ADD CONSTRAINT "care_schedules_batch_id_production_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."production_batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care_schedules" ADD CONSTRAINT "care_schedules_program_id_care_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."care_programs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care_schedules" ADD CONSTRAINT "care_schedules_step_id_care_program_steps_id_fk" FOREIGN KEY ("step_id") REFERENCES "public"."care_program_steps"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care_schedules" ADD CONSTRAINT "care_schedules_care_record_id_care_records_id_fk" FOREIGN KEY ("care_record_id") REFERENCES "public"."care_records"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "care_record_batches_key" ON "care_record_batches" USING btree ("care_record_id","batch_id");--> statement-breakpoint
CREATE UNIQUE INDEX "care_records_idempotency" ON "care_records" USING btree ("tenant_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "care_schedules_key" ON "care_schedules" USING btree ("tenant_id","batch_id","step_id","due_date");--> statement-breakpoint
CREATE INDEX "care_schedules_tenant_status_due_date" ON "care_schedules" USING btree ("tenant_id","status","due_date");--> statement-breakpoint
ALTER TABLE "labor_entries" ADD CONSTRAINT "labor_entries_source_type_check" CHECK ("labor_entries"."source_type" in ('run', 'operation', 'manual', 'care'));