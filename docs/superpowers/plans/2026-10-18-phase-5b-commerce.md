# Phase 5b — Commerce Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. **Execution:** every task is delegated to Antigravity via `.claude/skills/agy-delegate` (model `gemini-3.8-flash-high`, `--dangerously-skip-permissions`) in **write-only mode**: agy writes files, the orchestrator generates migrations, runs every gate uncached (commit only when all pass), verifies in the browser (only while no job is writing files), commits and pushes `phase-5`. Each brief appends `.superpowers/briefs/LESSONS.txt`. User approval: "all recommended" (2026-10-17). Starts when 5a is merged (`getBatchUnitCost` and `seedBatchA` exist).

**Goal:** Sell ready seedlings end to end (AC-10, AC-11, end-to-end steps 9 to 11): customers with a segment, orders per batch priced from the price list, reservations that can never exceed available ready stock, partial deliveries that post `sale` nursery movements and freeze the batch's cost per healthy seedling, delivery notes / invoices / quotes with Algerian numbering, optional TVA and stamp duty, append-only customer payments with allocation to invoices and a customer balance, and returns routed by `sales.returns_go_to`.

**Architecture:** Pure rules in `packages/domain/src/sales/` (customers, pricing, orders, reservations, deliveries, invoices, payments, returns, margin) + new policies. DB tables `customers`, `sales_orders`, `sales_items`, `sales_reservations`, `deliveries`, `delivery_items`, `invoices`, `customer_payments`, `payment_allocations`, `sales_returns`, `sales_return_items`; nursery movement types `sale` / `return`. Repositories `packages/db/src/sales/{shared,customers,orders,reservations,deliveries,invoices,payments,returns,margin}.ts`. Web: nav group "Commerce" (customers, orders, deliveries, invoices, payments, returns), print routes `/print/{quote,delivery,invoice}/$id` (browser print, ar RTL + fr).

**Spec:** `docs/superpowers/specs/2026-10-17-phase-5-costing-sales-reports-design.md` §3, §5, §7, §8, §9, §10 (decisions 4–10 + quotes). Print documents move from 5c into 5b (user scope 2026-10-18); 5c keeps the batch label and batch cost sheet.

## Global Constraints

- **Money** is bigint centimes (`money()` columns, defaults `sql\`0\``); quantities are plants, `integer` > 0. Display with `formatDZD` (`45,00 DA`, `113 625,00 DA`; Arabic `د.ج`), input with `parseDZD`. Rates in basis points (`900` = 9 %). Every rounding is `roundHalfAwayFromZero` (`packages/domain/src/stock/scaled.ts`).
- **Customers:** name 1..120 (unique case-insensitive per tenant), segment ∈ `individual | contractor | administration | reforestation_company | other` (same list as `price_lists`), phone ≤ 30, address ≤ 200, wilaya ≤ 60, tax_ids ≤ 300 (free text NIF/NIS/RC/AI), credit_limit centimes ≥ 0 or null, notes ≤ 500, active. Inactive customers cannot get a new order (`errors.customers.inactive`).
- **Orders:** `draft → confirmed → partially_delivered → delivered`, `draft | confirmed → cancelled`, `partially_delivered → delivered` by close short (reason 1..200, `closed_short = true`). Cancel / close short refused while a non-cancelled undispatched delivery exists (`errors.sales.hasDeliveries`); cancel of `partially_delivered` refused (`errors.sales.badTransition`). Lines editable only in `draft` (`errors.sales.notDraft`). One line per batch (`errors.sales.duplicateBatch`), 1..100 lines, qty 1..10 000 000, batch status `ready` at create, update and confirm (`errors.sales.batchNotReady`). order_date ≤ today (Algeria). A `draft` order prints as **"Devis"** (no quote entity).
- **Price:** `list_price` = `price_lists` row for customer segment × batch species × age in whole months from the batch's first posted initial sowing to order date (exact `age_months` row first, then the `age_months is null` row); `unit_price` defaults to `list_price`. `unit_price ≠ list_price` needs `pricing.manage` (`PermissionDeniedError("pricing.manage")`) **and** `price_note` 1..200 (`errors.sales.priceNoteRequired`). No list row → price required and only `pricing.manage` may enter it (`errors.sales.noListPrice`), no note needed. Selling prices are visible with any sales read permission; costs, snapshots and margins only per the permission rules below.
- **Availability:** per batch = Σ max(0, on_hand − reserved) over `nursery_stock` cells whose location is active and `type <> 'quarantine'`. Quarantine cells are never reserved, never picked (`errors.delivery.quarantineLocation`) and show `available = 0` on the Ready stock page.
- **Reservation:** policy `sales.reserve_on` — `confirmation` (default) reserves every line in the confirm transaction (all or nothing); `manual` confirms without reserving and "Réserver" (`reserveOrder`, allowed under both policies) reserves each line's shortfall `qty − dispatched_qty − reserved_qty`. Spread per line: largest available first, ties by location name (`localeCompare(…, "fr", { sensitivity: "base" })`) then id. More than available → `ValidationError({ qty: "errors.sales.insufficient" }, { available })`, nothing written. One `sales_reservations` row per item × location (deleted when 0). Invariants after every write: `nursery_stock.reserved = Σ sales_reservations.qty` per cell; `sales_items.reserved_qty = Σ` of its rows; `reserved_qty + dispatched_qty ≤ qty`. Cancel and close short release everything.
- **Deliveries:** `draft → prepared → dispatched → delivered`, `draft | prepared → cancelled` (never after dispatch, `errors.delivery.badTransition`); `dispatchDelivery` accepts `draft` (prepared skippable). Items: sales item of the order, active non-quarantine location, qty > 0, unique item × location; delivery fields recipient ≤ 120, vehicle ≤ 40, driver ≤ 80, notes ≤ 500, delivery_date ≤ today. Order must be `confirmed | partially_delivered`. **VR-SAL-02:** per line, Σ this delivery's qty ≤ remaining = qty − dispatched_qty − Σ qty of the line on other non-cancelled undispatched deliveries (`ValidationError({ "items.i.qty": "errors.delivery.exceedsRemaining" }, { remaining })`), checked on save and again at dispatch.
- **Dispatch** (`delivery.approve`): per pick (item, location L, q): `pickable(L) = on_hand(L) − (reserved(L) − own(L))` where own = this item's reservation at L; q > pickable → `ValidationError({ "items.i.qty": "errors.delivery.insufficient" }, { available: pickable })`. Then posts one `sale` movement per delivery item (qty −q, `ref_type='delivery'`, `ref_id` = delivery id, `idempotency_key = 'delivery:<deliveryItemId>'`, one group per dispatch), `on_hand −= q`, reservation consumed at L first then released elsewhere (largest reservation first, ties by name) so that the item's reserved = max(0, reserved − q); `dispatched_qty += q`; `delivery_items.unit_cost_snapshot = getBatchUnitCost(tx, ctx, batchId)` (null → `errors.delivery.noUnitCost`, params `batch`); status `dispatched`, `dispatched_at/by`, `delivery_date` = dispatch date (VR-SAL-05); order status `deriveOrderStatus` (all lines dispatched ≥ qty → `delivered`, Σ dispatched > 0 → `partially_delivered`). A second dispatch → `errors.delivery.alreadyDispatched`. `markDelivered` (dispatched → delivered, received_at/by, received_by_name ≤ 120) has no stock effect. `reverseNurseryMovement` refuses groups whose `ref_type` is `delivery` or `sales_return` (`errors.nurseryStock.notReversible`).
- **Cost snapshot frozen:** written once at dispatch; DB trigger refuses any UPDATE of `unit_cost_snapshot`, `qty`, `item_id`, `location_id`, `batch_id` and any DELETE of a `delivery_items` row whose snapshot is not null (only `returned_qty` may change). Later costs change the batch's live cost, never a snapshot.
- **Numbering:** `numbering.order_format` (`CMD-{YYYY}-{#####}`), `numbering.delivery_format` (`BL-{YYYY}-{#####}`), `numbering.invoice_format` (`FAC-{YYYY}-{#####}`) through `nextDocumentNumber(tx, ctx, "order" | "delivery" | "invoice", pattern, date)` with `date = new Date(\`${isoDate}T12:00:00Z\`)` (year of the document date, not the server clock). Numbers are assigned at creation (order, delivery) or issue (invoice) and never reused; cancelled documents keep theirs.
- **Invoice** (one per dispatched delivery, decision 8): `subtotal = Σ delivery_items.qty × sales_items.unit_price`; `tva_amount = round(subtotal × tva_rate_bp ÷ 10 000)`; stamp only when `payment_terms = 'cash'` and `sales.stamp_duty.enabled`: `clamp(round((subtotal + tva) × rateBp ÷ 10 000), minCentimes, maxCentimes)`; `total = subtotal + tva + stamp`. Snapshots `tva_rate_bp`, `header_text` (policy `sales.invoice_header`). Cash: `due_date = invoice_date`; credit: due_date required ≥ invoice_date (`errors.field.range`). Status `issued → cancelled` (reason 1..200) only without non-reversed allocations (`errors.payment.invoiceHasPayments`); one **issued** invoice per delivery (`errors.payment.invoiceExists`); delivery must be dispatched or delivered (`errors.delivery.notDispatched`). Paid state derived: `paid` (allocated ≥ total) / `overdue` (due_date < today, not paid) / `partially_paid` / `unpaid`. No legal accounting, no amount in words, no credit notes.
- **Payments** (decision 9): `customer_payments` append-only (SELECT+INSERT grants + trigger) with `payment_allocations` (same); amount > 0, method `cash | bank | cheque | other`, reference ≤ 60, note ≤ 500, pay_date ≤ today; allocations given or default oldest unpaid first (invoice_date, then number), each ≤ the invoice's open amount and Σ ≤ amount (`errors.payment.overAllocated`, params `max`), invoice of the same customer (`errors.payment.invoiceMismatch`) and `issued` (`errors.payment.invoiceCancelled`); the rest is customer credit. Reversal: reason 1..200, copies customer/amount/method, `reverses_id` unique (`errors.payment.alreadyReversed`, also mapped from the unique violation), a reversal cannot be reversed (`errors.payment.cannotReverseReversal`); allocations of a reversed payment are ignored. `request_id` unique per tenant (retry returns the existing row) on `sales_orders`, `deliveries`, `customer_payments`, `sales_returns`.
- **Customer balance** = Σ total of `issued` invoices − Σ amount of payments that are not reversals and not reversed − Σ `sales_returns.credit_amount`. Credit limit (decision 9): confirming an order with `balance + order total > credit_limit` throws `ValidationError({ acknowledgeCreditLimit: "errors.sales.creditLimitExceeded" }, { balance, limit, projected })` (centimes as strings) unless `acknowledgeCreditLimit: true`; never blocks otherwise.
- **Returns** (decision 10, `delivery.approve`): against a dispatched/delivered delivery, per delivery item qty ≤ qty − returned_qty (`errors.delivery.returnExceeds`, params `max`); return_date ≤ today and ≥ dispatch date; reason 1..200; routing snapshot: batch `closed` → `discard` (no movement); else `sales.returns_go_to`: `stock` → active non-quarantine location (`errors.delivery.quarantineLocation`), `quality_review` → location of type `quarantine` (`errors.delivery.quarantineRequired`); posts `return` movements (qty +n, `ref_type='sales_return'`). Credit default Σ qty × unit_price, 0 ≤ credit ≤ default (`errors.delivery.creditExceeds`, params `max`). Returns are final (no edit or cancel in 5b). **Release** of a quarantine return item (`quality.approve`): healthy 0..qty (`errors.field.range`) → `transfer_out/in` to a sale location, rest `loss` with reason `return:<cause>` (cause ∈ disease | drought | pests | damage | other), `released_qty = qty`, second release → `errors.delivery.alreadyReleased`.
- **Margin:** revenue = Σ (dispatched − returned) × unit_price; cost of sales = Σ delivery_items.qty × snapshot − Σ return items qty × their delivery item's snapshot; margin = revenue − cost of sales (`reports.view.finance` only).
- **Permissions:** customers and orders (create, update, confirm, reserve, cancel, close short) `sales.create`; create/update/prepare a delivery `sales.create` or `delivery.approve`; dispatch, mark delivered, cancel a delivery, record a return `delivery.approve`; issue an invoice `sales.create` or `reports.view.finance`; cancel an invoice, record/reverse a payment `reports.view.finance` (ruling: spec §7 "reports.view.finance + sales.create" would leave only `owner` by default, so payments follow the accountant); release a quarantine return `quality.approve`; reads (customers, orders, deliveries, invoices, payments, returns) `sales.create` or `delivery.approve` or `reports.view.sales` or `reports.view.finance` else `PermissionDeniedError("sales.create")`; `unit_cost_snapshot` returned only with `canViewCosts(ctx)` (field omitted otherwise), margins only with `reports.view.finance`. No new permission key.
- **Error keys (ar+fr):** `errors.customers.{notFound,nameTaken,inactive}`; `errors.sales.{notFound,notDraft,badTransition,insufficient,priceNoteRequired,noListPrice,duplicateBatch,batchNotReady,hasDeliveries,creditLimitExceeded}`; `errors.delivery.{notFound,notEditable,badTransition,alreadyDispatched,notDispatched,exceedsRemaining,insufficient,quarantineLocation,quarantineRequired,noUnitCost,returnExceeds,creditExceeds,alreadyReleased}`; `errors.payment.{notFound,invoiceNotFound,invoiceExists,invoiceHasPayments,invoiceCancelled,invoiceMismatch,overAllocated,alreadyReversed,cannotReverseReversal}`; field errors reuse `errors.field.required|range|reference|choice|date|duplicate`. Mapping from spec §5.5: `exceedsRemaining`, `quarantineLocation`, `noUnitCost`, `alreadyDispatched`, `returnExceeds` move to `errors.delivery.*`; `invoiceExists`, `invoiceHasPayments`, `overAllocated`, `alreadyReversed` move to `errors.payment.*`.
- **Lock order (global, every write takes a prefix-respecting subset):** `customers` → `sales_orders` → `sales_items` (by position) → `deliveries` → `delivery_items` / `sales_return_items` (by id) → `invoices` (by id) → `production_batches` (by id) → `nursery_stock` (by batch_id, location_id) → `sales_reservations` (by item_id, location_id) → `tenant_counters` (always last). Same prefix as 4b nursery posting (batch → cells by location_id) and `closeBatch`, so ready-stock moves, quality approvals, reservations and dispatches serialize on the batch row. Rows of append-only tables (`customer_payments`, `sales_returns`) are read with plain selects (no UPDATE grant → no `FOR UPDATE`); their serialization comes from the customer / order lock plus unique indexes. No nested transactions; repositories call each other only with the outer `tx`.
- Strict TS (no unused, no `!`, guard `.returning()[0]`), case-insensitive comparisons in SQL only, batched reference checks (one `inArray` per table), bigint sent to the web as strings, never swallow option-loading errors (`.superpowers/briefs/LESSONS.txt`).
- Gates (uncached) as usual: `npm run typecheck`, `npm run lint`, `npm test -- --force`, `npm run docs:check`; commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. `two confirmations race for the last 1 200 plants` — batch A 5 200 ready (Planche A 3 000, Planche B 2 200), order 1 (4 000) confirmed → reserved A 3 000 + B 1 000, available 1 200; two orders of 1 200 confirmed with `Promise.allSettled` → exactly one fulfilled, the other `errors.sales.insufficient` (available 0); afterwards `reserved ≤ on_hand` on every cell and the reservation ledger equals `nursery_stock.reserved`. Nursery moves see reservations: transfer of 1 500 from Planche B (2 200 on hand, 1 000 reserved) → `errors.nurseryStock.insufficient` available 1 200.
2. `available never goes negative` — dispatch, loss and transfer racing on the same batch end with `0 ≤ reserved ≤ on_hand`, `on_hand = Σ movements` per cell; picking 2 300 at Planche B (2 200) refused with available 2 200; a quarantine bed of 500 is never counted (order of 600 on 500 quarantine + 300 bed → available 300).
3. `cost snapshot is frozen` — BL-2026-00001 (2 500 @ Planche A) dispatched at 12,82 DA; a later 520,00 DA care record lifts batch A to 12,92 DA; BL-2026-00002 (500 @ A + 1 000 @ B) freezes 12,92 DA; BL-1 keeps 12,82 (DB trigger refuses `UPDATE delivery_items SET unit_cost_snapshot`); margin 180 000,00 − (32 050,00 + 19 380,00) = **128 570,00 DA**.
4. `idempotency` — same `request_id` returns the same order / delivery / payment / return; dispatching twice → `errors.delivery.alreadyDispatched` and one group of `sale` movements (idempotency key `delivery:<deliveryItemId>` unique); reversing a payment twice → `errors.payment.alreadyReversed`.
5. `tenant isolation and permissions` — tenant B gets `notFound` on every A id (customer, order, delivery, invoice, payment, return); `customer_payments`, `payment_allocations`, `sales_returns` cannot be updated or deleted by `app_user`; `stock_manager` cannot sell, a `sales.create`-only clerk cannot dispatch, `sales` cannot record payments, the snapshot field is absent for `sales` and present for `owner`.
6. `invoice and balance numbers` — FAC-2026-00001 for BL-1 cash, TVA 0 %, stamp 1 %: 112 500,00 + 1 125,00 = **113 625,00 DA**; with TVA 9 %: 10 125,00 TVA, stamp 1 226,25, total 123 851,25 DA; payment 60 000,00 by bank → balance 53 625,00 DA; return 100 plants credit 4 500,00 → balance **49 125,00 DA**, revenue 175 500,00, cost of sales 50 148,00, margin **125 352,00 DA**.

