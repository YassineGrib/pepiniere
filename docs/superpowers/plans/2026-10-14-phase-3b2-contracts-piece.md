# Phase 3b-2 — Task Contracts, Piece Rate, Labour on Production Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. **Execution:** every task is delegated to Antigravity via `.claude/skills/agy-delegate` (model `gemini-3.8-flash-high`, `--dangerously-skip-permissions`) in **write-only mode**: agy writes files, the orchestrator generates migrations, runs every gate uncached (commit only when all pass), verifies in the browser (only while no job is writing files), commits and pushes `phase-3`. Each brief appends `.superpowers/briefs/LESSONS.txt`. Approved by the user on 2026-10-14 (spec §9; "do the recommended on all").

**Goal:** Task-based workers get contracts (task, agreed amount, deadline, completion, settlement net of advances); piece-rate workers earn from labour entries priced by the wage rules (frozen snapshot, approval, daily minimum) and are paid against a running balance; sieving/mixing runs, fillings and sowings record which workers took part (paid for piece-rate workers, recorded only for others).

**Architecture:** Pure rules in `packages/domain/src/wages/{contracts,piece}.ts`. DB tables `wage_contracts`, `labor_entries`; `wage_payments` targets `contract` (target_ref = contract id) and `piece` (target_ref = ""), validated now. Repositories `packages/db/src/wages/{contracts,labor,piece}.ts`; production repositories accept an optional `labor` array created in the same transaction and cancelled with their source. Web: Contracts and Labour pages, worker page sections, labour section in the production forms.

**Spec:** `docs/superpowers/specs/2026-10-13-phase-3-production-wages-design.md` §9 (+ §4 Wages for piece rate).

## Global Constraints

