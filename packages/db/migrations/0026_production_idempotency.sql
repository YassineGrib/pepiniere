ALTER TABLE "batch_operations" ADD COLUMN "idempotency_key" text;--> statement-breakpoint
ALTER TABLE "production_runs" ADD COLUMN "idempotency_key" text;--> statement-breakpoint
CREATE UNIQUE INDEX "batch_operations_idempotency" ON "batch_operations" USING btree ("tenant_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "production_runs_idempotency" ON "production_runs" USING btree ("tenant_id","idempotency_key");