CREATE OR REPLACE FUNCTION sales_return_items_frozen()
RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'return item is frozen';
  END IF;
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
    OR NEW.return_id IS DISTINCT FROM OLD.return_id
    OR NEW.delivery_item_id IS DISTINCT FROM OLD.delivery_item_id
    OR NEW.batch_id IS DISTINCT FROM OLD.batch_id
    OR NEW.location_id IS DISTINCT FROM OLD.location_id
    OR NEW.qty IS DISTINCT FROM OLD.qty
    OR NEW.unit_price IS DISTINCT FROM OLD.unit_price
    OR NEW.unit_cost_snapshot IS DISTINCT FROM OLD.unit_cost_snapshot
    OR NEW.created_at IS DISTINCT FROM OLD.created_at
    OR NEW.created_by IS DISTINCT FROM OLD.created_by
    OR NEW.released_qty < OLD.released_qty
  THEN
    RAISE EXCEPTION 'return item is frozen';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER sales_return_items_frozen_trigger
BEFORE UPDATE OR DELETE ON "sales_return_items"
FOR EACH ROW
EXECUTE FUNCTION sales_return_items_frozen();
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
    OR (OLD.status = 'cancelled' AND NEW.status IS DISTINCT FROM OLD.status)
  THEN
    RAISE EXCEPTION 'invoice amounts are frozen';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
