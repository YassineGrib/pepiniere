# Phase 2b — Purchasing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. **Execution:** every task is delegated to Antigravity via `.claude/skills/agy-delegate` (model `gemini-3.8-flash-high`, `--dangerously-skip-permissions`) in **write-only mode**: agy writes files, the orchestrator generates migrations, runs every gate uncached, verifies in the browser, commits and pushes `phase-2`. Each brief appends `.superpowers/briefs/LESSONS.txt`.

**Goal:** The stock manager records suppliers and purchases — ordered first or bought and received on the spot — receives them fully or in several deliveries into lots and locations through the 2a posting engine (with the transport cost folded into unit cost when the policy says so), can reverse a receipt while the stock is still there, and sees low-stock and expiring-soon alerts on the dashboard.

**Architecture:** Suppliers are a generic catalog (reuses the phase-1 catalog engine, new optional `writePermission`). Purchases: pure rules in `packages/domain/src/purchasing/` (normalisation, transport allocation, numbering, status machine); DB tables + repository `packages/db/src/purchasing/` that receives through `postStock(kind "receipt", outer tx)`; numbering through a locked `tenant_counters` row. Web: Stock → Purchases (list, editor, receive dialog) and Stock → Suppliers; two dashboard cards.

**Tech Stack:** unchanged.

**Spec:** `docs/superpowers/specs/2026-10-13-phase-2-stock-purchasing-design.md` (§3 2b tables, §4 Purchases + Alerts, §6 permissions, §7 screens).

## Global Constraints

- Same scaled-integer rules as 2a (qty milli-base `bigint`, cost micro-centimes `bigint`, values centimes `bigint`; no floats). Entry: qty + entry unit (g/kg/t, ml/l, unit) converted with `entryQtyToMilli`; unit price = DZD per entry unit (`parseDZD`), stored as typed (`unit_price` centimes per entry unit + `entry_unit`) and derived `unit_cost` micro per base unit via `entryPriceToCostMicro`.
- Line value = `movementValue(qtyMilli, unitCostMicro)`; purchase total = Σ line values + transport.
- **Transport allocation** (`costing.include_transport_in_material = true`): transport centimes split over items in proportion to line value (largest-remainder so the parts sum exactly to the transport), each item's extra cost per base unit = `roundHalfAwayFromZero(part × 10^9 / qtyMilli)` micro-centimes (note qtyMilli scale) added to its unit cost at receipt. Policy false → transport is recorded on the purchase only. Allocation is computed on the ORDERED quantities and frozen per item at order time (`transport_cost_micro` on the item) so partial receipts get the same unit cost.
- **Statuses:** `draft → ordered → partially_received → received`; `draft|ordered → cancelled` only while nothing received; `partially_received → received` via close-short (`closed_short = true`). Draft is the only editable state. "Receive now" on a draft = order + full receipt in one transaction.
- **Numbering:** policy `numbering.purchase_format` default `ACH-{YYYY}-{#####}` (same validator as batch format); `tenant_counters (tenant_id, key, year)` row locked FOR UPDATE; number assigned when the purchase is created (drafts get numbers too — gaps are allowed when a draft is cancelled).
- **Permissions:** suppliers write + all purchase writes `stock.receive`; reads: any `stock.*` or `reports.view.stock`; prices/costs/values (unit price, totals, transport) only with `stock.receive` or `reports.view.finance` (server strips them).
- **Error keys (ar+fr):** `errors.purchase.notFound`, `errors.purchase.notDraft`, `errors.purchase.invalidStatus`, `errors.purchase.overReceipt` (params `remaining`), `errors.purchase.noItems`, `errors.purchase.alreadyReceived` (cancel after a receipt), `errors.purchase.receiptConsumed` (reverse refused), `errors.purchase.receiptNotFound`; reuse `errors.field.*`, `errors.stock.*`.
- **Audit:** `purchase.create|update|order|cancel|close_short|receive|reverse_receipt`, `supplier.*` via the catalog engine.
- Gates (uncached): `npm test -- --force`, `npm run typecheck -- --force`, `npm run build`, `npm run test:scripts`, `npm run docs:check`. Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Partial receipts at a frozen unit cost** — order 2 t at 5 000 DZD/t with 1 000 DZD transport (policy true), receive 1,2 t then 0,8 t: both receipts have the same unit cost (0,55 centime/g incl. transport) and the two receipt values (6 600 + 4 400 DZD) sum to exactly 11 000 DZD. Test `partial receipts share the frozen unit cost`.
2. **Over-receipt** — receiving more than ordered − received is refused per line with `remaining`. Test `over-receipt is refused with the remaining quantity`.
3. **Reverse a receipt after part of it was issued** — refused (stock policy false) with `errors.stock.insufficient`; received_qty and status unchanged. Test `receipt reversal refused when consumed`.
4. **Two receipts at once / double click** — the receipt carries an idempotency key; the same key twice posts once and received_qty moves once. Test `receipt idempotency`.
5. **Cancel after a receipt** — refused (`errors.purchase.alreadyReceived`); close-short instead. Test `cancel refused after receipt`.

