# Phase 5a — Costing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. **Execution:** every task is delegated to Antigravity via `.claude/skills/agy-delegate` (model `gemini-3.8-flash-high`, `--dangerously-skip-permissions`) in **write-only mode**: agy writes files, the orchestrator generates migrations, runs every gate uncached (commit only when all pass), verifies in the browser (only while no job is writing files), commits and pushes `phase-5`. Each brief appends `.superpowers/briefs/LESSONS.txt`. User approval: "all recommended" (2026-10-17).

**Goal:** A batch shows what it has cost so far: materials, direct labour, care, upstream (sieving/mixing) labour and allocated overhead, by stage with running totals, plus the cost per sown sachet and per healthy seedling (AC-09). Overhead comes from a monthly append-only expense log (incl. permanent staff imported from closed payroll months), allocated per month over active batches by `costing.overhead_allocation` (`per_sachet` | `per_batch_days` | `none`) with the largest remainder method, frozen until an audited reopen. It also exposes `getBatchUnitCost` for the 5b dispatch snapshot.

**Architecture:** Pure rules in `packages/domain/src/costing/` (largest remainder, expense normalization, allocation weights, upstream labour per unit, batch cost summary). DB tables `expenses` (append-only), `overhead_months`, `overhead_allocation_lines`. Repositories `packages/db/src/costing/{shared,expenses,overhead,batch-cost}.ts`. Web: batch page "Coûts" tab, expenses page `/costs/expenses`, nav group "Coûts".

**Spec:** `docs/superpowers/specs/2026-10-17-phase-5-costing-sales-reports-design.md` §3, §4, §7, §8, §10.

## Global Constraints

- **Money** is bigint centimes (`money()` columns, defaults `sql\`0\``); unit costs per seedling/sachet are centimes rounded half away from zero (`roundHalfAwayFromZero` from `packages/domain/src/stock/scaled.ts`); micro-centimes per base unit only inside the upstream labour computation (same unit as `stock_movements.unit_cost`). Display with `formatDZD` (`12,82 DA`, `66 680,00 DA`; Arabic `د.ج`). Input with `parseDZD`.
- **Largest remainder** (`largestRemainder`) for every split: parts sum exactly to the total, ties to the earlier index, all-zero weights → error (callers filter zero weights first).
- **Expenses:** month `YYYY-MM` (≤ current Algeria month), category in `water | energy | fuel | equipment | rent | permanent_staff | transport | other`, amount > 0 centimes, label 1..120, notes ≤ 500, source `manual | payroll`; append-only (SELECT+INSERT grants + trigger); reversal row copies month/category/amount/label, reason 1..200 required, `reverses_id` unique, a reversal cannot be reversed; `request_id` unique per tenant (retry returns the existing row). Net pool = Σ amount of rows with `reverses_id is null` and not reversed.
- **Overhead months:** row per (tenant, month), status `open | allocated`; every expense write and allocation upserts the row (`insert … on conflict do nothing`) then locks it `FOR UPDATE` — this is the month lock. Writes on an `allocated` month are refused. Reopen deletes the lines, keeps an audit snapshot (`overhead.reopen`, before = lines + pool), status `open`.
- **Eligibility for month M:** batch status ∉ {draft, planned, cancelled}; Σ sachets of posted initial sowings (`type='sowing'`, `status='posted'`, `resowing=false`, `op_date ≤ end(M)`) > 0; `closed_at` null or `closed_at` Algeria date ≥ start(M). Weights: `per_sachet` = sown; `per_batch_days` = sown × inclusive days from max(start(M), first sowing date) to min(end(M), close date). Batches ordered by `number` before splitting.
- **Batch cost components:** materials = `−Σ value` of `stock_movements` with `ref_type='batch_operation'` and `ref_id` ∈ batch operations (all statuses: reversals net out); care materials / care labour = per care record total split by `care_record_batches.share_micro` with `largestRemainder`, the batch's part; labour = Σ (amount + bonus) of `labor_entries` `status='approved'`, `source_type='operation'` + Σ `agreed_amount` of `wage_contracts` with `batch_id` = batch and status ∈ {completed, settled}; upstream labour per spec §4.2; overhead = Σ lines of `allocated` months. Draft labour reported separately (`pendingLabour`), never in total. Top-ups excluded.
- **Unit costs:** per sown sachet = round(total ÷ Σ initial sown sachets); per healthy seedling = round(total ÷ Σ `coalesce(estimated_healthy, healthy)` of `status='approved'` quality checks); null when the divisor is 0; loss effect = perHealthy − perSown (null if either is null).
- **Permissions:** reads (`getBatchCost`, `listExpenses`, `getOverheadMonth`, `previewOverheadAllocation`) need `canViewCosts(ctx)` (`stock.receive` or `reports.view.finance`, `packages/db/src/production/runs.ts`) else `PermissionDeniedError("reports.view.finance")`; writes (`createExpense`, `reverseExpense`, `importPayrollExpense`, `allocateOverhead`, `reopenOverheadMonth`) need `pricing.manage` **and** `canViewCosts`. `getBatchUnitCost(tx, ctx, batchId)` takes a transaction and does no permission check (internal, for 5b).
- **Error keys (ar+fr):** `errors.costs.notFound`, `errors.costs.monthAllocated`, `errors.costs.monthNotAllocated`, `errors.costs.futureMonth`, `errors.costs.overheadDisabled`, `errors.costs.nothingToAllocate`, `errors.costs.noActiveBatches`, `errors.costs.alreadyReversed`, `errors.costs.cannotReverseReversal`, `errors.costs.noPayroll`, `errors.costs.payrollAlreadyImported`; field errors reuse `errors.field.required|range|month|reference`.
- **Lock order:** overhead_months row → (reads only) batches, operations, movements, labour. No nested transactions; repositories call each other only with the outer `tx`.
- **Phase 4 deferred fixes** (Task 2): `care_record_batches` checks `sachets >= 0`, `share_micro between 0 and 1000000`, index `care_record_batches_tenant_batch (tenant_id, batch_id)`; `germination_counts.cancel_reason text` written by `cancelGerminationCount` (stop appending the reason to `notes`).
- Strict TS (no unused, no `!`, guard `.returning()[0]`), case-insensitive comparisons in SQL only, batched reference checks (one `inArray` per table), never swallow option-loading errors (`.superpowers/briefs/LESSONS.txt`).
- Gates (uncached) as usual: `npm run typecheck`, `npm run lint`, `npm test -- --force`, `npm run docs:check`; commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. `largest remainder keeps the centimes` — 1 210 000 over weights [6 000, 4 000, 2 000] → [605 000, 403 333, 201 667]; over [180 000, 60 000, 20 000] → [837 692, 279 231, 93 077]; 10 000 over shares [333 334, 333 333, 333 333] → [3 334, 3 333, 3 333].
2. `batch A cost reconciles` — materials 33 150,00 + care materials 4 500,00 + labour 18 000,00 + care labour 1 500,00 + upstream labour 3 480,00 + overhead 6 050,00 = 66 680,00 DA; per sown sachet 11,11 DA; per healthy seedling 12,82 DA (5 200 healthy).
3. `reversals net out` — a cancelled filling or care record leaves materials and labour unchanged versus never having posted it.
4. `allocated month is frozen` — expense create/reverse refused on an allocated month; reopen (reason) unlocks and deletes the lines; re-allocation recomputes.
5. `costs are hidden without permission` — `production_manager` (no stock.receive, no reports.view.finance) is refused on every read; `accountant` reads; `stock_manager` reads but cannot write expenses (no pricing.manage).

