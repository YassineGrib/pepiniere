-- Commerce tables: app_user permissions, tenant isolation RLS, append-only triggers and frozen checks (spec §5, §7, phase 5b).
GRANT SELECT, INSERT, UPDATE, DELETE ON "customers", "sales_orders", "sales_items", "sales_reservations", "deliveries", "delivery_items", "sales_return_items" TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "invoices" TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT ON "customer_payments", "payment_allocations", "sales_returns" TO app_user;
--> statement-breakpoint
ALTER TABLE "customers" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "customers" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "customers"
  USING ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "sales_orders" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "sales_orders" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "sales_orders"
  USING ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "sales_items" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "sales_items" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "sales_items"
  USING ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "sales_reservations" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "sales_reservations" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "sales_reservations"
  USING ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "deliveries" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "deliveries" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "deliveries"
  USING ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "delivery_items" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "delivery_items" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "delivery_items"
  USING ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "invoices" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "invoices" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "invoices"
  USING ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "customer_payments" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "customer_payments" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "customer_payments"
  USING ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "payment_allocations" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "payment_allocations" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "payment_allocations"
  USING ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "sales_returns" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "sales_returns" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "sales_returns"
  USING ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "sales_return_items" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "sales_return_items" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "sales_return_items"
  USING ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION customer_payments_append_only()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'customer_payments is append-only';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER customer_payments_no_update_delete
BEFORE UPDATE OR DELETE ON "customer_payments"
FOR EACH ROW
EXECUTE FUNCTION customer_payments_append_only();
--> statement-breakpoint
CREATE TRIGGER customer_payments_no_truncate
BEFORE TRUNCATE ON "customer_payments"
FOR EACH STATEMENT
EXECUTE FUNCTION customer_payments_append_only();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION payment_allocations_append_only()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'payment_allocations is append-only';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER payment_allocations_no_update_delete
BEFORE UPDATE OR DELETE ON "payment_allocations"
FOR EACH ROW
EXECUTE FUNCTION payment_allocations_append_only();
--> statement-breakpoint
CREATE TRIGGER payment_allocations_no_truncate
BEFORE TRUNCATE ON "payment_allocations"
FOR EACH STATEMENT
EXECUTE FUNCTION payment_allocations_append_only();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION sales_returns_append_only()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'sales_returns is append-only';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER sales_returns_no_update_delete
BEFORE UPDATE OR DELETE ON "sales_returns"
FOR EACH ROW
EXECUTE FUNCTION sales_returns_append_only();
--> statement-breakpoint
CREATE TRIGGER sales_returns_no_truncate
BEFORE TRUNCATE ON "sales_returns"
FOR EACH STATEMENT
EXECUTE FUNCTION sales_returns_append_only();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION invoices_frozen()
RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'invoice amounts are frozen';
  END IF;
  IF NEW.number IS DISTINCT FROM OLD.number
    OR NEW.customer_id IS DISTINCT FROM OLD.customer_id
    OR NEW.delivery_id IS DISTINCT FROM OLD.delivery_id
    OR NEW.invoice_date IS DISTINCT FROM OLD.invoice_date
    OR NEW.due_date IS DISTINCT FROM OLD.due_date
    OR NEW.payment_terms IS DISTINCT FROM OLD.payment_terms
    OR NEW.subtotal IS DISTINCT FROM OLD.subtotal
    OR NEW.tva_rate_bp IS DISTINCT FROM OLD.tva_rate_bp
    OR NEW.tva_amount IS DISTINCT FROM OLD.tva_amount
    OR NEW.stamp_amount IS DISTINCT FROM OLD.stamp_amount
    OR NEW.total IS DISTINCT FROM OLD.total
    OR NEW.header_text IS DISTINCT FROM OLD.header_text
  THEN
    RAISE EXCEPTION 'invoice amounts are frozen';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER invoices_frozen_trigger
BEFORE UPDATE OR DELETE ON "invoices"
FOR EACH ROW
EXECUTE FUNCTION invoices_frozen();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION delivery_items_snapshot_frozen()
RETURNS trigger AS $$
BEGIN
  IF OLD.unit_cost_snapshot IS NOT NULL THEN
    IF TG_OP = 'DELETE' THEN
      RAISE EXCEPTION 'delivery item is frozen';
    END IF;
    IF NEW.unit_cost_snapshot IS DISTINCT FROM OLD.unit_cost_snapshot
      OR NEW.qty IS DISTINCT FROM OLD.qty
      OR NEW.item_id IS DISTINCT FROM OLD.item_id
      OR NEW.location_id IS DISTINCT FROM OLD.location_id
      OR NEW.batch_id IS DISTINCT FROM OLD.batch_id
    THEN
      RAISE EXCEPTION 'delivery item is frozen';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER delivery_items_snapshot_frozen_trigger
BEFORE UPDATE OR DELETE ON "delivery_items"
FOR EACH ROW
EXECUTE FUNCTION delivery_items_snapshot_frozen();
