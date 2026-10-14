# Phase 4a — Care schedules & care records Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. **Execution:** every task is delegated to Antigravity via `.claude/skills/agy-delegate` (model `gemini-3.8-flash-high`, `--dangerously-skip-permissions`) in **write-only mode**: agy writes files, the orchestrator generates migrations, runs every gate uncached (commit only when all pass), verifies in the browser (only while no job is writing files), commits and pushes `phase-4`. Each brief appends `.superpowers/briefs/LESSONS.txt`. User approval: "all recommended" (2026-10-15).

**Goal:** When a batch starts growing (and on each resowing), the app generates its care tasks from the care programs; supervisors see today's, late and upcoming tasks by batch and zone; a care record marks tasks done (or a free record without a task), can cover several batches of one zone, consumes fertilizer/treatment materials through the stock engine, records optional water litres and the workers (labour via the wage engine), and late care shows on the dashboard.

**Architecture:** Pure rules in `packages/domain/src/care/` (schedule generation from program steps, statuses, late detection with Algeria dates, share split by sachets). DB tables `care_schedules`, `care_records`, `care_record_batches`; repositories `packages/db/src/care/*`; generation hooked into `finishProduction` and resowing in the same transaction; materials via `postStock(kind production_out, ref care_record)`; labour via `createLaborEntries(source_type care)`. Web: Care menu (Today, Late, Upcoming, Records), record-care dialog, batch page Care tab, dashboard card.

**Spec:** `docs/superpowers/specs/2026-10-15-phase-4-care-quality-design.md` §3, §5–§10.

## Global Constraints

- **Generation:** for a batch entering `growing` (or a posted resowing on a growing batch): for each ACTIVE care program whose species is the batch species or null (all species), for each step: occurrences at sowingDate + startDay, then every `everyDays` days while ≤ sowingDate + (endDay ?? startDay); a one-off step (everyDays null) → one occurrence at startDay. sowingDate = the batch's FIRST posted non-resowing sowing date (for a resowing: that resowing's date, generating only steps with startDay ≤ 30 — the germination window — tagged resowing). Unique (batch_id, step_id, due_date) so regeneration is idempotent. Program growth stage is informational.
- **Statuses:** `due → done | skipped | postponed` (postponed sets postponed_to and due_date moves; skip needs a reason); cancelled when the batch is cancelled. Late = status due and due_date < todayInAlgeria(). Lists: today (due_date = today), late, upcoming (next 7 days), filter by batch / location / type.
- **Care record:** date (default today Algeria), type (irrigation | fertilization | treatment | weeding | root_pruning), batches (1..N; all must be growing and visible; a "zone" helper selects all growing batches of one location), task ids done by this record (must belong to those batches, same type, status due/postponed → done), water litres optional (≥ 0, 3 decimals), materials lines (material, location, lot or FIFO, qty + unit) posted as ONE `production_out` group with ref_type `care_record` (reversible only from the record), workers (labour: task mapped irrigation→irrigation, fertilization→treatment, treatment→treatment, weeding→weeding, root_pruning→misc; piece workers paid per the wage rule, others recorded), notes. Per-batch share = batch sown sachets ÷ Σ sown sachets of the record's batches (stored in care_record_batches for phase 5 costing).
- **Cancel a record:** reverses its stock group, cancels its labour, sets its tasks back to due; reason required.
- **Permissions:** generation automatic (inside batch transitions); postpone/skip `care.schedule`; record/cancel care `care.record`; reads care.schedule, care.record, batch.create or reports.view.agronomy.
- **Error keys (ar+fr):** errors.care.notFound, errors.care.batchNotGrowing, errors.care.taskMismatch, errors.care.taskClosed, errors.care.skipReasonRequired; reuse errors.field.*, errors.stock.*.
- **labor_entries.source_type** gains `care`; stock reversal guard gains ref_type `care_record`.
- Gates (uncached) as usual; commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. `schedule generation from programs` — program irrigation every 2 days from day 0 to 60 → 31 tasks; fertilization day 30 one-off → 1 task; a program of another species → none; regeneration creates no duplicates.
2. `late tasks use the Algeria date` — a task due "yesterday" in Algeria is late at 00:30 Algeria time (23:30 UTC).
3. `care record consumes materials and marks tasks done` — 2 batches (600 and 400 sachets) irrigated + fertilized 10 kg → one stock group, shares 0,6 / 0,4, tasks done, labour created.
4. `cancelling a care record restores everything` — stock reversed, labour cancelled, tasks back to due.
5. `cancelled batch cancels its care tasks` — cancelBatch sets remaining tasks cancelled.