---

## Parallel execution

| Wave | Tasks (run concurrently, disjoint files) | Needs |
|---|---|---|
| 1 | **T1** domain · **T2** tables + migrations + phase 4 fixes · **T4a** i18n · **T5** docs | spec only |
| 2 | **T3a** expenses + overhead repositories · **T3b** batch cost repository | T1, T2 merged |
| 3 | **T3c** db exports + AC-09 integration test · **T4b** web | T3a, T3b merged (T4b only needs the T3 signatures below) |

File ownership is exclusive per task (listed under **Files**). `packages/domain/src/index.ts` belongs to T1, `packages/db/src/index.ts` to T3c, `packages/i18n/src/messages/*` to T4a. T4b must not add message keys; if one is missing it reports it and the orchestrator adds it.

---

### Task 1: Domain — costing rules

**Files:** `packages/domain/src/costing/{remainder,expenses,allocation,upstream,batch-cost,index}.ts` + `{remainder,expenses,allocation,upstream,batch-cost}.test.ts`; `packages/domain/src/index.ts` (add `export * from "./costing/index.ts"`).

API:
```ts
// remainder.ts
export function largestRemainder(total: bigint, weights: readonly bigint[]): bigint[]
// throws RangeError when weights is empty, any weight < 0, Σ weights = 0, or total < 0
export function splitByShares(total: bigint, sharesMicro: readonly bigint[]): bigint[] // = largestRemainder(total, sharesMicro)

// expenses.ts
export const EXPENSE_CATEGORIES = ["water","energy","fuel","equipment","rent","permanent_staff","transport","other"] as const
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number]
export type NormalizedExpense = { month: string; category: ExpenseCategory; amount: bigint; label: string; notes: string | null }
export function normalizeExpense(input: unknown, currentMonth: string): NormalizedExpense
// field errors: month → errors.field.required | errors.field.month | errors.costs.futureMonth;
// category → errors.field.required | errors.field.reference; amount (string DZD via parseDZD, or bigint) → errors.field.required | errors.field.range (≤ 0 or unparsable);
// label → errors.field.required | errors.field.range (> 120); notes → errors.field.range (> 500)
export function normalizeReason(input: unknown): string // 1..200 trimmed, ValidationError { reason }
export function netExpenseTotal(rows: ReadonlyArray<{ id: string; amount: bigint; reversesId: string | null }>): bigint
export function totalsByCategory(rows: same): Record<ExpenseCategory, bigint>

// allocation.ts
export type OverheadMethod = "per_sachet" | "per_batch_days"
export type AllocationBatchInput = { batchId: string; number: string; sownSachets: number; firstSowingDate: string; closedDate: string | null }
export type AllocationLine = { batchId: string; weight: bigint; shareMicro: bigint; amount: bigint }
export function activeDaysInMonth(month: string, firstSowingDate: string, closedDate: string | null): number // 0 when outside
export function overheadWeights(method: OverheadMethod, month: string, batches: readonly AllocationBatchInput[]): Array<{ batchId: string; weight: bigint }>
// sorted by number, weight 0 removed
export function planOverheadAllocation(method: OverheadMethod, month: string, pool: bigint, batches: readonly AllocationBatchInput[]): AllocationLine[]
// [] when no weighted batch; caller maps [] → errors.costs.noActiveBatches

// upstream.ts
export type RunLabourNode = { runId: string; outputLotId: string | null; outputMilli: bigint; ownLabour: bigint;
  inputs: ReadonlyArray<{ lotId: string; qtyMilli: bigint }> } // qtyMilli positive consumed
export function runLabourPerUnitMicro(runs: readonly RunLabourNode[]): Map<string, bigint> // keyed by runId; cycle or outputMilli ≤ 0 → 0n
export function upstreamLabourForMovements(perUnitByLot: ReadonlyMap<string, bigint>, movements: ReadonlyArray<{ lotId: string; qtyMilli: bigint }>): bigint
// Σ movementValue(−qtyMilli, perUnit(lot)) — qtyMilli signed as stored (outgoing negative, reversal positive)

// batch-cost.ts
export const COST_COMPONENTS = ["materials","care_materials","labour","care_labour","upstream_labour","overhead"] as const
export const COST_STAGES = ["substrate","filling","sowing","care","overhead"] as const
export type CostStageInput = Record<(typeof COST_STAGES)[number], bigint>
export type BatchCostSummary = { components: Record<(typeof COST_COMPONENTS)[number], bigint>; total: bigint;
  stages: Array<{ stage: (typeof COST_STAGES)[number]; amount: bigint; cumulative: bigint }>;
  sownSachets: number; healthy: number; perSownSachet: bigint | null; perHealthy: bigint | null; lossEffect: bigint | null }
export function unitCost(total: bigint, count: number): bigint | null // roundHalfAwayFromZero(total, BigInt(count)); null when count ≤ 0
export function summarizeBatchCost(input: { components: Record<…, bigint>; stages: CostStageInput; sownSachets: number; healthy: number }): BatchCostSummary
// throws Error when Σ stages ≠ Σ components (internal consistency)
```

