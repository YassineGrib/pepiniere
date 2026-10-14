# Phase 3b-1 — Workers, Monthly Salary, Advances Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. **Execution:** every task is delegated to Antigravity via `.claude/skills/agy-delegate` (model `gemini-3.8-flash-high`, `--dangerously-skip-permissions`) in **write-only mode**: agy writes files, the orchestrator generates migrations, runs every gate uncached (commit only when all pass), verifies in the browser (only while no job is writing files), commits and pushes `phase-3`. Each brief appends `.superpowers/briefs/LESSONS.txt`.

**Goal:** The nursery keeps a list of workers with their pay type (monthly, contract or piece rate) and terms over time, records daily attendance of monthly workers, closes each month to compute salary from absences (monthly salary ÷ 30 per absent day), records advances and payments for every worker, and always sees what each worker is owed.

**Architecture:** Pure rules in `packages/domain/src/wages/` (bigint centimes; absences in half-days). DB tables `employees`, `employee_pay_terms`, `attendance`, `payroll_months`, `wage_payments` with repositories `packages/db/src/wages/*`. Web: Workers menu (Workers, Attendance, Month closing, Advances & payments, worker page).

**Tech Stack:** unchanged.

**Spec:** `docs/superpowers/specs/2026-10-13-phase-3-production-wages-design.md` §9 (revision 2026-10-14).

## Global Constraints

- Money bigint centimes; absences counted in **half-days** (integer): absent = 2, half_absent = 1.
- **Daily rate** = roundHalfAwayFromZero(monthly_salary × 1 ÷ divisor) is NOT stored; salary = monthly_salary − roundHalfAwayFromZero(monthly_salary × absentHalfDays ÷ (2 × divisor)); never below 0. Divisor from policy `wages.daily_rate_divisor`: `fixed_30` (default) → 30; `calendar_days` → days in that month.
- **Pay terms:** the row with the greatest `effective_from` ≤ date applies; the salary used for a month is the terms in force on the month's LAST day (a mid-month raise applies to that month — documented choice). Only workers whose terms on that day are `monthly` appear on the attendance sheet and in month closing.
- **Month closing** (`payroll_months`, unique employee+month): gross = salary above; advances = Σ non-reversed advances targeted to that month; net = gross − advances (may be negative = worker owes); status `closed`; reopen → `reopened` (recomputed on next close); payments targeted to the month are allowed only on a closed month. Attendance of a closed month is read-only.
- **Advances & payments** (`wage_payments`): kind `advance` | `payment`; amount > 0; method `cash` | `bank` | `other`; target: `month` (YYYY-MM, for monthly workers), `contract` (3b-2), `piece` (3b-2) — 3b-1 accepts `month` only for monthly workers and stores contract/piece targets for later (target_type + target_ref text); never edited or deleted; correction = reversal row (`reverses_id` unique, same amount, counted with opposite sign).
- **Balance owed** to a worker = Σ net of closed months − Σ payments (non-reversed) targeted to those months; the worker page lists months, advances, payments.
- **Permissions:** everything writable with `wages.record`; money (salary, amounts, net, balances) visible with `wages.view` (server strips otherwise); attendance sheet usable with `wages.record`.
- **Error keys (ar+fr):** `errors.wages.notFound`, `errors.wages.notMonthly`, `errors.wages.monthClosed`, `errors.wages.monthNotClosed`, `errors.wages.alreadyReversed`, `errors.wages.inactiveEmployee`, `errors.wages.termsOverlap`; reuse `errors.field.*`.
- **Audit:** `employee.create|update|terms`, `attendance.set`, `payroll_month.close|reopen`, `wage_payment.create|reverse`.
- Gates (uncached): `npm test -- --force`, `npm run typecheck -- --force`, `npm run build`, `npm run test:scripts`, `npm run docs:check`. Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Worked month** — 30 000 DZD/month, 2 days absent → gross 28 000; advances 2 000 + 3 000 to that month → net 23 000; a half day (1 half-day) → 29 500. Test `monthly salary from absences and advances`.
2. **Divisor policy** — calendar_days in February 2027 (28 days): 28 000 salary, 1 day absent → 27 000. Test `calendar divisor uses the month length`.
3. **Terms change** — salary raised effective the 15th → the month uses the new salary; a worker switched to contract before the month's last day is not in month closing. Test `terms in force on the last day apply`.
4. **Closed month is frozen** — attendance edits and advances targeted to a closed month are refused; reopening allows them and the next close recomputes. Test `closed month cannot change until reopened`.
5. **Reversal** — a reversed advance no longer reduces the net; reversing twice is refused. Test `reversed advance is not deducted`.

---

### Task 1: Domain — wage rules for monthly workers

