CREATE TABLE "germination_counts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"batch_id" uuid NOT NULL,
	"count_date" date NOT NULL,
	"method" text NOT NULL,
	"sample_pct" integer,
	"inspected" integer NOT NULL,
	"germinated" integer NOT NULL,
	"estimated_germinated" integer,
	"status" text DEFAULT 'draft' NOT NULL,
	"approved_by" text,
	"approved_at" timestamp with time zone,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	CONSTRAINT "germination_counts_method_check" CHECK ("germination_counts"."method" in ('full', 'sample')),
	CONSTRAINT "germination_counts_sample_pct_check" CHECK ("germination_counts"."sample_pct" is null or ("germination_counts"."sample_pct" between 1 and 100)),
	CONSTRAINT "germination_counts_inspected_positive" CHECK ("germination_counts"."inspected" > 0),
	CONSTRAINT "germination_counts_germinated_check" CHECK ("germination_counts"."germinated" >= 0 and "germination_counts"."germinated" <= "germination_counts"."inspected"),
	CONSTRAINT "germination_counts_status_check" CHECK ("germination_counts"."status" in ('draft', 'approved', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "nursery_stock" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"batch_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"on_hand" integer DEFAULT 0 NOT NULL,
	"reserved" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "nursery_stock_on_hand_check" CHECK ("nursery_stock"."on_hand" >= 0),
	CONSTRAINT "nursery_stock_reserved_check" CHECK ("nursery_stock"."reserved" >= 0),
	CONSTRAINT "nursery_stock_reserved_le_on_hand" CHECK ("nursery_stock"."reserved" <= "nursery_stock"."on_hand")
);
--> statement-breakpoint
CREATE TABLE "nursery_stock_movements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"group_id" uuid NOT NULL,
	"batch_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"type" text NOT NULL,
	"qty" integer NOT NULL,
	"reason" text,
	"ref_type" text,
	"ref_id" uuid,
	"reverses_id" uuid,
	"idempotency_key" text,
	"posted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	CONSTRAINT "nursery_stock_movements_qty_nonzero" CHECK ("nursery_stock_movements"."qty" <> 0),
	CONSTRAINT "nursery_stock_movements_type_check" CHECK ("nursery_stock_movements"."type" in ('ready_in', 'transfer_out', 'transfer_in', 'loss', 'adjustment', 'reversal'))
);
--> statement-breakpoint
CREATE TABLE "quality_check_losses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"check_id" uuid NOT NULL,
	"cause" text NOT NULL,
	"count" integer NOT NULL,
	CONSTRAINT "quality_check_losses_cause_check" CHECK ("quality_check_losses"."cause" in ('disease', 'drought', 'pests', 'damage', 'other')),
	CONSTRAINT "quality_check_losses_count_check" CHECK ("quality_check_losses"."count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "quality_checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"batch_id" uuid NOT NULL,
	"check_date" date NOT NULL,
	"method" text NOT NULL,
	"sample_pct" integer,
	"inspected" integer NOT NULL,
	"healthy" integer NOT NULL,
	"weak" integer NOT NULL,
	"rejected" integer NOT NULL,
	"estimated_healthy" integer,
	"criteria" jsonb,
	"status" text DEFAULT 'draft' NOT NULL,
	"approved_by" text,
	"approved_at" timestamp with time zone,
	"cancel_reason" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	CONSTRAINT "quality_checks_method_check" CHECK ("quality_checks"."method" in ('full', 'sample')),
	CONSTRAINT "quality_checks_sample_pct_check" CHECK ("quality_checks"."sample_pct" is null or ("quality_checks"."sample_pct" between 1 and 100)),
	CONSTRAINT "quality_checks_inspected_positive" CHECK ("quality_checks"."inspected" > 0),
	CONSTRAINT "quality_checks_healthy_check" CHECK ("quality_checks"."healthy" >= 0),
	CONSTRAINT "quality_checks_weak_check" CHECK ("quality_checks"."weak" >= 0),
	CONSTRAINT "quality_checks_rejected_check" CHECK ("quality_checks"."rejected" >= 0),
	CONSTRAINT "quality_checks_counts_check" CHECK ("quality_checks"."healthy" + "quality_checks"."weak" + "quality_checks"."rejected" = "quality_checks"."inspected"),
	CONSTRAINT "quality_checks_status_check" CHECK ("quality_checks"."status" in ('draft', 'approved', 'cancelled'))
);
--> statement-breakpoint
ALTER TABLE "production_batches" DROP CONSTRAINT "production_batches_status_check";--> statement-breakpoint
ALTER TABLE "production_batches" ADD COLUMN "closed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "production_batches" ADD COLUMN "close_note" text;--> statement-breakpoint
ALTER TABLE "germination_counts" ADD CONSTRAINT "germination_counts_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "germination_counts" ADD CONSTRAINT "germination_counts_batch_id_production_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."production_batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nursery_stock" ADD CONSTRAINT "nursery_stock_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nursery_stock" ADD CONSTRAINT "nursery_stock_batch_id_production_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."production_batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nursery_stock" ADD CONSTRAINT "nursery_stock_location_id_stock_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."stock_locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nursery_stock_movements" ADD CONSTRAINT "nursery_stock_movements_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nursery_stock_movements" ADD CONSTRAINT "nursery_stock_movements_batch_id_production_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."production_batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nursery_stock_movements" ADD CONSTRAINT "nursery_stock_movements_location_id_stock_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."stock_locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nursery_stock_movements" ADD CONSTRAINT "nursery_stock_movements_reverses_id_nursery_stock_movements_id_fk" FOREIGN KEY ("reverses_id") REFERENCES "public"."nursery_stock_movements"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quality_check_losses" ADD CONSTRAINT "quality_check_losses_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quality_check_losses" ADD CONSTRAINT "quality_check_losses_check_id_quality_checks_id_fk" FOREIGN KEY ("check_id") REFERENCES "public"."quality_checks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quality_checks" ADD CONSTRAINT "quality_checks_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quality_checks" ADD CONSTRAINT "quality_checks_batch_id_production_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."production_batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "germination_counts_tenant_batch" ON "germination_counts" USING btree ("tenant_id","batch_id");--> statement-breakpoint
CREATE UNIQUE INDEX "nursery_stock_key" ON "nursery_stock" USING btree ("tenant_id","batch_id","location_id");--> statement-breakpoint
CREATE INDEX "nursery_stock_movements_group" ON "nursery_stock_movements" USING btree ("group_id");--> statement-breakpoint
CREATE INDEX "nursery_stock_movements_batch_posted" ON "nursery_stock_movements" USING btree ("tenant_id","batch_id","posted_at");--> statement-breakpoint
CREATE UNIQUE INDEX "nursery_stock_movements_idempotency" ON "nursery_stock_movements" USING btree ("tenant_id","idempotency_key") WHERE idempotency_key is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "nursery_stock_movements_reverses" ON "nursery_stock_movements" USING btree ("reverses_id") WHERE reverses_id is not null;--> statement-breakpoint
CREATE INDEX "quality_check_losses_check_id" ON "quality_check_losses" USING btree ("check_id");--> statement-breakpoint
CREATE INDEX "quality_checks_tenant_batch" ON "quality_checks" USING btree ("tenant_id","batch_id");--> statement-breakpoint
ALTER TABLE "production_batches" ADD CONSTRAINT "production_batches_status_check" CHECK ("production_batches"."status" in ('draft', 'planned', 'in_production', 'growing', 'quality_review', 'ready', 'closed', 'cancelled'));