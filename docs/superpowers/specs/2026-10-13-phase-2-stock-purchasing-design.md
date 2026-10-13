# Phase 2 — Stock & purchasing — design

Status: approved in conversation 2026-10-13 (written spec pending review).
Parent spec: `2026-10-12-pepiniere-erp-design.md` (§5 settings, §7 data model, §8 domain rules, §13 phase 2).

## 1. Intent

The nursery must know at any moment how much of each raw material (soil, sand, fertilizer, seeds, bags, chemicals…) it holds, where, in which lot, until when it is usable, and at what cost — and how it got there (supplier, purchase, receipt, count). Phase 3 (production) consumes this stock through the same engine, so every movement carries a frozen unit cost.

Source requirements (client notes, module 1 "المخزون والمشتريات"): suppliers, purchases, receiving, issues, stock counts, minimum stock and re-order alerts, lot and expiry tracking for seeds/fertilizers, recording damaged or expired stock, blocking negative stock except with an exceptional permission.

Success: a stock manager can load opening stock, buy (with or without a prior order), receive partially, issue, transfer, scrap, count, and the balances and values always equal the sum of posted movements, under both valuation policies, with concurrent users.

Out of scope: supplier payments/debts, production consumption (phase 3 calls the engine), Excel/PDF exports (phase 5).

## 2. Delivery split

- **2a — stock engine:** lots, movements, balances, valuation, issue/transfer/adjustment/scrap/opening stock/reversal, stock counts, screens Balances · Lots · Movements · Counts, permission `stock.negative`.
- **2b — purchasing:** suppliers, purchases, receipts, numbering (`tenant_counters`, policy `numbering.purchase_format`), transport allocation, dashboard cards (low stock, expiring soon).

Each part has its own plan, final review and push.

## 3. Data model (all tables: `tenant_id`, forced RLS `tenant_isolation`, `created_at`, `created_by`)

Quantities `numeric(14,3)` in base units (g, ml, unit). Unit costs `numeric(18,6)` centimes per base unit (5 000 DZD/t = 0,5 centime/g). Values `bigint` centimes, `round(qty × unit_cost)` half-up.

### 2a
| Table | Columns / rules |
|---|---|
| `material_lots` | material_id, lot_code (unique per tenant+material, case-insensitive), is_auto (hidden in UI), supplier_id (nullable, FK added in 2b), expiry_date (nullable; required when material.tracks_expiry), germination_pct (nullable, 0–100), unit_cost (receipt cost), received_at |
| `stock_movements` | group_id (uuid; transfer out/in and multi-line postings share it), type (`opening`, `receipt`, `issue`, `transfer_out`, `transfer_in`, `adjustment`, `scrap`, `reversal`), material_id, lot_id, location_id, qty (signed, ≠ 0), unit_cost, value (signed centimes), reason (scrap: `damaged`/`expired`/`other`; adjustment/reversal: free text required), ref_type/ref_id (`count`, `purchase_receipt`, later `operation`), reverses_id (unique — a movement is reversed at most once), idempotency_key (unique per tenant), posted_at |
| `stock_balances` | (material_id, lot_id, location_id) unique; on_hand numeric(14,3). Updated only inside the posting transaction. |
| `material_valuation` | material_id unique; total_qty, avg_unit_cost (weighted-average state across all locations) |
| `stock_counts` | label (optional free text), location_id (nullable = all), status `draft → posted` / `cancelled`, started_at, posted_at |
| `stock_count_lines` | count_id, material_id, lot_id, location_id, system_qty (snapshot at start), counted_qty (nullable until entered) |

Append-only: `app_user` gets INSERT/SELECT only on `stock_movements`; a trigger also rejects UPDATE/DELETE for every role except table owner migrations.

### 2b
| Table | Columns / rules |
|---|---|
| `suppliers` | name (unique ci), phone, address, notes, active |
| `tenant_counters` | (tenant_id, key, year) unique, next_value; incremented with row lock |
| `purchases` | number (from `numbering.purchase_format`, default `ACH-{YYYY}-{#####}`), supplier_id, ordered_at, supplier_invoice_ref, transport_cost (centimes), status `draft → ordered → partially_received → received` / `cancelled`, closed_short (bool), notes |
| `purchase_items` | purchase_id, material_id, qty (base units), entry_unit (g/kg/t, ml/l, unit), unit_price (centimes per entry unit, as typed), unit_cost (per base unit, derived), received_qty |
| `purchase_receipts` | purchase_id, received_at, notes; lines `purchase_receipt_lines` (purchase_item_id, qty, location_id, lot_code, expiry_date, germination_pct, movement_id) |

## 4. Domain rules (`packages/domain/src/stock/*`, pure, unit-tested)

