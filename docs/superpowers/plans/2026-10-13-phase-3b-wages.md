# Phase 3b — Workers & Wages Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. **Execution:** every task is delegated to Antigravity via `.claude/skills/agy-delegate` (model `gemini-3.8-flash-high`, `--dangerously-skip-permissions`) in **write-only mode**: agy writes files, the orchestrator generates migrations, runs every gate uncached (commit only when all pass), verifies in the browser (only while no job is writing files), commits and pushes `phase-3`. Each brief appends `.superpowers/briefs/LESSONS.txt`.

**Goal:** Supervisors record who did what — on every sieving/mixing run, filling and sowing, and as standalone daily tasks — and the app computes each worker's wage from the task's wage rule (frozen per entry), applies the daily minimum, lets a supervisor approve entries, and shows per-period statements with advances and payments so the balance owed to each worker is always known.

**Architecture:** Pure wage rules in `packages/domain/src/wages/` (bigint centimes and milli quantities). Employees are a generic catalog (writePermission `wages.record`). DB `labor_entries` + `wage_payments` with a repository `packages/db/src/wages/*`; runs and batch operations accept an optional `labor` array created in the same transaction and cancelled with their source. Web: Workers menu (Workers, Labour, Statements) and a reusable labour section in the production forms.

**Tech Stack:** unchanged.

**Spec:** `docs/superpowers/specs/2026-10-13-phase-3-production-wages-design.md` (§3 3b, §4 Wages, §5, §6, §7); docs `docs/fr/08-costing-wages.md` (formulas and worked examples).

## Global Constraints

- **Money** bigint centimes; **quantities** bigint milli of the basis unit: per_ton → kg (milli-kg = grams), per_bag → sachets, per_hour → hours, per_day → days, per_task → tasks, per_seedling → seedlings. Rule `rate` = centimes per basis unit (per_ton rate is per TON: amount = qtyKg ÷ 1000 × rate).
- **amount** = roundHalfAwayFromZero(qty_paid × rate) where qty_paid = accepted if pay_on = accepted (accepted defaults to produced), else produced; plus `bonus` (manual, ≥ 0). Rule snapshot (basis, rate, pay_on, daily_target, min_daily) copied into the entry at creation; later rule edits never change it.
- **Daily minimum:** per employee per work_date, if Σ amounts of APPROVED entries < max(min_daily among those entries) → a computed top-up line (not stored) in statements.
- **Approval:** policy `wages.require_supervisor_approval` true → new entries `draft`, approved explicitly; false → created `approved`. Only approved entries count. Draft entries editable (qty, accepted, bonus, notes); approved entries only cancellable (wages.record, reason).
- **Periods** (`wages.pay_period`): weekly = Monday–Sunday (ISO), daily, monthly = calendar month. Statement = carried balance (all approved earnings + top-ups − payments − advances strictly before the period) + period earnings + top-ups − period advances − period payments.
- **Payments:** `advance` or `payment`, amount > 0, never edited/deleted; correction = reversal row (`reverses_id` unique) counted with the opposite sign.
- **Team split:** a labour section with N workers and a team quantity splits it equally with largest remainder at milli scale (ties → earlier worker); or per-worker quantities.
- **Source quantities (prefill per worker):** sieving per_ton → Σ input kg; mixing per_ton → output kg; filling per_bag → produced = good + damaged, accepted = good; sowing per_bag → sachets sown. Editable.
- **Permissions:** employees + labour entries + approval + payments `wages.record`; amounts, rates, statements visible with `wages.view` (otherwise quantities only — server strips money fields); a run/operation submitted WITH labour requires `wages.record` in addition to `batch.create`.
- **Error keys (ar+fr):** `errors.wages.noRule` (params `task`), `errors.wages.notDraft`, `errors.wages.notFound`, `errors.wages.alreadyReversed`, `errors.wages.inactiveEmployee`; reuse `errors.field.*`.
- **Audit:** `labor_entry.create|update|approve|cancel`, `wage_payment.create|reverse`, employees via the catalog engine.
- Gates (uncached): `npm test -- --force`, `npm run typecheck -- --force`, `npm run build`, `npm run test:scripts`, `npm run docs:check`. Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Worked examples from the docs** — sieving 12 t × 400 DZD/t = 4 800 DZD; filling 1 250 produced / 1 200 accepted × 2 DZD pay_on accepted = 2 400 DZD; team irrigation 3 workers × 4 h × 150 DZD/h = 600 DZD each (1 800 total). Test `wage examples from the documentation`.
2. **Daily minimum** — worker earns 600 DZD on a day where the rule's min_daily is 1 000 → statement shows a 400 DZD top-up; with 1 200 earned → none. Test `daily minimum tops up the day`.
3. **Rule changes do not rewrite history** — rate changed after an entry → the entry keeps its snapshot amount. Test `rule snapshot is frozen`.
4. **Cancelling a run or operation cancels its labour** in the same transaction (statement drops it). Test `cancelling the source cancels its labour`.
5. **Statement balance** — carried balance + earnings + top-ups − advances − payments, with a reversed payment counted back. Test `statement balance with advances, payments and a reversal`.

---

### Task 1: Domain — wage rules

