# Phase 3a — Production Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. **Execution:** every task is delegated to Antigravity via `.claude/skills/agy-delegate` (model `gemini-3.8-flash-high`, `--dangerously-skip-permissions`) in **write-only mode**: agy writes files, the orchestrator generates migrations, runs every gate uncached, verifies in the browser (only while no job is writing files), commits and pushes `phase-3`. Each brief appends `.superpowers/briefs/LESSONS.txt`.

**Goal:** Sieving and mixing runs turn raw soil and ingredients into sieved soil and substrate in stock at the right cost; production batches are numbered, planned with an availability check, filled and sown over several days (consuming sachets, substrate and seeds through the stock engine), finished into "growing", and any run or operation can be cancelled by reversal.

**Architecture:** Pure rules in `packages/domain/src/production/` (scaled bigints as in phase 2). Two internal stock kinds `production_out` / `production_in` in the posting engine (not exposed to the public stock form), with `ref_type` `production_run` / `batch_operation` reversible only from their source. DB repositories `packages/db/src/production/{runs,batches,operations}.ts` call `postStock` / `reverseStock` with the outer transaction. Web: Production menu (Batches, Runs).

**Tech Stack:** unchanged.

**Spec:** `docs/superpowers/specs/2026-10-13-phase-3-production-wages-design.md` (§3 3a, §4 Runs + Batches, §5, §6, §7).

## Global Constraints

- Scaled integers everywhere (qty milli-base `bigint`, costs micro-centimes `bigint`, values centimes `bigint`); user-typed quantities through the phase-2 user parser (ambiguous "1.500" refused); internal callers pass `qtyMilli` / `costMicro`.
- **New stock kinds:** `production_out` (outgoing; lot chosen or FIFO; cost = WA avg or lot cost like `issue`) and `production_in` (incoming; requires `costMicro`; new auto lot, or a tracked lot code when the output material tracks lots). Movement types `production_out`, `production_in` added to the `stock_movements_type_check` constraint. Permission for both kinds: `batch.create`. Not accepted by the public `postStockFn`. Reversal from the journal refused for ref types `production_run` and `batch_operation` (`errors.stock.reverseFromSource`).
- **Run posting (two steps, one transaction):** (1) `postStock(kind production_out, ref production_run)` for all inputs → Σ |values|; (2) output costMicro = roundHalfAwayFromZero(Σ values × 10^9 / outputQtyMilli) (centimes→micro per base unit); `postStock(kind production_in, ref production_run)` into the output lot. Run stores both group ids. Cancelling reverses the `in` group first, then the `out` group (refused if the output was already consumed).
- **Numbering:** batches `numbering.batch_format` (default `NUR-{YYYY}-{#####}`, key `batch`), runs fixed pattern `RUN-{YYYY}-{#####}` (key `run`); `nextDocumentNumber` from phase 2 (extend its key type).
- **Statuses:** run `pending_approval | posted | cancelled`; batch `draft | planned | in_production | growing | cancelled`; operation `posted | cancelled`.
- **Permissions:** writes `batch.create`; approve/reject over-consumption and cancel a started batch `batch.approve`; reads `batch.create`, `batch.approve` or `reports.view.production`; costs/values only with `reports.view.finance` or `stock.receive` (as stock).
- **Error keys (ar+fr):** `errors.production.notFound`, `errors.production.invalidStatus`, `errors.production.recipeNotApproved`, `errors.production.overConsumptionBlocked`, `errors.production.outputExceedsInput`, `errors.production.sameMaterial`, `errors.production.sowingExceedsFilled` (params `available`), `errors.production.noSowing`, `errors.production.seedProfileMissing`, `errors.production.nothingFilled`; reuse `errors.field.*`, `errors.stock.*`.
- **Audit:** `production_run.create|approve|reject|cancel`, `batch.create|update|plan|finish|cancel`, `batch_operation.create|cancel`.
- Gates (uncached): `npm test -- --force`, `npm run typecheck -- --force`, `npm run build`, `npm run test:scripts`, `npm run docs:check`. Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Sieving cost after losses** — 1 000 kg raw soil at 0,5 centime/g (5 000 DZD/t), 850 kg usable → output lot cost 0,588235 centime/g (588 235 micro), output value = input value (500 000 centimes) within 1 centime. Test `sieving output carries the input value`.
2. **Over-consumption per policy** — mixing with one ingredient above expected: `block` refused, `allow` posted, `needs_approval` saved pending with no stock moved, approve posts, reject cancels. Test `over-consumption follows the policy`.
3. **Sowing limit** — sachets sown ≤ Σ good filled − Σ sown (resowing excluded and allowed beyond); refused with `available`. Test `sowing cannot exceed filled sachets`.
4. **Cancel after downstream use** — cancelling a mixing run whose substrate was already used by a filling is refused (`errors.stock.insufficient`), nothing changes; cancelling the filling first, then the run, succeeds. Test `run cancel refused when output consumed`.
5. **Batch cancel after production** — needs `batch.approve`, reverses every posted operation in one transaction, batch counts back to zero. Test `cancelling a started batch reverses its operations`.

