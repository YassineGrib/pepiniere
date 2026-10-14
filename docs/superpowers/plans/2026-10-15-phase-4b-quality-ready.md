# Phase 4b — Germination, quality & ready seedlings Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. **Execution:** every task is delegated to Antigravity via `.claude/skills/agy-delegate` (model `gemini-3.8-flash-high`, `--dangerously-skip-permissions`) in **write-only mode**: agy writes files, the orchestrator generates migrations, runs every gate uncached (commit only when all pass), verifies in the browser (only while no job is writing files), commits and pushes `phase-4`. Each brief appends `.superpowers/briefs/LESSONS.txt`. User approval: "all recommended" (2026-10-15).

**Goal:** Agronomists record germination counts and quality checks per batch (full or sample per policy), with loss causes; approving a quality check moves its healthy seedlings into ready stock at chosen locations (partial readiness allowed), the batch goes growing → quality_review → ready, ready stock can be moved and written off, and a batch closes when its ready stock is empty or with a reconciliation note.

**Architecture:** Pure rules in `packages/domain/src/quality/` (sample extrapolation, check arithmetic, batch transitions). DB tables `germination_counts`, `quality_checks`, `quality_check_losses`, `nursery_stock` (batch × location balances), `nursery_stock_movements` (append-only like stock movements). Repositories `packages/db/src/quality/*`, `packages/db/src/nursery-stock/*`. Web: batch page Germination and Quality tabs, approval queue, Ready stock page, batch close.

**Spec:** `docs/superpowers/specs/2026-10-15-phase-4-care-quality-design.md` §4–§10; parent spec §7 batch states.

## Global Constraints

- **Counts are seedlings/sachets, integers ≥ 0** (no units).
- **Germination count:** date, method (`full` | `sample` per policy `quality.count_method`, sample % from the policy, overridable per count 1..100), sachets inspected, sachets germinated (≤ inspected); estimated germinated sachets for the batch = full → germinated; sample → round(germinated × sownSachets ÷ inspected) (half-up); germination % = germinated ÷ inspected; status `draft → approved` (quality.approve); the LATEST approved count is the batch's germinated figure; non-germinated sachets can be resown (phase 3 resowing).
- **Quality check:** date, criteria snapshot from the species' quality criteria (min age days, min height cm, min stem mm, root criteria, hardening days) shown as a checklist, inspected = healthy + weak + rejected (all integers ≥ 0, inspected > 0), loss causes rows (cause in disease | drought | pests | damage | other, count ≥ 0, Σ causes ≤ rejected), method full/sample with extrapolation to the batch: healthyEstimate = full → healthy; sample → round(healthy × availableSachets ÷ inspected); notes; status `draft → approved | cancelled`.
- **Approval** (quality.approve): starting a check moves the batch growing → quality_review; approving with healthy > 0 posts `ready_in` nursery stock movements for the healthy (estimated) count split over 1..N locations entered by the user (Σ = healthy estimate) and moves the batch → ready (partial readiness: the batch may receive several approved checks; weak stay growing; the batch returns to growing only while no ready stock was ever posted — keep it simple: once any check is approved the batch is `ready`, later checks still allowed on a ready batch); healthy = 0 → batch back to growing.
- **Nursery stock:** balances per (batch, location): on_hand, reserved (phase 5); movements `ready_in`, `transfer_out`/`transfer_in`, `loss` (reason), `adjustment` (count correction, reason), `reversal`; append-only (grants + trigger) with idempotency key; never negative.
- **Batch close:** ready → closed when Σ on hand = 0, or manually (batch.approve) with a reconciliation note that writes off the remaining stock as `loss` (reason "closing").
- **Permissions:** counts/checks create quality.approve or care.record? → create: `care.record` or `quality.approve`; approve/cancel: `quality.approve`; nursery stock moves/losses: `batch.approve`; reads: batch.create, quality.approve, care.record, reports.view.agronomy.
- **Error keys (ar+fr):** errors.quality.notFound, errors.quality.notDraft, errors.quality.countsMismatch (healthy+weak+rejected ≠ inspected), errors.quality.lossesExceedRejected, errors.quality.batchNotGrowing, errors.quality.splitMismatch (Σ locations ≠ healthy), errors.nurseryStock.insufficient (params available), errors.batch.notEmpty.
- Gates (uncached) as usual; commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. `sample extrapolation` — 1 000 sachets sown, sample 10 % (100 inspected, 92 germinated) → estimate 920; quality sample 100 inspected: 85 healthy / 10 weak / 5 rejected on 920 available → healthy estimate 782.
2. `approving a quality check creates ready stock` — 850 healthy split 500 @ Planche A + 350 @ Planche B → two ready_in movements, batch ready, balances 500 / 350.
3. `counts must add up` — healthy + weak + rejected ≠ inspected refused; losses > rejected refused.
4. `ready stock never negative` — loss of 600 on a 500 balance refused with available 500.
5. `batch closes only when empty unless forced` — close refused with stock; forced close writes off the rest as loss with the note.