**Files:** `packages/domain/src/wages/{compute,periods,statement,labor,index}.ts` + tests; export.
**Produces:** `type RuleSnapshot = { task; basis; rateCentimes: bigint; payOn: "produced"|"accepted"; dailyTargetMilli: bigint|null; minDailyCentimes: bigint|null }`; `computeAmount(rule, qtyProducedMilli: bigint, qtyAcceptedMilli: bigint|null, bonusCentimes: bigint): bigint` (per_ton divides by 1000 extra); `splitTeam(totalMilli: bigint, n: number): bigint[]`; `periodBounds(policy: "weekly"|"daily"|"monthly", date: string): { from: string; to: string }`; `dailyTopUps(entries: { workDate; amount; minDaily|null }[]): { workDate; topUp: bigint }[]`; `buildStatement({ before: { earnings; topUps; advances; payments }, period: {…} }): { carried; earnings; topUps; advances; payments; balance }`; `normalizeLaborLines(input, employees: Map<id, { active }>): { employeeId; qtyProducedMilli; qtyAcceptedMilli|null; bonusCentimes; notes|null }[]` (user-typed quantities via the phase-2 user parser; team mode `{ teamQty, employeeIds[] }` → splitTeam); `normalizePayment(input)`.
- [ ] Tests first with the Review Focus 1 and 2 numbers, splitTeam 1 000 / 3 → [334, 333, 333] (milli), weekly bounds for 2026-10-14 → 2026-10-12..2026-10-18, monthly → 2026-10-01..2026-10-31, statement arithmetic incl. a reversed payment. Commit `feat(domain): wage rules`.

### Task 2: DB — employees catalog, labour and payment tables

**Files:** `packages/domain/src/catalogs/employees.ts` (+ registry; name text req ≤120 unique ci, kind enum permanent|seasonal req, phone ≤40, notes ≤500; writePermission `wages.record`, no readPermission), `schema.ts` (`employees` via catalogBase; `labor_entries`: employee_id, work_date date, task, source_type run|operation|manual, source_id uuid null, qty_produced / qty_accepted numeric(14,3) string, basis, rate bigint, pay_on, daily_target numeric null, min_daily bigint null, amount bigint, bonus bigint default sql`0`, status draft|approved|cancelled, approved_by/at, cancel_reason, notes; `wage_payments`: employee_id, pay_date date, kind advance|payment, amount bigint > 0, note, reverses_id uuid unique null), migrations generated + RLS `.sql.draft` (labor_entries CRUD; wage_payments SELECT+INSERT only), i18n catalog labels for employees (ar+fr) + exhaustive catalog maps, tests (RLS, `supervisor can create employees, viewer cannot`, `wage payments cannot be updated`).
- [ ] Commit `feat(db): employees catalog, labour entries and wage payments tables`.

### Task 3: DB — labour, payments, statements

**Files:** `packages/db/src/wages/{labor,payments,statements}.ts` + tests; export; `packages/db/src/production/{runs,operations}.ts` accept optional `labor` (created in the same transaction, source_type/id set, task fixed by the source: sieving/mixing/filling/sowing; requires wages.record when non-empty) and cancel labour with the source.
**Produces:** `createLaborEntries(tx|db, ctx, { task, workDate, sourceType, sourceId|null, lines })` (looks up the wage rule by task → `errors.wages.noRule`; snapshot; status per policy), `createManualLabor(db, ctx, input)`, `updateLaborEntry` (draft only), `approveLaborEntries(db, ctx, ids[])`, `cancelLaborEntry(db, ctx, id, reason)`, `listLaborEntries(db, ctx, { from?, to?, employeeId?, status?, task? })` (money null without wages.view), `recordPayment(db, ctx, input)`, `reversePayment(db, ctx, id, reason)`, `getStatement(db, ctx, employeeId, date)` (period from policy, lines per day with entries and top-ups, payments, totals), `listStatements(db, ctx, date)` (one row per active employee with balance).
- [ ] Tests: the 5 Review Focus tests by name + `no wage rule for the task is refused`, `approval policy off creates approved entries`, `draft entries editable, approved only cancellable`, `amounts hidden without wages.view`, `labour on a filling prefills produced and accepted`. Commit `feat(db): labour entries, payments and wage statements`.

### Task 4: Web — Workers menu and labour sections

**Files:** `apps/web/src/server/wages.ts`; routes `_admin.workers.index.tsx` (workers catalog page), `_admin.workers.labor.tsx`, `_admin.workers.statements.tsx`; components `apps/web/src/components/wages/*` (labor-section.tsx reusable: worker multi-select, individual or team quantity, accepted qty when the source has it, bonus, live amount when wages.view; labour list with filters + bulk approve + manual entry dialog; statements page with period picker, worker table with balance, worker detail: days, entries, top-ups, advances, payments, "Avance" / "Paiement" dialogs and reversal); insert the labour section into the sieving/mixing forms and filling/sowing dialogs (prefilled from the source quantities); nav group `nav.groups.workers` (Workers `Users`, Labour `ClipboardList`, Statements `Wallet`) visible with wages.record or wages.view; i18n + `wages-labels.test.ts`.
- [ ] Implement; gates; browser (fr + ar): workers, wage rules (sieving per_ton 400, filling per_bag 2 pay_on accepted min_daily 1 000), sieving run with 2 workers (team split), filling with labour, manual irrigation entry, approve, statement shows top-up, advance + payment + reversal, balance correct. Commit `feat(web): workers, labour and wage statements`.

### Task 5: Docs

**Files:** `docs/{fr,ar}/08-costing-wages.md` (as built), `04-data-model.md`, `05-states-transitions.md` (labour entry states), `06-screens.md`, `07-validation-rules.md`, `09-permissions.md`. Parity kept.
- [ ] Update; gates; commit `docs: phase 3b workers and wages`.
