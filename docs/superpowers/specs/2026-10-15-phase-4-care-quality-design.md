# Phase 4 — Care, germination & quality — design

Status: **APPROVED** 2026-10-15 — the user answered "all recommended" to the questions in §9; the proposals below are the decisions.
Parent spec: `2026-10-12-pepiniere-erp-design.md` (§7 batch states `growing ⇄ quality_review → ready → closed`, care & quality tables, §13 phase 4). Builds on phase 3 (batches, workers, labour on operations).

## 1. Intent

Once a batch is sown it must be looked after (irrigation, fertilization, treatments, weeding, root pruning) on a schedule, its germination and health must be counted, and only seedlings that pass the species' quality criteria become **ready** stock that sales (phase 5) can reserve and deliver. The questionnaire's sections 7 (irrigation & care) and 8 (growth & losses) describe this.

Success: when a batch is finished (growing), the app generates its care tasks from the care programs (phase 1 settings); supervisors see what is due today and what is late; workers record care done (with materials consumed through the stock engine and labour through the wage engine); agronomists record germination and quality counts; an approved quality check moves healthy seedlings into ready stock per location; counts stay separate: filled → sown → germinated → healthy → ready.

## 2. Proposed scope and split

- **4a — care:** care schedules generated from care programs per batch, today/late task lists, care records (done/skipped, materials consumed, workers), alerts for late tasks on the dashboard.
- **4b — germination & quality:** germination counts, quality checks (full or sample per policy `quality.count_method`), losses with causes, approval, ready seedlings stock (`nursery_stock`: batch × location, on hand, reserved), batch → ready → closed.

## 3. Care (4a) — proposal

- **Generation:** when a batch enters `growing` (and on resowing), for every active care program matching the batch species (or "all species") and growth stage, create `care_schedules` rows: for each step, from sowing date + startDay to sowing date + endDay (or startDay only when one-off) every `everyDays` days. Weather-dependent programs generate the same schedule but tasks can be postponed (new due date) or skipped with a reason.
- **Tasks:** status `due → done | skipped | postponed`; late = due and due_at < today (Algeria date). Lists: today, late, next 7 days; per batch and per zone (location).
- **Recording care:** one care record per task (or a free care record without a schedule): date, done by workers (labour section from phase 3 — piece-rate workers paid by the wage rule of the task irrigation/treatment/weeding; others recorded), materials consumed (fertilizer, treatment products) posted as `production_out` stock movements with ref `care_record`, quantity of water optional (questionnaire Q7.6), notes.
- **Whole-zone irrigation (Q7.3):** a care record can cover several batches of the same location at once; materials and labour split per batch by sachet count (for costing in phase 5).
- **Alerts:** late care tasks count on the dashboard (card like low stock).

## 4. Germination & quality (4b) — proposal

- **Germination count:** date, sachets inspected, sachets germinated (≥ 1 seedling), method full / sample (sample % from policy); extrapolated totals for sample counts; several counts allowed (Q8.2); the latest approved count is the batch's germinated figure. Non-germinated sachets can be resown (phase 3 resowing).
- **Quality check:** date, criteria from the species' quality criteria (min age, min height cm, min stem mm, roots, hardening days), inspected / healthy / weak / rejected (healthy + weak + rejected = inspected), loss causes (select list: disease, drought, pests, damage, other) with counts, optional photos (attachments, later), notes; status `draft → approved` by `quality.approve`.
- **Batch states:** `growing → quality_review` when a quality check is started; approving a check with healthy > 0 → the healthy count enters `nursery_stock` at the batch location (or chosen locations) and the batch becomes `ready`; weak can be sent back to growing (batch stays partially ready — ready qty grows with each approved check); rejected are losses.
- **Ready stock:** `nursery_stock` (batch × location: on hand, reserved) with movements (`ready_in`, `transfer`, `loss`, later `sale`); a ready batch closes when on hand = 0 or manually with a reconciliation note (`ready → closed`).

## 5. Data (both parts, all tenant tables with RLS)

`care_schedules` (batch, program, step, task type, due_date, status, postponed_to, skip_reason, care_record_id), `care_records` (date, task type, locations/batches covered, water qty, notes, movement group, status), `care_record_batches` (record × batch share), `germination_counts`, `quality_checks` (+ loss causes), `nursery_stock` + `nursery_stock_movements` (append-only like stock movements).

## 6. Permissions

care.schedule (programs, generation, postpone), care.record (record care), quality.approve (approve counts/checks), batch.approve (close a batch manually); reads per existing report keys.

## 7. Screens

Care: Today / Late / Upcoming task lists, record-care dialog (workers + materials), batch page "Care" tab. Quality: batch page "Germination" and "Quality" tabs, approval queue. Ready stock: list per species / batch / location (feeds phase 5 sales).

## 8. Testing

Schedule generation worked example (program: irrigation every 2 days from day 0 to 60 → 31 tasks), late detection at Algeria midnight, care record consuming fertilizer at stock cost, sample count extrapolation (10 % sample of 1 000 sachets, 92 germinated in 100 → 920), quality approval moving 850 healthy into ready stock, batch close conditions.

## 9. Open questions for the user (morning)

1. **When do care tasks start?** Proposed: generated automatically when production is finished (batch → growing), using the care programs of the batch's species. Alternative: a supervisor generates them manually per batch.
2. **Irrigation per zone or per batch?** Proposed: one record can cover a whole zone (several batches), shared by sachet count (Q7.3).
3. **Water quantity:** record it (litres) or only that irrigation was done? Proposed: optional litres (Q7.6).
4. **Germination counting:** full count or sample? Proposed: follow the existing policy `quality.count_method` (full default, sample with %).
5. **Who approves quality?** Proposed: agronomist (`quality.approve`), as in the default roles.
6. **Partial readiness:** can part of a batch be ready while the rest keeps growing? Proposed: yes — each approved quality check moves its healthy count to ready stock.
7. **Photos** of quality checks: needed now, or later? Proposed: later (phase 5 attachments).

## 10. Decisions (2026-10-15)

All recommended answers accepted: (1) care tasks generated automatically when a batch enters growing (and for each resowing), from the active care programs of the species or all species; (2) one care record can cover a whole zone, shared by sachet count; (3) optional water litres; (4) germination counting follows policy quality.count_method; (5) quality approved by quality.approve (agronomist); (6) partial readiness — every approved check moves its healthy count to ready stock; (7) photos later.

Implementation rulings: program growth stages are informational (steps already carry day offsets from sowing); care step types map to wage tasks irrigation→irrigation, fertilization→treatment, treatment→treatment, weeding→weeding, root_pruning→misc; care materials post as production_out with ref_type care_record (reversible only from the care record); labour entries get source_type care.