**Files:** `packages/domain/src/wages/{monthly,payments,terms,index}.ts` + tests; export; `policies.ts` adds `wages.daily_rate_divisor` (`fixed_30` | `calendar_days`) + questionnaire policy target map entry; i18n policy label (ar+fr).
**Produces:** `monthlySalary(monthlyCentimes: bigint, absentHalfDays: number, divisor: number): bigint`; `divisorFor(policy, month: "YYYY-MM"): number`; `absentHalfDaysFrom(attendance: { date; status }[]): number`; `monthBounds(month): { from; to }`; `termsOn(terms: { payType; monthlySalaryCentimes|null; effectiveFrom }[], date): Terms|null`; `normalizeEmployee(input)`, `normalizeTerms(input)` (monthly requires salary > 0; others forbid it), `normalizePayment(input)` (kind, amount DZD via parseDZD > 0, method, payDate, target), `settlement(gross: bigint, advances: bigint): bigint`.
- [ ] Tests first with the Review Focus 1–2 numbers + terms selection + half-days from a sheet. Commit `feat(domain): monthly wage rules`.

### Task 2: DB — tables

**Files:** `schema.ts` (`employees`: name text unique ci per tenant, phone, notes, active; `employee_pay_terms`: employee_id, pay_type check, monthly_salary bigint null, effective_from date, unique (employee_id, effective_from); `attendance`: employee_id, date, status check present|absent|half_absent, unique (employee_id, date); `payroll_months`: employee_id, month text (YYYY-MM), absent_half_days int, monthly_salary bigint, gross bigint, advances bigint, net bigint, status check closed|reopened, closed_by/at, unique (employee_id, month); `wage_payments`: employee_id, pay_date date, kind check, amount bigint check > 0, method check, target_type check month|contract|piece, target_ref text, note, reverses_id unique null), migrations generated + RLS `.sql.draft` (wage_payments SELECT+INSERT only; others CRUD), tests (RLS isolation, `wage payments cannot be updated`, uniqueness).
- [ ] Commit `feat(db): workers, attendance, payroll months and wage payments tables`.

### Task 3: DB — repositories

**Files:** `packages/db/src/wages/{employees,attendance,payroll,payments}.ts` + tests; export.
**Produces:** `listEmployees(db, ctx, { active?, payType?, onDate? })`, `getEmployee` (with terms history, months, payments, balance), `createEmployee(db, ctx, { name, phone, notes, terms })`, `updateEmployee`, `setEmployeeActive`, `addPayTerms(db, ctx, employeeId, terms)`; `getAttendanceSheet(db, ctx, date)` (monthly workers on that date with status, default present), `setAttendance(db, ctx, date, rows: { employeeId; status }[])` (month must not be closed); `previewMonth(db, ctx, month)` (per monthly worker: sheet-derived half-days, salary, gross, advances, net; existing closed values), `closeMonth(db, ctx, month, rows: { employeeId; absentHalfDays }[])` (locks; writes payroll_months closed), `reopenMonth(db, ctx, employeeId, month, reason)`; `recordPayment(db, ctx, input)` (advance to an open month OK; payment only on a closed month; worker must be active), `reversePayment(db, ctx, id, reason)`, `listPayments(db, ctx, { employeeId?, from?, to?, kind? })`. Money fields null without wages.view.
- [ ] Tests: the 5 Review Focus tests by name + `attendance sheet lists only monthly workers`, `payment only on a closed month`, `amounts hidden without wages.view`, `viewer cannot record attendance`. Commit `feat(db): workers, attendance, month closing and payments`.

### Task 4: Web — Workers menu

**Files:** `apps/web/src/server/wages.ts`; routes `_admin.workers.index.tsx`, `_admin.workers.$id.tsx`, `_admin.workers.attendance.tsx`, `_admin.workers.payroll.tsx`, `_admin.workers.payments.tsx`; components `apps/web/src/components/wages/*`; nav group `nav.groups.workers` (Workers `Users`, Attendance `CalendarCheck`, Month closing `Calculator`, Advances & payments `Wallet`) visible with wages.record or wages.view; policies settings shows `wages.daily_rate_divisor`; i18n + `wages-labels.test.ts`.
- Workers list (name, pay type, current salary when visible, balance, active) + create/edit sheet with pay terms history (add new terms with effective date).
- Attendance: date picker (default today), one row per monthly worker with Present / Absent / Half-day toggle, Save; read-only with a notice when the month is closed.
- Month closing: month picker, table (worker, absent days from sheet — editable as days with halves "1,5", salary, gross, advances, net), Close month (confirm), per-row Reopen (reason) and Pay net (opens payment dialog prefilled).
- Advances & payments: list with filters, "Avance" / "Paiement" dialogs (worker, date, amount DZD, method, month target), Reverse (reason).
- Worker page: terms, months with gross/advances/net/paid/remaining, payments history, balance owed.
- [ ] Implement; gates; browser (fr + ar): 2 monthly workers + 1 contract worker, attendance over 3 days incl. a half day, 2 advances, close the month (28 000 / 23 000 numbers), pay the net, reverse an advance after reopening, balance 0. Commit `feat(web): workers, attendance, month closing and payments`.

### Task 5: Docs

**Files:** `docs/{fr,ar}/08-costing-wages.md` (three pay types, monthly formula, advances), `04-data-model.md`, `05-states-transitions.md` (payroll month, contract states later), `06-screens.md`, `07-validation-rules.md`, `09-permissions.md`, `10-saas-settings.md` (`wages.daily_rate_divisor`). Parity kept.
- [ ] Update; gates; commit `docs: phase 3b-1 workers and monthly wages`.
