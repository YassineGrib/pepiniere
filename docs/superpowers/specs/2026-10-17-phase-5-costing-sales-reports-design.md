# Phase 5 — Costing, commerce, dashboard & reports — design

Status: **APPROVED** 2026-10-17. The user accepted all 12 recommended answers to the phase 5 questions (§10 records them).
Parent spec: `2026-10-12-pepiniere-erp-design.md` (§ costing, Commerce tables, sales and delivery states, phase 5 row). Builds on phases 2 to 4 (stock engine, production, wages, care, quality, ready stock).
Sources: `docs/fr/08-costing-wages.md`, `04-data-model.md`, `05-states-transitions.md`, `07-validation-rules.md` (VR-SAL-01..06), `09-permissions.md`, `12-acceptance-criteria.md` (AC-09, AC-10, AC-11, AC-15, end-to-end steps 9 to 11), `13-roadmap.md`.

## 1. Intent

Phases 2 to 4 record everything a batch consumes and produces: materials (posted stock movements at a frozen cost), labour (`labor_entries`), care (`care_records` split across batches by `share_micro`), and counts up to healthy seedlings in `nursery_stock`. Phase 5 turns this into money and sales:

- **5a, costing:** what a batch has cost so far, by component and by stage, the cost per sown sachet and per healthy seedling, plus the overhead the app does not record today (water, energy, fuel, rent, permanent staff) through a monthly expense log allocated to batches.
- **5b, commerce:** customers, orders linked to batches, reservations that cannot exceed ready stock, partial deliveries that post nursery stock movements and freeze the unit cost, delivery notes and invoices with Algerian numbering and optional TVA and stamp duty, customer payments and balances, and returns.
- **5c, dashboard, reports, exports:** replace the CRM template cards and reports with real KPIs, the 4 report groups with filters, Excel export of every table, printable documents (delivery note, invoice, batch label, batch cost sheet), the Playwright end-to-end scenario and the AC-15 backup restore check.

Success means the end-to-end scenario in `12-acceptance-criteria.md` reconciles: material and seedling balances, wages and costs, quantities sold and delivered, final cost and margin, with no unexplained gap.

**Out of scope** (`00-overview.md`): legal accounting, full payroll and tax filing, credit notes (avoirs), instalment schedules, per-report PDF.

## 2. Split and dependencies

| Part | Content | Depends on |
|---|---|---|
| 5a | Expense log, overhead months and allocation, batch cost read model, "Coûts" tab, expenses page, phase 4 deferred fixes | phase 4 only |
| 5b | Customers, orders, reservations, deliveries, invoices, payments, returns, Commerce menu | 5a (`getBatchUnitCost` for the snapshot), 4b `nursery_stock` |
| 5c | Dashboard KPIs, 4 report groups, xlsx export, print documents, E2E scenario, backup restore | 5a and 5b |

Each part gets its own plan (`2026-10-17-phase-5a-costing.md`, then 5b and 5c plans written when the previous part is merged).

## 3. Conventions (all parts)

- Money is `bigint` centimes of DZD. Display with `formatDZD` (`packages/domain/src/money.ts`): French `1 234,56 DA`, Arabic `1 234,56 د.ج` (narrow no-break space as thousands separator, decimal comma). Input with `parseDZD` ("1 234,56", "1234.5").
- Unit costs per seedling or per sachet are rounded to the centime, half away from zero (`roundHalfAwayFromZero`).
- Splits of an amount over several batches or locations use the **largest remainder method** (Hare-Niemeyer), ties to the earlier index, so the parts always add up exactly to the total. This is the same rule as `splitShares` / `care_record_batches.share_micro`.
- Month keys are `YYYY-MM`; "today" and month boundaries use `Africa/Algiers` (`todayInAlgeria`, `currentMonthInAlgeria`, `monthBounds` in `packages/domain/src/wages/monthly.ts`).
- Financial journals (expenses, customer payments) are append-only (SELECT+INSERT grants + trigger) with correction by a reversal row (`reverses_id` unique) and `request_id` against double submission, like `wage_payments`.
- Every new tenant table has `tenant_id` + RLS `tenant_isolation` (custom migration written as `.sql.draft`, renamed by the orchestrator after `drizzle-kit generate`). BigInt column defaults are written `sql\`0\``.
- Every write that reads a row's state before changing it locks the row `FOR UPDATE` in the same transaction; lock order is documented per write.
- Cost and price data are visible only with `stock.receive` or `reports.view.finance` (`canViewCosts(ctx)` in `packages/db/src/production/runs.ts`); without them the fields are omitted from server responses, not only hidden in the UI.

