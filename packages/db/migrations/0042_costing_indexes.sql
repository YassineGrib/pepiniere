CREATE INDEX "production_runs_tenant_output_lot" ON "production_runs" USING btree ("tenant_id","output_lot_id");--> statement-breakpoint
CREATE INDEX "stock_movements_tenant_ref" ON "stock_movements" USING btree ("tenant_id","ref_type","ref_id");--> statement-breakpoint
CREATE INDEX "stock_movements_tenant_lot" ON "stock_movements" USING btree ("tenant_id","lot_id");--> statement-breakpoint
CREATE INDEX "wage_contracts_tenant_batch" ON "wage_contracts" USING btree ("tenant_id","batch_id");--> statement-breakpoint
CREATE INDEX "wage_contracts_tenant_run" ON "wage_contracts" USING btree ("tenant_id","run_id");