Tests (exact names):
- `remainder.test.ts`: `largest remainder keeps the centimes` (the three cases of Review Focus 1); `single weight takes everything` (500n, [7n] → [500n]); `zero weight gets nothing` (100n, [1n, 0n, 1n] → [50n, 0n, 50n]); `ties go to the earlier index` (2n, [1n,1n,1n] → [1n,1n,0n]); `invalid weights throw` (empty, negative, all zero).
- `expenses.test.ts`: `normalizes a French amount` ("1 200,00" → 120 000n); `future month refused` (month "2026-12" with current "2026-11" → errors.costs.futureMonth); `unknown category refused`; `label too long refused` (121 chars); `net total ignores reversed rows` (rows 120 000 + 180 000 + 50 000 (reversed) + reversal 50 000 + 60 000 + 850 000 → 1 210 000n); `totals by category` (fuel 60 000n, permanent_staff 850 000n, water 120 000n, energy 180 000n, others 0n).
- `allocation.test.ts`: `active days in November` (2026-11, sown 2026-10-06, open → 30; sown 2026-11-16 → 15; sown 2026-09-01 closed 2026-11-10 → 10; closed 2026-10-31 → 0; sown 2026-12-01 → 0); `per sachet allocation of November` (pool 1 210 000n, A 6 000 / B 4 000 / C 2 000 → amounts 605 000 / 403 333 / 201 667, shares 500 000 / 333 333 / 166 667); `per batch days allocation of November` (weights 180 000 / 60 000 / 20 000 → 837 692 / 279 231 / 93 077); `batches are ordered by number` (input C, A, B → output A, B, C); `no weighted batch gives no line`.
- `upstream.test.ts`: `sieving then mixing labour per kg` (S: output 8 000 000 000 milli-g, own 480 000 → 60 000n; M: output 10^10, own 800 000, input 6 × 10^9 from S's lot → 116 000n); `batch filling carries 3 480 DA of upstream labour` (movement −3 × 10^9 on M's lot → 348 000n); `reversal cancels upstream labour` (−3 × 10^9 and +3 × 10^9 → 0n); `lot without run labour costs nothing`; `cycle guard` (two runs feeding each other → both 0n, no throw).
- `batch-cost.test.ts`: `batch A summary` (components 3 315 000 / 450 000 / 1 800 000 / 150 000 / 348 000 / 605 000 → total 6 668 000n; stages substrate 348 000 (cum 348 000), filling 3 315 000 (cum 3 663 000), sowing 1 800 000 (cum 5 463 000), care 600 000 (cum 6 063 000), overhead 605 000 (cum 6 668 000); sown 6 000 → 1 111n; healthy 5 200 → 1 282n; loss effect 171n); `no healthy seedlings gives no unit cost` (healthy 0 → perHealthy null, lossEffect null); `half up rounding` (unitCost(5n, 2) → 3n; unitCost(7n, 3) → 2n); `stages must match components` (throws).