## 4. Part 5a — costing

### 4.1 Cost components of a batch

All amounts are computed at read time from posted data (decision 2). Nothing in 5a rewrites a phase 2 to 4 record.

| # | Component (key) | Source | Rule |
|---|---|---|---|
| 1 | `materials` | `stock_movements` with `ref_type = 'batch_operation'` and `ref_id` in the batch's operations (filling: bags + substrate; sowing: seeds) | `−Σ value`. Outgoing movements have negative value; reversal movements carry the same `ref_type`/`ref_id` with the opposite value, so a cancelled operation nets to 0. |
| 2 | `care_materials` | `stock_movements` with `ref_type = 'care_record'` for every care record covering the batch | Per care record: `total = −Σ value`, split over the record's batches by `care_record_batches.share_micro` with the largest remainder method; the batch takes its part. |
| 3 | `labour` | `labor_entries` `status = 'approved'`, `source_type = 'operation'`, `source_id` in the batch's operations; plus `wage_contracts` linked to the batch with status `completed` or `settled` | `Σ (amount + bonus)` + `Σ agreed_amount`. Monthly and contract workers recorded on operations at 0 / `paid=false` add nothing (their pay goes through the expense log, category `permanent_staff`). |
| 4 | `care_labour` | approved `labor_entries` with `source_type = 'care'`, `source_id` = care record | Per care record: `Σ (amount + bonus)` split by `share_micro` like component 2. |
| 5 | `upstream_labour` | approved `labor_entries` with `source_type = 'run'` (sieving, mixing) and `wage_contracts` linked to a run, carried by the substrate lot | See §4.2. |
| 6 | `overhead` | `overhead_allocation_lines` of months with status `allocated` | `Σ amount`. |

Draft labour entries are not in the total; the tab shows them as "labour awaiting approval" (count and amount). Daily minimum top-ups of piece workers are not tied to a batch and are not in batch costs (they stay visible in wages; a nursery that wants them in cost records them in the expense log).

**Loss effect** (component 5 of `08-costing-wages.md`) is not a separate amount: the total is spread over the final healthy quantity. The tab shows it as `loss effect per seedling = cost per healthy seedling − cost per sown sachet`, next to the quality loss causes.

### 4.2 Upstream labour (sieving and mixing)

A run's material cost is already in its output lot's unit cost (phase 3). Its labour is not, so 5a carries it through lots at read time:

```
labourPerUnitMicro(run) = round( ownLabour(run) × 10^9 ÷ outputMilli(run) )
                        + Σ over the run's production_out inputs whose lot is another run's output lot:
                            round( inputMilli × labourPerUnitMicro(sourceRun) ÷ outputMilli(run) )
batch upstream_labour  = Σ over the batch's batch_operation movements (incl. reversals) whose lot is a run output lot:
                            movementValue(−qtyMilli, labourPerUnitMicro(run))
```

`ownLabour(run)` = Σ approved run labour (`amount + bonus`) + Σ `agreed_amount` of completed/settled contracts linked to the run. The unit is micro-centimes per base unit, like `stock_movements.unit_cost`. Chains are at most sieving → mixing → batch; the function is memoised and guards against cycles.

**Worked example (used by tests):**
- Raw soil opening 12 000 kg at 1,00 DA/kg. Sieving run S: 12 000 kg raw → 8 000 kg sieved (cost 12 000,00 DA → 1,50 DA/kg). Labour 4 800,00 DA (12 t × 400 DA/t).
  `labourPerUnitMicro(S) = 480 000 × 10^9 ÷ 8 000 000 000 = 60 000` (0,60 DA/kg).
- Mixing run M: 6 000 kg sieved soil (9 000,00 DA) + 4 000 kg peat at 7,75 DA/kg (31 000,00 DA) → 10 000 kg mix at 4,00 DA/kg. Labour 8 000,00 DA (team of 2 on 10 t at 800 DA/t → 4 000,00 DA each).
  `labourPerUnitMicro(M) = 800 000 × 10^9 ÷ 10^10 + 6 × 10^9 × 60 000 ÷ 10^10 = 80 000 + 36 000 = 116 000` (1,16 DA/kg).
- Batch A fills with 3 000 kg of mix: `upstream_labour = 3 × 10^9 × 116 000 ÷ 10^9 = 348 000` centimes = **3 480,00 DA**.

