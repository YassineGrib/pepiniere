# Pépinière ERP — Progress Report

*Date: 2026-10-17 · As of: 2026-10-17 · Branch: `main` (phase 4 merged as `c56b1fd`) · GitHub: `YassineGrib/pepiniere` (private)*

## 1. Summary

**Phases 1, 2, 3 and 4 are complete and merged into `main` as `c56b1fd`.** As of 2026-10-17, the nursery can now run its entire agricultural lifecycle in the app: stock and purchases, bulk soil prep (sieving and mixing), production batches (filling, sowing, resowing), full worker compensation (monthly attendance, task contracts, piece rate), care programs and task execution, germination counts, quality checks, ready seedling stock with transfers, losses, adjustments, and reversals, batch close, and approval workflows.

**Overall: about 93 % of the project.** Remaining: phase 5 (5a costing, 5b sales/deliveries/payments, 5c dashboard/reports/exports).

## 2. What was built since the last report

| Area | Delivered |
|---|---|
| **Care programs & tasks (phase 4a)** | Care programs per species generating tasks per growing batch; one care record covers several batches or a whole zone; consumes stock (`production_out`, ref `care_record`) and splits cost by `share_micro`; programs remain editable; cancellations safely revert tasks to due only when the batch can still receive care |
| **Germination counts (phase 4b)** | Full or sample counts with round-half-up estimation (`germinated × sown ÷ inspected`); approval workflow sets the official batch germination figure; cancel reasons recorded in notes |
| **Quality checks (phase 4b)** | Healthy, weak, and rejected breakdown with loss cause tracking (Σ loss causes ≤ rejected); healthy estimate recomputed at approval under batch lock (`germinated − Σ healthy already approved`); approval splits estimate over 1..10 locations and posts `ready_in` |
| **Ready seedling stock (phase 4b)** | Append-only nursery movements (`ready_in`, transfer, loss, adjustment, reversal) with idempotency keys; available = on hand − reserved (never negative); movements allowed only on ready batches; batch locked before stock rows |
| **Batch close (phase 4b)** | Normal close when ready stock is empty (`ready → closed`); forced close with reconciliation note writing off remaining balance as loss "closing" (not reversible); close blocked while plants are reserved; automatically cancels open care tasks and draft checks/counts |
| **Approval queue & dashboard** | Approval queue for draft germination counts and quality checks; dashboard ready seedlings card; batch tabs preserve active tab state across mutations |
| **Review fixes & hardening** | Production writes (filling, sowing, cancel) refused once batch is in `quality_review` / `ready` / `closed`; resowing restricted to `in_production` / `growing`; `cancelBatch` blocked while ready stock remains; care allowed on `growing`, `quality_review`, and `ready` batches; closing cancels open care tasks; late-task counts exclude closed/cancelled batches; bilingual duplicate field error handling |

## 3. Checked with your numbers (browser, French and Arabic)

- Monthly: 30 000 DZD, 2 days absent → **28 000**; advances 2 000 + 3 000 → **23 000** to pay; half a day on 20 000 → **19 666,67**.
- Contract: 4 800 agreed − 2 000 advance → **2 800**, then *Soldé*.
- Piece rate: 12 t × 400 = **4 800**; 1 200 accepted × 2 = **2 400**; 4 h × 150 = **600**.
- Production: 1 t of soil (5 000 DA) → 850 kg sieved at **5,88 DA/kg**; mix 150 + 110 kg → 247 kg at **4,91 DA/kg**; sowing 120 sachets × 2 seeds at 12 000/kg = **20 g**.
- Germination: 100 inspected in a 1 000 sachet batch, 92 germinated → **920** estimated germinated (`round(92 × 1 000 ÷ 100)`).
- Quality check & ready stock: a sample check of 85 healthy / 10 weak / 5 rejected on 920 germinated → **782** healthy; a full check approving **850** healthy allocated to Tunnel 1 (500) and Tunnel 2 (350) posted as `ready_in`; available on hand **850**, reserved **0**.
- Multi-batch care: 50 kg fertilizer across 2 batches (1 200 and 800 sachets) → cost split 60 % (**30 kg**) and 40 % (**20 kg**) via `share_micro`.

Tests: 664 domain · 405 database · 112 i18n · 12 auth · 50 script tests, plus typecheck, build and the docs check (28 files) — all green.

## 4. Reviews and what they caught