- **Units:** entry in kg/t (mass), l (volume) or unit; converted to base with `units.ts`; cross-dimension refused. Display uses `display.weight_unit`.
- **Lots:** every receipt/opening/positive adjustment lands in a lot. Materials without `tracks_lots` get an auto lot per receipt (`AUTO-<yyyymmdd>-<n>`), never shown. `tracks_expiry` requires expiry_date.
- **Lot choice on issue:** tracked materials — user picks; suggestion = earliest expiry, then oldest. Untracked — FIFO automatic (oldest received_at first, may split across lots into several movements of one group).
- **Valuation (`costing.valuation`):**
  - `weighted_average`: incoming qty q at cost c → avg = (Q·A + q·c)/(Q + q). Outgoing movements use A (unchanged). Reversal of an incoming movement removes q at its own snapshot cost; if Q − q ≤ 0 avg keeps its last value.
  - `fifo`: outgoing movements use the cost of the lot(s) consumed.
  - Changing the policy affects future movements only; `material_valuation` keeps being maintained under both policies.
- **Transfers:** pair `transfer_out`/`transfer_in`, same lot, same unit cost, same group; same location refused.
- **Negative stock (`stock.allow_negative`):** `false` → any posting that leaves a balance < 0 is refused (`errors.stock.insufficient` with available qty). `with_permission` → allowed only if the user has `stock.negative`; cost = current avg (WA) or the chosen/last lot cost (FIFO).
- **Positive adjustment cost:** current avg (WA) or the target lot's cost (FIFO); a lot is required.
- **Scrap:** outgoing, reason required (damaged/expired/other); expired lots are suggested.
- **Reversal:** posts the exact opposite of a movement (whole group for transfers and multi-lot issues) at the original cost; refused if it would make a balance negative (same policy as above) or if already reversed.
- **Counts:** start = snapshot every balance row in scope (including zero rows on demand when the user adds a material/lot). Post = for each line with counted_qty ≠ system_qty, one `adjustment` of (counted − system) with ref `count`. Movements posted between start and post are kept (the count is treated as taken at start). Posting needs `stock.adjust`.
- **Purchases (2b):** draft editable; `ordered` locks items (cancel allowed only while nothing received); "receive now" from draft = order + full receipt in one transaction. Receipt line qty ≤ remaining (ordered − received); status becomes `partially_received` or `received`; "close short" sets `received` + closed_short. Transport: when `costing.include_transport_in_material` is true, transport_cost is spread over items in proportion to line value and added to their per-unit cost at receipt. Reversing a receipt reverses its movements (refused if stock was consumed below zero) and lowers received_qty.
- **Alerts:** low stock = Σ on_hand of a material across locations < min_stock. Expiring soon = lot with on_hand > 0 and expiry within 30 days (expired lots flagged separately).

## 5. Posting service (`packages/db/src/stock/posting.ts`)

One entry point `postMovements(tx, ctx, request)` used by every screen and later by production:
1. Idempotency: if idempotency_key exists → return the existing group.
2. Lock in a fixed order (material_valuation by material_id, then stock_balances by material, lot, location) with `FOR UPDATE`, creating missing rows first (`insert … on conflict do nothing`).
3. Compute costs and check negative rule from locked rows (domain functions).
4. Insert movements, update balances and valuation, write audit log.

Invariant tested: for every (material, lot, location), on_hand = Σ movements.qty; material_valuation.total_qty = Σ on_hand.

## 6. Permissions

| Action | Permission |
|---|---|
| View stock pages | any `stock.*` or `reports.view.stock` |
| Opening stock, adjustments, scrap, reversals, counts | `stock.adjust` |
| Issue, transfer | `stock.issue` |
| Suppliers, purchases, receipts | `stock.receive` |
| Go below zero (when policy = with_permission) | new `stock.negative` (default: owner only) |
| See costs, values, prices | `stock.receive` or `reports.view.finance` (otherwise columns hidden and server returns no cost fields) |

## 7. Screens (Stock menu, ar/fr, decimal comma, RTL)

Balances (material × location, lot drill-down, low-stock and expiry badges) · Lots · Movements (journal with filters; actions: opening stock, issue, transfer, adjust, scrap, reverse) · Counts (start, enter, post) · Purchases (list, editor, receive dialog) · Suppliers. Dashboard: low-stock and expiring-soon cards (2b).

## 8. Errors & concurrency

Domain errors are i18n keys (`errors.stock.*`, `errors.purchase.*`). All writes use row locks; concurrent issues on the same balance serialise; the second sees the reduced balance. Unique idempotency key makes double submit harmless.

## 9. Testing

- Domain: worked numeric examples for WA and FIFO (receipts at different costs, issue across lots, reversal), negative rules, transport allocation, count differences, unit conversion.
- DB (PGlite): append-only enforcement, RLS isolation, idempotency, concurrent issues cannot both pass, balance invariant after a random sequence, purchase status transitions.
- Browser (Edge, Arabic): opening stock → purchase → partial receipt → issue → transfer → count → post; check balances, lots and values.

## 10. Docs

Update `docs/{fr,ar}/04-data-model.md`, `06-screens.md`, `07-validation-rules.md`, `09-permissions.md` (`stock.negative`), `10-saas-settings.md` (`numbering.purchase_format`), keeping ar/fr parity.
