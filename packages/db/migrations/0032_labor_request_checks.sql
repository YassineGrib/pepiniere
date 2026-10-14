ALTER TABLE "labor_entries" ADD COLUMN "request_id" uuid;--> statement-breakpoint
CREATE UNIQUE INDEX "labor_entries_request" ON "labor_entries" USING btree ("tenant_id","request_id","employee_id") WHERE request_id is not null;--> statement-breakpoint
ALTER TABLE "labor_entries" ADD CONSTRAINT "labor_entries_amount_check" CHECK ("labor_entries"."amount" >= 0);--> statement-breakpoint
ALTER TABLE "labor_entries" ADD CONSTRAINT "labor_entries_bonus_check" CHECK ("labor_entries"."bonus" >= 0);--> statement-breakpoint
ALTER TABLE "labor_entries" ADD CONSTRAINT "labor_entries_qty_check" CHECK ("labor_entries"."qty_produced" >= 0);--> statement-breakpoint
ALTER TABLE "labor_entries" ADD CONSTRAINT "labor_entries_accepted_check" CHECK ("labor_entries"."qty_accepted" is null or "labor_entries"."qty_accepted" <= "labor_entries"."qty_produced");