### 4.3 Expense log (overhead pool)

Table `expenses` (append-only):

| Column | Rule |
|---|---|
| `month` | `YYYY-MM`, the month the cost is charged to (≤ current month in Algeria) |
| `category` | `water`, `energy`, `fuel`, `equipment`, `rent`, `permanent_staff`, `transport`, `other` |
| `amount` | bigint centimes > 0 |
| `label` | 1..120 chars (e.g. "Facture Sonelgaz T3") |
| `notes` | ≤ 500 chars |
| `source` | `manual` or `payroll` (created by "Import monthly salaries") |
| `reverses_id`, `reason` | reversal row: same month, category, amount; reason 1..200 chars required |
| `request_id` | unique per tenant when not null |

**Append-only rather than editable (decision for 5a):** expenses feed allocations that are frozen per month, the rest of the app's money journals (`stock_movements`, `wage_payments`) are append-only, and an auditor must see who entered what. A wrong amount is corrected by a reversal plus a new entry. Net pool of a month = Σ amount of rows that are not reversals and not reversed.

**Import monthly salaries:** creates one `permanent_staff` expense for the month with `amount = Σ payroll_months.gross` of employees whose month is `closed`, `source = 'payroll'`, label "Salaires mensuels YYYY-MM". Refused when no closed payroll exists for the month (`errors.costs.noPayroll`) or when a non-reversed payroll import already exists (`errors.costs.payrollAlreadyImported`). Example: one monthly worker at 30 000,00 DA with 2 days absent → gross 28 000,00 DA → expense 28 000,00 DA. Monthly workers' labour entries are recorded at 0, so this does not double count.

### 4.4 Overhead months and allocation

`overhead_months` (one row per tenant × month): `status` `open | allocated`, `method` snapshot (`per_sachet | per_batch_days`), `pool` snapshot, `allocated_at/by`, `reopened_at/by`, `reopen_reason`. `overhead_allocation_lines`: month row, batch, `weight` (bigint), `share_micro`, `amount`.

- **Allocate** (`pricing.manage`): policy `costing.overhead_allocation` = `none` → refused (`errors.costs.overheadDisabled`); pool 0 → `errors.costs.nothingToAllocate`; no eligible batch → `errors.costs.noActiveBatches`; month already allocated → `errors.costs.monthAllocated`. Otherwise the lines are computed (below), stored, the month becomes `allocated` and the action is audited.
- **Month lock:** while a month is `allocated`, creating or reversing an expense of that month is refused (`errors.costs.monthAllocated`).
- **Reopen** (`pricing.manage`, reason 1..200 required): deletes the lines (the audit log keeps the snapshot of the lines and the pool), status back to `open`. Same model as payroll close and reopen: the next allocation recomputes the month fully.
- **Eligible batch for month M:** status not `draft`, `planned` or `cancelled`; has at least one posted initial sowing (`resowing = false`) dated ≤ last day of M; `closed_at` is null or its Algeria date ≥ first day of M. Batches with weight 0 are left out.
- **Weights:**
  - `per_sachet`: sachets sown (posted, initial sowing, `op_date` ≤ end of M), the same count as `splitShares`.
  - `per_batch_days`: sachets sown × active days in M, active days = days from max(first day of M, first sowing date) to min(last day of M, close date), inclusive.
- **Amounts:** largest remainder of the pool over the weights, batches ordered by batch number; `share_micro` is the same method over 1 000 000 for display.

**Worked example, November 2026 (30 days):** expenses water 1 200,00 + energy 1 800,00 + fuel 500,00 (reversed: wrong amount) + fuel 600,00 + permanent staff 8 500,00 → pool **12 100,00 DA** = 1 210 000 centimes.

Batches: A (6 000 sachets, sown 2026-10-06, still growing), B (4 000 sachets, sown 2026-11-16), C (2 000 sachets, sown 2026-09-01, closed 2026-11-10).

| | per_sachet weight | per_sachet amount | per_batch_days weight | per_batch_days amount |
|---|---|---|---|---|
| A | 6 000 | 605 000 → **6 050,00 DA** | 6 000 × 30 = 180 000 | 837 692 → **8 376,92 DA** |
| B | 4 000 | 403 333 → **4 033,33 DA** | 4 000 × 15 = 60 000 | 279 230 + 1 → **2 792,31 DA** |
| C | 2 000 | 201 666 + 1 → **2 016,67 DA** | 2 000 × 10 = 20 000 | 93 076 + 1 → **930,77 DA** |
| Σ | 12 000 | 1 210 000 = 12 100,00 DA | 260 000 | 1 210 000 = 12 100,00 DA |