---

### Task 1: Domain — suppliers catalog + purchasing rules

**Files:** `packages/domain/src/catalogs/{suppliers.ts,fields.ts,registry.ts}` (new catalog `suppliers`: name text req ≤120 unique, phone text ≤40, address text ≤200, notes text ≤500; `writePermission: "stock.receive"`; `CatalogSpec.writePermission?: Permission` default `settings.manage`); `packages/domain/src/policies.ts` (`numbering.purchase_format`); `packages/domain/src/purchasing/{purchase,transport,numbering,status,index}.ts` + tests; export.
**Produces:** `normalizePurchase(input: unknown, materials: Map<string, { baseUnit }>): PurchaseValues` with `PurchaseValues = { supplierId: string; orderedAt: string (YYYY-MM-DD); supplierInvoiceRef: string|null; transportCost: bigint; notes: string|null; items: { materialId; qtyMilli: bigint; entryUnit: Unit; unitPrice: bigint /*centimes per entry unit*/; unitCostMicro: bigint }[] }` (1..100 items, qty > 0, price ≥ 0, field keys `items.<i>.<field>`, `errors.purchase.noItems`); `allocateTransport(items: { qtyMilli: bigint; valueCentimes: bigint }[], transport: bigint): bigint[] /* extra costMicro per base unit */`; `formatDocumentNumber(pattern: string, year: number, n: number): string`; `canTransition(from: PurchaseStatus, action: "order"|"receive"|"cancel"|"close_short"|"edit", receivedAny: boolean): boolean`; `PURCHASE_STATUSES`.
- [ ] Tests first: worked numbers — 2 t @ 5 000 DZD/t + 0,5 t @ 8 000 DZD/t with 1 000 DZD transport → parts 714,29 / 285,71 DZD (largest remainder, sum exactly 100 000 centimes), unit costs 0,857143… → assert micro values; transport with zero-value lines (all prices 0) → split by quantity instead; number `ACH-{YYYY}-{#####}` (2026, 7) → `ACH-2026-00007`; transition table; policy default; suppliers spec writePermission. Commit `feat(domain): suppliers catalog and purchasing rules`.

### Task 2: DB — tables, catalog write permission, numbering

**Files:** `schema.ts` (`suppliers` via catalogBase; `tenant_counters`; `purchases`, `purchase_items` (+ `transport_cost_micro numeric(18,6)` frozen extra), `purchase_receipts` (+ idempotency_key unique per tenant, reversed_at, reversal_group_id), `purchase_receipt_lines` (+ movement_id → stock_movements); FK `material_lots.supplier_id → suppliers`); migrations `0021_purchasing.sql` (generated) + `0022_purchasing_rls.sql` (custom; RLS + grants; purchase_receipts/lines INSERT+SELECT+UPDATE(reversed_at, reversal_group_id) only); `packages/db/src/catalogs/repository.ts` uses `spec.writePermission ?? "settings.manage"`; `packages/db/src/purchasing/numbering.ts` `nextDocumentNumber(tx, ctx, key: "purchase", pattern, date): Promise<string>`; tests.
- [ ] Tests: RLS isolation on the new tables; `stock_manager can create suppliers, viewer cannot`; `counter increments per tenant and year` (two tenants, year rollover); `supplier name unique case-insensitively`. Commit `feat(db): purchasing tables, supplier catalog and document numbering`.

