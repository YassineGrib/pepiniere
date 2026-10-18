# Phase 5c — Dashboard, Reports, Exports Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. **Execution:** every task is delegated to Antigravity via `.claude/skills/agy-delegate` (model `gemini-3.8-flash-high`, `--dangerously-skip-permissions`) in **write-only mode**: agy writes files, the orchestrator installs dependencies, generates migrations, runs every gate uncached (commit only when all pass), verifies in the browser (only while no job is writing files), commits and pushes `phase-5`. Each brief appends `.superpowers/briefs/LESSONS.txt`. User approval: "all recommended" (2026-10-17). Starts when 5b is merged (sales repositories exported from `@workspace/db`, `components/print/print-layout.tsx` exists).

**Goal:** Replace the CRM template dashboard and reports with real data: a permission-gated KPI dashboard (operations + commerce/finance, finance cards hidden without `reports.view.finance`), the 4 report groups of `02-functional-spec.md` § Rapports with period / species / batch / customer / worker filters, an Excel (`.xlsx`) export on every report table (numbers as numbers, right-to-left sheet in Arabic), the two remaining print documents (batch label, batch cost sheet), an automated reconciliation of the end-to-end scenario, a browser checklist for steps 1 to 11 in fr/ar on desktop/mobile, and the AC-15 backup-restore check.

**Architecture:** Pure rules in `packages/domain/src/reports/` (filter normalization and presets, rates in basis points, weighted unit cost, receivables ageing, sheet cell shaping). Read models in `packages/db/src/reports/{shared,production,workers,stock,finance,sales,agronomy,dashboard}.ts`: one transaction per call, aggregated SQL (`GROUP BY`), bounded period and row count, permission per group, restricted fields omitted. Web: shared `ReportTable` / `ReportFilters` / `ExportButton` in `components/reports/`, xlsx through `write-excel-file` loaded on click, report route with 4 tabs, dashboard KPI row and cards with `recharts` (already a dependency, through `@workspace/ui/components/chart`). Backup: PGlite `dumpDataDir` / `loadDataDir` round trip in a test plus `scripts/backup-check.mjs` (`pg_dump` / `pg_restore`) for PostgreSQL, sharing one reconciliation SQL file.

**Spec:** `docs/superpowers/specs/2026-10-17-phase-5-costing-sales-reports-design.md` §3, §6, §7, §8, §9, §10 (decisions 11, 12). Quote / delivery note / invoice prints were done in 5b (5b plan, "Print documents move from 5c into 5b"); 5c keeps the batch label and the batch cost sheet.

## Global Constraints

- **No new tables.** Reports read posted data only; nothing in 5c writes business rows. Only new indexes (Task 2) and no new permission key.
- **Money** is bigint centimes; sent to the web as strings; displayed with `formatDZD` (`66 680,00 DA`, `د.ج` in Arabic). Rates are integer **basis points** (`8 667` = 86,67 %) computed with `rateBp(n, d) = roundHalfAwayFromZero(n × 10 000 ÷ d)` (`null` when d ≤ 0). Unit costs use 5a `unitCost` / `roundHalfAwayFromZero`.
- **Report filter** (`normalizeReportFilter(input, today)`): `from` / `to` ISO dates, default first day of the current Algeria month .. today (`todayInAlgeria()`); `from > to` → `ValidationError({ to: "errors.field.range" })`; inclusive length > 366 days → `ValidationError({ to: "errors.reports.periodTooLong" }, { max: 366 })`; `to` may be in the future (expected seedlings). Optional ids `speciesId`, `batchId`, `customerId`, `employeeId`, `materialId`, `supplierId`: uuid or `""`/null → null, else `errors.field.reference`. Dates of timestamps (`posted_at`, `dispatched_at`) are compared as Algeria dates (`(ts at time zone 'Africa/Algiers')::date`).
- **Bounded queries:** every table is one aggregated query with `limit 2001`; the response keeps 2 000 rows and `truncated: true` when the 2 001st exists (`REPORT_ROW_LIMIT = 2000`). Batch cost rows call 5a `computeBatchCost` once per batch inside the same transaction, at most 200 batches (`truncated` beyond). No other per-row query (batched `inArray` lookups only).
- **Permissions per group** (`assertReportAccess(ctx, group)`, `PermissionDeniedError(<first key>)` otherwise):
  | Group | Access | Restricted fields |
  |---|---|---|
  | `production` | `reports.view.production` | none (no money) |
  | `workers` | `wages.view` or `wages.record` | amounts only with `canViewWagesMoney` (`wages.view`) |
  | `stock` | `reports.view.stock` | values / prices only with `canViewCosts` (`stock.receive` or `reports.view.finance`) |
  | `finance` | `reports.view.finance` | — |
  | `sales` | `reports.view.sales` or `reports.view.finance` | cost of sales, margin, margin % only with `reports.view.finance` (`canSeeMargin`) |
  | `agronomy` | `reports.view.agronomy` | none |
  Restricted fields are **omitted** from the server response (property absent), plus a `moneyVisible` / `valuesVisible` / `marginVisible` boolean for the UI. Ruling: spec §6.2 lists "Workers (`wages.view`)" and "amounts only with `canViewWagesMoney`", which only differ if `wages.record` also opens the report; so `wages.record` reads quantities without amounts. Group 4 of the spec ("financial and agronomic") is served by three read models (`finance`, `sales`, `agronomy`) shown in one tab, each section gated by its own key.
- **Dashboard sections** (`getDashboard`): each key is present only when allowed — `productionToday` (`reports.view.production` or `batch.create`), `batchesByStatus` (`reports.view.production`), `ordersToDeliver` (`sales.create` or `reports.view.sales`), `salesMonth` (`reports.view.sales`), `receivables` and `costMargin` (`reports.view.finance`). Existing cards keep their gating (low stock, expiring lots, late care); ready seedlings also show with `sales.create` or `reports.view.sales`.
- **Excel export** (decision 11): client-side from the rows already fetched for the table (same filter, same permission-filtered fields, so an export never contains a field the screen did not get). Library **`write-excel-file`** pinned to an exact version (`npm view write-excel-file version`, published ≥ 2 weeks ago, no caret), loaded with dynamic `import()` on click so it stays out of the main bundle. Why: browser-native (no Node polyfills, small, one dependency), writes typed cells with number formats and an RTL sheet option; `exceljs` is ~1 MB with Node stream polyfills, and SheetJS's maintained build is only distributed from its own CDN tarball (not the npm registry, cannot be audited by `npm audit`). Cells: money → number `centimes ÷ 100` with format `#,##0.00`; integers `#,##0`; rates → number `bp ÷ 10 000` with format `0.00%`; dates → `Date` with format `dd/mm/yyyy`; text as text; header row bold with the column labels in the viewer locale; sheet `rightToLeft` when the locale is `ar` (check the option name in the pinned version's README; the browser check opens `xl/worksheets/sheet1.xml` and finds `rightToLeft="1"`). File name `<group>-<section>-<from>_<to>.xlsx` (ASCII, e.g. `production-batches-2026-10-01_2026-11-30.xlsx`). A truncated table exports its 2 000 rows and the button shows the truncation notice.
- **PDF** only for documents through browser print (`window.print()`, A4 print CSS, `dir="rtl"` in Arabic), reusing 5b `PrintLayout`. No report PDF (spec §1 out of scope).
- **Template code is deleted**, not hidden: the files listed in Tasks 5b and 5c are removed and `rg -n "Total Leads|Open Deals|Pipeline|Won Revenue|Deal velocity|Top regions" apps/web/src` returns nothing.
- **Responsive (AC-15, AC-18):** tables sit in an `overflow-x-auto` container inside their card (no page-level horizontal scroll at 390 px, 16 px gutters), filters stack on mobile, KPI row `grid-cols-2` on mobile and `xl:grid-cols-4`; logical properties only (`ms-`/`me-`/`text-start`), charts mirror in RTL (`reversed` x-axis when `dir="rtl"`).
- **Error keys (ar+fr):** `errors.reports.periodTooLong` (`{max}`); field errors reuse `errors.field.date|range|reference`; permission errors reuse the existing permission messages.
- Strict TS (no unused, no `!`, guard `.returning()[0]`), case-insensitive comparisons in SQL only, batched reference checks, bigint as strings on the web, never swallow option-loading errors (`.superpowers/briefs/LESSONS.txt`).
- Gates (uncached) as usual: `npm run typecheck`, `npm run lint`, `npm test -- --force`, `npm run docs:check`, `npm run test:scripts`; commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. `reports reconcile with the source repositories` — on the report scenario (Task 2 fixture): batch A in the finance report = `getBatchCost` (6 668 000n, 12,82 DA per healthy seedling); sales by customer margin = 5b `computeMargin({ customerId })` = 12 535 200n; receivables balance = `loadCustomerBalances` = 4 912 500n; production healthy 5 200 = Σ approved checks; nursery on hand 1 200 = Σ nursery movements; workers total 33 300,00 DA = Σ approved `labor_entries` (amount + bonus).
2. `restricted fields are absent, not empty` — viewer: stock values absent, sales margin absent, finance and workers refused; `sales` role: revenue present, `costOfSales`/`margin` absent; `["wages.record"]` clerk: worker quantities present, amounts absent; `stock_manager` dashboard has none of the commerce/finance keys. Check with `"margin" in row === false`, not `row.margin === undefined`.
3. `bounded and isolated` — 367-day period refused (`errors.reports.periodTooLong` max 366); 2 001 rows → 2 000 + `truncated`; batch cost loop capped at 200; tenant B sees empty tables and zero KPIs on tenant A data; no query outside `runAsTenant`.
4. `Excel cells are typed` — 66 680,00 DA exports as the number `66680` with `#,##0.00`; 86,67 % as `0.8667` with `0.00%`; `2026-10-05` as a date; Arabic export has `rightToLeft="1"` and Arabic headers; nothing exported that the screen did not receive.
5. `restored backup reconciles` — PGlite dump → fresh instance: reconciliation result identical, `getBatchCost` still 6 668 000n, RLS still isolates tenant B, append-only triggers still refuse `UPDATE customer_payments`.
6. `template code is gone` — the 20 template files are deleted, no import of them remains, the dashboard header and reports page are translated (no English literal), and the grep above is empty.