Note on the stage split in the batch A test: filling stage = bags 915 000 + substrate 1 200 000 + filling labour 1 200 000 = 3 315 000; sowing = seeds 1 200 000 + sowing labour 600 000 = 1 800 000; materials component = 915 000 + 1 200 000 + 1 200 000 = 3 315 000; labour = 1 800 000.

Commit `feat(domain): costing rules for expenses, overhead allocation and batch cost`.

### Task 2: DB — tables, migrations, phase 4 fixes

**Files:** `packages/db/src/schema.ts` (new tables after `nurseryStockMovements`, edits to `careRecordBatches`, `germinationCounts`), `packages/db/migrations/0038_costing.sql` (generated by the orchestrator, agy does not write it), `packages/db/migrations/0039_costing_rls.sql.draft` (custom), `packages/db/src/costing/schema.test.ts`, `packages/db/src/quality/germination.ts` (cancel writes `cancelReason`), `packages/db/src/quality/germination.test.ts` (one test added).

Tables:
- `expenses`: id uuid pk, tenant_id, month text not null (check `^[0-9]{4}-(0[1-9]|1[0-2])$`), category text (check in the 8 categories), amount `money` not null (check > 0), label text not null, notes text, source text not null default `'manual'` (check `manual|payroll`), reason text, reverses_id uuid FK self, request_id uuid, created_at, created_by. Indexes: `expenses_tenant_month (tenant_id, month)`, unique `expenses_reverses (reverses_id) where reverses_id is not null`, unique `expenses_request (tenant_id, request_id) where request_id is not null`. Check `expenses_reversal_reason`: `reverses_id is null or (reason is not null and length(reason) between 1 and 200)`.
- `overhead_months`: id, tenant_id, month text (same check), status text not null default `'open'` (check `open|allocated`), method text (check null or `per_sachet|per_batch_days`), pool `money` (null while open), allocated_at, allocated_by, reopened_at, reopened_by, reopen_reason, created_at, created_by. Unique `overhead_months_key (tenant_id, month)`. Check `overhead_months_allocated_fields`: `status <> 'allocated' or (method is not null and pool is not null)`.
- `overhead_allocation_lines`: id, tenant_id, month_id FK `overhead_months` on delete cascade, batch_id FK `production_batches`, weight bigint not null (check > 0), share_micro bigint not null (check between 0 and 1000000), amount `money` not null default `sql\`0\`` (check ≥ 0). Unique `overhead_allocation_lines_key (month_id, batch_id)`, index `overhead_allocation_lines_tenant_batch (tenant_id, batch_id)`.
- `care_record_batches`: add checks `care_record_batches_sachets_check (sachets >= 0)`, `care_record_batches_share_check (share_micro between 0 and 1000000)`, index `care_record_batches_tenant_batch (tenant_id, batch_id)`.
- `germination_counts`: add `cancel_reason text`.

RLS draft (`0039_costing_rls.sql.draft`, `--> statement-breakpoint` between statements, same expressions as `0037_quality_rls.sql`): `GRANT SELECT, INSERT, UPDATE, DELETE ON overhead_months, overhead_allocation_lines TO app_user`; `GRANT SELECT, INSERT ON expenses TO app_user`; ENABLE + FORCE RLS and `tenant_isolation` policy on the 3 tables; trigger function `expenses_append_only()` raising `'expenses is append-only'` on UPDATE and DELETE (BEFORE UPDATE OR DELETE FOR EACH ROW).

Tests `packages/db/src/costing/schema.test.ts`: `expenses are isolated per tenant` (tenant B sees 0 rows of A); `expenses cannot be updated or deleted` (as app_user: UPDATE and DELETE both throw); `expense amount must be positive` (0 refused); `one overhead month per tenant and month` (second insert for 2026-11 refused); `allocated month needs method and pool`; `allocation line share is bounded` (1 000 001 refused); `care record batch share is bounded` (share_micro −1 refused, sachets −1 refused).
Test added to `germination.test.ts`: `cancel stores the reason in cancel_reason` (cancel with "Erreur de saisie" → `cancel_reason = 'Erreur de saisie'`, `notes` unchanged).

Commit `feat(db): expenses, overhead months and allocation tables`.

### Task 3a: DB — expenses and overhead repositories

**Files:** `packages/db/src/costing/shared.ts`, `packages/db/src/costing/expenses.ts`, `packages/db/src/costing/overhead.ts`, `packages/db/src/costing/expenses.test.ts`, `packages/db/src/costing/overhead.test.ts`. Tests import relative paths (no `index.ts` change).