- Money bigint centimes; quantities bigint milli of the basis unit (per_ton → kg milli, per_bag → sachets, per_hour → hours, per_day → days, per_task → tasks, per_seedling → seedlings); `rate` from wage_rules is centimes per basis unit (per_ton per TON → amount = qtyKgMilli × rate ÷ 1 000 000).
- **Contracts** (`wage_contracts`): employee (pay type on the start date must be `contract`), description ≤ 200, agreed_amount > 0, start_date, deadline ≥ start, optional link (run_id | batch_id), status `open → completed → settled`, `open|completed → cancelled` (only when no non-reversed payment); `overdue` = open and deadline < today (Algeria date), computed not stored; agreed amount editable while open (note required when changed). Settlement: net = agreed − Σ non-reversed advances targeted to the contract; payments allowed only when completed, never above net − paid (`errors.wages.overpayment`); status becomes `settled` automatically when paid = net (net ≤ 0 → settled at completion). Advances allowed while open or completed.
- **Piece rate** (`labor_entries`): employee pay type on work_date must be `piece` to EARN; other pay types may be recorded on production with amount 0 and `paid = false` (participation only). Entry: work_date, task (wage rule task), source (run | operation | manual), qty_produced, qty_accepted (nullable), rule snapshot (basis, rate, pay_on, daily_target, min_daily), amount = round(qty_paid × rate) + bonus, bonus ≥ 0 manual, status `draft | approved | cancelled` (draft when policy `wages.require_supervisor_approval` true), no wage rule for the task → `errors.wages.noRule` (params task) for piece workers only.
- **Daily minimum:** per piece worker per work_date, if Σ approved amounts < max(min_daily of that day's approved entries) → top-up (computed).
- **Piece balance:** Σ approved amounts + top-ups − Σ non-reversed piece advances − Σ non-reversed piece payments; payment ≤ balance (`errors.wages.overpayment`). Statements per pay period (`wages.pay_period`: weekly Mon–Sun / daily / monthly) are a view (earnings, top-ups, advances, payments in the period + carried balance).
- **Labour on production:** runs (sieving/mixing) and operations (filling/sowing) accept optional `labor: { employeeIds[], teamQty? | perWorker[{ employeeId, qtyProduced, qtyAccepted?, bonus? }] }`; task fixed by the source (sieving, mixing, filling, sowing); default quantities: sieving Σ input kg, mixing output kg, filling produced = good + damaged / accepted = good, sowing sachets; team split equal, largest remainder at milli. Requires wages.record when non-empty. Cancelling the source cancels its labour entries in the same transaction.
- **Worked numbers (tests):** sieving 12 t × 400 DZD/t = 4 800 DZD; filling 1 250 produced / 1 200 accepted × 2 DZD pay_on accepted = 2 400 DZD; team irrigation 3 × 4 h × 150 DZD = 600 each; min daily 1 000 with 600 earned → top-up 400; contract 4 800 with a 2 000 advance → net 2 800.
- **Permissions:** writes wages.record (production labour additionally batch.create on the source); money visible with wages.view only (server strips).
- **Error keys (ar+fr):** errors.wages.noRule, errors.wages.notContract, errors.wages.notPiece, errors.wages.contractNotCompleted, errors.wages.contractClosed, errors.wages.contractHasPayments, errors.wages.notDraft; reuse errors.wages.overpayment / alreadyReversed / notFound.
- Gates (uncached) as usual; commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. `wage examples from the documentation` — the worked numbers above.
2. `daily minimum tops up the day` — 600 earned, min 1 000 → 400; 1 200 earned → 0; draft entries ignored.
3. `contract settlement net of advances` — 4 800 agreed, 2 000 advance → payment of 2 800 settles it; paying 2 801 refused; cancelling after a payment refused.
4. `cancelling the source cancels its labour` — cancel a filling with labour → entries cancelled, piece balance drops.
5. `rule snapshot is frozen` — rate changed after an entry → entry amount unchanged.

---

### Task 1: Domain — contracts and piece rules
**Files:** `packages/domain/src/wages/{contracts,piece}.ts` + tests; export.
**Produces:** CONTRACT_STATUSES, `normalizeContract(input)`, `canContractTransition(from, action, hasPayments)`, `isOverdue(contract, today)`, `contractSettlement(agreed, advances, paid)` → { net, remaining, settled }; LABOR_STATUSES, `computePieceAmount(snapshot, qtyProducedMilli, qtyAcceptedMilli|null, bonus)`, `splitTeam(totalMilli, n)`, `dailyTopUps(entries)`, `pieceBalance({ earnings, topUps, advances, payments })`, `periodBounds(policy, date)`, `normalizeLaborInput(input)` (team or per-worker; user quantities via the user parser), `sourceDefaultQuantities(kind, source)`.
- [ ] Tests first with the worked numbers; splitTeam 1 000 / 3 → [334, 333, 333]. Commit `feat(domain): contract and piece-rate wage rules`.

### Task 2: DB — tables
**Files:** `schema.ts` (`wage_contracts`, `labor_entries` as Global Constraints; indexes per tenant; checks for statuses, amounts > 0, deadline ≥ start), migrations generated + RLS `.sql.draft` (CRUD both); tests (RLS, checks).
- [ ] Commit `feat(db): wage contracts and labour entries tables`.

### Task 3: DB — repositories and production labour
**Files:** `packages/db/src/wages/{contracts,labor,piece}.ts` + tests; `payments.ts` validates contract/piece targets (contract exists, employee matches, status rules, overpayment; piece: employee piece-rate, overpayment vs balance); `packages/db/src/production/{runs,operations}.ts` accept `labor` and cancel it with the source; export.
**Produces:** createContract, updateContract (open only), completeContract, cancelContract, listContracts({ employeeId?, status?, overdue? }), getContract; createLaborEntries (from source, same tx), createManualLabor, updateLaborEntry (draft), approveLaborEntries(ids), cancelLaborEntry(id, reason), listLaborEntries(filters), getPieceStatement(employeeId, date), listPieceBalances().
- [ ] Tests: the 5 Review Focus tests by name + `no wage rule for a piece worker is refused`, `non-piece workers are recorded with zero amount`, `approval policy off creates approved entries`, `amounts hidden without wages.view`, `contract for a non-contract worker is refused`. Commit `feat(db): contracts, piece-rate labour and production labour`.

### Task 4: Web
**Files:** `apps/web/src/server/wages.ts` (+ new fns), routes `_admin.workers.contracts.index.tsx`, `_admin.workers.contracts.$id.tsx`, `_admin.workers.labor.tsx`; components `apps/web/src/components/wages/{contracts-list,contract-editor,labor-list,labor-dialog,labor-section,piece-statement}.tsx`; worker page sections (contracts, piece balance/statement); payment dialog targets (contract select for contract workers, piece for piece workers); labour section inserted in sieving/mixing forms and filling/sowing dialogs; nav items Contrats (`FileSignature`) and Travail à la tâche (`ClipboardList`); i18n + labels test.
- [ ] Implement; gates; browser (fr + ar): wage rules (sieving per_ton 400, filling per_bag 2 accepted, min daily 1 000), a piece worker on a sieving run (team of 2) and a filling, approve, statement with top-up, piece advance + payment; contract worker: contract 4 800, advance 2 000, complete, pay 2 800 → settled, overdue flag on another. Commit `feat(web): contracts, piece-rate labour and labour on production`.

### Task 5: Docs
**Files:** `docs/{fr,ar}/08-costing-wages.md`, `04-data-model.md`, `05-states-transitions.md` (contract and labour entry states), `06-screens.md`, `07-validation-rules.md`, `09-permissions.md`. Parity kept; amounts with space thousands.
- [ ] Update; gates; commit `docs: phase 3b-2 contracts and piece rate`.
