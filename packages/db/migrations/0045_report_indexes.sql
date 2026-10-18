CREATE INDEX "batch_operations_tenant_op_date" ON "batch_operations" USING btree ("tenant_id","op_date");--> statement-breakpoint
CREATE INDEX "deliveries_tenant_delivery_date" ON "deliveries" USING btree ("tenant_id","delivery_date");--> statement-breakpoint
CREATE INDEX "invoices_tenant_due_date" ON "invoices" USING btree ("tenant_id","due_date");--> statement-breakpoint
CREATE INDEX "labor_entries_tenant_work_date" ON "labor_entries" USING btree ("tenant_id","work_date");--> statement-breakpoint
CREATE INDEX "nursery_stock_movements_tenant_type_posted" ON "nursery_stock_movements" USING btree ("tenant_id","type","posted_at");--> statement-breakpoint
CREATE INDEX "sales_returns_tenant_return_date" ON "sales_returns" USING btree ("tenant_id","return_date");