`shared.ts`:
```ts
export class CostsNotFoundError extends NotFoundError {}            // "errors.costs.notFound"
export class CostsMonthAllocatedError extends ConflictError {}      // "errors.costs.monthAllocated"
export class CostsMonthNotAllocatedError extends ConflictError {}   // "errors.costs.monthNotAllocated"
// … one class per conflict key of Global Constraints
export function assertCanViewCosts(ctx: TenantContext): void        // PermissionDeniedError("reports.view.finance")
export function assertCanManageCosts(ctx: TenantContext): void      // pricing.manage then canViewCosts
export async function lockOverheadMonth(tx: Tx, ctx: TenantContext, month: string): Promise<OverheadMonthRow>
// upsert (on conflict do nothing) + select … for update
```

`expenses.ts`:
```ts
export type ExpenseRow = { id: string; month: string; category: ExpenseCategory; amount: bigint; label: string; notes: string | null;
  source: "manual" | "payroll"; reason: string | null; reversesId: string | null; reversedById: string | null; createdAt: Date; createdBy: string | null }
export async function createExpense(db: Db, ctx: TenantContext, input: unknown /* + requestId?: string */): Promise<ExpenseRow>
export async function reverseExpense(db: Db, ctx: TenantContext, input: { expenseId: string; reason: string; requestId?: string }): Promise<ExpenseRow>
export async function importPayrollExpense(db: Db, ctx: TenantContext, input: { month: string; requestId?: string }): Promise<ExpenseRow>
export async function listExpenses(db: Db, ctx: TenantContext, filter: { month: string }): Promise<ExpenseRow[]> // created_at asc
```
Rules: create → normalize (current month from `currentMonthInAlgeria()`), lock month, refuse allocated, request_id retry returns the existing row, insert, audit `expense.create`. Reverse → read the expense (plain select: `FOR UPDATE` needs the UPDATE grant that an append-only table does not have), lock its month row, refuse an allocated month, check no reversal exists yet and also rely on the unique index on `reverses_id` (map the unique violation to `errors.costs.alreadyReversed`); refuse if it is itself a reversal (`errors.costs.cannotReverseReversal`); audit `expense.reverse`. Import payroll → lock month, refuse allocated, Σ `payroll_months.gross` where month and `status='closed'` (0 rows → `errors.costs.noPayroll`), refuse when a non-reversed `source='payroll'` row exists for the month, insert category `permanent_staff`, label `Salaires mensuels YYYY-MM`.

`overhead.ts`:
```ts
export type OverheadMonthView = { month: string; status: "open" | "allocated"; method: OverheadMethod | null; pool: bigint; // live net pool when open, snapshot when allocated
  byCategory: Record<ExpenseCategory, bigint>; policy: "per_sachet" | "per_batch_days" | "none";
  lines: Array<AllocationLine & { batchNumber: string; speciesName: string }>; allocatedAt: Date | null; reopenReason: string | null }
export async function getOverheadMonth(db: Db, ctx: TenantContext, month: string): Promise<OverheadMonthView> // no row → open, empty lines
export async function previewOverheadAllocation(db: Db, ctx: TenantContext, month: string): Promise<AllocationLine[]> // same errors as allocate, writes nothing
export async function allocateOverhead(db: Db, ctx: TenantContext, input: { month: string }): Promise<OverheadMonthView>
export async function reopenOverheadMonth(db: Db, ctx: TenantContext, input: { month: string; reason: string }): Promise<OverheadMonthView>
export async function loadAllocationInputs(tx: Tx, ctx: TenantContext, month: string): Promise<AllocationBatchInput[]> // one grouped query over batch_operations + production_batches
```
Allocate: policy via `getPolicies` (`none` → overheadDisabled), lock month, refuse allocated, pool = net (0 → nothingToAllocate), inputs → `planOverheadAllocation` ([] → noActiveBatches), insert lines in one statement, update month (status, method, pool, allocated_at/by), audit `overhead.allocate`. Reopen: reason, lock, refuse open (`errors.costs.monthNotAllocated`), audit `overhead.reopen` with before snapshot, delete lines, status open.

Fixtures: `packages/db/src/costing/test-fixtures.ts` (owned by T3a, read-only for T3b/T3c) exporting `seedCostingTenant(testDb)` → `{ A, B, viewer, roles }` contexts (owner, accountant, stock_manager, production_manager of tenant A; owner of tenant B) and `seedSownBatch(testDb, ctx, { number, sachets, sowDate, status?, closedAt? })`, which creates species, sachet type, location, a batch, then inserts a posted filling and a posted initial sowing directly through `asAdmin` (no stock), and sets `status`/`closed_at` when given. Allocation tests need only sown sachets and dates.

