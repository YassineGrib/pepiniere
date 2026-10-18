CREATE TABLE "customer_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"pay_date" date NOT NULL,
	"amount" bigint NOT NULL,
	"method" text NOT NULL,
	"reference" text,
	"note" text,
	"request_id" uuid,
	"reverses_id" uuid,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	CONSTRAINT "customer_payments_amount_check" CHECK ("customer_payments"."amount" > 0),
	CONSTRAINT "customer_payments_method_check" CHECK ("customer_payments"."method" in ('cash', 'bank', 'cheque', 'other')),
	CONSTRAINT "customer_payments_reversal_reason" CHECK ("customer_payments"."reverses_id" is null or ("customer_payments"."reason" is not null and length("customer_payments"."reason") between 1 and 200))
);
--> statement-breakpoint
CREATE TABLE "customers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"segment" text NOT NULL,
	"phone" text,
	"address" text,
	"wilaya" text,
	"tax_ids" text,
	"credit_limit" bigint,
	"active" boolean DEFAULT true NOT NULL,
	"notes" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	CONSTRAINT "customers_segment_check" CHECK ("customers"."segment" in ('individual', 'contractor', 'administration', 'reforestation_company', 'other')),
	CONSTRAINT "customers_credit_limit_check" CHECK ("customers"."credit_limit" is null or "customers"."credit_limit" >= 0)
);
--> statement-breakpoint
CREATE TABLE "deliveries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"number" text NOT NULL,
	"order_id" uuid NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"delivery_date" date NOT NULL,
	"recipient" text,
	"vehicle" text,
	"driver" text,
	"notes" text,
	"prepared_at" timestamp with time zone,
	"prepared_by" text,
	"dispatched_at" timestamp with time zone,
	"dispatched_by" text,
	"received_at" timestamp with time zone,
	"received_by" text,
	"received_by_name" text,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" text,
	"request_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	CONSTRAINT "deliveries_status_check" CHECK ("deliveries"."status" in ('draft', 'prepared', 'dispatched', 'delivered', 'cancelled')),
	CONSTRAINT "deliveries_dispatched_fields" CHECK ("deliveries"."status" not in ('dispatched', 'delivered') or "deliveries"."dispatched_at" is not null)
);
--> statement-breakpoint
CREATE TABLE "delivery_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"delivery_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"batch_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"qty" integer NOT NULL,
	"unit_cost_snapshot" bigint,
	"returned_qty" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	CONSTRAINT "delivery_items_qty_check" CHECK ("delivery_items"."qty" > 0),
	CONSTRAINT "delivery_items_returned_qty_check" CHECK ("delivery_items"."returned_qty" between 0 and "delivery_items"."qty")
);
--> statement-breakpoint
CREATE TABLE "invoices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"number" text NOT NULL,
	"customer_id" uuid NOT NULL,
	"delivery_id" uuid NOT NULL,
	"invoice_date" date NOT NULL,
	"due_date" date NOT NULL,
	"payment_terms" text NOT NULL,
	"subtotal" bigint NOT NULL,
	"tva_amount" bigint NOT NULL,
	"stamp_amount" bigint NOT NULL,
	"total" bigint NOT NULL,
	"tva_rate_bp" integer NOT NULL,
	"header_text" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'issued' NOT NULL,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" text,
	"cancel_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	CONSTRAINT "invoices_payment_terms_check" CHECK ("invoices"."payment_terms" in ('cash', 'credit')),
	CONSTRAINT "invoices_status_check" CHECK ("invoices"."status" in ('issued', 'cancelled')),
	CONSTRAINT "invoices_subtotal_check" CHECK ("invoices"."subtotal" >= 0),
	CONSTRAINT "invoices_tva_amount_check" CHECK ("invoices"."tva_amount" >= 0),
	CONSTRAINT "invoices_stamp_amount_check" CHECK ("invoices"."stamp_amount" >= 0),
	CONSTRAINT "invoices_total_check" CHECK ("invoices"."total" >= 0),
	CONSTRAINT "invoices_total_sum_check" CHECK ("invoices"."total" = "invoices"."subtotal" + "invoices"."tva_amount" + "invoices"."stamp_amount"),
	CONSTRAINT "invoices_tva_rate_bp_check" CHECK ("invoices"."tva_rate_bp" between 0 and 10000),
	CONSTRAINT "invoices_due_date_check" CHECK ("invoices"."due_date" >= "invoices"."invoice_date")
);
--> statement-breakpoint
CREATE TABLE "payment_allocations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"payment_id" uuid NOT NULL,
	"invoice_id" uuid NOT NULL,
	"amount" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	CONSTRAINT "payment_allocations_amount_check" CHECK ("payment_allocations"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "sales_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"batch_id" uuid NOT NULL,
	"qty" integer NOT NULL,
	"list_price" bigint,
	"unit_price" bigint NOT NULL,
	"price_note" text,
	"reserved_qty" integer DEFAULT 0 NOT NULL,
	"dispatched_qty" integer DEFAULT 0 NOT NULL,
	"returned_qty" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	CONSTRAINT "sales_items_qty_check" CHECK ("sales_items"."qty" > 0),
	CONSTRAINT "sales_items_unit_price_check" CHECK ("sales_items"."unit_price" >= 0),
	CONSTRAINT "sales_items_reserved_qty_check" CHECK ("sales_items"."reserved_qty" >= 0),
	CONSTRAINT "sales_items_dispatched_qty_check" CHECK ("sales_items"."dispatched_qty" >= 0),
	CONSTRAINT "sales_items_returned_qty_check" CHECK ("sales_items"."returned_qty" >= 0),
	CONSTRAINT "sales_items_reserved_dispatched" CHECK ("sales_items"."reserved_qty" + "sales_items"."dispatched_qty" <= "sales_items"."qty"),
	CONSTRAINT "sales_items_returned" CHECK ("sales_items"."returned_qty" <= "sales_items"."dispatched_qty"),
	CONSTRAINT "sales_items_price_note" CHECK ("sales_items"."list_price" is null or "sales_items"."unit_price" = "sales_items"."list_price" or "sales_items"."price_note" is not null)
);
--> statement-breakpoint
CREATE TABLE "sales_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"number" text NOT NULL,
	"customer_id" uuid NOT NULL,
	"order_date" date NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"closed_short" boolean DEFAULT false NOT NULL,
	"close_reason" text,
	"confirmed_at" timestamp with time zone,
	"confirmed_by" text,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" text,
	"notes" text,
	"request_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	CONSTRAINT "sales_orders_status_check" CHECK ("sales_orders"."status" in ('draft', 'confirmed', 'partially_delivered', 'delivered', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "sales_reservations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"batch_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"qty" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	CONSTRAINT "sales_reservations_qty_check" CHECK ("sales_reservations"."qty" > 0)
);
--> statement-breakpoint
CREATE TABLE "sales_return_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"return_id" uuid NOT NULL,
	"delivery_item_id" uuid NOT NULL,
	"batch_id" uuid NOT NULL,
	"location_id" uuid,
	"qty" integer NOT NULL,
	"unit_price" bigint NOT NULL,
	"unit_cost_snapshot" bigint,
	"released_qty" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	CONSTRAINT "sales_return_items_qty_check" CHECK ("sales_return_items"."qty" > 0),
	CONSTRAINT "sales_return_items_unit_price_check" CHECK ("sales_return_items"."unit_price" >= 0),
	CONSTRAINT "sales_return_items_released_qty_check" CHECK ("sales_return_items"."released_qty" between 0 and "sales_return_items"."qty")
);
--> statement-breakpoint
CREATE TABLE "sales_returns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"delivery_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"return_date" date NOT NULL,
	"reason" text NOT NULL,
	"routing" text NOT NULL,
	"credit_amount" bigint DEFAULT 0 NOT NULL,
	"request_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	CONSTRAINT "sales_returns_routing_check" CHECK ("sales_returns"."routing" in ('stock', 'quality_review', 'discard')),
	CONSTRAINT "sales_returns_credit_amount_check" CHECK ("sales_returns"."credit_amount" >= 0)
);
--> statement-breakpoint
ALTER TABLE "nursery_stock_movements" DROP CONSTRAINT "nursery_stock_movements_type_check";--> statement-breakpoint
ALTER TABLE "customer_payments" ADD CONSTRAINT "customer_payments_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_payments" ADD CONSTRAINT "customer_payments_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_payments" ADD CONSTRAINT "customer_payments_reverses_id_customer_payments_id_fk" FOREIGN KEY ("reverses_id") REFERENCES "public"."customer_payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_order_id_sales_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."sales_orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_items" ADD CONSTRAINT "delivery_items_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_items" ADD CONSTRAINT "delivery_items_delivery_id_deliveries_id_fk" FOREIGN KEY ("delivery_id") REFERENCES "public"."deliveries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_items" ADD CONSTRAINT "delivery_items_item_id_sales_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."sales_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_items" ADD CONSTRAINT "delivery_items_batch_id_production_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."production_batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_items" ADD CONSTRAINT "delivery_items_location_id_stock_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."stock_locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_delivery_id_deliveries_id_fk" FOREIGN KEY ("delivery_id") REFERENCES "public"."deliveries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_payment_id_customer_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."customer_payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_items" ADD CONSTRAINT "sales_items_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_items" ADD CONSTRAINT "sales_items_order_id_sales_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."sales_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_items" ADD CONSTRAINT "sales_items_batch_id_production_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."production_batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_reservations" ADD CONSTRAINT "sales_reservations_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_reservations" ADD CONSTRAINT "sales_reservations_item_id_sales_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."sales_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_reservations" ADD CONSTRAINT "sales_reservations_batch_id_production_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."production_batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_reservations" ADD CONSTRAINT "sales_reservations_location_id_stock_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."stock_locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_return_items" ADD CONSTRAINT "sales_return_items_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_return_items" ADD CONSTRAINT "sales_return_items_return_id_sales_returns_id_fk" FOREIGN KEY ("return_id") REFERENCES "public"."sales_returns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_return_items" ADD CONSTRAINT "sales_return_items_delivery_item_id_delivery_items_id_fk" FOREIGN KEY ("delivery_item_id") REFERENCES "public"."delivery_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_return_items" ADD CONSTRAINT "sales_return_items_batch_id_production_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."production_batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_return_items" ADD CONSTRAINT "sales_return_items_location_id_stock_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."stock_locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_returns" ADD CONSTRAINT "sales_returns_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_returns" ADD CONSTRAINT "sales_returns_delivery_id_deliveries_id_fk" FOREIGN KEY ("delivery_id") REFERENCES "public"."deliveries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_returns" ADD CONSTRAINT "sales_returns_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "customer_payments_reverses" ON "customer_payments" USING btree ("reverses_id") WHERE reverses_id is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "customer_payments_request" ON "customer_payments" USING btree ("tenant_id","request_id") WHERE request_id is not null;--> statement-breakpoint
CREATE INDEX "customer_payments_tenant_customer" ON "customer_payments" USING btree ("tenant_id","customer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "customers_tenant_name_ci" ON "customers" USING btree ("tenant_id",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "deliveries_number" ON "deliveries" USING btree ("tenant_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "deliveries_request" ON "deliveries" USING btree ("tenant_id","request_id") WHERE request_id is not null;--> statement-breakpoint
CREATE INDEX "deliveries_tenant_order" ON "deliveries" USING btree ("tenant_id","order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "delivery_items_delivery_item_location" ON "delivery_items" USING btree ("delivery_id","item_id","location_id");--> statement-breakpoint
CREATE INDEX "delivery_items_tenant_item" ON "delivery_items" USING btree ("tenant_id","item_id");--> statement-breakpoint
CREATE UNIQUE INDEX "invoices_number" ON "invoices" USING btree ("tenant_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "invoices_delivery_issued" ON "invoices" USING btree ("delivery_id") WHERE status = 'issued';--> statement-breakpoint
CREATE INDEX "invoices_tenant_customer" ON "invoices" USING btree ("tenant_id","customer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_allocations_payment_invoice" ON "payment_allocations" USING btree ("payment_id","invoice_id");--> statement-breakpoint
CREATE INDEX "payment_allocations_tenant_invoice" ON "payment_allocations" USING btree ("tenant_id","invoice_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_items_order_batch" ON "sales_items" USING btree ("order_id","batch_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_items_order_position" ON "sales_items" USING btree ("order_id","position");--> statement-breakpoint
CREATE INDEX "sales_items_tenant_batch" ON "sales_items" USING btree ("tenant_id","batch_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_orders_number" ON "sales_orders" USING btree ("tenant_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_orders_request" ON "sales_orders" USING btree ("tenant_id","request_id") WHERE request_id is not null;--> statement-breakpoint
CREATE INDEX "sales_orders_tenant_customer" ON "sales_orders" USING btree ("tenant_id","customer_id");--> statement-breakpoint
CREATE INDEX "sales_orders_tenant_status" ON "sales_orders" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_reservations_item_location" ON "sales_reservations" USING btree ("item_id","location_id");--> statement-breakpoint
CREATE INDEX "sales_reservations_cell" ON "sales_reservations" USING btree ("tenant_id","batch_id","location_id");--> statement-breakpoint
CREATE INDEX "sales_return_items_tenant_return" ON "sales_return_items" USING btree ("tenant_id","return_id");--> statement-breakpoint
CREATE INDEX "sales_return_items_delivery_item" ON "sales_return_items" USING btree ("delivery_item_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_returns_request" ON "sales_returns" USING btree ("tenant_id","request_id") WHERE request_id is not null;--> statement-breakpoint
CREATE INDEX "sales_returns_tenant_customer" ON "sales_returns" USING btree ("tenant_id","customer_id");--> statement-breakpoint
CREATE INDEX "sales_returns_tenant_delivery" ON "sales_returns" USING btree ("tenant_id","delivery_id");--> statement-breakpoint
ALTER TABLE "nursery_stock_movements" ADD CONSTRAINT "nursery_stock_movements_sale_sign" CHECK ("nursery_stock_movements"."type" <> 'sale' or "nursery_stock_movements"."qty" < 0);--> statement-breakpoint
ALTER TABLE "nursery_stock_movements" ADD CONSTRAINT "nursery_stock_movements_return_sign" CHECK ("nursery_stock_movements"."type" <> 'return' or "nursery_stock_movements"."qty" > 0);--> statement-breakpoint
ALTER TABLE "nursery_stock_movements" ADD CONSTRAINT "nursery_stock_movements_type_check" CHECK ("nursery_stock_movements"."type" in ('ready_in', 'transfer_out', 'transfer_in', 'loss', 'adjustment', 'reversal', 'sale', 'return'));