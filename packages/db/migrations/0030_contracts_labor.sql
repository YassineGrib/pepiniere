CREATE TABLE "labor_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"work_date" date NOT NULL,
	"task" text NOT NULL,
	"source_type" text NOT NULL,
	"source_id" uuid,
	"qty_produced" numeric(14, 3) NOT NULL,
	"qty_accepted" numeric(14, 3),
	"basis" text,
	"rate" bigint,
	"pay_on" text,
	"daily_target" numeric(14, 3),
	"min_daily" bigint,
	"amount" bigint DEFAULT 0 NOT NULL,
	"bonus" bigint DEFAULT 0 NOT NULL,
	"paid" boolean DEFAULT true NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"approved_by" text,
	"approved_at" timestamp with time zone,
	"cancel_reason" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	CONSTRAINT "labor_entries_task_check" CHECK ("labor_entries"."task" in ('sieving', 'mixing', 'filling', 'sowing', 'irrigation', 'treatment', 'weeding', 'sorting', 'misc')),
	CONSTRAINT "labor_entries_source_type_check" CHECK ("labor_entries"."source_type" in ('run', 'operation', 'manual')),
	CONSTRAINT "labor_entries_status_check" CHECK ("labor_entries"."status" in ('draft', 'approved', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "wage_contracts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"description" text NOT NULL,
	"agreed_amount" bigint NOT NULL,
	"start_date" date NOT NULL,
	"deadline" date NOT NULL,
	"run_id" uuid,
	"batch_id" uuid,
	"status" text DEFAULT 'open' NOT NULL,
	"completed_at" timestamp with time zone,
	"settled_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	CONSTRAINT "wage_contracts_amount_check" CHECK ("wage_contracts"."agreed_amount" > 0),
	CONSTRAINT "wage_contracts_dates_check" CHECK ("wage_contracts"."deadline" >= "wage_contracts"."start_date"),
	CONSTRAINT "wage_contracts_link_check" CHECK ("wage_contracts"."run_id" is null or "wage_contracts"."batch_id" is null),
	CONSTRAINT "wage_contracts_status_check" CHECK ("wage_contracts"."status" in ('open', 'completed', 'settled', 'cancelled'))
);
--> statement-breakpoint
ALTER TABLE "labor_entries" ADD CONSTRAINT "labor_entries_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "labor_entries" ADD CONSTRAINT "labor_entries_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wage_contracts" ADD CONSTRAINT "wage_contracts_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wage_contracts" ADD CONSTRAINT "wage_contracts_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wage_contracts" ADD CONSTRAINT "wage_contracts_run_id_production_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."production_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wage_contracts" ADD CONSTRAINT "wage_contracts_batch_id_production_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."production_batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "labor_entries_tenant_employee_work_date" ON "labor_entries" USING btree ("tenant_id","employee_id","work_date");--> statement-breakpoint
CREATE INDEX "labor_entries_tenant_source" ON "labor_entries" USING btree ("tenant_id","source_type","source_id");--> statement-breakpoint
CREATE INDEX "wage_contracts_tenant_employee" ON "wage_contracts" USING btree ("tenant_id","employee_id");