Tests `expenses.test.ts`:
- `records November expenses and nets the reversed fuel` — water 1 200,00, energy 1 800,00, fuel 500,00, reverse fuel ("montant erroné"), fuel 600,00, staff 8 500,00 → `getOverheadMonth("2026-11").pool = 1 210 000n`, byCategory fuel 60 000n.
- `a reversal cannot be reversed` → errors.costs.cannotReverseReversal.
- `an expense is reversed only once` → errors.costs.alreadyReversed.
- `same request id returns the same expense` (2 calls → 1 row).
- `future month refused` (month after `currentMonthInAlgeria()` → errors.costs.futureMonth).
- `payroll import takes the closed gross` — one monthly worker 30 000,00 DA, 4 half-days absent, month closed → expense permanent_staff 2 800 000n, source payroll; second import → errors.costs.payrollAlreadyImported; after reversing it, import works again.
- `payroll import needs a closed month` → errors.costs.noPayroll.
- `stock manager can read but not record` (stock_manager: listExpenses ok, createExpense → PermissionDeniedError pricing.manage).
- `production manager cannot see expenses` (listExpenses → PermissionDeniedError).
- `tenant B does not see tenant A expenses`.

Tests `overhead.test.ts` (month 2026-11; batches seeded A NUR-2026-00012 6 000 sown 2026-10-06, B NUR-2026-00013 4 000 sown 2026-11-16, C NUR-2026-00011 2 000 sown 2026-09-01 status closed closed_at 2026-11-10 12:00 Algeria; pool 12 100,00 DA):
- `per sachet allocation of November` (policy default) → lines C 201 667 / A 605 000 / B 403 333 ordered by number NUR-2026-00011, -00012, -00013; month allocated, method per_sachet, pool 1 210 000n.
- `per batch days allocation of November` (policy per_batch_days) → A 837 692, B 279 231, C 93 077.
- `preview writes nothing` (preview, then getOverheadMonth status open, 0 lines).
- `allocated month is frozen` — createExpense and reverseExpense on 2026-11 → errors.costs.monthAllocated; allocate again → errors.costs.monthAllocated.
- `reopen unlocks and reallocation recomputes` — reopen ("facture oubliée") → open, 0 lines, audit row `overhead.reopen` holds 3 lines; add other 1 200,00 → allocate → pool 1 330 000n, A 665 000, B 443 333, C 221 667.
- `reopen needs a reason` → ValidationError reason; `reopen of an open month refused` → errors.costs.monthNotAllocated.
- `overhead disabled by policy` (none → errors.costs.overheadDisabled).
- `nothing to allocate` (no expense → errors.costs.nothingToAllocate).
- `no active batch` (only a batch closed 2026-10-31 → errors.costs.noActiveBatches).
- `cancelled and planned batches are left out` (a cancelled batch with sowing and a planned batch → no line).
- `accountant allocates, stock manager cannot` (accountant ok; stock_manager → PermissionDeniedError pricing.manage).

Commit `feat(db): expense log and monthly overhead allocation`.

### Task 3b: DB — batch cost read model

**Files:** `packages/db/src/costing/batch-cost.ts`, `packages/db/src/costing/batch-cost.test.ts`. Imports `shared.ts` from T3a: if run concurrently, T3b uses `canViewCosts` from `../production/runs.ts` and `PermissionDeniedError` directly instead (no dependency on T3a files).

```ts
export type BatchCost = BatchCostSummary & {
  batchId: string; batchNumber: string; status: string;
  pendingLabour: { count: number; amount: bigint };
  overheadMonths: Array<{ month: string; amount: bigint }>;
  careRecords: Array<{ id: string; recordDate: string; type: string; shareMicro: bigint; materials: bigint; labour: bigint }>;
  contracts: Array<{ id: string; description: string; amount: bigint }>;
  final: boolean }                                      // status = 'closed'
export async function getBatchCost(db: Db, ctx: TenantContext, batchId: string): Promise<BatchCost> // CostsNotFoundError / errors.costs.notFound for another tenant's id
export async function computeBatchCost(tx: Tx, ctx: TenantContext, batchId: string): Promise<BatchCost> // no permission check
export async function getBatchUnitCost(tx: Tx, ctx: TenantContext, batchId: string): Promise<bigint | null> // = (await computeBatchCost(...)).perHealthy
```
Queries (bounded, no N+1): (1) batch + operations; (2) movements `ref_type='batch_operation' and ref_id in ops` grouped by op type for stage split, with lot ids; (3) approved/draft operation labour grouped by op type and status; (4) care record shares for the batch (index from T2) + one grouped query of care movements by `ref_id` and one of care labour by `source_id` for those records, then per record `splitByShares` over **all** batches of that record (one query on `care_record_batches where care_record_id in (…)` ordered by id) and take this batch's part; (5) run graph: runs whose `output_lot_id` is in the batch's movement lots, their inputs (production_out movements `ref_type='production_run'`), recursively up to 3 levels (one query per level), own labour per run (approved run labour + completed/settled run contracts) → `runLabourPerUnitMicro` → `upstreamLabourForMovements`; (6) batch contracts; (7) overhead lines joined to `overhead_months.status='allocated'`; (8) Σ initial sown sachets; (9) Σ approved healthy. Stage mapping: filling movements + filling labour → filling; sowing movements + sowing labour → sowing; upstream → substrate; care → care; overhead → overhead; contracts → sowing if the batch has a posted sowing else filling.

