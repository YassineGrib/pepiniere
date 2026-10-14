# Phase 3 — Production & wages — design

Status: approved in conversation 2026-10-13 (written spec pending review).
Parent spec: `2026-10-12-pepiniere-erp-design.md` (§5 policies, §7 data model, §7 state machines, §8 wages, §13 phase 3). Builds on phase 2 (`2026-10-13-phase-2-stock-purchasing-design.md`): every stock change goes through `postStock` / `reverseStock`.

## 1. Intent

The nursery records how seedlings are produced and what each worker earned for it. Soil is sieved and substrate mixed **in bulk** (stock → stock runs); production batches then consume substrate, sachets and seeds when they are filled and sown. Every run and batch operation carries labour lines per worker; wages are computed from the task's wage rule, approved, and settled per pay period with advances and payments.

Decisions taken with the user (2026-10-13): bulk runs (A), labour per worker per task (A), wages calculated + approved + paid with advances (A).

Success: a production manager creates a batch, fills it over several days, sows it (incl. a resowing), finishes production; sieving and mixing runs turn raw soil into substrate at the right cost; a supervisor records who did what; a worker's statement for the week shows approved earnings − advances − payments = balance, matching the worked examples of `docs/fr/08-costing-wages.md` (12 t × 400 = 4 800 DZD; 1 200 accepted × 2 = 2 400 DZD; 3 × 4 h × 150 = 1 800 DZD).

Out of scope (phase 4): care schedules/records, germination and quality checks, quality_review → ready, nursery stock of seedlings. Phase 5: batch costing reports, exports.

## 2. Delivery split

- **3a — production:** runs (sieving, mixing, over-consumption approval), batches (numbering, statuses, availability check), filling and sowing operations, cancellation by reversal, Production menu.
- **3b — workers & wages:** employees catalog, labour lines on runs/operations + standalone entries, wage computation, approval, statements, advances & payments, Workers menu.

3a ships without labour; 3b adds the labour section to run and operation forms (creating `labor_entries` with source_type run/operation) and the wage engine.

## 3. Data model (all tables: `tenant_id`, forced RLS `tenant_isolation`, `created_at`, `created_by`)

Quantities `numeric(14,3)` base units; money `bigint` centimes; unit costs `numeric(18,6)` micro-centimes per base unit (as phase 2).

### 3a
| Table | Columns / rules |
|---|---|
| `production_runs` | type (`sieving`, `mixing`), number (`RUN-{YYYY}-{#####}` via `tenant_counters` key `run`), run_date, status (`pending_approval`, `posted`, `cancelled`), recipe_id (mixing; approved version only), output_material_id, output_location_id, output_qty, waste_qty (sieving: input − usable; mixing: input − output), output_lot_id, movement_group_id, reversal_group_id, over_consumption (bool), approved_by/at, notes |
| `production_run_inputs` | run_id, material_id, location_id, lot_id (null = FIFO), qty, recipe_qty (mixing: expected from recipe × batch size) |
| `production_batches` | number (`numbering.batch_format`, key `batch`), species_id, sachet_type_id, recipe_id (nullable), planned_sachets, location_id (growing bed/zone), status (`draft`, `planned`, `in_production`, `growing`, `cancelled`), expected_ready_date, notes, cancelled_reason |
| `batch_operations` | batch_id, type (`filling`, `sowing`), op_date, status (`posted`, `cancelled`), movement_group_id, reversal_group_id; filling: good_sachets, damaged_sachets, bag_material_id, substrate_material_id, substrate_qty (g); sowing: seed_lot_id, sachets_sown, seeds_per_sachet, seeds_used, seed_qty (g), resowing (bool) |

### 3b
| Table | Columns / rules |
|---|---|
| `employees` | generic catalog: name (unique ci), kind (`permanent`, `seasonal`), phone, notes, active; writePermission `wages.record`; readable by `wages.record`, `wages.view` or `batch.create` (production staff pick workers) |
| `labor_entries` | employee_id, work_date, task (wage task enum), source_type (`run`, `operation`, `manual`), source_id, qty_produced, qty_accepted, quantity unit per basis (kg for per_ton, sachets, hours, days, tasks, seedlings), rule snapshot (basis, rate, pay_on, daily_target, min_daily), amount (centimes), bonus (centimes, manual), status (`draft`, `approved`, `cancelled`), approved_by/at |
| `wage_payments` | employee_id, pay_date, kind (`advance`, `payment`), amount (> 0), note, reverses_id (unique; corrections by reversal, never delete) |

## 4. Domain rules

### Runs
- **Sieving:** inputs = raw material lines (FIFO allowed); one output material (different from inputs) + location; usable qty > 0 and ≤ Σ inputs; waste = Σ inputs − usable. Output unit cost = Σ input values ÷ usable qty (losses raise unit cost). Posting = one `postStock` group: `production_out` movements for the inputs + one `production_in` movement into a new auto lot of the output material.
- **Mixing:** recipe must be approved; batch size kg → expected qty per ingredient (recipe item g or % × batch size); actual quantities editable; output material + qty (default = Σ inputs − expected loss %); cost = Σ input values ÷ output qty.
- **Over-consumption** (`production.over_consumption`): a run whose actual ingredient qty exceeds expected by more than 0 (any ingredient) is over-consumption. `block` → refused; `allow` → posted; `needs_approval` (default) → saved `pending_approval`, no stock moved; `batch.approve` approves (posts) or rejects (cancelled).
- A new movement type `production_in` (incoming from a run) and `production_out` (consumption by a run or batch operation) is added to the stock engine; both carry `ref_type` (`production_run`, `batch_operation`) and are reversible only from their source document (like purchase receipts).