---

### Task 1: Domain — quality rules
`packages/domain/src/quality/{germination,checks,stock,index}.ts` + tests: normalizeGerminationCount, estimateGerminated, normalizeQualityCheck (counts, losses, criteria snapshot), estimateHealthy, splitReady (validate Σ locations), canQualityTransition, canBatchQualityTransition (growing → quality_review → ready → closed, back to growing when healthy 0), nursery stock line rules. Worked numbers of Review Focus 1. Commit `feat(domain): germination, quality and ready stock rules`.

### Task 2: DB — tables
`germination_counts`, `quality_checks`, `quality_check_losses`, `nursery_stock` (unique batch × location), `nursery_stock_movements` (append-only: SELECT+INSERT grants + trigger, idempotency key unique per tenant, reverses_id unique), batch status check extended with quality_review, ready, closed; migrations + RLS draft; tests. Commit `feat(db): germination, quality and nursery stock tables`.

### Task 3: DB — repositories
`packages/db/src/quality/{germination,checks}.ts`, `packages/db/src/nursery-stock/{posting,reads}.ts`, batch close in `production/batches.ts`; locks: batch row → nursery stock rows (sorted); no nested transactions. Functions: createGerminationCount / approveGerminationCount / listGerminationCounts; createQualityCheck (moves batch to quality_review) / updateQualityCheck (draft) / approveQualityCheck(id, split[]) / cancelQualityCheck / listQualityChecks; postNurseryStock(kind transfer|loss|adjustment) / reverseNurseryMovement / listNurseryStock(filters: species, location, batch) / listNurseryMovements; closeBatch(id, { force, note }). Tests: the 5 Review Focus tests by name + `germination approval updates the batch figure`, `quality check on a non-growing batch refused`, `transfer moves ready seedlings between locations`, `viewer cannot approve quality`. Commit `feat(db): germination counts, quality checks, ready stock and batch close`.

### Task 4: Web
Batch page tabs "Germination" (counts list + new count dialog with method/sample %) and "Qualité" (checks list, new check dialog with criteria checklist, counts, losses, live totals; approve dialog splitting healthy seedlings over locations), approval queue page `/quality` (drafts to approve), Ready stock page `/nursery-stock` (by species / batch / location with on hand, transfer, loss, adjustment, movements), batch close action; dashboard "Plants prêts" card (total ready by species); nav group entries; i18n + labels test. Browser (fr + ar): germination sample 10 % → 920, quality 85/10/5 on sample → approve 782 split over 2 beds, transfer, loss, close refused then forced. Commit `feat(web): germination, quality and ready stock`.

### Task 5: Docs
`docs/{fr,ar}/01-production-process.md`, `04-data-model.md`, `05-states-transitions.md` (batch quality states, checks), `06-screens.md`, `07-validation-rules.md`, `09-permissions.md`. Commit `docs: phase 4b quality and ready stock`.