Every part had an independent review; all Critical and Important findings were fixed and re-tested before merging. Examples of real bugs caught before you ever saw them:
- Production operations (filling, sowing, cancel) could be executed on batches already in review/ready/closed → refused once a batch reaches `quality_review`, `ready`, or `closed`.
- Batches could be cancelled even while ready seedling stock remained on hand → `cancelBatch` refused while ready stock exists.
- Resowing was previously unrestricted → restricted strictly to `in_production` and `growing` states.
- Closing a batch left orphaned care tasks scheduled for the future → closing a batch now automatically cancels all its open care tasks.
- Late-task dashboard counts included closed and cancelled batches → filtered to exclude inactive batches.
- Care operations were blocked on batches undergoing quality review or ready → care now properly allowed across `growing`, `quality_review`, and `ready` states.
- Duplicate field error message missing translations in Arabic and French → added `errors.field.duplicate` across both dictionaries.
- Arabic users typing "1.500" would have saved 1,5 → now refused with an explanation.
- A purchase receipt could be reversed from the stock journal, leaving the purchase wrong → only from the purchase now.
- A two-item receipt linked each line to the other item's lot → fixed at the root (movements record their line).
- The same month's salary could be paid twice from two screens → overpayment refused, payments carry a request id.
- Cancelling a batch kept paying workers for its cancelled work → labour is cancelled with it.
- A per-day wage rule on sieving could have paid "6 000 days" → defaults only for matching units.
- Four nested database transactions that could hang approval screens.

## 5. Decisions made for phase 4 (with your "all recommended")

Recorded with reasons in `.superpowers/4-ledger-final.md`. Main ones:
- Care programs generate tasks automatically upon reaching `growing` (and on resowings); programs stay editable; one record never closes future tasks; cancellations safely revert tasks to due only when the batch can still receive care.
- Multi-batch and zone care records split materials and labour by `share_micro` per sachet count; materials post as `production_out` with ref `care_record`.
- Germination counting follows policy `quality.count_method` (full or sample); latest approved count is the batch figure.
- Quality approval recomputes healthy estimate under the batch lock (`germinated figure − Σ healthy already approved`); splits estimate across 1..10 storage locations as `ready_in`.
- Ready seedling stock is append-only with idempotency keys; available = on hand − reserved (never negative); batch locked before stock rows.
- Batch close is automatic when on hand = 0, or forced with a reconciliation note writing off balances as non-reversible closing losses; close refused if plants are reserved; closes open care tasks and cancels draft checks/counts.

## 6. Known minor items (logged, not blocking)

- `germination_counts` has no `cancel_reason` column: cancel reasons are appended to notes in French.
- Nursery movement date filters use UTC day bounds, not Algeria local timezone.
- `care_record_batches` lacks `sachets > 0` / `share_micro ≥ 0` checks and a `(tenant_id, batch_id)` index (needed for phase 5 costing).
- Editing a care program step does not retroactively update already generated tasks.
- Leftover template dashboard cards and `/reports` CRM template (phase 5c replaces them).
- True simultaneous use cannot be tested on the test database; lock orders were checked by hand and by reviewers.

## 7. Next: Phase 5 (costing, sales, deliveries, dashboard & reports)

Phase 5 will deliver **5a (costing)**, **5b (sales, deliveries, payments)**, and **5c (dashboard, reports, exports)**. The 12 design decisions have been accepted:

1. **Overhead allocation:** Overhead from monthly expense log allocated per sachet.
2. **Cost per seedling:** Cost per seedling frozen on the sale line at dispatch.
3. **Price list:** Price list editable with `pricing.manage` permission.
4. **Order lines per batch:** Order lines specified per batch.
5. **Stock reservation:** Seedlings reserved at sales order confirmation.
6. **Partial deliveries:** Partial deliveries supported across multiple shipments.
7. **Stock decrement:** Stock leaves ready seedling stock at dispatch.
8. **Commercial documents:** Delivery note (*bon de livraison*) and simple invoice (*facture*) with configurable TVA rate setting.
9. **Stamp duty:** Optional *droit de timbre* on cash payments/applicable invoices.
10. **Customer account payments:** Customer payments recorded against customer accounts and invoices.
11. **Returns policy:** Seedling returns processed per nursery policy (re-entry to ready stock or loss).
12. **Exports & Dashboard:** Excel for analytical reports, PDF for commercial documents, and real dashboard KPIs replacing template cards.