### Batches
- Number assigned at creation (gaps allowed); species required; sachet type required; recipe optional (informational for the availability check).
- **draft → planned:** shows an availability check (substrate needed = planned × fill weight; sachets = planned; seeds = planned × seeds per sachet ÷ seeds per kg) vs current stock — shortages are warnings, never blocking.
- **planned → in_production:** automatically on the first filling (filling on a draft batch first plans it).
- **in_production → growing:** "Finish production" — requires ≥ 1 posted sowing; expected_ready_date defaults to last sowing date + seed profile germination days (editable).
- **Cancel:** draft/planned free (`batch.create`); in_production/growing requires `batch.approve` and cancels every posted operation (reversals) in the same transaction; reason required.
- **Filling:** good > 0 or damaged > 0; consumes bags = good + damaged (bag material, unit) and substrate = good × sachet fill weight unless an actual substrate qty is entered; lots by FIFO unless chosen.
- **Sowing:** seed lot of a seed material; sachets sown ≤ (Σ good filled − Σ sown non-resowing); resowing does not count against that limit and uses no sachets; seeds used = sachets × seeds per sachet (default from the species' seed profile); seed qty g = seeds used ÷ seeds per kg × 1000 (seed profile required for the conversion, else the user enters grams).
- **Cancel an operation:** reverses its movement group (refused if the stock was consumed meanwhile — same rule as phase 2) and cancels its labour entries (3b); the batch counts are recomputed.

### Wages (3b)
- Quantity by basis: per_ton → kg ÷ 1000; per_bag → sachets; per_hour → hours; per_day → days; per_task → 1 task; per_seedling → seedlings. pay_on produced/accepted picks the quantity (accepted defaults to produced).
- amount = round(quantity × rate) + bonus (manual, ≥ 0). Rule snapshot copied at entry creation.
- **Daily minimum:** per worker per day, if Σ approved amounts < the highest min_daily among that day's entries → top-up line in the statement (computed, not stored).
- **Approval:** `wages.require_supervisor_approval` true → entries start `draft`, approved by `wages.record`; false → created `approved`. Only approved entries count.
- **Statement** per worker per period (`wages.pay_period`: weekly Mon–Sun / daily / monthly): earnings (approved + top-ups) − advances − payments in the period, plus carried balance from earlier periods = balance owed.
- **Team split:** a labour section with several workers and a team quantity splits it equally (largest remainder at the quantity scale), or the user enters each worker's quantity.

## 5. Permissions
| Action | Permission |
|---|---|
| Batches, filling, sowing, runs | `batch.create` |
| Approve over-consumption, cancel a started batch | `batch.approve` |
| Employees, labour entries, approval, advances, payments | `wages.record` |
| See amounts, rates, statements | `wages.view` (otherwise quantities only) |
| Production reads | `batch.create`, `batch.approve` or `reports.view.production` |

## 6. Screens (ar/fr)
Production menu: Batches (list, batch page with fillings, sowings, consumed materials, labour), Runs (sieving / mixing list and forms, approval queue). Workers menu: Workers, Labour entries (filters, approve), Statements (per period, per worker; advances and payments). Labour section inside run and operation forms (3b).

## 7. Testing
Domain worked numbers (wage examples above; sieving 1 000 kg @ 0,5 centime/g with 850 kg usable → 0,588235 centime/g; mixing cost; seeds conversion), DB (RLS, run/operation posting and reversal, over-consumption policies, sowing limit, batch transitions, statement balance), browser journeys ar/fr.

## 8. Docs
Update `docs/{fr,ar}/01-production-process.md` (bulk runs), `04-data-model.md`, `05-states-transitions.md`, `06-screens.md`, `07-validation-rules.md`, `08-costing-wages.md`, `09-permissions.md`.

## 9. Revision 2026-10-14 — workers and wages (supersedes §3 3b and §4 Wages)

Decided with the user: three pay types — **monthly** (fixed salary, attendance, absences), **contract** (task with agreed amount and deadline), **piece rate** (wage rules per quantity, as in §4 Wages) — and **advances/payments** for all, deducted at settlement.

- **Workers** (`employees`, custom table, not a generic catalog): name, phone, notes, active; pay terms history `employee_pay_terms` (pay_type monthly|contract|piece, monthly_salary centimes for monthly, effective_from date) — the terms in force on a date apply.
- **Monthly:** daily attendance sheet (`attendance`: employee, date, status present|absent|half_absent); month end: absences as a count of half-days or derived from the sheet (editable). Salary = monthly_salary − absent_days × daily rate; daily rate = monthly_salary ÷ divisor; policy `wages.daily_rate_divisor` = `fixed_30` (default) | `calendar_days`. Closing a month (`payroll_months`: employee, month YYYY-MM, absent half-days, gross, advances, net, status closed|reopened) freezes the figures; reopening needs `wages.record` and is audited.
- **Contracts** (3b-2): worker, description, agreed amount, start, deadline, optional link to a run or batch, status open|completed|settled|cancelled; overdue flag when open after the deadline; settlement = agreed − advances on the contract.
- **Piece rate** (3b-2): labour entries per §4 Wages (rule snapshot, approval, daily minimum, pay periods).
- **Advances and payments** (`wage_payments`): worker, date, kind advance|payment, amount > 0, method cash|bank|other, note, target month (YYYY-MM) | contract | piece; never edited; corrections by reversal (`reverses_id`).
- **Production link:** runs and batches can record participating workers without pay for non-piece workers (3b-2).
- Worked numbers: 30 000 DZD/month, 2 days absent → 28 000; advances 2 000 + 3 000 → net 23 000. Contract 4 800 with a 2 000 advance → 2 800.
- Delivery: **3b-1** workers, attendance, monthly salary, advances & payments; **3b-2** contracts, piece rate, labour on production.