---

### Task 1: Domain — production rules

**Files:** `packages/domain/src/production/{runs,batches,operations,index}.ts` + tests; export; `packages/domain/src/stock/requests.ts` (+test) accepts kinds `production_out` / `production_in` (internal: `qtyMilli`, `costMicro` required for `production_in`).
**Produces:** `normalizeSievingRun(input, materials)` → `{ runDate; inputs: { materialId; locationId; lotId|null; qtyMilli }[]; outputMaterialId; outputLocationId; usableQtyMilli; notes }` (output material ≠ every input material `errors.production.sameMaterial`; usable ≤ Σ inputs `errors.production.outputExceedsInput`; same dimension); `expectedIngredients(recipeItems: { materialId; quantityG: number }[], batchSizeMilli: bigint): { materialId; expectedMilli: bigint }[]` (scale by batchSize ÷ Σ items, half-up); `normalizeMixingRun(input, materials, recipe)` → inputs with `expectedMilli`, output material/location/qty (default Σ inputs × (1 − expectedLossPct)); `isOverConsumption(inputs): boolean` (any actual > expected); `runOutputCostMicro(totalValueCentimes: bigint, outputQtyMilli: bigint): bigint`; `normalizeBatch(input)`; `availabilityNeeds({ plannedSachets, fillWeightG, seedsPerSachet, seedsPerKg })` → `{ substrateMilli; sachets; seedMilli|null }`; `BATCH_STATUSES`, `canBatchTransition(from, action)`; `normalizeFilling(input, sachetType)` → `{ opDate; goodSachets; damagedSachets; bagMaterialId; bagLocationId; substrateMaterialId; substrateLocationId; substrateQtyMilli }` (default good × fillWeightG × 1000); `normalizeSowing(input, seedProfile|null)` → `{ opDate; seedLotId; seedLocationId; sachetsSown; seedsPerSachet; seedsUsed; seedQtyMilli; resowing }` (seed g = seedsUsed × 1000 ÷ seedsPerKg; without profile the user's grams are required `errors.production.seedProfileMissing`).
- [ ] Tests first with worked numbers: sieving cost 588 235 micro; recipe 60 kg soil + 40 kg sand scaled to 250 kg → 150/100 kg; expected loss 5 % → default output 237,5 kg; filling 1 000 good × 1,5 kg → substrate 1 500 kg; sowing 1 000 sachets × 2 seeds, 12 000 seeds/kg → 166,667 g (half-up at milli); transitions table. Commit `feat(domain): production rules`.

### Task 2: DB — tables, stock kinds, numbering

**Files:** `schema.ts` (`productionRuns`, `productionRunInputs`, `productionBatches`, `batchOperations` per spec §3 3a), migrations generated + custom RLS (`.sql.draft`) incl. ALTER of `stock_movements_type_check` to add `production_out`, `production_in`; `packages/db/src/stock/posting.ts` (kinds, permission `batch.create`, reversal guard for `production_run` / `batch_operation`); `packages/db/src/purchasing/numbering.ts` key type `"purchase" | "batch" | "run"`; tests.
- [ ] Tests: RLS isolation on the four tables; `production kinds post with batch.create only`; `production movements cannot be reversed from the journal`; `public stock kinds unchanged`. Commit `feat(db): production tables and production stock kinds`.

### Task 3: DB — runs

**Files:** `packages/db/src/production/runs.ts` + test; export.
**Produces:** `createSievingRun(db, ctx, input)`, `createMixingRun(db, ctx, input)` (recipe approved else `errors.production.recipeNotApproved`; over-consumption → policy: block / allow / needs_approval → status `pending_approval`, no movements), `approveRun(db, ctx, id)` / `rejectRun(db, ctx, id, reason)` (`batch.approve`; pending only), `cancelRun(db, ctx, id, reason)` (posted → reverse in then out; pending → cancelled), `listRuns(db, ctx, { type?, status? })`, `getRun(db, ctx, id)` (inputs with expected vs actual, output lot, values when visible). Two-step posting per Global Constraints; lock the run row FOR UPDATE on every status change.
- [ ] Tests: Review Focus 1, 2, 4 by name + `mixing scales the recipe to the batch size`, `approve posts with the stock as it is now`, `viewer cannot create runs`. Commit `feat(db): sieving and mixing runs`.

### Task 4: DB — batches and operations

**Files:** `packages/db/src/production/{batches,operations}.ts` + tests; export.
**Produces:** `createBatch`, `updateBatch` (draft/planned only), `planBatch` (returns availability `{ needed, available, short }` per resource; never blocks), `finishProduction` (≥ 1 posted sowing else `errors.production.noSowing`; expected ready date default), `cancelBatch(db, ctx, id, reason)` (draft/planned `batch.create`; started `batch.approve` + reverse all posted operations newest first), `addFilling(db, ctx, batchId, input)` (plans a draft batch, moves planned → in_production; postStock `production_out` for bags (good + damaged) and substrate, ref `batch_operation`), `addSowing(db, ctx, batchId, input)` (sowing limit with locked batch row; seed lot of the material; resowing allowed past the limit), `cancelOperation(db, ctx, operationId, reason)` (reverse; recompute), `listBatches(db, ctx, { status?, speciesId? })`, `getBatch(db, ctx, id)` (header, counts { filledGood, filledDamaged, sown, resown }, operations with materials consumed and values when visible). Every write locks the batch row FOR UPDATE first.
- [ ] Tests: Review Focus 3, 5 by name + `first filling moves the batch to in production`, `filling consumes bags and substrate`, `sowing converts seeds to grams`, `finish needs a sowing`, `operations of another nursery are rejected`. Commit `feat(db): production batches with filling and sowing`.

### Task 5: Web — Production menu

**Files:** `apps/web/src/server/production.ts`; routes `_admin.production.batches.index.tsx`, `_admin.production.batches.$id.tsx`, `_admin.production.runs.index.tsx`, `_admin.production.runs.$id.tsx` (id `new-sieving` / `new-mixing` for forms); components `apps/web/src/components/production/*`; nav group `nav.groups.production` (Batches `Sprout`, Runs `Layers`) visible with production read permission; i18n + `production-labels.test.ts`.
- Batches list (number, species, sachet type, planned, filled, sown, status, expected ready); new batch dialog; batch page: header + status actions (Plan → shows availability table with shortages highlighted, Finish production, Cancel with reason), Fillings and Sowings tables with Add dialogs (bag material/location, substrate material/location, actual kg optional; seed lot with on-hand and expiry, sachets, seeds per sachet prefilled, seed grams computed live or entered, resowing switch) and Cancel per operation.
- Runs list (number, type, date, output, status, over-consumption badge), pending-approval filter with Approve / Reject (batch.approve); sieving form (input lines, output material/location, usable qty, waste shown); mixing form (approved recipe select, batch size, ingredient lines prefilled with expected and editable, over-consumption warning live, output qty default after loss); run page with cost per kg when visible and Cancel.
- Reuse stock quantity formatters, unit rules, error display, idempotency patterns.
- [ ] Implement; gates; browser (fr + ar): sieving 1 t → 850 kg, mixing with recipe (one pending over-consumption approved), batch create → plan (availability) → 2 fillings → sowing + resowing → finish; cancel a filling; refused run cancel after use. Commit `feat(web): production batches and runs`.

### Task 6: Docs

**Files:** `docs/{fr,ar}/01-production-process.md` (bulk runs), `04-data-model.md`, `05-states-transitions.md`, `06-screens.md`, `07-validation-rules.md`, `09-permissions.md`. Parity kept.
- [ ] Update; gates; commit `docs: phase 3a production`.