---

### Task 1: Domain — care rules
**Files:** `packages/domain/src/care/{schedule,records,index}.ts` + tests; export.
**Produces:** CARE_TASK_STATUSES, `generateOccurrences(step: { id; startDay; endDay|null; everyDays|null }, sowingDate: string): string[]` (ISO dates), `isLate(task, today)`, `canTaskTransition(from, action)`, `normalizeCareRecord(input, refs)`, `careWageTask(type)`, `splitShares(sachetsByBatch: { batchId; sachets: number }[]): { batchId; shareMicro: bigint }[]` (shares in millionths summing exactly to 1 000 000, largest remainder).
- [ ] Tests first (Review Focus 1 numbers, 0,6/0,4 shares, transitions). Commit `feat(domain): care schedule and record rules`.

### Task 2: DB — tables
**Files:** `schema.ts` (`care_schedules`: batch_id, program_id, step_id, type, due_date, status, postponed_to null, skip_reason null, care_record_id null, resowing bool, unique (batch_id, step_id, due_date); `care_records`: record_date, type, water_litres numeric(14,3) null, movement_group_id null, status posted|cancelled, cancel_reason, notes; `care_record_batches`: care_record_id, batch_id, sachets int, share_micro bigint), `labor_entries_source_type_check` adds 'care', migrations + RLS `.sql.draft`, tests (RLS, unique, checks).
- [ ] Commit `feat(db): care schedules and records tables`.

### Task 3: DB — repositories and hooks
**Files:** `packages/db/src/care/{schedules,records}.ts` + tests; `packages/db/src/production/{batches,operations}.ts` (generate on finishProduction and on resowing when growing; cancel tasks on cancelBatch); `packages/db/src/stock/posting.ts` (reversal guard care_record); `packages/db/src/wages/labor.ts` (source care); export.
**Produces:** `generateCareSchedules(tx, ctx, batchId, { sowingDate, resowing })`, `listCareTasks(db, ctx, { view: today|late|upcoming|all, batchId?, locationId?, type? })`, `postponeCareTask(db, ctx, id, newDate)`, `skipCareTask(db, ctx, id, reason)`, `recordCare(db, ctx, input)` (idempotencyKey required), `cancelCareRecord(db, ctx, id, reason)`, `listCareRecords`, `getCareRecord`, `countLateCareTasks(db, ctx)`.
- [ ] Tests: the 5 Review Focus tests by name + `zone helper selects growing batches of a location`, `skip needs a reason`, `postponed task moves its due date`, `viewer cannot record care`, `care record idempotency`. Commit `feat(db): care schedules, care records and batch hooks`.

### Task 4: Web
**Files:** `apps/web/src/server/care.ts`; routes `_admin.care.index.tsx` (Today / Late / Upcoming tabs), `_admin.care.records.tsx`; components `apps/web/src/components/care/*` (task lists grouped by zone and batch with quick "Fait" / "Reporter" / "Ignorer"; record-care dialog: type, date, batches or "toute la zone", tasks preselected, water litres, materials lines reusing the stock line editor patterns, LaborSection, notes, idempotency key); batch page "Entretien" tab (tasks + records); dashboard "Entretien en retard" card; nav group `nav.groups.care` (Tâches `ListChecks`, Registre `NotebookPen`); i18n + `care-labels.test.ts`.
- [ ] Implement; gates; browser (fr + ar): program irrigation every 2 days + fertilization day 30, finish a batch → tasks appear; record irrigation for a zone of 2 batches with 1 worker; fertilization consuming 10 kg; cancel a record; late card on the dashboard. Commit `feat(web): care tasks, care records and dashboard alert`.

### Task 5: Docs
**Files:** `docs/{fr,ar}/01-production-process.md` (care), `04-data-model.md`, `05-states-transitions.md` (care task states), `06-screens.md`, `07-validation-rules.md`, `09-permissions.md`. Parity, space thousands.
- [ ] Update; gates; commit `docs: phase 4a care`.