### Task 3: DB — purchase repository and receiving

**Files:** `packages/db/src/purchasing/{repository,receiving}.ts` + tests; export.
**Produces:** `createPurchase(db, ctx, input)` (draft, number assigned), `updatePurchase(db, ctx, id, input)` (draft only, items replaced), `orderPurchase(db, ctx, id)` (freezes transport allocation per item when policy true), `cancelPurchase`, `closeShort`, `receivePurchase(db, ctx, id, { idempotencyKey, receivedAt, lines: { purchaseItemId; qty; unit; locationId; lotCode?; expiryDate?; germinationPct? }[], notes? })` (draft → order first in the same tx when `receiveNow`; locks purchase row then items FOR UPDATE; qty ≤ remaining; builds `postStock` kind `receipt` lines with `costMicro` = item unit cost + frozen transport, new lot with supplier_id; records receipt + lines with movement ids; updates received_qty and status; idempotency via the receipt key → replay returns the first receipt), `reverseReceipt(db, ctx, receiptId, reason)` (reverseStock on its group in the same tx — add an optional outer `tx` param to `reverseStock`; lowers received_qty; status recomputed: 0 received → ordered); `listPurchases(db, ctx, { status?, supplierId? })`, `getPurchase(db, ctx, id)` (items with ordered/received/remaining, receipts with lines); money fields null without finance visibility.
- [ ] Tests: the 5 Review Focus tests by name + `receive now on a draft orders and receives in one go`, `edit only while draft`, `tracked material needs lot code and expiry at receipt`, `lots carry the supplier`, `reverse the only receipt returns to ordered`, `prices hidden without finance permission`. Commit `feat(db): purchases with partial receiving and receipt reversal`.

### Task 4: Web — suppliers and purchases screens

**Files:** `apps/web/src/server/purchasing.ts`; routes `_admin.stock.purchases.index.tsx`, `_admin.stock.purchases.$id.tsx`, `_admin.stock.suppliers.tsx` (reuses the catalog settings component for `suppliers`); components `apps/web/src/components/purchasing/{purchases-table,purchase-editor,receive-dialog}.tsx`; nav items Purchases (`ShoppingCart`) and Suppliers (`Truck`) in the stock group (shown with `stock.receive` or read permission); policies settings: `numbering.purchase_format` editable next to the batch format; i18n + `purchasing-labels.test.ts`.
- List: number, supplier, date, status badge, total (if visible), received %, filters status/supplier; "New purchase".
- Editor (draft editable, else read-only): supplier (placeholder), date, invoice ref, transport, notes, item rows (material, qty + entry unit limited to the dimension, unit price "DA/{unit}", line total), totals; actions by status: Save draft, Order, Receive now (draft), Receive (ordered/partial), Close short, Cancel; receipts history with Reverse (reason, lists the receipt lines).
- Receive dialog: per remaining item: qty (default = remaining, in the item's entry unit), location (placeholder), lot code (tracked only) + expiry (tracksExpiry) + germination %; fresh idempotency key per dialog; errors per line with `remaining` interpolated.
- [ ] Implement; gates; browser (fr + ar): supplier, purchase with 2 items + transport, order, partial receipt, second receipt, balances/lots show supplier lots at transport-inclusive cost, over-receipt refused, reverse a receipt, cash purchase via Receive now. Commit `feat(web): suppliers and purchases`.

### Task 5: Web — dashboard stock alerts

**Files:** `apps/web/src/components/dashboard/{low-stock-card,expiring-lots-card}.tsx`, dashboard route/page, server fn using `listBalances({ lowOnly: true })` and `listBalances({ expiringWithinDays: 30 })`; i18n.
- Low stock: material, total on hand vs min stock, link to /stock?material=…; Expiring: lot, material, expiry, days left, expired in red; both hidden without a stock read permission; empty states.
- [ ] Implement; gates; browser check. Commit `feat(web): dashboard stock alerts`.

### Task 6: Docs

**Files:** `docs/{fr,ar}/04-data-model.md`, `06-screens.md`, `07-validation-rules.md`, `09-permissions.md`, `10-saas-settings.md` (`numbering.purchase_format`). Parity kept.
- [ ] Update; gates; commit `docs: phase 2b purchasing`.
