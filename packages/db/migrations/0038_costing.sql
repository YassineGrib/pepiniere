CREATE TABLE "expenses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"month" text NOT NULL,
	"category" text NOT NULL,
	"amount" bigint NOT NULL,
	"label" text NOT NULL,
	"notes" text,
	"source" text DEFAULT 'manual' NOT NULL,
	"reason" text,
	"reverses_id" uuid,
	"request_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	CONSTRAINT "expenses_month_check" CHECK ("expenses"."month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
	CONSTRAINT "expenses_category_check" CHECK ("expenses"."category" in ('water', 'energy', 'fuel', 'equipment', 'rent', 'permanent_staff', 'transport', 'other')),
	CONSTRAINT "expenses_amount_check" CHECK ("expenses"."amount" > 0),
	CONSTRAINT "expenses_source_check" CHECK ("expenses"."source" in ('manual', 'payroll')),
	CONSTRAINT "expenses_reversal_reason" CHECK ("expenses"."reverses_id" is null or ("expenses"."reason" is not null and length("expenses"."reason") between 1 and 200))
);
--> statement-breakpoint
CREATE TABLE "overhead_allocation_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"month_id" uuid NOT NULL,
	"batch_id" uuid NOT NULL,
	"weight" bigint NOT NULL,
	"share_micro" bigint NOT NULL,
	"amount" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "overhead_allocation_lines_weight_check" CHECK ("overhead_allocation_lines"."weight" > 0),
	CONSTRAINT "overhead_allocation_lines_share_check" CHECK ("overhead_allocation_lines"."share_micro" between 0 and 1000000),
	CONSTRAINT "overhead_allocation_lines_amount_check" CHECK ("overhead_allocation_lines"."amount" >= 0)
);
--> statement-breakpoint
CREATE TABLE "overhead_months" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"month" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"method" text,
	"pool" bigint,
	"allocated_at" timestamp with time zone,
	"allocated_by" text,
	"reopened_at" timestamp with time zone,
	"reopened_by" text,
	"reopen_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	CONSTRAINT "overhead_months_month_check" CHECK ("overhead_months"."month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
	CONSTRAINT "overhead_months_status_check" CHECK ("overhead_months"."status" in ('open', 'allocated')),
	CONSTRAINT "overhead_months_method_check" CHECK ("overhead_months"."method" is null or "overhead_months"."method" in ('per_sachet', 'per_batch_days')),
	CONSTRAINT "overhead_months_allocated_fields" CHECK ("overhead_months"."status" <> 'allocated' or ("overhead_months"."method" is not null and "overhead_months"."pool" is not null))
);
--> statement-breakpoint
ALTER TABLE "germination_counts" ADD COLUMN "cancel_reason" text;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_reverses_id_expenses_id_fk" FOREIGN KEY ("reverses_id") REFERENCES "public"."expenses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "overhead_allocation_lines" ADD CONSTRAINT "overhead_allocation_lines_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "overhead_allocation_lines" ADD CONSTRAINT "overhead_allocation_lines_month_id_overhead_months_id_fk" FOREIGN KEY ("month_id") REFERENCES "public"."overhead_months"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "overhead_allocation_lines" ADD CONSTRAINT "overhead_allocation_lines_batch_id_production_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."production_batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "overhead_months" ADD CONSTRAINT "overhead_months_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "expenses_tenant_month" ON "expenses" USING btree ("tenant_id","month");--> statement-breakpoint
CREATE UNIQUE INDEX "expenses_reverses" ON "expenses" USING btree ("reverses_id") WHERE reverses_id is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "expenses_request" ON "expenses" USING btree ("tenant_id","request_id") WHERE request_id is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "overhead_allocation_lines_key" ON "overhead_allocation_lines" USING btree ("month_id","batch_id");--> statement-breakpoint
CREATE INDEX "overhead_allocation_lines_tenant_batch" ON "overhead_allocation_lines" USING btree ("tenant_id","batch_id");--> statement-breakpoint
CREATE UNIQUE INDEX "overhead_months_key" ON "overhead_months" USING btree ("tenant_id","month");--> statement-breakpoint
CREATE INDEX "care_record_batches_tenant_batch" ON "care_record_batches" USING btree ("tenant_id","batch_id");--> statement-breakpoint
ALTER TABLE "care_record_batches" ADD CONSTRAINT "care_record_batches_sachets_check" CHECK ("care_record_batches"."sachets" >= 0);--> statement-breakpoint
ALTER TABLE "care_record_batches" ADD CONSTRAINT "care_record_batches_share_check" CHECK ("care_record_batches"."share_micro" between 0 and 1000000);