Fixture for the full batch A: `seedBatchA(testDb, A)` in `batch-cost.test.ts` itself, using the real repositories: opening stock (raw soil 12 000 kg at 1,00 DA/kg, peat 4 000 kg at 7,75 DA/kg, bags 10 000 at 1,50 DA, seeds Pin d'Alep 1 kg at 15 000,00 DA/kg, fertilizer 50 kg at 300,00 DA/kg); piece workers W1..W3 with wage rules sieving per_ton 400 DA, mixing per_ton 800 DA, filling per_bag 2 DA pay_on accepted, sowing per_bag 1 DA, treatment per_task 1 250 DA; policy `wages.require_supervisor_approval = false`; sieving run S (12 000 kg → 8 000 kg, W1 12 t → 4 800 DA); mixing run M (6 000 kg sieved + 4 000 kg peat → 10 000 kg, W2 + W3 team mode on 10 t → 5 t each × 800 DA = 4 000 DA each, 8 000 DA); batch A filling 2026-10-05 (6 000 good, 100 damaged, 6 100 bags, 3 000 kg mix, W1 produced 6 100 / accepted 6 000 → 12 000 DA); sowing 2026-10-06 (6 000 sachets × 2 seeds = 12 000 seeds, seed profile 15 000 seeds/kg → 0,8 kg, W1 6 000 → 6 000 DA); finish production; batch B sown 4 000 (same way, no labour); care record 2026-10-20 fertilization for A + B (25 kg fertilizer, W2 + W3 per_worker mode qty 1 task each → 1 250 DA each); two approved quality checks on A with healthy estimates 3 200 and 2 000 split to one bed; overhead November inserted as an allocated `overhead_months` row + one line for A amount 605 000 via `asAdmin` (T3c replaces this with the real allocation).

Tests (exact names):
- `batch A cost reconciles` — components materials 3 315 000n, care_materials 450 000n, labour 1 800 000n, care_labour 150 000n, upstream_labour 348 000n, overhead 605 000n; total 6 668 000n; stages cumulative 348 000 / 3 663 000 / 5 463 000 / 6 063 000 / 6 668 000; perSownSachet 1 111n; perHealthy 1 282n; lossEffect 171n; getBatchUnitCost → 1 282n.
- `batch B gets the other part of the care record` — B care_materials 300 000n, care_labour 100 000n.
- `three-way care split keeps the centimes` — care record over 3 batches of 1 000 sachets each with fertilizer worth 100,00 DA → care_materials 3 334n / 3 333n / 3 333n by batch number.
- `cancelled filling nets out` — extra filling (100 good, 100 bags, 50 kg mix, labour 200 DA) then cancelled → batch A totals unchanged (materials 3 315 000n, labour 1 800 000n, upstream 348 000n).
- `cancelled care record nets out` — extra treatment record on A (2 kg fertilizer + labour) cancelled → care components unchanged.
- `draft labour is pending, not cost` — with approval required, a 1 000 DA filling entry left draft → pendingLabour { count: 1, amount: 100 000n }, labour unchanged.
- `monthly worker on an operation adds nothing` — a monthly worker on the sowing labour → labour unchanged.
- `completed contract linked to the batch is labour` — contract 4 800,00 DA linked to A, completed → labour 2 280 000n, contracts list has it; an open contract adds nothing.
- `reopened month overhead is not counted` — set the month row to open (asAdmin) → overhead 0n.
- `no approved check gives no healthy cost` — batch B: perHealthy null, lossEffect null, perSownSachet computed.
- `costs are hidden without permission` — production_manager → PermissionDeniedError; viewer → PermissionDeniedError; accountant and stock_manager → ok.
- `another tenant's batch is not found` → errors.costs.notFound.

Commit `feat(db): batch cost read model`.

### Task 3c: DB — exports and AC-09 integration

**Files:** `packages/db/src/index.ts` (export `./costing/shared.ts`, `./costing/expenses.ts`, `./costing/overhead.ts`, `./costing/batch-cost.ts`), `packages/db/src/costing/ac09.test.ts`.
Tests: `AC-09 batch shows materials, labour and overhead` — batch A fixture (reuse `seedBatchA` by moving it to `test-fixtures.ts`: the only edit T3c makes to that file) + real November expenses + `allocateOverhead("2026-11")` (A, B and an extra batch C 2 000 sachets closed 2026-11-10 seeded by `seedSownBatch`) → A overhead 605 000n, total 6 668 000n, perHealthy 1 282n; `late care raises the live cost only` — after the AC-09 state, a care record on A alone worth 520,00 DA → perHealthy 1 292n (6 720 000 ÷ 5 200), and the earlier value 1 282n is what a caller froze before (assert via two `getBatchUnitCost` calls around the record).
Commit `feat(db): export costing repositories, AC-09 test`.

### Task 4a: i18n — costing messages

**Files:** `packages/i18n/src/messages/{fr,ar,types}.ts`, `packages/i18n/src/costing-labels.test.ts`.
Keys: `nav.groups.costs` ("Coûts" / "التكاليف"), `nav.costsExpenses` ("Charges et frais" / "المصاريف والأعباء"); `production.batches.tabs.costs` ("Coûts" / "التكاليف"); `costs.components.{materials,care_materials,labour,care_labour,upstream_labour,overhead}` (fr: Matières, Matières d'entretien, Main-d'œuvre, Main-d'œuvre d'entretien, Main-d'œuvre criblage et mélange, Frais généraux); `costs.stages.{substrate,filling,sowing,care,overhead}`; `costs.batch.{title,total,cumulative,perSownSachet,perHealthy,lossEffect,sownSachets,healthy,pendingLabour,final,toDate,noHealthy,careRecords,contracts,overheadMonths,printSheet}`; `costs.expenses.{title,add,reverse,reason,month,category,amount,label,notes,source,reversed,importPayroll,empty}`; `costs.categories.{water,energy,fuel,equipment,rent,permanent_staff,transport,other}` (fr: Eau, Énergie, Carburant, Entretien du matériel, Loyer, Personnel permanent, Transport, Autre); `costs.sources.{manual,payroll}`; `costs.overhead.{title,pool,status,open,allocated,method,policyNone,preview,allocate,reopen,reopenReason,weight,share,amount,lines}`; `costs.methods.{per_sachet,per_batch_days}`; all `errors.costs.*` of Global Constraints with params where listed.
Test `costing-labels.test.ts`: `every costing key exists in fr and ar` (components, stages, categories, methods, errors.costs.* non-empty and different between ar and fr where not a number).
Commit `feat(i18n): costing messages`.

### Task 4b: Web — Coûts tab and expenses page

**Files:** `apps/web/src/server/costing.ts`, `apps/web/src/components/costing/{batch-costs-section,expenses-page,expense-dialog,reverse-expense-dialog,overhead-month-card,allocation-table,reopen-month-dialog}.tsx`, `apps/web/src/routes/_admin.costs.expenses.tsx`, `apps/web/src/components/production/batch-editor.tsx` (add the tab only), `apps/web/src/config/navigation.ts` (group "Coûts"). `routeTree.gen.ts` is regenerated by the orchestrator.

- Server functions (same pattern as `server/quality.ts`, bigint sent as strings): `getBatchCostFn({ batchId })`, `listExpensesFn({ month })`, `getOverheadMonthFn({ month })`, `createExpenseFn`, `reverseExpenseFn`, `importPayrollExpenseFn`, `previewOverheadFn({ month })`, `allocateOverheadFn({ month })`, `reopenOverheadFn({ month, reason })`; every write passes a client `requestId` (uuid per dialog open).
- Batch page tab "Coûts" (`value="costs"`), shown only when `stock.receive` or `reports.view.finance`: 6 component cards (amount + % of total), stage table with amount and running total (last row labelled "Coût final" when closed, "Coût à date" otherwise), counts and unit costs (cost per sown sachet, per healthy seedling, loss effect; "—" with `costs.batch.noHealthy` when null), pending labour notice, care records list with share %, overhead months list, contracts list.
- Expenses page `/costs/expenses`: month selector (default current Algeria month), month card (pool, by category, status badge, method from policy or "Répartition désactivée"), expense table (date, category, label, amount, source, by; reversed rows struck through with reason), "Ajouter" dialog (category select starting empty, label, amount parsed with `parseDZD`, notes), "Contre-passer" dialog (reason), "Importer les salaires du mois", allocation preview table (batch, species, weight, share %, amount) with "Répartir", "Rouvrir" dialog (reason). Write buttons only with `pricing.manage`.
- Nav: group `nav.groups.costs` with `nav.costsExpenses` → `/costs/expenses`, `anyPermission: ["stock.receive", "reports.view.finance"]`.
- Browser check (fr + ar, desktop + 390 px): enter the November expenses, reverse the 500,00 fuel, allocate → 6 050,00 / 4 033,33 / 2 016,67 DA; batch A tab shows 66 680,00 DA, 11,11 DA per sachet, 12,82 DA per healthy seedling; reopen with reason → expense form unlocked; production_manager does not see the tab nor the nav entry.

Commit `feat(web): batch costs tab and expenses page`.

### Task 5: Docs

**Files:** `docs/{fr,ar}/08-costing-wages.md` (components with real sources, upstream labour, expense log, overhead allocation with the November example, batch A example, unit costs, loss effect, top-ups excluded), `docs/{fr,ar}/04-data-model.md` (expenses, overhead_months, overhead_allocation_lines, care_record_batches checks/index, germination_counts.cancel_reason, note that 5b puts `unit_cost_snapshot` on delivery_items), `docs/{fr,ar}/05-states-transitions.md` (overhead month open ⇄ allocated, expense active → reversed, transition table rows), `docs/{fr,ar}/06-screens.md` (Coûts tab, expenses page), `docs/{fr,ar}/07-validation-rules.md` (new VR-CST-01..08: expense fields, append-only reversal, future month, month lock, eligibility, weights, largest remainder, payroll import), `docs/{fr,ar}/09-permissions.md` (cost reads `stock.receive` or `reports.view.finance`; expense writes `pricing.manage`), `docs/{fr,ar}/13-roadmap.md` (phase 5 "En cours", 5a done when merged). ar and fr mirror each other (`npm run docs:check`).
Commit `docs: phase 5a costing`.