---

## Parallel execution

| Wave | Tasks (run concurrently, disjoint files) | Needs |
|---|---|---|
| 1 | **T1** domain report rules · **T2** db report shared + indexes + scenario fixture · **T6** i18n · **T7** docs · **T8** backup/restore (AC-15) | spec + this plan; 5b merged |
| 2 | **T3a** production + workers reports · **T3b** stock + agronomy reports · **T3c** finance + sales reports · **T3d** dashboard read model · **T5a** web report kit + xlsx · **T5d** web batch label + cost sheet prints | T1, T2, T6 merged (T3x use only T2's `shared.ts` and fixture, never another T3 file; T5a/T5d only need T1 `sheet.ts` and T6 keys) |
| 3 | **T3e** db exports + scenario reconciliation test · **T5b** web reports pages · **T5c** web dashboard | T3a–T3d, T5a merged (T5b/T5c only need the T3 signatures below; the orchestrator merges T3e first) |
| 4 | **T9** end-to-end browser checklist (orchestrator, no repo files) | everything merged |

File ownership is exclusive per task (listed under **Files**). `packages/domain/src/index.ts` belongs to T1; `packages/db/src/schema.ts` and `packages/db/src/reports/{shared,test-fixtures}.ts` to T2; `packages/db/src/client.ts` to T8; `packages/db/src/index.ts` to T3e; `packages/i18n/src/messages/*` to T6; `apps/web/package.json` to T5a; `apps/web/src/config/navigation.ts` to T5b; `apps/web/src/server/quality.ts` to T5c. Web tasks must not add message keys; if one is missing they report it and the orchestrator adds it. Wave 2 db tasks seed through T2's `seedReportScenario` and direct `asAdmin` inserts, never through another T3 file.

---

### Task 1: Domain — report rules

**Files:** `packages/domain/src/reports/{filters,rates,ageing,sheet,index}.ts` + `{filters,rates,ageing,sheet}.test.ts`; `packages/domain/src/index.ts` (add `export * from "./reports/index.ts"`).

API:
```ts
// filters.ts
export const REPORT_MAX_DAYS = 366
export const REPORT_ROW_LIMIT = 2000
export type ReportFilter = { from: string; to: string; speciesId: string | null; batchId: string | null; customerId: string | null;
  employeeId: string | null; materialId: string | null; supplierId: string | null }
export function normalizeReportFilter(input: unknown, today: string): ReportFilter // rules in Global Constraints
export const PERIOD_PRESETS = ["this_month", "last_month", "this_year", "last_12_months"] as const
export type PeriodPreset = (typeof PERIOD_PRESETS)[number]
export function periodPreset(preset: PeriodPreset, today: string): { from: string; to: string }
export function daysInclusive(from: string, to: string): number // 2026-01-01 → 2026-12-31 = 365
export function monthsInPeriod(from: string, to: string): string[] // ["2026-11", "2026-12"]

// rates.ts
export function rateBp(numerator: number | bigint, denominator: number | bigint): number | null
export function weightedUnitCost(rows: ReadonlyArray<{ total: bigint; healthy: number }>): bigint | null
// Σ total ÷ Σ healthy over rows with healthy > 0 (rows with 0 are excluded from both sums), rounded; null when none

// ageing.ts
export const AGEING_BUCKETS = ["d0_30", "d31_60", "d61_90", "d90_plus"] as const
export type AgeingBucket = (typeof AGEING_BUCKETS)[number]
export function daysBetween(from: string, to: string): number // to − from, may be negative
export function ageingBucket(dueDate: string, today: string): AgeingBucket // days overdue ≤ 30 (incl. not yet due) → d0_30, ≤ 60, ≤ 90, else d90_plus
export function ageReceivables(invoices: ReadonlyArray<{ customerId: string; dueDate: string; open: bigint }>, today: string):
  Map<string, Record<AgeingBucket, bigint> & { overdueCount: number }> // open ≤ 0 ignored; overdue = dueDate < today

// sheet.ts
export type SheetColumnKind = "text" | "int" | "decimal" | "money" | "rate" | "date"
export type SheetColumn = { key: string; header: string; kind: SheetColumnKind; width?: number }
export type SheetCell =
  | { type: "string"; value: string; bold?: boolean }
  | { type: "number"; value: number; format: "#,##0" | "#,##0.00" | "#,##0.###" | "0.00%" }
  | { type: "date"; value: Date; format: "dd/mm/yyyy" }
  | null
export function toSheetRows(columns: readonly SheetColumn[], rows: ReadonlyArray<Record<string, unknown>>): SheetCell[][]
// first row = headers (bold strings); money: bigint | numeric string centimes → Number(c) / 100 (RangeError beyond Number.MAX_SAFE_INTEGER);
// int: number | numeric string; decimal: number | "1234.5" (dot) → "#,##0.###"; rate: bp → bp / 10 000 "0.00%";
// date: "YYYY-MM-DD" → new Date(Date.UTC(y, m − 1, d)); null / undefined / "" → null; unknown kind value type → String(value)
export function sheetFileName(group: string, section: string, from: string, to: string): string
// lowercase ASCII, non [a-z0-9-] → "-": ("production", "batches", "2026-10-01", "2026-11-30") → "production-batches-2026-10-01_2026-11-30.xlsx"
```

Tests (exact names):
- `filters.test.ts`: `default period is the current month to date` (today 2026-12-20, `{}` → 2026-12-01..2026-12-20, ids null); `a full year is accepted` (2026-01-01..2026-12-31 → 365 days); `periods over 366 days are refused` (2025-12-01..2026-12-31 → `errors.reports.periodTooLong` max 366); `from after to is refused` (errors.field.range on `to`); `bad dates and ids are refused` ("2026-02-30" → errors.field.date; speciesId "abc" → errors.field.reference; "" → null); `presets` (today 2026-12-20: this_month 2026-12-01..2026-12-20, last_month 2026-11-01..2026-11-30, this_year 2026-01-01..2026-12-20, last_12_months 2025-12-21..2026-12-20; today 2026-03-31 last_month → 2026-02-01..2026-02-28); `months in period` (2026-11-15..2027-01-03 → ["2026-11","2026-12","2027-01"]).
- `rates.test.ts`: `rates in basis points` (5 400 / 6 000 → 9 000; 5 200 / 6 000 → 8 667; 800 / 6 000 → 1 333; 12 535 200n / 17 550 000n → 7 143; 1 / 0 → null; 0 / 5 → 0); `weighted unit cost ignores batches without healthy seedlings` ([6 668 000n / 5 200, 1 500 000n / 0] → 1 282n; [] → null; [1 000n / 3, 2 000n / 3] → 500n).
- `ageing.test.ts`: `ageing buckets` (due 2026-12-01: today 2026-11-20 → d0_30; 2026-12-31 (30) → d0_30; 2027-01-01 (31) → d31_60; 2027-01-30 (60) → d31_60; 2027-03-01 (90) → d61_90; 2027-03-02 (91) → d90_plus); `receivables per customer` (C1 FAC-1 open 5 362 500n due 2026-12-01 + FAC-2 open 6 817 500n due 2027-01-10, today 2027-01-15 → d31_60 5 362 500n, d0_30 6 817 500n, overdueCount 2; open 0n ignored); `days between` (2026-12-01 → 2027-01-15 = 45).
- `sheet.test.ts`: `money becomes a number with two decimals` ("6668000" → 66 680, `#,##0.00`; 6 668 000n same); `rates become percentages` (8 667 → 0.8667, `0.00%`); `dates become dates` ("2026-10-05" → Date.UTC(2026, 9, 5)); `headers come first and empty values stay empty` (header bold, null → null, "" → null); `quantities` (int 6 000 → 6000 `#,##0`; decimal "1234.5" → 1234.5 `#,##0.###`); `huge money is refused` (RangeError); `file names are ASCII` (above example; section "Coûts lots" → "co-ts-lots").

Commit `feat(domain): report filters, rates, receivables ageing and sheet cells`.

### Task 2: DB — report shared helpers, indexes, scenario fixture

**Files:** `packages/db/src/reports/shared.ts`, `packages/db/src/reports/test-fixtures.ts`, `packages/db/src/reports/fixtures.test.ts`, `packages/db/src/schema.ts` (indexes only), `packages/db/migrations/0042_report_indexes.sql` (generated by the orchestrator, agy does not write it).

Indexes (add each only if no index with the same leading columns exists; list what was skipped in the report): `batch_operations (tenant_id, op_date)`, `labor_entries (tenant_id, work_date)`, `deliveries (tenant_id, delivery_date)`, `invoices (tenant_id, due_date)`, `nursery_stock_movements (tenant_id, type, posted_at)`, `sales_returns (tenant_id, return_date)`, `expenses (tenant_id, month)`.

`shared.ts`:
```ts
export type ReportGroup = "production" | "workers" | "stock" | "finance" | "sales" | "agronomy"
export type ReportTable<T> = { rows: T[]; truncated: boolean }
export function assertReportAccess(ctx: TenantContext, group: ReportGroup): void // table in Global Constraints
export function canReadReport(ctx: TenantContext, group: ReportGroup): boolean
export function toReportTable<T>(rows: T[]): ReportTable<T> // rows fetched with limit REPORT_ROW_LIMIT + 1
export function algeriaDate(column: SQL | AnyPgColumn): SQL<string> // (col at time zone 'Africa/Algiers')::date
export async function withReportTx<T>(db: Db, ctx: TenantContext, group: ReportGroup, input: unknown,
  fn: (tx: Tx, filter: ReportFilter) => Promise<T>): Promise<T & { filter: ReportFilter }>
// assertReportAccess → normalizeReportFilter(input, todayInAlgeria()) → runAsTenant(db, ctx, null, …); one transaction
export type SpeciesRef = { speciesId: string; speciesNameAr: string; speciesNameFr: string }
export type LossCauseRow = { cause: "disease" | "drought" | "pests" | "damage" | "other"; source: "quality" | "nursery" | "return"; qty: number }
export async function loadLossCauses(tx: Tx, ctx: TenantContext, filter: ReportFilter): Promise<LossCauseRow[]>
// one query each: quality_check_losses of approved checks with check_date in period (source quality); nursery `loss` movements
// posted in period (source nursery, cause read from `reason` as phase 4b stores it — check nursery-stock/posting.ts;
// reason `return:<cause>` → source return; unknown text → other); qty = Σ |qty|; species / batch filters; ordered by qty desc
```

`test-fixtures.ts` (owned by T2, read-only for T3a–T3e; time is faked with `vi.setSystemTime(new Date("2026-12-20T10:00:00+01:00"))` by the caller before seeding, like `costing/ac09.test.ts`):
- `seedReportScenario(testDb)` → `{ ctx: { A, B, accountant, viewer, sales, stockManager, agronomist, wagesClerk }, batchA, batchB, batchC, speciesId, bedLocationId, customerId, orderIds: { cmd1, cmd2 }, deliveryIds: { bl1, bl2 }, invoiceId, workers: { w1, w2, w3 } }` (`wagesClerk` = tenant A with `["wages.record"]` only, `sales`/`agronomist` = default roles). Steps:
  1. `seedCostingTenant`; `seedBatchA(A, { skipOverhead: true })` (batch A Pin d'Alep: filling 2026-10-05 6 000 good + 100 damaged, sowing 2026-10-06 6 000, care 2026-10-20, approved checks 3 200 + 2 000 healthy on one bed; batch B: filling 2026-11-15 4 000, sowing 2026-11-16 4 000, growing); `seedSownBatch` C (`NUR-2026-00011`, 2 000 sown 2026-09-01, closed 2026-11-10); `seedStandardNovemberExpenses`; real `allocateOverhead({ month: "2026-11" })` → A 605 000n, B 403 333n, C 201 667n (AC-09 state, batch A total 6 668 000n).
  2. Germination on A through the real repositories: count 2026-10-20, `full`, inspected 6 000, germinated 5 400, approved.
  3. Nursery loss on A: `postNurseryStock` loss of 100 at the bed with cause `drought` (on hand 5 100).
  4. Commerce on A with the 5b fixtures: customer "Conservation des forêts de Blida" (administration); CMD-2026-00001 dated 2026-12-01, 4 000 @ 4 500n reserved on the bed; BL-2026-00001 2 500 dispatched 2026-12-01 snapshot 1 282n; BL-2026-00002 1 500 dispatched 2026-12-05 snapshot 1 292n; FAC-2026-00001 for BL-1, cash, 2026-12-01, totals 11 250 000n / 0n / 112 500n / 11 362 500n; payment 6 000 000n allocated to FAC-1; real `createReturn` of 100 plants from BL-1 on 2026-12-10, policy `stock`, back to the bed, credit default 450 000n; CMD-2026-00002 dated 2026-12-15, 500 @ 4 500n confirmed and reserved on the bed. End state of the bed: on hand 1 200, reserved 500, available 700.
  5. Care schedules on A (direct inserts: one care program with one step): irrigation due 2026-12-05 `done` (linked to a care record), irrigation due 2026-12-10 `due` (late on 2026-12-20), irrigation due 2026-12-12 `skipped` (reason "pluie"), fertilization due 2026-12-28 `due`.
  6. Tenant B: one species and one empty batch only.

Tests `fixtures.test.ts`: `report scenario seeds the reconciled state` — `getBatchCost(A)` total 6 668 000n, perHealthy 1 282n; bed on hand 1 200, reserved 500; `loadCustomerBalances` 4 912 500n; `computeMargin({ customerId })` revenue 17 550 000n, cost 5 014 800n, margin 12 535 200n. `report access follows the group keys` — `canReadReport` for viewer: production/stock/sales/agronomy true, finance/workers false; sales: sales true, finance false; wagesClerk: workers true; stockManager: stock true, production false; accountant: all true. `report tables flag truncation` — 2 001 items → 2 000 rows + truncated; 2 000 → not truncated. `loss causes by source` — period 2026-12-01..2026-12-31 → [nursery drought 100]; a `return:damage` loss of 20 (asAdmin movement) → source return, cause damage, 20; a quality check with 30 `pests` losses approved in the period → source quality.

Commit `feat(db): report access helpers, report indexes and scenario fixture`.

### Task 3a: DB — production and workers reports

**Files:** `packages/db/src/reports/{production,workers}.ts`, `packages/db/src/reports/{production,workers}.test.ts`.

```ts
// production.ts
export type ProductionBatchRow = SpeciesRef & { batchId: string; batchNumber: string; status: BatchStatus; plannedSachets: number;
  filledGood: number; filledDamaged: number; sown: number; resown: number; germinated: number | null; germinationBp: number | null;
  healthy: number; yieldBp: number | null; readyIn: number; onHand: number; expectedReadyDate: string | null; lateDays: number | null }
export type ProductionDayRow = { date: string; filledGood: number; filledDamaged: number; sown: number }
export type ProductionSpeciesRow = SpeciesRef & { batches: number; planned: number; sown: number; germinated: number; healthy: number;
  readyIn: number; germinationBp: number | null; yieldBp: number | null }
export type ProductionReport = { filter: ReportFilter; batches: ReportTable<ProductionBatchRow>; days: ReportTable<ProductionDayRow>;
  species: ReportTable<ProductionSpeciesRow>; statuses: Array<{ status: BatchStatus; count: number }>; late: ReportTable<ProductionBatchRow>;
  lossCauses: LossCauseRow[] } // LossCauseRow and loadLossCauses come from T2's shared.ts
export async function getProductionReport(db: Db, ctx: TenantContext, input: unknown): Promise<ProductionReport>
```
Rules: rows = batches with a posted filling or sowing whose `op_date` ∈ period (species / batch filters); quantity columns sum posted operations in the period (`resowing = true` → `resown`); `germinated` = the figure rule of `quality/germination.ts` `getBatchGerminatedFigure` (approved counts, `coalesce(estimated_germinated, germinated)`), applied with one grouped query; `germinationBp = rateBp(germinated, sown)`; `healthy` = Σ `coalesce(estimated_healthy, healthy)` of approved checks; `yieldBp = rateBp(healthy, sown)`; `readyIn` = Σ `ready_in` movements; `onHand` = Σ `nursery_stock.on_hand`; days = per `op_date`; `statuses` = counts of all non-cancelled batches (not period-bound); `late` = batches with `expected_ready_date < today` and status ∈ {in_production, growing, quality_review}, `lateDays = today − expected_ready_date`; loss causes = `loadLossCauses` (T2).

```ts
// workers.ts
export type WorkerLabourRow = { employeeId: string; employeeName: string; task: string; entries: number; quantity: string;
  amount?: bigint; bonus?: bigint; total?: bigint }
export type WorkersReport = { filter: ReportFilter; moneyVisible: boolean;
  byWorker: ReportTable<{ employeeId: string; employeeName: string; payType: string; entries: number; amount?: bigint; bonus?: bigint; total?: bigint; topUps?: bigint }>;
  byTask: ReportTable<{ task: string; entries: number; quantity: string; total?: bigint }>;
  byWorkerTask: ReportTable<WorkerLabourRow>;
  byBatch: ReportTable<{ batchId: string; batchNumber: string; entries: number; total?: bigint }>;
  payroll: ReportTable<{ month: string; employeeId: string; employeeName: string; status: string; gross?: bigint; net?: bigint }>;
  balances: ReportTable<{ employeeId: string; employeeName: string; balanceDue?: bigint }>;
  pendingApproval: { entries: number; total?: bigint } }
export async function getWorkersReport(db: Db, ctx: TenantContext, input: unknown): Promise<WorkersReport>
```
Rules: approved `labor_entries` with `work_date` ∈ period (employee filter); quantity = Σ of the entry quantity column as the labour list exposes it (decimal string); total = amount + bonus; top-ups as computed by `wages/piece.ts` `getPieceStatement` for the period (one grouped query, same rule); byBatch = entries with `source_type = 'operation'` mapped to their batch (one join); payroll = `payroll_months` with month ∈ `monthsInPeriod`; balances = `calculatePieceBalance(tx, ctx, employeeId)` for active employees (≤ 500, else truncated); draft entries counted in `pendingApproval` only. Without `canViewWagesMoney` every money property is absent.

Tests `production.test.ts` (`seedReportScenario`, time 2026-12-20):
- `batches of the period with germination and yield` — period 2026-10-01..2026-11-30 → A: filled 6 000 good / 100 damaged, sown 6 000, germinated 5 400, germination 9 000 bp, healthy 5 200, yield 8 667 bp, readyIn 5 200, onHand 1 200; B: filled 4 000, sown 4 000, germinated null, healthy 0, yield 0; C absent.
- `sachets filled and sown per day` — same period → 2026-10-05 6 000 / 100 / 0, 2026-10-06 0 / 0 / 6 000, 2026-11-15 4 000 / 0 / 0, 2026-11-16 0 / 0 / 4 000.
- `production by species` — Pin d'Alep: batches 2, sown 10 000, healthy 5 200, yield 5 200 bp.
- `species and batch filters` — batchId = B → only B; speciesId of tenant B's species → empty.
- `batches by status` — ready 1, growing 1, closed 1 (C).
- `late batches` — B `expected_ready_date` 2026-12-01 (asAdmin) → late, lateDays 19; A ready → not late.
- `losses by cause` — period 2026-12-01..2026-12-31 → nursery drought 100.
- `production report needs reports.view.production` — sales role → PermissionDeniedError reports.view.production; viewer ok; 367-day period → errors.reports.periodTooLong.
- `tenant B sees an empty production report`.

Tests `workers.test.ts` (period 2026-01-01..2026-12-31):
- `labour by worker` — W1 22 800,00 DA (sieving 4 800,00 + filling 12 000,00 + sowing 6 000,00), W2 5 250,00 (mixing 4 000,00 + care 1 250,00), W3 5 250,00; total 33 300,00 DA = Σ approved `labor_entries` amount + bonus (asserted by a direct SQL sum).
- `labour by task` — sieving 4 800,00, mixing 8 000,00, filling 12 000,00, sowing 6 000,00, care task (as seeded) 2 500,00.
- `labour cost per batch` — batch A 18 000,00 DA (filling + sowing entries).
- `amounts hidden without wages.view` — wagesClerk: rows present, `"total" in row === false`, `moneyVisible` false; viewer → PermissionDeniedError wages.view.
- `draft labour is pending, not counted` — one draft entry 1 000,00 → byWorker unchanged, pendingApproval 1 entry / 1 000,00.
- `tenant B sees an empty workers report`.

Commit `feat(db): production and workers reports`.

### Task 3b: DB — stock and agronomy reports

**Files:** `packages/db/src/reports/{stock,agronomy}.ts`, `packages/db/src/reports/{stock,agronomy}.test.ts`.

```ts
// stock.ts
export type StockReport = { filter: ReportFilter; valuesVisible: boolean;
  balances: ReportTable<{ materialId: string; materialName: string; baseUnit: string; qty: string; minStock: string | null; low: boolean; value?: bigint }>;
  totalValue?: bigint;
  consumption: ReportTable<{ materialId: string; materialName: string; baseUnit: string; qtyOut: string; movements: number; value?: bigint }>;
  movements: ReportTable<{ id: string; date: string; materialName: string; lotCode: string | null; locationName: string; type: string;
    qty: string; value?: bigint; refType: string | null }>;
  purchases: ReportTable<{ supplierId: string; supplierName: string; purchases: number; lastOrderedAt: string; ordered?: bigint; received?: bigint }>;
  lowStock: ReportTable<{ materialId: string; materialName: string; qty: string; minStock: string }>;
  expiringLots: ReportTable<{ lotId: string; lotCode: string; materialName: string; expiresOn: string; daysLeft: number; qty: string }> }
export async function getStockReport(db: Db, ctx: TenantContext, input: unknown): Promise<StockReport>
```
Rules: balances per material (all locations, current, material filter) with value from the valuation rule `stock/reads.ts` `listBalances` uses (same policy `costing.valuation`); consumption = Σ outgoing posted movements (qty < 0, reversals netted by `ref_type`/`ref_id`) dated in period, ordered by value desc when visible else qty desc; movements in period (material / lot filters, newest first); purchases by supplier ordered in period (`ordered_at`), ordered = Σ qty × unit price + transport, received = Σ received lines value; low stock = `listLowStock` rule; expiring lots = lots with on hand > 0 expiring ≤ 30 days after today (expired included, negative `daysLeft`). Quantities in the material base unit as strings (web formats with `formatStockNumber`).

```ts
// agronomy.ts
export type AgronomyReport = { filter: ReportFilter;
  germination: ReportTable<SpeciesRef & { batchId: string; batchNumber: string; sown: number; germinated: number | null; germinationBp: number | null;
    healthy: number; yieldBp: number | null; lossBp: number | null }>;
  care: ReportTable<{ type: "irrigation" | "fertilization" | "treatment" | "weeding" | "root_pruning"; done: number; skipped: number; late: number;
    upcoming: number; completionBp: number | null }>;
  losses: LossCauseRow[];
  readyAndExpected: ReportTable<SpeciesRef & { onHand: number; reserved: number; available: number; expected: number; expectedBatches: number }> }
export async function getAgronomyReport(db: Db, ctx: TenantContext, input: unknown): Promise<AgronomyReport>
```
Rules: germination rows = batches with an initial sowing ≤ `to` and status ∉ {draft, planned, cancelled}; `lossBp = rateBp(sown − healthy, sown)` when healthy > 0 else null; care = `care_schedules` with effective date `coalesce(postponed_to, due_date)` ∈ period: done, skipped, late (status ∈ {due, postponed} and effective date < today), upcoming (≥ today), `completionBp = rateBp(done, done + late)`; losses = `loadLossCauses` (T2); ready = `nursery_stock` per species, available = Σ max(0, on_hand − reserved) over active non-quarantine cells (5b rule); expected = Σ sown of batches in {in_production, growing, quality_review} with `expected_ready_date` ∈ period.

Tests `stock.test.ts`:
- `balances and valuation` — bags: qty 9 900, value 1 485 000n (14 850,00 DA at 1,50 DA) for owner and stock_manager; viewer: same qty, `"value" in row === false`, `totalValue` absent, `valuesVisible` false.
- `most consumed materials` — period 2026-10-01..2026-11-30: bags qtyOut 10 100 (6 100 + 4 000); fertilizer 25 kg.
- `movements by lot` — `materialId` = seeds → only seed movements, newest first.
- `purchases by supplier` — separate tenant via `seedCostingTenant`: supplier "Sarl Agro-Sahel", one purchase of 1 000 bags at 1,60 DA ordered 2026-11-02 and fully received through the purchasing repositories → purchases 1, ordered 160 000n, received 160 000n; viewer sees the supplier row without amounts.
- `low stock and expiring lots` — bags `min_stock` 10 000 (asAdmin) → low; seed lot expiry set to 2027-01-10 (asAdmin) → daysLeft 21 on 2026-12-20.
- `stock report needs reports.view.stock` — sales → PermissionDeniedError reports.view.stock; tenant B empty.

Tests `agronomy.test.ts`:
- `germination and loss rates per batch` — A: 9 000 bp, yield 8 667 bp, loss 1 333 bp; B: healthy 0 → loss null.
- `care done versus late` — period 2026-12-01..2026-12-31, today 2026-12-20 → irrigation done 1, skipped 1, late 1, upcoming 0, completion 5 000 bp; fertilization upcoming 1.
- `ready and expected seedlings` — Pin d'Alep onHand 1 200, reserved 500, available 700; B `expected_ready_date` 2027-02-01 (asAdmin), period 2026-12-01..2027-03-31 → expected 4 000, expectedBatches 1.
- `agronomy report needs reports.view.agronomy` — sales → PermissionDeniedError reports.view.agronomy; agronomist and viewer ok; tenant B empty.

Commit `feat(db): stock and agronomy reports`.

### Task 3c: DB — finance and sales reports

**Files:** `packages/db/src/reports/{finance,sales}.ts`, `packages/db/src/reports/{finance,sales}.test.ts`. Uses `computeBatchCost` (`../costing/batch-cost.ts`), `loadCustomerBalances` / `loadInvoiceAllocated` (`../sales/shared.ts`), domain `salesMargin`, `invoicePayState`, `ageReceivables`, `netExpenseTotal` rule.

```ts
// finance.ts
export type BatchCostRow = SpeciesRef & { batchId: string; batchNumber: string; status: BatchStatus; components: Record<CostComponent, bigint>;
  total: bigint; sown: number; healthy: number; perSownSachet: bigint | null; perHealthy: bigint | null; final: boolean }
export type FinanceReport = { filter: ReportFilter;
  batchCosts: ReportTable<BatchCostRow>;
  speciesCosts: ReportTable<SpeciesRef & { batches: number; batchesWithHealthy: number; total: bigint; healthy: number; perHealthy: bigint | null }>;
  overheadByCategory: ReportTable<{ month: string; category: ExpenseCategory; net: bigint }>;
  overheadMonths: ReportTable<{ month: string; status: "open" | "allocated"; pool: bigint; allocated: bigint; unallocated: bigint }>;
  receivables: ReportTable<{ customerId: string; customerName: string; d0_30: bigint; d31_60: bigint; d61_90: bigint; d90_plus: bigint;
    credits: bigint; balance: bigint; overdueCount: number }>;
  receivablesTotal: { open: bigint; credits: bigint; balance: bigint } }
export async function getFinanceReport(db: Db, ctx: TenantContext, input: unknown): Promise<FinanceReport>
```
Rules: batch costs are **live, cumulative to today**; the period selects batches with an initial sowing ≤ `to` and (`closed_at` null or Algeria date ≥ `from`), status ∉ {draft, planned, cancelled}, ordered by number, ≤ 200; `speciesCosts.perHealthy = weightedUnitCost`; overhead net per month × category = rows that are not reversals and not reversed (same rule as 5a `netExpenseTotal`); month status from `overhead_months` (no row → `open`), allocated = Σ lines of an `allocated` month, unallocated = net − allocated (period cost, also when `costing.overhead_allocation = none`); receivables are **as of today** (not period-bound, customer filter applies): per customer the open amount of each `issued` invoice (total − non-reversed allocations) aged with `ageReceivables`, `credits` = unallocated payments + return credits, balance = Σ buckets − credits (equals `loadCustomerBalances`).

```ts
// sales.ts
export type SalesAggRow = { ordered: number; dispatched: number; returned: number; netQty: number; revenue: bigint;
  costOfSales?: bigint; margin?: bigint; marginBp?: number | null }
export type SalesReport = { filter: ReportFilter; marginVisible: boolean;
  byCustomer: ReportTable<SalesAggRow & { customerId: string; customerName: string; segment: CustomerSegment }>;
  bySpecies: ReportTable<SalesAggRow & SpeciesRef>;
  byBatch: ReportTable<SalesAggRow & SpeciesRef & { batchId: string; batchNumber: string }>;
  orders: ReportTable<{ orderId: string; number: string; orderDate: string; customerName: string; status: OrderStatus; qty: number;
    dispatched: number; remaining: number; total: bigint }>;
  totals: SalesAggRow }
export async function getSalesReport(db: Db, ctx: TenantContext, input: unknown): Promise<SalesReport>
```
Rules: `ordered` = Σ qty of non-cancelled orders with `order_date` in period; `dispatched` = Σ `delivery_items.qty` of deliveries dispatched/delivered with `delivery_date` in period; `returned` = Σ return item qty with `return_date` in period; revenue = dispatched × unit_price − returned × return item unit_price; cost of sales = Σ qty × snapshot − Σ returned × copied snapshot (5b margin rule, `salesMargin`); `marginBp = rateBp(margin, revenue)`; orders = orders dated in period with remaining = Σ (qty − dispatched) for open orders (0 when delivered / closed short / cancelled).

Tests `finance.test.ts` (time 2026-12-20 unless stated):
- `batch costs match the batch cost read model` — period 2026-10-01..2026-12-31 → A components materials 3 315 000n, care_materials 450 000n, labour 1 800 000n, care_labour 150 000n, upstream_labour 348 000n, overhead 605 000n, total 6 668 000n, perSown 1 111n, perHealthy 1 282n; every row equals `computeBatchCost` for that batch; C (closed 2026-11-10) present, `final` true; period 2026-12-01..2026-12-31 → C absent.
- `cost per healthy seedling by species` — Pin d'Alep: batchesWithHealthy 1, perHealthy 1 282n (B, without healthy seedlings, counted in `batches` and `total` only).
- `overhead by month and category` — November: water 120 000n, energy 180 000n, fuel 60 000n (the reversed 500,00 nets to 0), permanent_staff 850 000n; month allocated, pool 1 210 000n, allocated 1 210 000n, unallocated 0n; a December rent expense of 5 000,00 → December open, net 500 000n, unallocated 500 000n.
- `receivables ageing` — time 2027-01-15: FAC-1 open 5 362 500n in d31_60 (45 days), credits 450 000n, balance 4 912 500n = `loadCustomerBalances`, overdueCount 1; time 2026-12-20 → d0_30.
- `finance report needs reports.view.finance` — viewer and sales → PermissionDeniedError reports.view.finance; accountant ok; tenant B empty.
- `batch cost rows are capped` — 201 eligible batches (seedSownBatch loop, asAdmin) → 200 rows, truncated.

Tests `sales.test.ts` (period 2026-12-01..2026-12-31):
- `sales and margin by customer` — Conservation des forêts de Blida: ordered 4 500, dispatched 4 000, returned 100, netQty 3 900, revenue 17 550 000n, cost 5 014 800n, margin 12 535 200n, marginBp 7 143; equals `computeMargin({ customerId })`.
- `sales by species and batch` — Pin d'Alep / batch A same figures.
- `orders to deliver in the period` — CMD-2026-00001 delivered, remaining 0; CMD-2026-00002 confirmed, qty 500, remaining 500, total 2 250 000n.
- `period follows dispatch and return dates` — 2026-12-02..2026-12-31 → dispatched 1 500, returned 100, revenue 6 300 000n, cost 1 809 800n (1 938 000 − 128 200), margin 4 490 200n.
- `margin hidden without finance` — sales role and viewer: revenue present, `"margin" in row === false`, `"costOfSales" in row === false`, `marginVisible` false; accountant sees them; stock_manager → PermissionDeniedError reports.view.sales; tenant B empty.

Commit `feat(db): finance and sales reports`.

### Task 3d: DB — dashboard read model

**Files:** `packages/db/src/reports/dashboard.ts`, `packages/db/src/reports/dashboard.test.ts`.

```ts
export type DashboardData = {
  today: string
  productionToday?: { filledGood: number; filledDamaged: number; sown: number; batches: number }
  batchesByStatus?: { in_production: number; growing: number; quality_review: number; ready: number }
  ordersToDeliver?: { count: number; remainingQty: number; oldest: Array<{ orderId: string; number: string; customerName: string; orderDate: string; remaining: number }> } // 5 oldest
  salesMonth?: { month: string; dispatchedQty: number; returnedQty: number; revenue: bigint; previousRevenue: bigint;
    lastSixMonths: Array<{ month: string; revenue: bigint }> }
  receivables?: { balance: bigint; openInvoices: number; overdueCount: number; overdueAmount: bigint }
  costMargin?: { species: Array<SpeciesRef & { perHealthy: bigint | null; revenue: bigint; margin: bigint }> } // last 12 months
}
export async function getDashboard(db: Db, ctx: TenantContext): Promise<DashboardData>
```
Rules: one `runAsTenant`; each section computed only when its permission holds (Global Constraints), otherwise the key is absent; today = `todayInAlgeria()`; production today = posted operations with `op_date = today`; orders to deliver = orders `confirmed | partially_delivered`, remaining = Σ (qty − dispatched); sales month = same revenue rule as the sales report for the current Algeria month (returns subtract); receivables = same rule as the finance report; cost margin = species of batches with an approved quality check in the last 12 months, `perHealthy = weightedUnitCost` over those batches (`computeBatchCost`, ≤ 50 batches) and revenue / margin of dispatches in the last 12 months.

Tests `dashboard.test.ts`:
- `owner sees every section` — time 2026-12-20: productionToday 0 / 0 / 0; batchesByStatus ready 1, growing 1; ordersToDeliver count 1, remaining 500 (CMD-2026-00002); salesMonth 2026-12 dispatched 4 000, returned 100, revenue 17 550 000n, previous 0n, six months ending 2026-12; receivables balance 4 912 500n, openInvoices 1, overdueCount 1, overdueAmount 5 362 500n; costMargin Pin d'Alep perHealthy 1 282n, revenue 17 550 000n, margin 12 535 200n.
- `today's production follows the Algeria date` — time 2026-10-06T09:00:00+01:00 → sown 6 000, filled 0; 2026-11-15 → filled 4 000; 2026-10-05T23:30:00Z (00:30 in Algiers on 10-06) → sown 6 000.
- `sections follow permissions` — sales: only `ordersToDeliver`, `salesMonth`; viewer: `productionToday`, `batchesByStatus`, `ordersToDeliver`, `salesMonth`; accountant (`reports.view.production`, `.sales`, `.finance`): all six; stock_manager: none (`Object.keys` = ["today"]); agronomist (`batch.create`): `productionToday` only.
- `tenant B dashboard is empty` — zeros, empty lists.

Commit `feat(db): dashboard KPIs`.

### Task 3e: DB — exports and end-to-end reconciliation

**Files:** `packages/db/src/index.ts` (export `./reports/shared.ts` (types, `canReadReport`, `assertReportAccess`), `./reports/production.ts`, `./reports/workers.ts`, `./reports/stock.ts`, `./reports/finance.ts`, `./reports/sales.ts`, `./reports/agronomy.ts`, `./reports/dashboard.ts`), `packages/db/src/reports/scenario.test.ts`.

The repo has no browser E2E framework (no Playwright or other runner in any `package.json`; browser checks are puppeteer-core scripts in the scratchpad). Ruling: the scenario of `12-acceptance-criteria.md` is automated at the repository level here (steps 2 to 11 through real repositories, which is where the numbers live) and walked in the browser by T9; adding Playwright is left out of 5c (user can override).

Tests `scenario.test.ts` (one tenant, `seedReportScenario`, owner unless stated):
- `end-to-end scenario reconciles across reports` — material balances = Σ stock movements per material (bags 9 900); nursery on hand per cell = Σ nursery movements (bed 1 200); production report healthy 5 200, readyIn 5 200, losses drought 100, and 5 200 − 100 − 4 000 + 100 = 1 200 on hand; workers total 33 300,00 DA; finance batch A 66 680,00 DA, 12,82 DA per healthy seedling; overhead November allocated 12 100,00 DA = Σ allocation lines; sales dispatched 4 000 = Σ order lines `dispatched_qty`, returned 100, margin 125 352,00 DA; receivables 49 125,00 DA; dashboard receivables and sales month equal the reports.
- `reports never leak across tenants` — every report and the dashboard for tenant B owner: zero rows / zero KPIs; tenant B ids in filters → empty, never tenant A rows.

Commit `feat(db): export report read models, end-to-end reconciliation test`.

### Task 5a: Web — report kit and Excel export

**Files:** `apps/web/package.json` (add `write-excel-file` exact version; the orchestrator runs `npm install` and commits the lockfile), `apps/web/src/lib/xlsx-export.ts`, `apps/web/src/lib/report-format.ts`, `apps/web/src/components/reports/{report-table,report-filters,export-button,report-section,kpi-tile,bar-chart-card}.tsx`.

```ts
// lib/xlsx-export.ts
export async function exportXlsx(input: { columns: SheetColumn[]; rows: ReadonlyArray<Record<string, unknown>>; sheetName: string;
  fileName: string; locale: "ar" | "fr" }): Promise<void>
// toSheetRows → write-excel-file cells ({ type: Number|String|Date, value, format, fontWeight: "bold" }), sheet ≤ 31 chars,
// rightToLeft when ar, column widths from SheetColumn.width or header length, sticky header row; dynamic import inside
// lib/report-format.ts
export function formatReportCell(kind: SheetColumnKind, value: unknown, locale: "ar" | "fr"): string
// money → formatDZD; rate bp → "86,67 %" (Arabic digits as the app does elsewhere); int → narrow-nbsp thousands; date → dd/mm/yyyy; null → "—"
```
Components:
- `ReportTable<Row>({ title, columns, table: { rows, truncated }, fileStem: { group, section }, filter, emptyKey })` with `ReportColumn<Row> = { key; header: MessageKey; kind: SheetColumnKind; align?: "start" | "end"; render?: (row) => ReactNode; exportValue?: (row) => unknown }`; columns whose key is absent from every row (restricted field) are dropped from both screen and export; numbers `text-end tabular-nums`; table wrapped in `overflow-x-auto`; truncation notice `reports.truncated` ({max} 2 000); `ExportButton` in the card header.
- `ExportButton({ columns, rows, sheetName, fileName })`: disabled when empty, spinner while exporting, toast `reports.exportFailed` on error (never swallowed).
- `ReportFilters({ value, onChange, show })` where `show ⊆ ["period","species","batch","customer","worker","material","supplier"]`: preset select (`PERIOD_PRESETS`) + from/to date inputs, option selects loaded with existing server functions (species from catalogs, batches `listBatchesFn`, customers `listCustomersFn`, employees, materials, suppliers); option-loading errors shown inline with retry; stacks vertically below `md`.
- `ReportSection({ titleKey, children })`, `KpiTile({ label, value, hint, tone })`, `BarChartCard({ title, data, xKey, series })` (recharts through `@workspace/ui/components/chart`, x-axis `reversed` in RTL, values formatted with `formatReportCell`).
- Browser check is done in T5b (the kit has no route).

Commit `feat(web): report table, filters and xlsx export`.

### Task 5b: Web — reports pages

**Files:** `apps/web/src/server/reports.ts`, `apps/web/src/routes/_admin.reports.tsx` (rewrite), `apps/web/src/components/reports/{reports-page,production-report,workers-report,stock-report,finance-report}.tsx`, `apps/web/src/config/navigation.ts` (reports item `anyPermission: ["reports.view.production","reports.view.stock","reports.view.agronomy","reports.view.finance","reports.view.sales","wages.view","wages.record"]`). **Delete:** `apps/web/src/components/reports/{analytics-welcome-banner,channel-performance,deals-outcome-chart,kpi-cards,lead-sources-chart,metrics-grid,pipeline-stage-chart,reports-header,team-leaderboard,top-deals,top-performing-reps}.tsx` (grep for importers first; report any outside `_admin.reports.tsx`).

- Server functions (pattern of `server/costing.ts`, `tenantFn` middleware, bigint → string DTOs, input `z.object({ from, to, speciesId, batchId, customerId, employeeId, materialId, supplierId }).partial()` passed to the repository which normalizes): `getProductionReportFn`, `getWorkersReportFn`, `getStockReportFn`, `getFinanceReportFn`, `getSalesReportFn`, `getAgronomyReportFn`.
- Route `/reports` with `validateSearch` (zod): `tab` ∈ production | workers | stock | finance, filter fields as strings. Tabs shown with `canReadReport`-equivalent client checks (`can(viewer.permissions, …)`); default = first allowed tab; none → "no access" empty state. Filters live in the URL (shareable, back button works); a filter change refetches; errors from the server (`errors.reports.periodTooLong` with max) show under the filter.
- **Production tab** (filters period, species, batch): KPI tiles (sown, healthy, germination %, yield %), chart "sachets per day" (filled vs sown), tables: batches (number, species, status badge, planned, filled good, damaged, sown, germinated, germination %, healthy, yield %, ready in, on hand), per day, per species, late batches (expected date, days late), batches by status, loss causes (cause, source, qty).
- **Workers tab** (period, worker): tables by worker, by task, worker × task, labour cost per batch, payroll months, balances due, pending approval note; amount columns disappear when `moneyVisible` is false.
- **Stock tab** (period, material, supplier): balances with value column and total when visible, most consumed, movements (material/lot), purchases by supplier, low stock, expiring lots (badge red when expired).
- **Financial and agronomic tab** (period, species, batch, customer): sections gated separately — finance (`reports.view.finance`): batch costs by component (6 component columns + total, per sown sachet, per healthy, final badge, link to the batch "Coûts" tab), cost per healthy seedling by species (+ bar chart), overhead by month and category, overhead months (status, pool, allocated, unallocated), receivables ageing (4 buckets, credits, balance, total row); sales (`reports.view.sales` or finance): by customer / species / batch, orders; agronomy (`reports.view.agronomy`): germination and loss rates, care done vs late, losses by cause, ready and expected seedlings. A section without permission is not rendered (no empty card).
- Every table has its Excel button (file stems `production-batches`, `production-days`, `production-species`, `production-late`, `production-losses`, `workers-by-worker`, `workers-by-task`, `workers-worker-task`, `workers-by-batch`, `workers-payroll`, `workers-balances`, `stock-balances`, `stock-consumption`, `stock-movements`, `stock-purchases`, `stock-low`, `stock-expiring`, `finance-batch-costs`, `finance-species-costs`, `finance-overhead`, `finance-overhead-months`, `finance-receivables`, `sales-customers`, `sales-species`, `sales-batches`, `sales-orders`, `agronomy-germination`, `agronomy-care`, `agronomy-losses`, `agronomy-ready`).
- Browser check (fr + ar, 1280 px + 390 px): owner on the scenario data — production tab Oct–Nov shows A germination 90,00 %, yield 86,67 %; finance tab shows batch A 66 680,00 DA and 12,82 DA, receivables 49 125,00 DA, sales margin 125 352,00 DA; export "finance-batch-costs" opens with the number 66680 formatted `#,##0.00` and, in ar, `rightToLeft="1"` in `xl/worksheets/sheet1.xml`; viewer has no finance section, no stock value column and no Workers tab; `sales` user sees revenue without margin; no horizontal page scroll at 390 px.

Commit `feat(web): production, workers, stock and financial reports with Excel export`.

### Task 5c: Web — dashboard

**Files:** `apps/web/src/server/dashboard.ts`, `apps/web/src/routes/_admin.dashboard.tsx` (rewrite), `apps/web/src/components/dashboard/{dashboard-header,kpi-row,production-today-card,batches-status-card,orders-to-deliver-card,sales-month-card,receivables-card,cost-margin-card}.tsx` (`dashboard-header.tsx` rewritten, others new), `apps/web/src/server/quality.ts` (`getReadyStockSummaryFn` also allowed with `sales.create` or `reports.view.sales`). **Delete:** `apps/web/src/components/dashboard/{dashboard-kpi,pipeline-pulse-card,deal-velocity-card,sourced-pipeline,lifecycle-card,sales-overview-card,top-regions-card,upcoming-tasks-card,dashboard-date-range}.tsx` (the date range picker only served the template header). Keep `low-stock-card`, `expiring-lots-card`, `late-care-card`, `ready-seedlings-card` unchanged except the gating in the route.

- `getDashboardFn` (GET, bigint → strings) returns `DashboardData`; the page renders only the keys present.
- Header: `dashboard.title` / `dashboard.subtitle`, today's date in the locale, link "Voir les rapports" when any report is readable; no date range, no export button.
- KPI row (`grid-cols-2 xl:grid-cols-4`): today's production (filled / sown), batches growing + ready, orders to deliver (count, remaining plants), sales this month (revenue, % vs previous month), receivables (balance, overdue count in red). Finance tiles absent without `reports.view.finance`.
- Cards: batches by status (horizontal bars, link `/production/batches?status=`), orders to deliver (5 oldest with link to the order), sales last six months (bar chart), receivables (balance, overdue amount, link to `/reports?tab=finance`), cost and margin by species (cost per healthy seedling and margin bars), then the existing alert cards (low stock, expiring lots, late care, ready seedlings with available vs reserved).
- Loading: one skeleton per card; error per card with retry (`dashboard.stockAlerts.retry`).
- Browser check (fr + ar, 1280 px + 390 px): owner on the scenario data at 2026-12-20 shows remaining 500, sales of the month 175 500,00 DA, receivables 49 125,00 DA with 1 overdue invoice, Pin d'Alep 12,82 DA; `sales` user sees orders and sales tiles only; `stock_manager` sees the stock alert cards only; no template text remains (grep of Global Constraints).

Commit `feat(web): real dashboard KPIs, remove CRM template cards`.

### Task 5d: Web — batch label and batch cost sheet prints

**Files:** `apps/web/src/server/print-batch.ts`, `apps/web/src/components/print/{batch-label,batch-cost-sheet}.tsx`, `apps/web/src/routes/{print.batch-label.$id,print.batch-cost.$id}.tsx`, `apps/web/src/routes/_admin.production.batches.$id.tsx` (header link "Imprimer l'étiquette"), `apps/web/src/components/costing/batch-costs-section.tsx` (link "Imprimer la fiche de coût"). `routeTree.gen.ts` is regenerated by the orchestrator.

- `getBatchLabelFn({ id })` (batch read permission `checkBatchReadPermission`): tenant name, batch number, species fr + ar, sachet type, first sowing date, sachets sown, current location(s), expected ready date. Cost sheet uses the existing `getBatchCostFn` (5a, `canViewCosts`; without it the route shows the permission message, never partial data) plus `getBatchLabelFn` for the header.
- Label route `?copies=1..48` (default 8): A4 grid of 2 × 4 labels per page, each with the batch number in large type, both species names (field labels in the viewer locale), sowing date and sachets; `@page { size: A4; margin: 10mm }`, `break-inside: avoid`.
- Cost sheet: batch header, components table, stages with running totals, counts, cost per sown sachet / per healthy seedling / loss effect, overhead months included, "Coût final" or "Coût à date" with the generation date; amounts with `formatDZD`, `dir="rtl"` in Arabic, using 5b `PrintLayout`.
- Browser check (fr + ar, print preview): batch A label shows NUR-2026-00012 and "Pin d'Alep / صنوبر حلبي"; cost sheet totals 66 680,00 DA and 12,82 DA; production_manager gets the permission message on the cost sheet.

Commit `feat(web): batch label and batch cost sheet prints`.

### Task 6: i18n — dashboard, reports and print messages

**Files:** `packages/i18n/src/messages/{fr,ar,types}.ts`, `packages/i18n/src/reports-labels.test.ts`.

Keys: `dashboard.{title,subtitle,viewReports}` (fr "Tableau de bord", "Production, ventes et alertes du jour"); `dashboard.kpi.{productionToday,filled,sown,damaged,batches,batchesByStatus,ordersToDeliver,remainingPlants,salesMonth,revenue,vsPreviousMonth,receivables,balance,overdue,overdueInvoices,overdueAmount,costMargin,perHealthy,margin,lastSixMonths,last12Months,noData}`; `reports.{title,subtitle,noAccess,empty,export,exporting,exportFailed,truncated}` (truncated "Seules les {max} premières lignes sont affichées ; réduisez la période."); `reports.tabs.{production,workers,stock,finance}` (fr Production, Ouvriers, Stock et achats, Financier et agronomique); `reports.filters.{period,preset,from,to,species,batch,customer,worker,material,supplier,all,reset}` + `reports.presets.{this_month,last_month,this_year,last_12_months}`; `reports.sections.*` (one per table of T5b: the 30 file stems in camelCase, e.g. `productionBatches`, `financeReceivables`); `reports.columns.*` (batch, species, status, planned, filledGood, filledDamaged, sown, resown, germinated, germinationRate, healthy, yieldRate, lossRate, readyIn, onHand, reserved, available, expected, expectedDate, lateDays, date, cause, source, qty, worker, task, entries, quantity, amount, bonus, total, topUps, month, gross, net, balanceDue, material, unit, minStock, value, qtyOut, movements, lot, location, type, reference, supplier, purchases, ordered, received, lastOrdered, expiresOn, daysLeft, component keys reuse `costs.components.*`, perSownSachet, perHealthy, final, category, pool, allocated, unallocated, customer, segment, dispatched, returned, netQty, revenue, costOfSales, margin, marginRate, order, orderDate, remaining, credits, balance, overdueCount, done, skipped, late, upcoming, completionRate); `reports.ageing.{d0_30,d31_60,d61_90,d90_plus}` (fr "0–30 j", "31–60 j", "61–90 j", "> 90 j"); `reports.lossSources.{quality,nursery,return}`; `reports.overheadStatus.{open,allocated}`; `print.batchLabel.{title,copies,sowingDate,sachets,location,expectedReady,print}`, `print.batchCost.{title,generatedOn,finalCost,costToDate}`, `production.batches.printLabel`, `costs.batchCost.printSheet`; `errors.reports.periodTooLong` (fr "La période ne peut pas dépasser {max} jours.", ar "لا يمكن أن تتجاوز الفترة {max} يومًا."). Reuse existing keys for statuses, care types, loss causes, expense categories, segments and order statuses.
Test `reports-labels.test.ts`: `every report key exists in fr and ar` (tabs, presets, ageing, sources, columns, sections, dashboard kpi, print keys non-empty and different between ar and fr; `{max}` kept in both languages for `reports.truncated` and `errors.reports.periodTooLong`).

Commit `feat(i18n): dashboard, reports and batch print messages`.

### Task 7: Docs

**Files:** `docs/{fr,ar}/02-functional-spec.md` (§ Rapports: the exact tables per group, filters, Excel export, permission per group, what is live vs period-bound), `docs/{fr,ar}/03-architecture.md` (new section "Sauvegarde et restauration": daily `pg_dump --format=custom`, retention 7 daily / 4 weekly / 12 monthly, encrypted off-site copy, roles `app_user` and the login role recreated with `pg_dumpall --roles-only` before a restore, monthly restore drill with `node scripts/backup-check.mjs`, PGlite dev: stop the server and copy `.data/`; plus "Exports": client-side xlsx with `write-excel-file`, print documents through the browser), `docs/{fr,ar}/06-screens.md` (dashboard cards and permissions replacing the template list, Reports 4 tabs and their tables, print routes `/print/batch-label/$id`, `/print/batch-cost/$id`; remove "graphique de production, tâches à venir" and the line "L'export Excel/PDF … prévus en phase 5"), `docs/{fr,ar}/09-permissions.md` (report access table of Global Constraints incl. the workers ruling and the group 4 split; dashboard card permissions), `docs/{fr,ar}/12-acceptance-criteria.md` (end-to-end scenario: automated reconciliation `reports/scenario.test.ts` + browser checklist T9 instead of Playwright, with the ruling; AC-15: PGlite restore test + `scripts/backup-check.mjs` for PostgreSQL; "Niveaux de test" row "Bout en bout" updated), `docs/{fr,ar}/13-roadmap.md` (phase 5 done when 5c is merged). ar and fr mirror each other (`npm run docs:check`).

Commit `docs: phase 5c dashboard, reports, exports and backups`.

### Task 8: AC-15 — backup and restore check

**Files:** `packages/db/src/client.ts` (`createTestDb(options?: { loadDataDir?: Blob | File })` passes it to `new PGlite({ loadDataDir })` and returns `dump(): Promise<Blob>` = `client.dumpDataDir("none")` (taken as the bootstrap superuser); migrations run as today and are a no-op on a restored data dir), `packages/db/src/backup/reconcile.sql`, `packages/db/src/backup/reconcile.ts`, `packages/db/src/backup/backup.test.ts`, `scripts/backup-check.mjs`, `scripts/backup-check.test.mjs`.

- `reconcile.sql`: deterministic, read-only queries separated by `-- name: <id>` lines, each ending with `order by`, runnable by `psql` and by the TS runner: `table_counts` (tenants, stock_movements, stock_balances, production_batches, batch_operations, labor_entries, wage_payments, care_records, quality_checks, nursery_stock, nursery_stock_movements, expenses, overhead_allocation_lines, customers, sales_orders, sales_items, deliveries, delivery_items, invoices, customer_payments, payment_allocations, sales_returns, audit_logs), `stock_cells` (tenant, material, location, balance qty vs Σ movement qty), `nursery_cells` (tenant, batch, location, on_hand, reserved, Σ movement qty, Σ reservations), `money_totals` per tenant (Σ stock movement value, Σ approved labour amount + bonus, Σ expenses, Σ allocation lines, Σ issued invoice totals, Σ payments, Σ return credits, Σ delivery qty × snapshot), `order_lines` (item qty, reserved_qty, dispatched_qty, returned_qty, Σ dispatched delivery qty), `rls_tables` (`relname` where `relrowsecurity and relforcerowsecurity`), `triggers` (non-internal trigger names per table).
- `reconcile.ts`: `export async function runReconciliation(admin: Db): Promise<Record<string, unknown[]>>` (reads the file next to it, splits on `-- name:`, runs each with `sql.raw`); `export function reconciliationMismatches(r): string[]` (rows where balance ≠ Σ movements, on_hand ≠ Σ movements, reserved ≠ Σ reservations, dispatched_qty ≠ Σ dispatched deliveries).
- `scripts/backup-check.mjs` (Node built-ins only, `pg_dump` / `pg_restore` / `psql` from `PATH`): `node scripts/backup-check.mjs --source <url> --target <url-of-an-empty-database> [--keep <file>]` → `pg_dump --format=custom --file <tmp>` the source, `pg_restore --exit-on-error --dbname <target>` (owners kept: the runbook recreates roles first), runs `reconcile.sql` with `psql -X -A -t -v ON_ERROR_STOP=1` on both, compares, exits 0 when identical, 1 with the differing lines. Exports pure helpers `parseArgs`, `dumpArgs`, `restoreArgs`, `psqlArgs`, `compareOutputs(a, b): { equal: boolean; diff: string[] }`; never prints URLs with passwords (masked `postgres://user:***@host/db`).

Tests `backup.test.ts` (PGlite): `restored backup reconciles` — 5b `scenarioA` + one dispatched delivery and an issued invoice, plus `seedBatchA` with real November allocation on a second tenant; dump → `createTestDb({ loadDataDir })` → `runReconciliation` equal on both, `reconciliationMismatches` empty, `getBatchCost` on the restored batch A 6 668 000n; `restored backup keeps isolation and journals` — tenant B owner lists 0 customers on the restored db; `UPDATE customer_payments` as app_user throws `customer_payments is append-only`; `rls_tables` and `triggers` lists identical.
Tests `scripts/backup-check.test.mjs` (`node --test`): `arguments are parsed and required` (missing `--target` → error); `dump and restore arguments` (custom format, exit on error, no shell string concatenation); `passwords are masked` (`postgres://app:secret@h/db` → `postgres://app:***@h/db`); `outputs compare line by line` (identical → equal; one differing `money_totals` line → diff with that line).

Commit `test(db): AC-15 backup restore reconciliation and PostgreSQL check script`.

### Task 9: End-to-end browser checklist (orchestrator)

No repository files. After all tasks are merged, the orchestrator runs a puppeteer-core script with headless Edge from the scratchpad against `npm run dev` (fresh PGlite data dir), in **fr then ar**, at **1280 × 800 and 390 × 844**, taking a screenshot per step (`e2e-<lang>-<width>-<step>.png`) and checking for no horizontal scroll (`document.documentElement.scrollWidth <= innerWidth`) on every page:

1. Register a nursery, complete and apply the questionnaire (catalogs and policies filled).
2. Receive soil 12 000 kg, seeds 2 kg, bags 20 000 (purchase → receipt); stock balances show them.
3. Create batch NUR-2026-00012 Pin d'Alep, 6 000 planned sachets.
4. Sieve 12 000 kg → 8 000 kg with W1 (4 800,00 DA in labour).
5. Mix 6 000 kg sieved + 4 000 kg peat → 10 000 kg (recipe), team W2 + W3.
6. Fill 6 000 good + 100 damaged, sow 6 000.
7. Record irrigation and the fertilization care on A + B.
8. Germination count 5 400 / 6 000 and quality checks 3 200 + 2 000 approved → ready stock 5 200.
9. Order CMD-2026-00001 4 000 @ 45,00 DA = 180 000,00 DA, confirm → reserved 3 000 Planche A + 1 000 Planche B, available 1 200.
10. BL-2026-00001 2 500 @ Planche A (snapshot 12,82 DA), care adding 520,00 DA (12,92 DA), BL-2026-00002 500 @ A + 1 000 @ B (12,92 DA).
11. FAC-2026-00001 cash 113 625,00 DA, bank payment 60 000,00 DA (balance 53 625,00 DA), return 100 plants credit 4 500,00 DA (balance 49 125,00 DA); finance report margin 125 352,00 DA; audit log shows dispatch, invoice, payment and return entries.
Then: dashboard tiles for owner / sales / stock manager, one export per tab opened (unzip, numeric `<v>` cells, `rightToLeft="1"` in ar), batch label and cost sheet print previews, and `curl` of `getFinanceReportFn` with a viewer cookie → 403. Numbers that depend on the UI path (manual entries) are compared to the 5a/5b worked examples; any gap is reported, not adjusted. Results are summarized in the phase 5c ledger (`.superpowers/5c-ledger-final.md`).