---

## Parallel execution

| Wave | Tasks (run concurrently, disjoint files) | Needs |
|---|---|---|
| 1 | **T1** domain + policies · **T2** tables + migrations + RLS + `sales/shared.ts` + fixtures · **T4a** i18n · **T5** docs | spec + this plan; 5a merged |
| 2 | **T3a** customers, orders, reservations · **T3b** deliveries, invoices · **T3c** payments, returns, margin | T1, T2 merged (each uses only T2's `shared.ts` and fixtures, never another T3 file) |
| 3 | **T3d** db exports + AC-10/AC-11 integration test · **T4b** web: commerce core · **T4c** web: deliveries, finance, print | T3a, T3b, T3c merged (T4b/T4c only need the T3 signatures below) |

File ownership is exclusive per task (listed under **Files**). `packages/domain/src/index.ts` and `packages/domain/src/policies.ts` belong to T1, `packages/db/src/schema.ts` and `packages/db/src/sales/{shared,test-fixtures}.ts` to T2, `packages/db/src/index.ts` to T3d, `packages/i18n/src/messages/*` to T4a, `apps/web/src/config/navigation.ts` and `policies-settings.tsx` to T4b. T4b/T4c must not add message keys; if one is missing they report it and the orchestrator adds it. Wave 2 tasks seed state through T2's fixtures (direct inserts via `asAdmin`) instead of calling each other's repositories.

---

### Task 1: Domain — sales rules and policies

**Files:** `packages/domain/src/sales/{customers,pricing,orders,reservations,deliveries,invoices,payments,returns,margin,index}.ts` + `{customers,pricing,orders,reservations,deliveries,invoices,payments,returns,margin}.test.ts`; `packages/domain/src/policies.ts` + `policies.test.ts` (new policies); `packages/domain/src/index.ts` (add `export * from "./sales/index.ts"`).

API:
```ts
// customers.ts
export const CUSTOMER_SEGMENTS = ["individual","contractor","administration","reforestation_company","other"] as const
export type CustomerSegment = (typeof CUSTOMER_SEGMENTS)[number]
export type NormalizedCustomer = { name: string; segment: CustomerSegment; phone: string | null; address: string | null;
  wilaya: string | null; taxIds: string | null; creditLimit: bigint | null; notes: string | null }
export function normalizeCustomer(input: unknown): NormalizedCustomer
// name → errors.field.required | errors.field.range (> 120); segment → errors.field.required | errors.field.choice;
// phone (≤ 30, /^[0-9+() .-]+$/), address ≤ 200, wilaya ≤ 60, taxIds ≤ 300, notes ≤ 500 → errors.field.range;
// creditLimit: "" / null → null, string via parseDZD or bigint, < 0 or unparsable → errors.field.range
export function creditLimitCheck(balance: bigint, orderTotal: bigint, limit: bigint | null): { exceeded: boolean; projected: bigint }
export function customerBalance(input: { invoiced: bigint; netPaid: bigint; credits: bigint }): bigint // invoiced − netPaid − credits

// pricing.ts
export function ageInMonths(firstSowingDate: string, onDate: string): number
// (y2−y1)×12 + (m2−m1) − (d2 < d1 ? 1 : 0), floored at 0
export type PriceRow = { segment: string; speciesId: string; ageMonths: number | null; unitPrice: bigint }
export function lookupListPrice(rows: readonly PriceRow[], key: { segment: string; speciesId: string; ageMonths: number }): bigint | null
export function checkLinePrice(input: { listPrice: bigint | null; unitPrice: bigint | null; priceNote: string | null; canManagePricing: boolean },
  index: number): { unitPrice: bigint; priceNote: string | null }
// unitPrice null → listPrice; listPrice null & !canManagePricing → ValidationError lines.i.unitPrice errors.sales.noListPrice;
// unitPrice ≠ listPrice & !canManagePricing → throws PricingPermissionError (caller maps to PermissionDeniedError("pricing.manage"));
// unitPrice ≠ listPrice & note empty → lines.i.priceNote errors.sales.priceNoteRequired; note > 200 → errors.field.range; unitPrice < 0 → errors.field.range

// orders.ts
export const ORDER_STATUSES = ["draft","confirmed","partially_delivered","delivered","cancelled"] as const
export type OrderStatus = (typeof ORDER_STATUSES)[number]
export function canOrderTransition(from: OrderStatus, to: OrderStatus): boolean
export type NormalizedOrder = { customerId: string; orderDate: string; notes: string | null;
  lines: Array<{ batchId: string; qty: number; unitPrice: bigint | null; priceNote: string | null }> }
export function normalizeOrder(input: unknown, today: string): NormalizedOrder
// customerId/batchId uuid → errors.field.required | errors.field.reference; orderDate → errors.field.date | errors.field.range (> today);
// lines 1..100 (errors.field.required | errors.field.range); qty integer 1..10 000 000; duplicate batchId → lines.i.batchId errors.sales.duplicateBatch;
// unitPrice string via parseDZD | bigint | "" → null
export function lineAmount(qty: number, unitPrice: bigint): bigint
export function orderTotal(lines: ReadonlyArray<{ qty: number; unitPrice: bigint }>): bigint
export function lineRemaining(line: { qty: number; dispatched: number; pendingOther: number }): number // ≥ 0
export function deriveOrderStatus(lines: ReadonlyArray<{ qty: number; dispatched: number }>): "confirmed" | "partially_delivered" | "delivered"
export function suggestFromOldest(batches: ReadonlyArray<{ batchId: string; number: string; firstReadyDate: string; available: number }>,
  qty: number): { lines: Array<{ batchId: string; qty: number }>; shortfall: number } // by firstReadyDate, then number

// reservations.ts
export type StockCell = { locationId: string; locationName: string; locationType: string; active: boolean; onHand: number; reserved: number }
export function cellAvailable(cell: StockCell): number // 0 for quarantine / inactive, else max(0, onHand − reserved)
export function batchAvailable(cells: readonly StockCell[]): number
export function spreadReservation(qty: number, cells: readonly StockCell[]): Array<{ locationId: string; qty: number }>
// largest available first, ties by name then id; qty > available → ValidationError({ qty: "errors.sales.insufficient" }, { available })
export function pickable(cell: StockCell, ownReserved: number): number // onHand − (reserved − ownReserved), 0 for quarantine
export function consumeOnDispatch(reservations: ReadonlyArray<{ locationId: string; locationName: string; qty: number }>,
  picks: ReadonlyArray<{ locationId: string; qty: number }>): Array<{ locationId: string; qty: number }>
// new qty per reserved location (0 kept in output): consume at the picked location, then release the excess
// from the largest remaining reservations (ties by name); Σ result = max(0, Σ reserved − Σ picks)

// deliveries.ts
export const DELIVERY_STATUSES = ["draft","prepared","dispatched","delivered","cancelled"] as const
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number]
export function canDeliveryTransition(from: DeliveryStatus, to: DeliveryStatus): boolean // draft→prepared|dispatched|cancelled, prepared→dispatched|cancelled, dispatched→delivered
export type NormalizedDelivery = { orderId: string; deliveryDate: string; recipient: string | null; vehicle: string | null; driver: string | null;
  notes: string | null; items: Array<{ itemId: string; locationId: string; qty: number }> }
export function normalizeDelivery(input: unknown, today: string): NormalizedDelivery
// items 1..200, qty integer > 0, duplicate itemId+locationId → items.i.locationId errors.field.duplicate; date ≤ today
export function checkDeliveryRemaining(items: ReadonlyArray<{ itemId: string; qty: number }>,
  lines: ReadonlyMap<string, { qty: number; dispatched: number; pendingOther: number }>): void
// throws ValidationError({ "items.i.qty": "errors.delivery.exceedsRemaining" }, { remaining }) on the first item of the overflowing line

// invoices.ts
export type StampDuty = { enabled: boolean; rateBp: number; minCentimes: number; maxCentimes: number }
export type InvoiceTotals = { subtotal: bigint; tvaAmount: bigint; stampAmount: bigint; total: bigint }
export function computeInvoiceTotals(input: { subtotal: bigint; tvaRateBp: number; paymentTerms: "cash" | "credit"; stamp: StampDuty }): InvoiceTotals
export function normalizeInvoiceInput(input: unknown, today: string): { invoiceDate: string; paymentTerms: "cash" | "credit"; dueDate: string }
// cash → dueDate = invoiceDate; credit → dueDate required, ≥ invoiceDate (errors.field.range); invoiceDate ≤ today
export type InvoicePayState = "unpaid" | "partially_paid" | "paid" | "overdue" | "cancelled"
export function invoicePayState(input: { status: "issued" | "cancelled"; total: bigint; allocated: bigint; dueDate: string; today: string }): InvoicePayState

// payments.ts
export const CUSTOMER_PAYMENT_METHODS = ["cash","bank","cheque","other"] as const
export type NormalizedCustomerPayment = { customerId: string; payDate: string; amount: bigint; method: (typeof CUSTOMER_PAYMENT_METHODS)[number];
  reference: string | null; note: string | null; allocations: Array<{ invoiceId: string; amount: bigint }> | null }
export function normalizeCustomerPayment(input: unknown, today: string): NormalizedCustomerPayment // amount > 0 via parseDZD; allocations null = automatic
export function allocateOldestFirst(amount: bigint, open: ReadonlyArray<{ invoiceId: string; invoiceDate: string; number: string; open: bigint }>):
  { allocations: Array<{ invoiceId: string; amount: bigint }>; unallocated: bigint }
export function checkAllocations(amount: bigint, allocations: ReadonlyArray<{ invoiceId: string; amount: bigint }>,
  openById: ReadonlyMap<string, bigint>): void // each > 0 and ≤ open, Σ ≤ amount → ValidationError allocations.i.amount errors.payment.overAllocated { max }
export function netPaid(rows: ReadonlyArray<{ id: string; amount: bigint; reversesId: string | null }>): bigint // same rule as netExpenseTotal
export function normalizeReason(input: unknown): string // re-export of costing normalizeReason if identical, else 1..200 trimmed

// returns.ts
export type ReturnRouting = "stock" | "quality_review" | "discard"
export function returnRouting(policy: "stock" | "quality_review", batchStatus: string): ReturnRouting // closed → discard
export type NormalizedReturn = { deliveryId: string; returnDate: string; reason: string; creditAmount: bigint | null;
  items: Array<{ deliveryItemId: string; qty: number; locationId: string | null }> }
export function normalizeReturn(input: unknown, today: string): NormalizedReturn
export function checkReturnQty(qty: number, delivered: number, returned: number, index: number): void // errors.delivery.returnExceeds { max }
export function returnCredit(items: ReadonlyArray<{ qty: number; unitPrice: bigint }>, requested: bigint | null): bigint
// default Σ qty × unitPrice; requested < 0 → errors.field.range; > default → errors.delivery.creditExceeds { max }
export function releaseSplit(qty: number, healthy: number): { healthy: number; loss: number } // 0 ≤ healthy ≤ qty else errors.field.range

// margin.ts
export function salesMargin(input: { dispatched: ReadonlyArray<{ qty: number; unitPrice: bigint; unitCost: bigint }>;
  returned: ReadonlyArray<{ qty: number; unitPrice: bigint; unitCost: bigint }> }): { revenue: bigint; costOfSales: bigint; margin: bigint }
```

Policies (`policies.ts`): `numbering.order_format` = `purchaseNumberPattern("CMD-{YYYY}-{#####}")`, `numbering.delivery_format` = `purchaseNumberPattern("BL-{YYYY}-{#####}")`, `numbering.invoice_format` = `purchaseNumberPattern("FAC-{YYYY}-{#####}")`, `sales.tva_rate_bp` (integer 0..10 000, default 0), `sales.stamp_duty` (default `{ enabled: false, rateBp: 100, minCentimes: 500, maxCentimes: 1000000 }`; valid when enabled is boolean, rateBp integer 0..10 000, min/max safe integers ≥ 0, max ≥ min; `normalizePolicyValue` strips extra fields), `sales.invoice_header` (string ≤ 500, default `""`).

Tests (exact names):
- `customers.test.ts`: `normalizes a customer with a French credit limit` ("100 000,00" → 10 000 000n, segment administration); `unknown segment refused` (errors.field.choice); `negative credit limit refused`; `credit limit warning` (balance 0n, order 18 000 000n, limit 10 000 000n → exceeded, projected 18 000 000n; limit null → not exceeded); `balance subtracts payments and credits` (invoiced 11 362 500n, netPaid 6 000 000n, credits 450 000n → 4 912 500n).
- `pricing.test.ts`: `age in whole months` (2026-10-06 → 2026-12-01 = 1; → 2026-12-06 = 2; 2026-01-31 → 2026-02-28 = 0; date before sowing = 0); `exact age row wins, null age is the fallback` (rows administration/Pin d'Alep null 4 500n and age 2 5 000n → age 2 → 5 000n, age 1 → 4 500n, segment contractor → null); `list price is the default` (unitPrice null → 4 500n, note null); `discount needs pricing.manage and a note` (4 000n without permission → PricingPermissionError; with permission no note → errors.sales.priceNoteRequired; with "remise quantité" → ok); `no list price needs pricing.manage` (errors.sales.noListPrice; with permission 3 000n accepted without note).
- `orders.test.ts`: `order transitions` (draft→confirmed, confirmed→partially_delivered|delivered|cancelled, partially_delivered→delivered allowed; partially_delivered→cancelled, delivered→*, cancelled→* refused); `one line per batch` (errors.sales.duplicateBatch on lines.1.batchId); `future order date refused`; `order total` (4 000 × 4 500n = 18 000 000n); `remaining after partial dispatch` (qty 4 000, dispatched 2 500, pendingOther 0 → 1 500; pendingOther 1 500 → 0); `status derived from dispatched quantities` ([4 000/2 500] → partially_delivered; [4 000/4 000] → delivered; [4 000/0] → confirmed; [100/100, 50/0] → partially_delivered); `fill from the oldest ready batches` (X ready 2026-11-01 800, Y 2026-11-15 1 000 → 1 500 → X 800 + Y 700, shortfall 0; 2 000 → shortfall 200).
- `reservations.test.ts`: `largest bed first` (A 3 000/0, B 2 200/0, qty 4 000 → [A 3 000, B 1 000]; then available 1 200); `other reservations lower availability` (A 3 000/2 500, B 2 200/0, qty 2 500 → [B 2 200, A 300]); `ties by location name` ("Planche B" 1 000, "Planche A" 1 000, qty 1 500 → A 1 000, B 500); `quarantine is never available` (Quarantaine 500 + Planche C 300, qty 600 → errors.sales.insufficient available 300); `more than available refused` (5 201 on 5 200 → available 5 200); `dispatch consumes the picked bed first` (res A 3 000 + B 1 000, pick A 2 500 → A 500, B 1 000); `dispatch elsewhere releases the largest reservation` (pick B 2 000 → B 0, A 2 000; res A 300, B 800, C 800, pick D 1 000 → A 300, B 0, C 600); `full dispatch clears the reservation` (res A 500 + B 1 000, picks A 500 + B 1 000 → 0, 0); `pickable counts own reservation` (on hand 2 200, reserved 1 000 of which own 1 000 → 2 200; own 0 → 1 200).
- `deliveries.test.ts`: `delivery transitions` (draft→dispatched allowed, dispatched→cancelled refused, delivered terminal); `duplicate item and bed refused`; `remaining is checked per line` (line 4 000 / dispatched 2 500 / pending 0, items 1 000 + 600 of the same line → errors.delivery.exceedsRemaining remaining 1 500 on the second item).
- `invoices.test.ts`: `cash invoice with 1 % stamp` (11 250 000n, 0 bp, stamp enabled 100 bp → stamp 112 500n, total 11 362 500n); `TVA 9 % then stamp on the TTC` (900 bp → tva 1 012 500n, stamp 122 625n, total 12 385 125n); `stamp clamps to the minimum` (30 000n → 300 → 500n); `stamp clamps to the maximum` (200 000 000n → 2 000 000 → 1 000 000n); `credit invoice has no stamp`; `stamp disabled adds nothing`; `TVA rounds half away from zero` (1 050n × 900 bp → 95n); `credit needs a due date after the invoice date`; `pay state` (total 11 362 500n, allocated 6 000 000n, due 2026-12-31: today 2026-12-10 → partially_paid, 2027-01-05 → overdue; allocated 11 362 500n → paid; 0n → unpaid; cancelled → cancelled).
- `payments.test.ts`: `oldest unpaid first` (FAC-1 2026-12-01 open 11 362 500n, FAC-2 2026-12-05 open 6 817 500n: 15 000 000n → [11 362 500n, 3 637 500n], unallocated 0n; 20 000 000n → [11 362 500n, 6 817 500n], unallocated 1 820 000n); `allocation above the open amount refused` (max 11 362 500); `allocations above the payment refused`; `net paid ignores reversed payments` (6 000 000 + 1 000 000 reversed + its reversal → 6 000 000n); `French amount` ("60 000,00" → 6 000 000n); `zero amount refused`.
- `returns.test.ts`: `closed batch forces discard`; `policy routing` (stock → stock, quality_review → quality_review on a ready batch); `return limited to what is left` (delivered 2 500, returned 100 → max 2 400; 2 401 refused); `default credit is the selling value` (100 × 4 500n → 450 000n; requested 450 001n → errors.delivery.creditExceeds max 450 000; 0n accepted); `release split` (100, 80 → healthy 80, loss 20; 101 refused).
- `margin.test.ts`: `AC-11 margin with two snapshots` (2 500 × 4 500 @ 1 282 + 1 500 × 4 500 @ 1 292 → revenue 18 000 000n, cost 5 143 000n, margin 12 857 000n); `returns lower revenue and cost at their snapshot` (+ return 100 @ 4 500 / 1 282 → 17 550 000n, 5 014 800n, 12 535 200n).
- `policies.test.ts` (added): `sales numbering formats need the year and a counter` (CMD-{YYYY}-{#####} valid, "CMD-{####}" invalid); `TVA rate is basis points` (900 valid, 10 001 and 9.5 invalid); `stamp duty object is checked and normalized` (max < min invalid, extra field stripped); `invoice header is short text` (501 chars invalid); defaults appear in `resolvePolicies([])`.

Commit `feat(domain): sales rules for pricing, reservations, deliveries, invoices, payments and returns`.

### Task 2: DB — tables, migrations, RLS, shared helpers and fixtures

**Files:** `packages/db/src/schema.ts` (new tables after `overheadAllocationLines`; `nurseryStockMovements` type check), `packages/db/migrations/0040_commerce.sql` (generated by the orchestrator, agy does not write it), `packages/db/migrations/0041_commerce_rls.sql.draft` (custom), `packages/db/src/sales/shared.ts`, `packages/db/src/sales/test-fixtures.ts`, `packages/db/src/sales/schema.test.ts`.

Tables (all with `id uuid pk defaultRandom`, `tenant_id`, `created_at`, `created_by`):
- `customers`: name text not null, segment text not null (check 5 segments), phone, address, wilaya, tax_ids, credit_limit `money` null (check null or ≥ 0), active boolean not null default true, notes, updated_at. Unique `customers_tenant_name_ci (tenant_id, lower(name))`.
- `sales_orders`: number text not null, customer_id FK, order_date date not null, status text not null default `'draft'` (check 5 statuses), closed_short boolean not null default false, close_reason, confirmed_at/by, cancelled_at, cancel_reason, notes, request_id uuid, updated_at. Unique `sales_orders_number (tenant_id, number)`, unique `sales_orders_request (tenant_id, request_id) where request_id is not null`, index `sales_orders_tenant_customer (tenant_id, customer_id)`, `sales_orders_tenant_status (tenant_id, status)`.
- `sales_items`: order_id FK on delete cascade, position int not null, batch_id FK `production_batches`, qty int not null (check > 0), list_price `money` null, unit_price `money` not null (check ≥ 0), price_note text, reserved_qty / dispatched_qty / returned_qty int not null default 0 (checks ≥ 0). Checks `sales_items_reserved_dispatched (reserved_qty + dispatched_qty <= qty)`, `sales_items_returned (returned_qty <= dispatched_qty)`, `sales_items_price_note (list_price is null or unit_price = list_price or price_note is not null)`. Unique `(order_id, batch_id)`, `(order_id, position)`; index `(tenant_id, batch_id)`.
- `sales_reservations`: item_id FK `sales_items` on delete cascade, batch_id, location_id FK, qty int not null (check > 0). Unique `(item_id, location_id)`; index `sales_reservations_cell (tenant_id, batch_id, location_id)`.
- `deliveries`: number, order_id FK, status text not null default `'draft'` (check 5 statuses), delivery_date date not null, recipient, vehicle, driver, notes, prepared_at/by, dispatched_at/by, received_at/by, received_by_name, cancelled_at, cancel_reason, request_id, updated_at. Unique number and request per tenant; index `(tenant_id, order_id)`; check `deliveries_dispatched_fields (status not in ('dispatched','delivered') or dispatched_at is not null)`.
- `delivery_items`: delivery_id FK on delete cascade, item_id FK `sales_items`, batch_id, location_id FK, qty int not null (check > 0), unit_cost_snapshot `money` null, returned_qty int not null default 0 (check `between 0 and qty`). Unique `(delivery_id, item_id, location_id)`; index `(tenant_id, item_id)`.
- `invoices`: number, customer_id FK, delivery_id FK, invoice_date, due_date, payment_terms (check `cash|credit`), subtotal / tva_amount / stamp_amount / total `money` not null (checks ≥ 0 and `total = subtotal + tva_amount + stamp_amount`), tva_rate_bp int not null (check 0..10 000), header_text text not null default `''`, status text not null default `'issued'` (check `issued|cancelled`), cancelled_at/by, cancel_reason. Check `due_date >= invoice_date`. Unique number per tenant; unique `invoices_delivery_issued (delivery_id) where status = 'issued'`; index `(tenant_id, customer_id)`.
- `customer_payments`: customer_id FK, pay_date, amount `money` (check > 0), method (check 4 methods), reference, note, request_id, reverses_id FK self, reason. Unique `customer_payments_reverses (reverses_id) where reverses_id is not null`, unique request per tenant, check reversal reason 1..200 (as `expenses_reversal_reason`), index `(tenant_id, customer_id)`.
- `payment_allocations`: payment_id FK, invoice_id FK, amount `money` (check > 0). Unique `(payment_id, invoice_id)`; index `(tenant_id, invoice_id)`.
- `sales_returns`: delivery_id FK, customer_id FK, return_date, reason text not null, routing (check `stock|quality_review|discard`), credit_amount `money` not null default `sql\`0\`` (check ≥ 0), request_id (unique per tenant). Index `(tenant_id, customer_id)`, `(tenant_id, delivery_id)`.
- `sales_return_items`: return_id FK, delivery_item_id FK, batch_id, location_id FK null (null only for discard), qty int (check > 0), unit_price `money` not null (snapshot), unit_cost_snapshot `money` null (copied), released_qty int not null default 0 (check `between 0 and qty`).
- `nursery_stock_movements`: type check becomes `('ready_in','transfer_out','transfer_in','loss','adjustment','reversal','sale','return')`, plus `nursery_stock_movements_sale_sign (type <> 'sale' or qty < 0)` and `nursery_stock_movements_return_sign (type <> 'return' or qty > 0)`.

RLS draft (`0041_commerce_rls.sql.draft`, `--> statement-breakpoint` between statements, same expressions as `0039_costing_rls.sql`): `GRANT SELECT, INSERT, UPDATE, DELETE ON customers, sales_orders, sales_items, sales_reservations, deliveries, delivery_items, sales_return_items TO app_user`; `GRANT SELECT, INSERT, UPDATE ON invoices`; `GRANT SELECT, INSERT ON customer_payments, payment_allocations, sales_returns`; ENABLE + FORCE RLS and `tenant_isolation` on the 11 tables; append-only functions + triggers (BEFORE UPDATE OR DELETE FOR EACH ROW and BEFORE TRUNCATE) for `customer_payments`, `payment_allocations`, `sales_returns` (`'<table> is append-only'`); `invoices_frozen()` BEFORE UPDATE raising `'invoice amounts are frozen'` when number, customer_id, delivery_id, invoice_date, due_date, payment_terms, subtotal, tva_rate_bp, tva_amount, stamp_amount, total or header_text change, and on DELETE; `delivery_items_snapshot_frozen()` BEFORE UPDATE OR DELETE raising `'delivery item is frozen'` when `OLD.unit_cost_snapshot is not null` and (DELETE or any of unit_cost_snapshot, qty, item_id, location_id, batch_id changes).

`shared.ts`:
```ts
export class CustomerNotFoundError extends NotFoundError {}        // "errors.customers.notFound"
export class SalesNotFoundError extends NotFoundError {}           // "errors.sales.notFound"
export class DeliveryNotFoundError extends NotFoundError {}        // "errors.delivery.notFound"
export class PaymentNotFoundError extends NotFoundError {}         // "errors.payment.notFound"
export class InvoiceNotFoundError extends NotFoundError {}         // "errors.payment.invoiceNotFound"
// … one ConflictError class per conflict key of Global Constraints (e.g. SalesBadTransitionError, DeliveryAlreadyDispatchedError,
// PaymentAlreadyReversedError); errors with params are ValidationError(fieldErrors, params)
export function assertCanSell(ctx: TenantContext): void            // sales.create
export function assertCanPrepareDelivery(ctx: TenantContext): void // sales.create | delivery.approve
export function assertCanDispatch(ctx: TenantContext): void        // delivery.approve
export function assertCanIssueInvoice(ctx: TenantContext): void    // sales.create | reports.view.finance
export function assertCanTakePayments(ctx: TenantContext): void    // reports.view.finance
export function assertCanReadSales(ctx: TenantContext): void       // any of the 4 read keys, else PermissionDeniedError("sales.create")
export function canSeeMargin(ctx: TenantContext): boolean           // reports.view.finance
export { canViewCosts } from "../production/runs.ts"
export async function lockBatchCells(tx: Tx, ctx: TenantContext, batchIds: readonly string[]):
  Promise<{ batches: Map<string, { id: string; status: string; number: string; speciesId: string }>; cells: Map<string, StockCell[]> }>
// locks production_batches by id FOR UPDATE, then nursery_stock of those batches by (batch_id, location_id) FOR UPDATE, joined to location name/type/active
export async function loadCustomerBalances(tx: Tx, ctx: TenantContext, customerIds: readonly string[]):
  Promise<Map<string, { invoiced: bigint; netPaid: bigint; credits: bigint; balance: bigint }>> // 3 grouped queries
export async function loadInvoiceAllocated(tx: Tx, ctx: TenantContext, invoiceIds: readonly string[]): Promise<Map<string, bigint>>
// Σ allocations of payments that are not reversed
export function isoDateToDocDate(isoDate: string): Date // new Date(`${isoDate}T12:00:00Z`)
```

`test-fixtures.ts` (owned by T2, read-only for T3a–T3d; all seeding through `asAdmin` direct inserts):
- `seedSalesTenant(testDb)` → `{ A, sales, clerk, accountant, stockManager, agronomist, viewer, B }` contexts (owner A; default roles; `clerk` with `["sales.create"]` only; owner of tenant B).
- `seedReadyBatch(testDb, ctx, { number, speciesName?, firstSowingDate?, cells: Array<{ locationName; type?; onHand }>, unitCostPerHealthy?: bigint, withoutQualityCheck?: boolean })` → `{ batchId, speciesId, locations: Record<name, id> }`: species, sachet type, batch `ready` with a posted initial sowing (default 2026-10-06), locations (type default `bed`), `nursery_stock` cells and `ready_in` movements, one approved quality check with `estimated_healthy = Σ onHand` (unless `withoutQualityCheck`), and when `unitCostPerHealthy` is given an `allocated` overhead month 2026-11 with one line `amount = unitCostPerHealthy × Σ onHand`, so `getBatchUnitCost` returns exactly that value.
- `addBatchCost(testDb, ctx, batchId, month, amount)` → extra allocated overhead month line (live cost change).
- `seedCustomer(testDb, ctx, { name, segment, creditLimit? })`, `seedPriceRow(testDb, ctx, { segment, speciesId, ageMonths, unitPrice })`.
- `seedConfirmedOrder(testDb, ctx, { customerId, number?, lines: Array<{ batchId; qty; unitPrice; reserve: Array<{ locationId; qty }> }> })` → `{ orderId, itemIds }` (status confirmed, reservations rows, `reserved_qty`, `nursery_stock.reserved`).
- `seedDispatchedDelivery(testDb, ctx, { orderId, number?, date, items: Array<{ itemId; locationId; qty; unitCost: bigint }> })` → `{ deliveryId, deliveryItemIds }` (status dispatched, snapshots, `sale` movements, on_hand/reserved/`dispatched_qty`/`reserved_qty` updated with `consumeOnDispatch`, order status derived).
- `seedIssuedInvoice(testDb, ctx, { deliveryId, number?, paymentTerms, invoiceDate, dueDate?, totals: InvoiceTotals })` → invoiceId.
- `seedPayment(testDb, ctx, { customerId, amount, allocations?, reversed? })` → paymentId.
- `scenarioA(testDb)` helper: tenant + batch A (`NUR-2026-00012`, Pin d'Alep, Planche A 3 000 + Planche B 2 200 + Quarantaine 0, unit cost 1 282n) + customer "Conservation des forêts de Blida" (administration) + price row administration / Pin d'Alep / null age 4 500n.

Tests `packages/db/src/sales/schema.test.ts`: `customers are isolated per tenant` (B sees 0 rows); `customer name is unique ignoring case` ("Conservation des Forêts de Blida" refused); `customer payments cannot be updated or deleted`, `payment allocations cannot be updated or deleted`, `sales returns cannot be updated or deleted` (as app_user, UPDATE and DELETE throw); `nursery movements accept sale and return types` (sale −10 ok, sale +10 refused, return −10 refused); `reserved plus dispatched cannot exceed the ordered quantity` (qty 100, reserved 60, dispatched 50 refused); `price differing from the list needs a note`; `one issued invoice per delivery` (second issued refused; after cancelling the first, a new issued one is accepted); `invoice amounts are frozen` (UPDATE total refused, UPDATE status → cancelled accepted); `invoice total must add up`; `dispatched cost snapshot is frozen` (UPDATE snapshot refused, DELETE refused, UPDATE returned_qty accepted; a draft item without snapshot can be deleted); `fixtures give the requested unit cost` (`seedReadyBatch` unitCostPerHealthy 1 282n → `getBatchUnitCost` 1 282n; `withoutQualityCheck` → null).

Commit `feat(db): commerce tables, RLS and sales fixtures`.

### Task 3a: DB — customers, orders, reservations

**Files:** `packages/db/src/sales/{customers,orders,reservations}.ts`, `packages/db/src/sales/{customers,orders}.test.ts`, `packages/db/src/purchasing/numbering.ts` (key union gains `"order" | "delivery" | "invoice"`), `packages/db/src/nursery-stock/reads.ts` (quarantine/inactive cells report `available = 0`) + one test in `packages/db/src/nursery-stock/reads.test.ts`. Tests import relative paths.

```ts
// customers.ts
export type CustomerRow = NormalizedCustomer & { id: string; active: boolean; createdAt: Date }
export type CustomerDetail = CustomerRow & { balance: { invoiced: bigint; netPaid: bigint; credits: bigint; balance: bigint };
  invoices: Array<{ id: string; number: string; invoiceDate: string; dueDate: string; total: bigint; allocated: bigint; state: InvoicePayState }>;
  payments: Array<{ id: string; payDate: string; amount: bigint; method: string; reference: string | null; reversed: boolean; isReversal: boolean }>;
  returns: Array<{ id: string; returnDate: string; deliveryNumber: string; creditAmount: bigint }>;
  orders: Array<{ id: string; number: string; status: OrderStatus; total: bigint }> }
export async function createCustomer(db: Db, ctx: TenantContext, input: unknown): Promise<CustomerRow>    // unique violation → errors.customers.nameTaken
export async function updateCustomer(db: Db, ctx: TenantContext, id: string, input: unknown): Promise<CustomerRow>
export async function setCustomerActive(db: Db, ctx: TenantContext, id: string, active: boolean): Promise<CustomerRow>
export async function listCustomers(db: Db, ctx: TenantContext, filter: { search?: string; segment?: string; active?: boolean }): Promise<Array<CustomerRow & { balance: bigint }>>
export async function getCustomer(db: Db, ctx: TenantContext, id: string): Promise<CustomerDetail>

// orders.ts
export type OrderLine = { id: string; position: number; batchId: string; batchNumber: string; speciesId: string; speciesNameAr: string; speciesNameFr: string;
  qty: number; listPrice: bigint | null; unitPrice: bigint; priceNote: string | null; amount: bigint;
  reservedQty: number; dispatchedQty: number; returnedQty: number; remaining: number; available: number;
  reservations: Array<{ locationId: string; locationName: string; qty: number }> }
export type OrderDetail = { id: string; number: string; status: OrderStatus; orderDate: string; closedShort: boolean; closeReason: string | null;
  customer: { id: string; name: string; segment: CustomerSegment; creditLimit: bigint | null; balance: bigint };
  lines: OrderLine[]; total: bigint; reserveOn: "confirmation" | "manual";
  deliveries: Array<{ id: string; number: string; status: DeliveryStatus; deliveryDate: string; qty: number }>;
  confirmedAt: Date | null; cancelledAt: Date | null; cancelReason: string | null; notes: string | null }
export async function createOrder(db: Db, ctx: TenantContext, input: unknown /* + requestId?: string */): Promise<OrderDetail>
export async function updateOrder(db: Db, ctx: TenantContext, id: string, input: unknown): Promise<OrderDetail> // draft only, replaces lines
export async function confirmOrder(db: Db, ctx: TenantContext, id: string, input: { acknowledgeCreditLimit?: boolean }): Promise<OrderDetail>
export async function reserveOrder(db: Db, ctx: TenantContext, id: string): Promise<OrderDetail>
export async function cancelOrder(db: Db, ctx: TenantContext, id: string, input: { reason: string }): Promise<OrderDetail>
export async function closeOrderShort(db: Db, ctx: TenantContext, id: string, input: { reason: string }): Promise<OrderDetail>
export async function getOrder(db: Db, ctx: TenantContext, id: string): Promise<OrderDetail>
export async function listOrders(db: Db, ctx: TenantContext, filter: { status?: OrderStatus; customerId?: string; from?: string; to?: string }):
  Promise<Array<{ id: string; number: string; status: OrderStatus; orderDate: string; customerName: string; total: bigint; qty: number; dispatched: number }>>
export async function suggestLinesFromOldest(db: Db, ctx: TenantContext, input: { speciesId: string; qty: number }):
  Promise<{ lines: Array<{ batchId: string; batchNumber: string; qty: number }>; shortfall: number }>
export async function getBatchAvailability(db: Db, ctx: TenantContext, input: { speciesId?: string }):
  Promise<Array<{ batchId: string; batchNumber: string; speciesId: string; firstReadyDate: string; onHand: number; reserved: number; available: number }>>
export async function getQuotePrint(db: Db, ctx: TenantContext, id: string): Promise<OrderDetail & { tenantName: string; headerText: string; tvaRateBp: number }>
// draft only (errors.sales.badTransition otherwise)

// reservations.ts (internal, outer tx)
export async function reserveItems(tx: Tx, ctx: TenantContext, items: ReadonlyArray<{ itemId: string; batchId: string; qty: number }>): Promise<void>
// lockBatchCells → spreadReservation per item (cells updated in memory between items) → upsert sales_reservations, nursery_stock.reserved, sales_items.reserved_qty
export async function releaseItems(tx: Tx, ctx: TenantContext, itemIds: readonly string[]): Promise<void>
// lockBatchCells for the items' batches → subtract from nursery_stock.reserved → delete rows → reserved_qty 0
```
Rules: create → `assertCanSell`, normalize (today = `todayInAlgeria()`), request_id retry returns the existing order, customer exists and active, batches exist (one `inArray`) and `ready`, list price per line (one `price_lists` query for the segment and species, ages from one grouped query of first posted initial sowing per batch), `checkLinePrice` (PricingPermissionError → `PermissionDeniedError("pricing.manage")`), insert order + lines, then number (counter last), audit `sales_order.create`. Confirm → lock order, `draft` only, re-check batches ready, credit check with `loadCustomerBalances`, status confirmed (confirmed_at/by), then `reserveItems` for all lines when policy `confirmation`; audit `sales_order.confirm`. Reserve → lock order, `confirmed | partially_delivered`, shortfall lines only (none → returns unchanged). Cancel → lock order, `draft | confirmed`, no non-cancelled undispatched delivery and no dispatched quantity, `releaseItems`, audit with reason. Close short → lock order, `partially_delivered`, no pending delivery, `releaseItems`, status delivered, closed_short, close_reason. Lock order: sales_orders → sales_items (position) → batches → cells → reservations → counter.

Tests `customers.test.ts`: `creates a customer with a credit limit` (10 000 000n); `customer name is unique ignoring case` → errors.customers.nameTaken; `customer balance starts at zero`; `customer detail shows invoices, payments and returns` (seeded invoice 11 362 500n, payment 6 000 000n, return credit 450 000n → balance 4 912 500n, invoice state partially_paid); `stock manager cannot manage customers` → PermissionDeniedError sales.create; `tenant B does not see tenant A customers` → errors.customers.notFound.

Tests `orders.test.ts` (scenarioA):
- `order line takes the list price` — CMD-2026-00001, 4 000 × list 4 500n → unit 4 500n, total 18 000 000n.
- `exact age price wins over the default row` — row age 2 at 5 000n; order date 2026-12-06 → 5 000n; 2026-12-01 → 4 500n.
- `sales user cannot change the price` (unit 4 000n → PermissionDeniedError pricing.manage); `discount needs a note` (owner 4 000n without note → errors.sales.priceNoteRequired; with "remise quantité" → saved); `no list price needs pricing.manage` (segment contractor, sales role → errors.sales.noListPrice).
- `confirmation reserves the largest beds first` — confirm → reservations Planche A 3 000, Planche B 1 000; `nursery_stock.reserved` 3 000 / 1 000; item reserved_qty 4 000; `getBatchAvailability` available 1 200.
- `second order beyond availability is refused` — order 1 500 → confirm → errors.sales.insufficient available 1 200; order still draft, nothing reserved.
- `two confirmations race for the last 1 200 plants` (Review Focus 1).
- `nursery moves cannot take reserved plants` — after confirm, `postNurseryStock` transfer 1 500 from Planche B → errors.nurseryStock.insufficient available 1 200.
- `manual policy confirms without reserving` — policy manual: confirm → reserved 0; `reserveOrder` → 3 000 + 1 000; second `reserveOrder` → unchanged.
- `quarantine stock is never reserved` — batch Quarantaine 500 + Planche C 300, order 600 → errors.sales.insufficient available 300.
- `cancel releases the reservation` — available back to 5 200, `sales_reservations` empty, audit `sales_order.cancel` with reason.
- `cancel refused with an open delivery` — draft delivery inserted via asAdmin → errors.sales.hasDeliveries.
- `close short releases the rest` — `seedDispatchedDelivery` 2 500 @ Planche A → close short ("le client n'en veut plus") → delivered, closed_short, reserved 0, batch available 2 700 (500 + 2 200).
- `credit limit warns but does not block` — limit 100 000,00 DA → confirm → ValidationError acknowledgeCreditLimit errors.sales.creditLimitExceeded { balance "0", limit "10000000", projected "18000000" }; with `acknowledgeCreditLimit: true` → confirmed.
- `numbers follow the tenant format` — CMD-2026-00001, CMD-2026-00002; policy `VTE-{YYYY}-{###}` → VTE-2026-001 (separate counter key `order`).
- `same request id returns the same order` (2 calls → 1 row).
- `lines editable only in draft` (update after confirm → errors.sales.notDraft); `one line per batch` → errors.sales.duplicateBatch; `growing batch cannot be sold` → errors.sales.batchNotReady.
- `fill from the oldest ready batches` (X ready_in 2026-11-01 800, Y 2026-11-15 1 000 → 1 500 → X 800 + Y 700).
- `reservation ledger matches nursery reserved` — after confirm, manual reserve, cancel and close short sequences, per cell `reserved = Σ sales_reservations.qty`.
- `quote prints only a draft` — `getQuotePrint` on draft ok (total 18 000 000n, tvaRateBp 0); on confirmed → errors.sales.badTransition.
- `viewer reads, stock manager cannot sell` (viewer `listOrders` ok via reports.view.sales; stock_manager `createOrder` → PermissionDeniedError sales.create).
- `tenant B cannot see tenant A orders` → errors.sales.notFound.
Test added to `reads.test.ts`: `quarantine cells show no availability` (Quarantaine on hand 100 → available 0).

Commit `feat(db): customers, sales orders and reservations`.

### Task 3b: DB — deliveries and invoices

**Files:** `packages/db/src/sales/{deliveries,invoices}.ts`, `packages/db/src/sales/{deliveries,invoices}.test.ts`, `packages/db/src/nursery-stock/posting.ts` (`reverseNurseryMovement` refuses groups with `ref_type` in `delivery | sales_return`) + one test in `posting.test.ts`. Does not import T3a files (uses `shared.ts`, domain `consumeOnDispatch`, `getBatchUnitCost` from `../costing/batch-cost.ts`, `nextDocumentNumber`).

```ts
// deliveries.ts
export type DeliveryItemView = { id: string; itemId: string; batchId: string; batchNumber: string; speciesNameAr: string; speciesNameFr: string;
  locationId: string; locationName: string; qty: number; unitPrice: bigint; returnedQty: number; unitCostSnapshot?: bigint | null } // omitted without canViewCosts
export type DeliveryDetail = { id: string; number: string; status: DeliveryStatus; deliveryDate: string; recipient: string | null; vehicle: string | null;
  driver: string | null; notes: string | null; order: { id: string; number: string; status: OrderStatus }; customer: { id: string; name: string };
  items: DeliveryItemView[]; dispatchedAt: Date | null; dispatchedByName: string | null; receivedAt: Date | null; receivedByName: string | null;
  cancelledAt: Date | null; cancelReason: string | null; invoice: { id: string; number: string } | null;
  pickOptions: Array<{ itemId: string; locationId: string; locationName: string; pickable: number }> } // for draft/prepared
export async function createDelivery(db: Db, ctx: TenantContext, input: unknown /* + requestId?: string */): Promise<DeliveryDetail>
export async function updateDelivery(db: Db, ctx: TenantContext, id: string, input: unknown): Promise<DeliveryDetail> // draft | prepared (errors.delivery.notEditable)
export async function prepareDelivery(db: Db, ctx: TenantContext, id: string): Promise<DeliveryDetail>
export async function dispatchDelivery(db: Db, ctx: TenantContext, id: string, input: { dispatchDate?: string }): Promise<DeliveryDetail>
export async function markDelivered(db: Db, ctx: TenantContext, id: string, input: { receivedByName?: string }): Promise<DeliveryDetail>
export async function cancelDelivery(db: Db, ctx: TenantContext, id: string, input: { reason: string }): Promise<DeliveryDetail>
export async function getDelivery(db: Db, ctx: TenantContext, id: string): Promise<DeliveryDetail>
export async function listDeliveries(db: Db, ctx: TenantContext, filter: { status?: DeliveryStatus; orderId?: string; customerId?: string; from?: string; to?: string }):
  Promise<Array<{ id: string; number: string; status: DeliveryStatus; deliveryDate: string; orderNumber: string; customerName: string; qty: number; invoiced: boolean }>>
export async function getDeliveryPrint(db: Db, ctx: TenantContext, id: string): Promise<DeliveryDetail & { tenantName: string; headerText: string }> // no prices, no costs

// invoices.ts
export type InvoiceView = { id: string; number: string; status: "issued" | "cancelled"; state: InvoicePayState; invoiceDate: string; dueDate: string;
  paymentTerms: "cash" | "credit"; subtotal: bigint; tvaRateBp: number; tvaAmount: bigint; stampAmount: bigint; total: bigint; allocated: bigint; open: bigint;
  headerText: string; customer: { id: string; name: string; taxIds: string | null; address: string | null; wilaya: string | null };
  delivery: { id: string; number: string }; orderNumber: string;
  lines: Array<{ batchNumber: string; speciesNameAr: string; speciesNameFr: string; qty: number; unitPrice: bigint; amount: bigint }>; cancelReason: string | null }
export async function issueInvoice(db: Db, ctx: TenantContext, input: { deliveryId: string; invoiceDate?: string; paymentTerms: "cash" | "credit"; dueDate?: string }): Promise<InvoiceView>
export async function cancelInvoice(db: Db, ctx: TenantContext, id: string, input: { reason: string }): Promise<InvoiceView>
export async function getInvoice(db: Db, ctx: TenantContext, id: string): Promise<InvoiceView>
export async function listInvoices(db: Db, ctx: TenantContext, filter: { customerId?: string; state?: InvoicePayState; from?: string; to?: string }): Promise<InvoiceView[]>
export async function getInvoicePrint(db: Db, ctx: TenantContext, id: string): Promise<InvoiceView & { tenantName: string }>
```
Dispatch steps (one transaction): (1) plain select of the delivery → order id; (2) lock `sales_orders`; (3) lock the delivery, status check (`dispatched | delivered` → alreadyDispatched, `cancelled` → badTransition); (4) lock the order's `sales_items` by position; (5) re-run `checkDeliveryRemaining` (other non-cancelled undispatched deliveries in one grouped query); (6) `lockBatchCells` for the items' batches (each `ready`, else errors.sales.batchNotReady); (7) select the items' `sales_reservations` (ordered by item_id, location_id) FOR UPDATE; (8) per item: location not quarantine, `pickable` ≥ qty; (9) `getBatchUnitCost` once per distinct batch (null → errors.delivery.noUnitCost { batch: number }); (10) writes: `sale` movements (one group, idempotency keys), cells on_hand / reserved, reservation rows (update / delete via `consumeOnDispatch`), items dispatched_qty / reserved_qty, delivery_items snapshot, delivery status / dates, order status `deriveOrderStatus`; (11) audit `delivery.dispatch` (items, picks, snapshots). Create/update: lock order → lock delivery (update) → `checkDeliveryRemaining` → items reference checks in batches → number (counter last). Cancel: lock order → lock delivery. Issue invoice: plain select delivery → lock customer → lock delivery (dispatched | delivered) → existing issued invoice check (+ unique violation mapped to errors.payment.invoiceExists) → totals from delivery items × unit prices and policies → insert → number → audit `invoice.issue`. Cancel invoice: lock customer → lock invoice → `loadInvoiceAllocated` = 0 → status cancelled → audit.

Tests `deliveries.test.ts` (scenarioA + `seedConfirmedOrder` 4 000 reserved A 3 000 / B 1 000):
- `partial dispatch freezes 12,82 and keeps the order open` — BL-2026-00001 2 500 @ Planche A, dispatch 2026-12-01 → snapshot 1 282n; Planche A on hand 500 reserved 500, Planche B reserved 1 000; order partially_delivered; item dispatched 2 500, reserved 1 500; one `sale` movement −2 500 `ref_type='delivery'`; dispatched_at/by set.
- `later costs do not change a past snapshot` — `addBatchCost` 2026-12 52 000n → live 1 292n; BL-2026-00002 500 @ A + 1 000 @ B → snapshots 1 292n; BL-1 still 1 282n; order delivered; Planche A 0/0, Planche B 1 200/0.
- `dispatch from an unreserved bed moves the reservation` — 2 000 @ Planche B → B on hand 200 reserved 0, A reserved 2 000, batch available still 1 200.
- `cannot deliver more than the remaining` — draft 3 000 then second delivery 1 500 → errors.delivery.exceedsRemaining remaining 1 000.
- `cannot pick more than the bed holds` — 2 300 @ Planche B → errors.delivery.insufficient available 2 200.
- `other orders' reservations are protected` — second order 1 200 confirmed (B 1 200); first order picks 2 200 @ B → available 1 000 (2 200 − (2 200 − 1 000)).
- `manual order dispatches from free stock` — policy manual, unreserved order 1 000 @ Planche B → ok, reserved unchanged elsewhere.
- `quarantine bed cannot be picked` → errors.delivery.quarantineLocation.
- `dispatch without unit cost refused` — `withoutQualityCheck` batch → errors.delivery.noUnitCost; nothing written.
- `dispatching twice posts once` — second call → errors.delivery.alreadyDispatched; one movement group.
- `dispatch, loss and transfer racing never go negative` (Review Focus 2) — `Promise.allSettled` of dispatch 2 500 @ A, loss 600 @ A, transfer 400 A → B; afterwards every cell 0 ≤ reserved ≤ on_hand and on_hand = Σ movements.
- `cancel only before dispatch` — prepared → cancelled ok (reason); dispatched → errors.delivery.badTransition.
- `dispatch needs delivery.approve` — clerk creates and prepares, dispatch → PermissionDeniedError delivery.approve.
- `cost snapshot hidden without cost permission` — sales role: `unitCostSnapshot` absent; owner: 1 282n.
- `mark delivered keeps the stock` — dispatched → delivered, received_by_name "M. Benali", no movement.
- `numbers follow the delivery format` — BL-2026-00001, BL-2026-00002.
- `same request id returns the same delivery`; `tenant B cannot see tenant A deliveries` → errors.delivery.notFound.
Test added to `posting.test.ts`: `a sale movement cannot be reversed from ready stock` → errors.nurseryStock.notReversible.

Tests `invoices.test.ts` (scenarioA + `seedDispatchedDelivery` BL-1 2 500 @ 4 500n):
- `cash invoice with 1 % stamp` — policy stamp enabled → FAC-2026-00001 subtotal 11 250 000n, tva 0n, stamp 112 500n, total 11 362 500n, due = invoice date.
- `TVA 9 % then stamp` — policy 900 → tva 1 012 500n, stamp 122 625n, total 12 385 125n.
- `credit invoice has no stamp and a due date` — credit, due 2026-12-31 → stamp 0n, total 11 250 000n; due 2026-11-30 → errors.field.range.
- `one invoice per delivery` → errors.payment.invoiceExists; after cancel ("erreur de conditions") a new invoice gets FAC-2026-00002.
- `undispatched delivery cannot be invoiced` → errors.delivery.notDispatched.
- `invoice with payments cannot be cancelled` — `seedPayment` 6 000 000n allocated → errors.payment.invoiceHasPayments; with `reversed: true` → cancel ok.
- `rates and header are snapshots` — header "NIF 000016001234567 — RC 16/00-1234567B", policy changed after issue → invoice keeps both.
- `invoice state is derived` — allocation 6 000 000n → partially_paid, open 5 362 500n.
- `sales issues, accountant cancels` — sales role issues ok; sales cancel → PermissionDeniedError reports.view.finance; accountant cancels.
- `tenant B cannot see tenant A invoices` → errors.payment.invoiceNotFound.

Commit `feat(db): deliveries with dispatch snapshot and invoices`.

### Task 3c: DB — payments, returns, margin

**Files:** `packages/db/src/sales/{payments,returns,margin}.ts`, `packages/db/src/sales/{payments,returns,margin}.test.ts`. Does not import T3a/T3b files.

```ts
// payments.ts
export type PaymentRow = { id: string; customerId: string; customerName: string; payDate: string; amount: bigint; method: (typeof CUSTOMER_PAYMENT_METHODS)[number];
  reference: string | null; note: string | null; reason: string | null; reversesId: string | null; reversedById: string | null;
  allocations: Array<{ invoiceId: string; invoiceNumber: string; amount: bigint }>; unallocated: bigint; createdAt: Date; createdBy: string | null }
export async function recordPayment(db: Db, ctx: TenantContext, input: unknown /* + requestId?: string */): Promise<PaymentRow>
export async function reversePayment(db: Db, ctx: TenantContext, input: { paymentId: string; reason: string; requestId?: string }): Promise<PaymentRow>
export async function listPayments(db: Db, ctx: TenantContext, filter: { customerId?: string; from?: string; to?: string }): Promise<PaymentRow[]>
export async function previewAllocation(db: Db, ctx: TenantContext, input: { customerId: string; amount: string }):
  Promise<{ allocations: Array<{ invoiceId: string; invoiceNumber: string; open: bigint; amount: bigint }>; unallocated: bigint }>

// returns.ts
export type ReturnView = { id: string; delivery: { id: string; number: string }; customer: { id: string; name: string }; returnDate: string; reason: string;
  routing: ReturnRouting; creditAmount: bigint; items: Array<{ id: string; deliveryItemId: string; batchNumber: string; qty: number; locationId: string | null;
  locationName: string | null; unitPrice: bigint; releasedQty: number; unitCostSnapshot?: bigint | null }>; createdAt: Date }
export async function createReturn(db: Db, ctx: TenantContext, input: unknown /* + requestId?: string */): Promise<ReturnView>
export async function releaseReturnItem(db: Db, ctx: TenantContext, input: { returnItemId: string; healthyQty: number; toLocationId: string;
  lossCause?: string; requestId?: string }): Promise<ReturnView>
export async function listReturns(db: Db, ctx: TenantContext, filter: { customerId?: string; pendingRelease?: boolean }): Promise<ReturnView[]>
export async function getReturn(db: Db, ctx: TenantContext, id: string): Promise<ReturnView>

// margin.ts
export async function getOrderMargin(db: Db, ctx: TenantContext, orderId: string): Promise<{ revenue: bigint; costOfSales: bigint; margin: bigint;
  lines: Array<{ batchNumber: string; soldQty: number; revenue: bigint; costOfSales: bigint }> }> // reports.view.finance
export async function computeMargin(tx: Tx, ctx: TenantContext, filter: { orderId?: string; batchId?: string; customerId?: string; from?: string; to?: string }):
  Promise<{ revenue: bigint; costOfSales: bigint; margin: bigint }> // no permission check, for 5c reports
```
Rules: record → `assertCanTakePayments`, normalize, request_id retry, lock customer (exists), lock the customer's `issued` invoices by id FOR UPDATE, open = total − `loadInvoiceAllocated`, allocations given → `checkAllocations` (ids not of this customer → errors.payment.invoiceMismatch, cancelled → errors.payment.invoiceCancelled) else `allocateOldestFirst`, insert payment + allocations, audit `customer_payment.create`. Reverse → plain select payment, lock customer, refuse a reversal (cannotReverseReversal), existing reversal (alreadyReversed + unique violation mapping), insert reversal (no allocations), audit `customer_payment.reverse`. Return → `assertCanDispatch`, normalize, request_id retry, plain select delivery → lock order → lock delivery (dispatched | delivered, else errors.delivery.notDispatched) → lock delivery_items by id → `checkReturnQty` per item → `lockBatchCells` → routing per batch (`returnRouting(policy, status)`) → location checks per routing → insert return + items (unit price and snapshot copied) → `return` movements (qty +n, one group, idempotency key `return:<returnItemId>`), cells on_hand, delivery_items.returned_qty, sales_items.returned_qty → credit → audit `sales_return.create`. Release → `quality.approve`, plain select return item + return (routing quality_review, released 0 else errors.delivery.alreadyReleased) → lock the return item row → `lockBatchCells` (batch `ready`) → quarantine cell available ≥ qty (errors.nurseryStock.insufficient) → `transfer_out/in` healthy, `loss` rest with reason `return:<cause>` → released_qty = qty → audit `sales_return.release`.

Tests `payments.test.ts` (scenarioA + BL-1 + `seedIssuedInvoice` FAC-1 cash 11 362 500n dated 2026-12-01):
- `bank payment partially pays the invoice` — 60 000,00 bank, reference "VIR 4471" → allocation 6 000 000n to FAC-1; invoice partially_paid; customer balance 5 362 500n.
- `payment goes to the oldest unpaid first` — + FAC-2 6 817 500n dated 2026-12-05; payment 150 000,00 → 11 362 500n / 3 637 500n; another 200 000,00 on fresh invoices → unallocated 1 820 000n, balance −1 820 000n.
- `allocation above the open amount refused` → errors.payment.overAllocated max 11 362 500; `allocations above the payment refused` → errors.payment.overAllocated.
- `invoice of another customer refused` → errors.payment.invoiceMismatch; `cancelled invoice cannot receive payment` → errors.payment.invoiceCancelled.
- `reversal frees the invoice` — reverse ("chèque rejeté") → invoice unpaid, balance back to 11 362 500n; second reverse → errors.payment.alreadyReversed; reversing the reversal → errors.payment.cannotReverseReversal.
- `same request id records one payment` (2 calls → 1 payment, 1 allocation).
- `payments need finance permission` — sales role → PermissionDeniedError reports.view.finance; accountant ok.
- `tenant B cannot see tenant A payments` → errors.payment.notFound.

Tests `returns.test.ts` (scenarioA + BL-1 2 500 @ Planche A snapshot 1 282n, FAC-1 11 362 500n, payment 6 000 000n):
- `return to stock credits the customer` — policy stock; 100 → Planche A, credit default → credit 450 000n, Planche A on hand +100, `return` movement +100 `ref_type='sales_return'`, delivery item and sales item returned_qty 100, balance 4 912 500n.
- `return cannot exceed what was dispatched` — then 2 401 → errors.delivery.returnExceeds max 2 400.
- `credit cannot exceed the returned value` — 450 001n → errors.delivery.creditExceeds max 450 000; 0n accepted.
- `quality review return goes to quarantine` — policy quality_review; Planche A → errors.delivery.quarantineRequired; Quarantaine → on hand 100, batch available unchanged.
- `releasing a quarantine return` — agronomist: healthy 80 → Planche A, cause damage → transfer 80, loss 20 reason "return:damage", released 100; again → errors.delivery.alreadyReleased; healthy 101 → errors.field.range; sales role → PermissionDeniedError quality.approve.
- `return on a closed batch is a discard` — batch status closed (asAdmin) → routing discard, no movement, credit 450 000n.
- `undispatched delivery cannot take a return` → errors.delivery.notDispatched.
- `same request id records one return`; `return needs delivery.approve` (clerk → PermissionDeniedError delivery.approve); `tenant B cannot see tenant A returns` → errors.delivery.notFound.

Tests `margin.test.ts`: `AC-11 margin with two snapshots` — BL-1 2 500 @ 1 282n, BL-2 1 500 @ 1 292n (seeded) → revenue 18 000 000n, cost 5 143 000n, margin 12 857 000n; `returns lower revenue and cost` — + return 100 from BL-1 → 17 550 000n / 5 014 800n / 12 535 200n; `margin needs finance permission` (sales → PermissionDeniedError reports.view.finance; accountant ok).

Commit `feat(db): customer payments, returns and sales margin`.

### Task 3d: DB — exports and AC-10/AC-11 integration

**Files:** `packages/db/src/index.ts` (export `./sales/shared.ts`, `./sales/customers.ts`, `./sales/orders.ts`, `./sales/deliveries.ts`, `./sales/invoices.ts`, `./sales/payments.ts`, `./sales/returns.ts`, `./sales/margin.ts`; `reservations.ts` stays internal), `packages/db/src/sales/ac10-11.test.ts`.
Fixture: 5a `seedBatchA` (from `costing/test-fixtures.ts`, unit cost 1 282n, 5 200 healthy on one bed) + real allocation, the bed renamed "Planche A" via asAdmin if needed, `postNurseryStock` transfer 2 200 to new bed "Planche B"; customer and price row created with the real repositories.
Tests (real repositories only, no T2 seed of orders/deliveries):
- `AC-10 order, reservation and partial deliveries reconcile` — §5.4 steps 1–4: CMD-2026-00001 4 000 @ 45,00 confirmed → reserved 3 000 + 1 000; second order 1 500 refused (available 1 200); BL-2026-00001 2 500 @ A dispatched 2026-12-01 → snapshot 1 282n, order partially_delivered; care record on A alone worth 520,00 DA → `getBatchUnitCost` 1 292n; BL-2026-00002 500 @ A + 1 000 @ B → 1 292n; order delivered; batch A on hand 1 200, reserved 0; BL-1 still 1 282n.
- `AC-11 invoice, payment and return reconcile the customer balance and margin` — §5.4 steps 5–7: margin 12 857 000n; FAC-2026-00001 cash, stamp 1 % → 11 362 500n; payment 60 000,00 bank → balance 5 362 500n; return 100 to Planche A credit 4 500,00 → Planche A on hand 100, balance 4 912 500n, revenue 17 550 000n, cost 5 014 800n, margin 12 535 200n.
Commit `feat(db): export commerce repositories, AC-10 and AC-11 tests`.

### Task 4a: i18n — commerce messages

**Files:** `packages/i18n/src/messages/{fr,ar,types}.ts`, `packages/i18n/src/commerce-labels.test.ts`.
Keys: `nav.groups.commerce` ("Commerce" / "التجارة"), `nav.{customers,salesOrders,deliveries,invoices,customerPayments,salesReturns}` (fr: Clients, Commandes, Livraisons, Factures, Encaissements, Retours); `sales.customers.{title,add,edit,name,segment,phone,address,wilaya,taxIds,creditLimit,active,inactive,notes,balance,invoiced,paid,credits,empty,detail}`; `sales.segments.{individual,contractor,administration,reforestation_company,other}` (reuse the price list labels' wording); `sales.orders.{title,new,number,customer,orderDate,status,lines,batch,species,qty,listPrice,unitPrice,priceNote,amount,total,reserved,dispatched,returned,remaining,available,confirm,reserve,cancel,closeShort,closeReason,cancelReason,fillFromOldest,shortfall,printQuote,quote,creditWarning,acknowledge,newDelivery,empty}`; `sales.orderStatuses.{draft,confirmed,partially_delivered,delivered,cancelled}` (fr: Brouillon (devis), Confirmée, Partiellement livrée, Livrée, Annulée); `sales.deliveries.{title,number,deliveryDate,recipient,vehicle,driver,location,pickable,prepare,dispatch,dispatchDate,markDelivered,receivedBy,cancel,unitCost,printNote,deliveryNote,empty}`; `sales.deliveryStatuses.{draft,prepared,dispatched,delivered,cancelled}`; `sales.invoices.{title,issue,number,invoiceDate,dueDate,paymentTerms,subtotal,tva,tvaExempt,stamp,total,allocated,open,cancel,print,invoice,header,amountDue,empty}`; `sales.paymentTerms.{cash,credit}`; `sales.invoiceStates.{unpaid,partially_paid,paid,overdue,cancelled}`; `sales.payments.{title,add,payDate,amount,method,reference,note,allocations,auto,unallocated,reverse,reason,reversed,empty}`; `sales.paymentMethods.{cash,bank,cheque,other}` (fr: Espèces, Virement, Chèque, Autre); `sales.returns.{title,add,returnDate,reason,routing,credit,location,release,healthy,loss,lossCause,pendingRelease,empty}`; `sales.routings.{stock,quality_review,discard}`; `sales.margin.{revenue,costOfSales,margin}`; `sales.print.{quoteTitle,deliveryTitle,invoiceTitle,customer,signatureCustomer,signatureNursery,page,validity}` (fr "Devis", "Bon de livraison", "Facture"; ar "عرض سعر", "وصل تسليم", "فاتورة"); `nurseryStock.types.{sale,return}` (Vente / Retour client); `settings.policies.numbering.{order_format,delivery_format,invoice_format}` and `settings.policies.sales.{tva_rate_bp,stamp_duty,invoice_header}` (label + help, stamp fields enabled / rate / min / max); all error keys of Global Constraints (`creditLimitExceeded`, `insufficient`, `exceedsRemaining`, `overAllocated`, `returnExceeds`, `creditExceeds` with their params).
Test `commerce-labels.test.ts`: `every commerce key exists in fr and ar` (statuses, segments, methods, routings, states, errors.customers/sales/delivery/payment non-empty and different between ar and fr; parametrized messages keep `{available}`, `{remaining}`, `{max}` in both languages).
Commit `feat(i18n): commerce messages`.

### Task 4b: Web — customers, orders, reservations, settings, navigation

**Files:** `apps/web/src/server/sales.ts`, `apps/web/src/components/sales/{customers-page,customer-dialog,customer-detail,orders-page,order-editor,order-lines-table,confirm-order-dialog,cancel-order-dialog,close-short-dialog,fill-from-oldest-dialog,order-status-badge}.tsx`, `apps/web/src/routes/{_admin.sales.customers.index,_admin.sales.customers.$id,_admin.sales.orders.index,_admin.sales.orders.$id}.tsx`, `apps/web/src/config/navigation.ts` (group "Commerce" incl. T4c URLs), `apps/web/src/components/settings/policies-settings.tsx` (new policy controls). `routeTree.gen.ts` is regenerated by the orchestrator.

- Server functions (pattern of `server/quality.ts`, bigint as strings): `listCustomersFn`, `getCustomerFn({ id })`, `createCustomerFn`, `updateCustomerFn`, `setCustomerActiveFn`, `listOrdersFn`, `getOrderFn({ id })`, `createOrderFn`, `updateOrderFn`, `confirmOrderFn({ id, acknowledgeCreditLimit })`, `reserveOrderFn`, `cancelOrderFn({ id, reason })`, `closeOrderShortFn({ id, reason })`, `suggestLinesFn({ speciesId, qty })`, `batchAvailabilityFn({ speciesId })`; create writes pass a client `requestId` (uuid per dialog open).
- Customers `/sales/customers`: table (name, segment, wilaya, phone, balance, active), search + segment filter, add/edit dialog (segment select starting empty, credit limit with `parseDZD`). Detail `/sales/customers/$id`: card (contact, NIF/RC text, credit limit, balance with invoiced / paid / credits), tabs orders, invoices (state badge), payments (reversed struck through), returns; links to `/sales/invoices?customerId=` and `/sales/payments?customerId=&new=1`.
- Orders `/sales/orders`: list with status filter. Editor `/sales/orders/$id` (`new` creates): customer select, order date, lines table (batch select of ready batches with available, qty, list price, unit price editable only with `pricing.manage` and price note field when different, amount), total, "Remplir depuis les lots les plus anciens" dialog (species + qty → proposed lines, shortfall notice), actions per status: confirm (credit warning dialog on `errors.sales.creditLimitExceeded` → acknowledge and retry), reserve (manual policy or shortfall), cancel (reason), close short (reason), "Imprimer le devis" (draft → opens `/print/quote/$id` in a new tab), "Nouvelle livraison" (→ `/sales/deliveries?orderId=$id&new=1`); per line ordered / reserved (by location) / dispatched / returned / remaining; deliveries list.
- Settings policies: numbering formats (text), TVA rate shown as % (stored bp), stamp duty (switch + rate % + min / max with `parseDZD`), invoice header (textarea ≤ 500).
- Nav: group `nav.groups.commerce` after production/care with Ready stock (existing `/nursery-stock` entry stays where it is), `nav.customers` `/sales/customers`, `nav.salesOrders` `/sales/orders` (`anyPermission: ["sales.create","delivery.approve","reports.view.sales","reports.view.finance"]`), `nav.deliveries` `/sales/deliveries` (same), `nav.invoices` `/sales/invoices` and `nav.customerPayments` `/sales/payments` (`["sales.create","reports.view.finance"]`), `nav.salesReturns` `/sales/returns` (`["delivery.approve","quality.approve","reports.view.sales"]`).
- Browser check (fr + ar, desktop + 390 px): create "Conservation des forêts de Blida", order 4 000 batch A at 45,00 DA (total 180 000,00 DA), confirm → reserved 3 000 Planche A + 1 000 Planche B, Ready stock page shows available 1 200; second order 1 500 → error "disponible 1 200"; sales role cannot edit the price; quote print link opens.

Commit `feat(web): customers and sales orders`.

### Task 4c: Web — deliveries, invoices, payments, returns, print documents

**Files:** `apps/web/src/server/commerce.ts`, `apps/web/src/components/commerce/{deliveries-page,delivery-editor,dispatch-dialog,cancel-delivery-dialog,invoices-page,issue-invoice-dialog,cancel-invoice-dialog,payments-page,payment-dialog,reverse-payment-dialog,returns-page,return-dialog,release-return-dialog,invoice-state-badge}.tsx`, `apps/web/src/components/print/{print-layout,quote-document,delivery-note,invoice-document}.tsx`, `apps/web/src/routes/{_admin.sales.deliveries.index,_admin.sales.deliveries.$id,_admin.sales.invoices.index,_admin.sales.invoices.$id,_admin.sales.payments,_admin.sales.returns,print.quote.$id,print.delivery.$id,print.invoice.$id}.tsx`. Does not edit T4b files (links only).

- Server functions: `listDeliveriesFn`, `getDeliveryFn`, `createDeliveryFn`, `updateDeliveryFn`, `prepareDeliveryFn`, `dispatchDeliveryFn({ id, dispatchDate })`, `markDeliveredFn`, `cancelDeliveryFn`, `listInvoicesFn`, `getInvoiceFn`, `issueInvoiceFn`, `cancelInvoiceFn`, `listPaymentsFn`, `previewAllocationFn`, `recordPaymentFn`, `reversePaymentFn`, `listReturnsFn`, `createReturnFn`, `releaseReturnItemFn`, `getOrderMarginFn`, `getQuotePrintFn`, `getDeliveryPrintFn`, `getInvoicePrintFn`; create writes pass `requestId`.
- Deliveries `/sales/deliveries` (opens the create dialog when `new=1&orderId=`): list (number, date, order, customer, qty, status, invoiced); editor `/sales/deliveries/$id`: per order line remaining and pick rows (location select with pickable, qty), recipient / vehicle / driver, actions prepare, dispatch (dialog with date, warning that stock leaves now; only with `delivery.approve`), mark delivered, cancel (reason), "Facturer" (issue dialog: cash/credit, due date), "Imprimer le BL", unit cost column only when the server sent it, margin card with `reports.view.finance`.
- Invoices `/sales/invoices`: filters customer / state, list (number, date, customer, total, open, state badge), detail `/sales/invoices/$id` (totals: subtotal, "TVA 0 % — exonéré" or rate, stamp, total, allocated, open; cancel with reason; print).
- Payments `/sales/payments` (opens the dialog when `new=1&customerId=`): list, add dialog (customer, date, amount, method, reference, automatic allocation preview editable per invoice, unallocated shown as customer credit), reverse dialog (reason). Write buttons only with `reports.view.finance`.
- Returns `/sales/returns`: list with "pending release" filter; add dialog from a delivery (items with max returnable, location select filtered by routing, credit defaulting to the selling value); release dialog (healthy qty, target bed, loss cause) with `quality.approve`.
- Print (`print.*.$id.tsx`, same auth guard as `_admin.tsx` `beforeLoad`, no sidebar): `PrintLayout({ title, number, date, locale, children })` sets `dir="rtl"` and `lang` from the viewer locale, A4 `@page { size: A4; margin: 15mm }`, `@media print` hides the toolbar ("Imprimer" button calls `window.print()`), tenant name + `header_text` block, customer block (name, address, wilaya, NIF/RC text), lines table, totals, signatures. Quote "Devis" (draft order: lines, total, TVA rate note, validity text), delivery note "Bon de livraison" (lines without prices, recipient, vehicle, driver, signatures), invoice "Facture" (lines with prices, subtotal, TVA, stamp, total, payment terms, due date). Amounts with `formatDZD` in the document locale.
- Browser check (fr + ar, desktop + 390 px, print preview in both): BL-2026-00001 2 500 @ Planche A → snapshot 12,82 DA visible to owner only; invoice FAC-2026-00001 113 625,00 DA (stamp 1 125,00 DA); payment 60 000,00 by bank → open 53 625,00 DA; return 100 credit 4 500,00 DA → customer balance 49 125,00 DA; Arabic print is right-to-left with `د.ج`; clerk sees no dispatch button.

Commit `feat(web): deliveries, invoices, payments, returns and print documents`.

### Task 5: Docs

**Files:** `docs/{fr,ar}/04-data-model.md` (11 commerce tables, new nursery movement types, snapshot on `delivery_items`, frozen triggers), `docs/{fr,ar}/05-states-transitions.md` (order with close short, delivery, invoice issued → cancelled and derived pay states, customer payment active → reversed, return routing and release; transition table rows with permissions), `docs/{fr,ar}/06-screens.md` (Commerce menu screens, print documents), `docs/{fr,ar}/07-validation-rules.md` (VR-SAL-01..06 made precise + new VR-SAL-07..14: price note and pricing.manage, quarantine excluded, reservation spread and invariants, dispatch pickable and snapshot, invoice TVA/stamp formula, payment allocation and reversal, return limits and routing, credit limit warning), `docs/{fr,ar}/08-costing-wages.md` (margin with snapshots and returns, §5.4 example), `docs/{fr,ar}/09-permissions.md` (commerce actions table incl. the payments ruling), `docs/{fr,ar}/10-saas-settings.md` (new policies: 3 numbering formats, `sales.tva_rate_bp`, `sales.stamp_duty`, `sales.invoice_header`), `docs/{fr,ar}/12-acceptance-criteria.md` (AC-10 / AC-11 worked numbers), `docs/{fr,ar}/13-roadmap.md` (5b done when merged). ar and fr mirror each other (`npm run docs:check`).
Commit `docs: phase 5b commerce`.