(per_sachet remainders: B 1/3, C 2/3 → the missing centime goes to C. per_batch_days remainders: A 0,307, B 0,769, C 0,923 → the 2 missing centimes go to C and B.)

Expenses recorded while the policy is `none` stay as period costs: they appear in reports (5c) but never in batch cost.

### 4.5 Batch cost read model, stages and unit costs

`getBatchCost(batchId)` returns the components, a stage table, counts and unit costs:

| Stage (key) | Content |
|---|---|
| `substrate` | upstream labour (sieving, mixing) |
| `filling` | materials and labour of filling operations |
| `sowing` | materials and labour of sowing operations (incl. resowing) |
| `care` | care materials + care labour |
| `overhead` | allocated overhead |

Each row shows its amount and the running total ("cost after this stage"). Batch-linked contracts go in the `filling` row when the batch has no sowing yet, else in `sowing` (they are rare and shown with their description). At close (`status = 'closed'`) the last running total is labelled "final cost".

```
total                   = Σ components
cost per sown sachet    = round(total ÷ Σ sachets sown (initial sowing, posted))     null if 0
cost per healthy seedling = round(total ÷ Σ estimated_healthy of approved quality checks)   null if 0
loss effect per seedling  = cost per healthy − cost per sown sachet
```

**Worked example, batch A (NUR-2026-00012, Pin d'Alep):**

| Item | Amount |
|---|---|
| Filling 2026-10-05: 6 100 bags at 1,50 DA (6 000 good + 100 damaged) | 9 150,00 |
| Filling: 3 000 kg of mix M at 4,00 DA/kg | 12 000,00 |
| Sowing 2026-10-06: 0,8 kg of seeds at 15 000,00 DA/kg (6 000 sachets) | 12 000,00 |
| **materials** | **33 150,00** |
| Filling labour: 6 000 accepted × 2,00 DA | 12 000,00 |
| Sowing labour: 6 000 × 1,00 DA | 6 000,00 |
| **labour** | **18 000,00** |
| Care record 2026-10-20 (fertilization, batches A 6 000 + B 4 000 → shares 600 000 / 400 000): fertilizer 25 kg at 300,00 DA = 7 500,00 → A | **care_materials 4 500,00** |
| Same record: labour 2 × 1 250,00 = 2 500,00 → A | **care_labour 1 500,00** |
| upstream labour (§4.2) | **3 480,00** |
| overhead November per_sachet (§4.4) | **6 050,00** |
| **total** | **66 680,00 DA** |

Stages: substrate 3 480,00 (cumulative 3 480,00) → filling 33 150,00 (36 630,00) → sowing 18 000,00 (54 630,00) → care 6 000,00 (60 630,00) → overhead 6 050,00 (66 680,00).
Approved quality checks: 3 200 + 2 000 estimated healthy = 5 200.
Cost per sown sachet = 6 668 000 ÷ 6 000 = 1 111,33 → **11,11 DA**; cost per healthy seedling = 6 668 000 ÷ 5 200 = 1 282,31 → **12,82 DA**; loss effect = **1,71 DA** per seedling.

**Snapshot for 5b:** `getBatchUnitCost(tx, ctx, batchId)` returns the current cost per healthy seedling (centimes, or `null`) without a permission check, for the dispatch transaction to freeze (decision 2). Costs added after a dispatch (late care, a later overhead month) change the batch's live cost but never a past snapshot.

### 4.6 Phase 4 deferred fixes folded into 5a

- `care_record_batches`: checks `sachets >= 0` and `share_micro between 0 and 1000000`, index `(tenant_id, batch_id)` (cost reads go from batch to records).
- `germination_counts.cancel_reason` text column; `cancelGerminationCount` writes the reason there instead of appending it to `notes`.

## 5. Part 5b — commerce

### 5.1 Data

| Table | Columns (all with `tenant_id`, RLS, `created_at/by`) |
|---|---|
| `customers` | name (unique case-insensitive), segment (`individual`, `contractor`, `administration`, `reforestation_company`, `other`, same list as `price_lists`), phone, address, wilaya, tax_ids (free text: NIF/NIS/RC/AI), credit_limit bigint null, active, notes |
| `sales_orders` | number (`numbering.order_format`, default `CMD-{YYYY}-{#####}`), customer_id, order_date, status, closed_short bool, confirmed_at/by, cancelled_at, cancel_reason, notes |
| `sales_items` | order_id, position, batch_id, qty int > 0, list_price bigint null (price list value when filled), unit_price bigint ≥ 0, price_note (required when unit_price ≠ list_price), reserved_qty, dispatched_qty, returned_qty (maintained counters, int ≥ 0) |
| `sales_reservations` | item_id, batch_id, location_id, qty int > 0 (one row per item × location) |
| `deliveries` | number (`numbering.delivery_format`, `BL-{YYYY}-{#####}`), order_id, status, delivery_date, recipient, vehicle, driver, dispatched_at/by, received_at/by, cancelled_at, cancel_reason |
| `delivery_items` | delivery_id, item_id, batch_id, location_id, qty int > 0, **unit_cost_snapshot** bigint null (frozen at dispatch) |
| `invoices` | number (`numbering.invoice_format`, `FAC-{YYYY}-{#####}`), customer_id, delivery_id (unique), invoice_date, due_date, payment_terms (`cash` / `credit`), subtotal, tva_rate_bp (snapshot), tva_amount, stamp_amount, total, status (`issued` / `cancelled`), header_text snapshot (tenant NIF/RC free text) |
| `customer_payments` | append-only: customer_id, pay_date, amount > 0, method (`cash`, `bank`, `cheque`, `other`), reference (cheque number…), note, request_id, reverses_id, reason |
| `payment_allocations` | payment_id, invoice_id, amount > 0 (written with the payment, ignored when the payment is reversed) |
| `sales_returns` + `sales_return_items` | delivery_id, return_date, reason, routing snapshot (`stock` / `quality_review` / `discard`), credit_amount; items: delivery_item_id, qty, location_id, released_qty |

**Snapshot placement:** `04-data-model.md` puts `unit_cost_snapshot` on `sales_items`. Because a line can be delivered in several dispatches at different costs, the snapshot lives on `delivery_items`; the margin uses Σ over delivery items. The data model doc is updated accordingly.

Nursery stock: the movement type check gains `sale` (negative, `ref_type = 'delivery'`) and `return` (positive, `ref_type = 'sales_return'`). Stock at a location of type `quarantine` is never available for reservation or sale.

New policies: `numbering.order_format`, `numbering.delivery_format`, `numbering.invoice_format` (pattern with `{YYYY}` and `{#…#}`), `sales.tva_rate_bp` (integer basis points 0..10 000, default 0 = exempt), `sales.stamp_duty` (`{ enabled: false, rateBp: 100, minCentimes: 500, maxCentimes: 1 000 000 }`), `sales.invoice_header` (free text ≤ 500, NIF/RC/address).

### 5.2 States

- **Order:** `draft → confirmed → partially_delivered → delivered`, `draft | confirmed → cancelled`. A `draft` order prints as **"Devis"** (quote) — no separate quote entity. `partially_delivered` can be **closed short** (reason): remaining reservations are released, status `delivered`, `closed_short = true` (same idea as purchases).
- **Delivery:** `draft → prepared → dispatched → delivered`, `draft | prepared → cancelled` (never after dispatch). The UI can create and dispatch in one step (prepared is skipped visually). `delivered` = the customer received it (optional confirmation, no stock effect).
- **Invoice:** `issued → cancelled` (only without non-reversed payment allocations). Paid state is derived: unpaid / partially paid / paid / overdue (`due_date < today`).
- Order status after each dispatch is derived from Σ dispatched vs ordered per line (VR-SAL-02/03): all lines full → `delivered`, some quantity → `partially_delivered`.

### 5.3 Rules

- **Price (decision 4):** a new line looks up `price_lists` by customer segment × batch species × batch age in months (age from first sowing date to order date, exact age row first, then the row with null age); `unit_price` defaults to `list_price`. Changing it requires `pricing.manage` and a `price_note`. No price row → empty price, required.
- **Line granularity (decision 5):** one line per batch. "Fill from oldest ready batches" helper: for a species and a quantity, proposes lines over ready batches ordered by first `ready_in` date, each up to its available quantity.
- **Availability:** batch available = Σ (on_hand − reserved) over non-quarantine locations. VR-SAL-01: reserving more than available is refused (`errors.sales.insufficient`, params `available`).
- **Reservation (decision 6):** with `sales.reserve_on = confirmation`, confirming the order reserves every line; with `manual`, a "Réserver" action on a confirmed order does it. Reservation per line is spread over the batch's locations, largest available first (ties by location name), locking `nursery_stock` rows sorted by id (`FOR UPDATE`, same order as nursery posting). Cancel releases all reservations.
- **Dispatch** (`delivery.approve`): for each delivery item, qty ≤ line remaining (qty − dispatched − qty on other non-cancelled undispatched deliveries) (VR-SAL-02, `errors.sales.exceedsRemaining`); posts `sale` movements; `on_hand −= qty`; the line's reservation is consumed at the picked location first, then released elsewhere so that reserved = max(0, reserved − dispatched); `unit_cost_snapshot = getBatchUnitCost(batch)`; `null` cost (no approved check) refuses dispatch (`errors.sales.noUnitCost`). Date, number and user are kept (VR-SAL-05).
- **Credit limit:** confirming an order whose customer balance + order total exceeds `credit_limit` shows a warning that the user must acknowledge; it does not block.
- **Invoice (decision 8):** from a dispatched delivery (one invoice per delivery). `subtotal = Σ qty × unit_price`; `tva_amount = round(subtotal × tva_rate_bp ÷ 10 000)`; `stamp_amount` only when `payment_terms = cash` and stamp enabled: `clamp(round((subtotal + tva) × rateBp ÷ 10 000), min, max)`; `total = subtotal + tva + stamp`.
- **Payments (decision 9):** recorded against the customer, allocated to invoices at entry (default: oldest unpaid first; editable), Σ allocations ≤ amount; the rest is customer credit. Reversal with reason reverses the allocations. Customer balance = Σ issued invoice totals − Σ net payments − Σ return credits.
- **Returns (decision 10):** against a dispatched delivery, qty per item ≤ dispatched − already returned; routing from `sales.returns_go_to`:
  - `stock`: `return` movement into a chosen sale location of the same batch.
  - `quality_review`: `return` movement into a chosen `quarantine` location; a "release" action (`quality.approve`) later transfers the healthy part to a sale location (`transfer_out/in`) and writes the rest off as `loss` with a cause.
  - batch `closed`: routing forced to `discard` (credit only, no stock movement), because `closed` is terminal.
  Optional credit amount (default qty × unit_price) lowers the customer balance. Returned quantity lowers the line's sold quantity for margin.
- **Margin:** revenue = Σ (dispatched − returned) × unit_price; cost of sales = Σ delivery qty × unit_cost_snapshot − Σ returned qty × snapshot of the returned item; margin = revenue − cost of sales.

### 5.4 Worked example (AC-10, AC-11, end-to-end steps 9 to 11)

Batch A has 5 200 ready: 3 000 at Planche A, 2 200 at Planche B. Customer "Conservation des forêts de Blida" (segment `administration`), price list Pin d'Alep administration 45,00 DA.

1. Order CMD-2026-00001: 4 000 plants of batch A at 45,00 DA → confirm → reserved 3 000 @ Planche A + 1 000 @ Planche B; available 1 200. A second order for 1 500 is refused (available 1 200).
2. Delivery BL-2026-00001: 2 500 from Planche A, dispatched 2026-12-01 → snapshot 12,82 DA; Planche A on hand 500, reserved 500; order `partially_delivered`, delivered 2 500, remaining 1 500.
3. A care record after this dispatch adds 520,00 DA to batch A → total 67 200,00 DA → cost per healthy 6 720 000 ÷ 5 200 = 1 292,31 → 12,92 DA. Delivery 1 keeps 12,82.
4. Delivery BL-2026-00002: 500 @ Planche A + 1 000 @ Planche B → snapshot 12,92 DA; order `delivered`; batch A on hand 1 200, reserved 0.
5. Revenue 4 000 × 45,00 = 180 000,00 DA; cost of sales 2 500 × 12,82 + 1 500 × 12,92 = 32 050,00 + 19 380,00 = 51 430,00 DA; **margin 128 570,00 DA**.
6. Invoice FAC-2026-00001 for BL-2026-00001, cash, TVA 0 %, stamp 1 %: subtotal 112 500,00; stamp 1 125,00; total **113 625,00 DA**. With TVA 9 % instead: TVA 10 125,00, stamp 1 226,25 → 1 226,25 (within 5,00..10 000,00), total 123 851,25 DA. Payment 60 000,00 by bank → invoice partially paid, balance 53 625,00 DA.
7. Return of 100 plants from BL-2026-00001 to stock at Planche A with credit 4 500,00 → Planche A +100, balance 49 125,00 DA, revenue 175 500,00, cost of sales 51 430,00 − 1 282,00 = 50 148,00, margin 125 352,00 DA.

### 5.5 Error keys (ar + fr)

`errors.sales.notFound`, `errors.sales.notDraft`, `errors.sales.badTransition`, `errors.sales.insufficient` (available), `errors.sales.exceedsRemaining` (remaining), `errors.sales.priceNoteRequired`, `errors.sales.batchNotReady`, `errors.sales.quarantineLocation`, `errors.sales.noUnitCost`, `errors.sales.alreadyDispatched`, `errors.sales.returnExceeds` (max), `errors.sales.invoiceExists`, `errors.sales.invoiceHasPayments`, `errors.sales.overAllocated`, `errors.sales.alreadyReversed`, `errors.customers.nameTaken`.

## 6. Part 5c — dashboard, reports, exports

### 6.1 Dashboard (decision 12)

Delete the template cards (`dashboard-kpi` leads/deals/pipeline/revenue, `pipeline-pulse-card`, `deal-velocity-card`, `sourced-pipeline`, `lifecycle-card`, `sales-overview-card`, `top-regions-card`, `upcoming-tasks-card`). KPI row and cards, each permission-gated like `ready-seedlings-card`:

| Card | Content | Permission |
|---|---|---|
| Today's production | sachets filled and sown today | reports.view.production or batch.create |
| Batches by status | growing / quality_review / ready counts | reports.view.production |
| Late care (exists) | late tasks | care.record or reports.view.agronomy |
| Ready seedlings (exists) | ready by species, now split available vs reserved | reports.view.agronomy, sales.create |
| Orders to deliver | confirmed + partially delivered, remaining quantity | sales.create or reports.view.sales |
| Sales this month | revenue of dispatches this month | reports.view.sales |
| Receivables | unpaid customer balance, overdue invoices | reports.view.finance |
| Cost and margin | average cost per healthy seedling and margin by species (last 12 months) | reports.view.finance |
| Low stock, expiring lots (exist) | unchanged | as today |

### 6.2 Reports (decision 11)

Replace `_admin.reports.tsx` and `components/reports/*` (CRM template). Four groups with filters (period, species, batch, customer, worker) and an Excel button on every table:

1. **Production** (`reports.view.production`): batches by status, sachets filled / sown / germinated / healthy / ready per batch and species, germination %, yield healthy ÷ sown, loss causes.
2. **Workers** (`wages.view`): labour by worker, task and period, piece earnings and top-ups, payroll months, balances due; amounts only with `canViewWagesMoney`.
3. **Stock and purchases** (`reports.view.stock`): balances and valuation (values only with costs permission), movements, purchases by supplier, low stock, expiring lots.
4. **Financial and agronomic** (`reports.view.finance` for money, `reports.view.agronomy` for agronomy): batch costs by component, cost per healthy seedling by species, overhead by month and category (incl. unallocated period costs), sales and margin by customer / species / batch, receivables ageing (0–30, 31–60, 61–90, > 90 days), care done vs late, losses by cause.

### 6.3 Exports and documents

- **Excel:** every report table exports to `.xlsx` in the browser (`write-excel-file`, exact version pinned at implementation), numbers as numbers (DZD with 2 decimals), sheet right-to-left in Arabic.
- **PDF via print:** print routes `/print/delivery/$id`, `/print/invoice/$id`, `/print/quote/$id` (a draft order as "Devis"), `/print/batch-label/$id`, `/print/batch-cost/$id`, with print CSS, `dir="rtl"` in Arabic, browser "Save as PDF". No server PDF library: browser shaping handles Arabic.

### 6.4 End-to-end and AC-15

- Playwright scenario `12-acceptance-criteria.md` steps 1 to 11 in fr and ar, desktop and mobile viewports, asserting the 5a and 5b worked numbers where the scenario uses them.
- AC-15: a script that `pg_dump`s a seeded test database, restores it into a fresh database, and runs a reconciliation query set (balances, batch cost, order quantities) on both; a runbook in `docs/fr|ar` (backup, restore, check).

## 7. Permissions

| Action | Permission |
|---|---|
| View batch costs, expenses, overhead months | `stock.receive` or `reports.view.finance` (`canViewCosts`) |
| Record / reverse expenses, import salaries, allocate / reopen a month | `pricing.manage` ("Gérer prix et coûts", owner and accountant) |
| Customers, orders (create, confirm, cancel, reserve) | `sales.create` |
| Change a line price away from the price list | `pricing.manage` |
| Dispatch, cancel a delivery, record a return | `delivery.approve` |
| Invoices and customer payments | `sales.create` to issue; payments and reversals `reports.view.finance` + `sales.create` |
| Release a quarantine return | `quality.approve` |
| Margins, receivables | `reports.view.finance` |

No new permission key: `pricing.manage` already reads "Gérer prix et coûts" in `09-permissions.md`.

## 8. Screens

- **5a:** batch page tab **"Coûts"** (hidden without cost permission): component cards, stage table with running totals, counts (sown, healthy), cost per sown sachet, per healthy seedling, loss effect, labour awaiting approval, overhead months included. **Expenses page** `/costs/expenses`: month selector, expense list (category, label, amount, source, reversed badge), add and reverse dialogs, "Import monthly salaries", month card (pool by category, status, method from policy), allocation preview table, "Allocate" and "Reopen" with reason. New nav group "Coûts".
- **5b:** Commerce menu: Ready stock (exists, with reserved and available), Customers (list + detail with balance, invoices, payments), Orders (list, editor with price-list fill, confirm, reserve, deliveries), Deliveries (list, dispatch dialog with location picking), Invoices, Payments, Returns.
- **5c:** Dashboard, Reports (4 tabs), print pages.

## 9. Testing

Unit (domain): largest remainder, allocation weights and amounts (§4.4 table), upstream labour per unit (§4.2), batch cost summary and unit costs (§4.5), price lookup by age, reservation spread, delivery remaining, invoice TVA / stamp clamp, margin with returns (§5.4).
Integration (PGlite): the §4.5 batch A total from real postings, reversals netting to 0, allocation lock and reopen, RLS isolation and append-only triggers on `expenses` and `customer_payments`, permission refusals, concurrent reservation (two confirmations racing for the last 1 200 plants: one wins), the §5.4 scenario.
E2E: §6.4.

## 10. Decisions (2026-10-17)

All recommended answers accepted:

1. **Batch cost content:** materials + piece-rate labour + care + overhead from a monthly expense log allocated by `costing.overhead_allocation`. Monthly salaries enter the same pool (category `permanent_staff`, with an import from closed payroll months), not a separate allocation engine.
2. **Per-seedling cost:** live for display (total to date ÷ validated healthy), frozen into the delivery line's `unit_cost_snapshot` at dispatch; later costs show on the batch but never change past margins; at close the batch shows the final cost.
3. **Overhead key:** policy default `per_sachet`, computed per month over active batches with the largest remainder method; `per_batch_days` (sachet-days) uses the same engine; `none` disables allocation.
4. **Price source:** price list auto-fill (segment × species × age), editable with `pricing.manage` and a note; the real price is stored (VR-SAL-04).
5. **Line granularity:** per batch, locations chosen at delivery, with a "fill from oldest ready batches" helper.
6. **Reservation:** follows `sales.reserve_on` (`confirmation` default, `manual` implemented), per batch, spread over locations by largest available, with `FOR UPDATE` locking.
7. **Deliveries:** full lifecycle `draft → prepared → dispatched → delivered`, prepared skippable in the UI, dispatch needs `delivery.approve`, stock leaves at dispatch (`sale` movement), order status derived from Σ dispatched.
8. **Documents and tax:** delivery note + invoice `FAC-{YYYY}-{#####}`, TVA rate per tenant (default 0 % exempt), optional stamp duty on cash invoices (rate with min / max), tenant NIF/RC as free header text; credit notes later.
9. **Customer payments:** against the customer account (cash, bank, cheque, other), allocated to invoices, partial payments, balance, credit limit warning; append-only with reversal and `request_id`; one due date per invoice, no instalments.
10. **Returns:** against a dispatched delivery, routed by `sales.returns_go_to` (`stock` into a sale location; `quality_review` into a quarantine location released later by a quality decision), optional credit on the customer balance.
11. **Reports and exports:** the 4 report groups on screen, Excel export of every table, PDF only for documents through browser print.
12. **Dashboard:** operations + commerce/finance KPIs, finance cards hidden without `reports.view.finance`, template files deleted.

Plus: **quotes** are the order's `draft` state printed as "Devis".

Implementation rulings (5a): expenses are append-only with reversal (§4.3); allocations are frozen per month with an audited reopen (§4.4); the expense manage permission is the existing `pricing.manage`; run labour reaches batches through substrate lots (§4.2); top-ups stay out of batch cost; `unit_cost_snapshot` moves to `delivery_items` (§5.1).
