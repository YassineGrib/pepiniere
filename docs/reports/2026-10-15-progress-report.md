# Pépinière ERP — Progress Report

*Date: 2026-10-15 (morning, after the overnight run) · Branch: `main` (phase 3 merged) · GitHub: `YassineGrib/pepiniere` (private)*

## 1. Summary

**Phases 1, 2 and 3 are complete and merged into `main`.** The nursery can now run its whole production side in the app: stock and purchases, bulk sieving and mixing, production batches (planning, filling, sowing, resowing), and all three kinds of workers with their pay — monthly salary with attendance, task contracts, and piece rate — with advances and payments.

**Overall: about 80 % of the project.** Remaining: phase 4 (care schedules, germination and quality → ready seedlings) and phase 5 (costing, sales, deliveries, dashboard and reports).

## 2. What was built since the last report

| Area | Delivered |
|---|---|
| **Stock (phase 2a)** | Opening stock, issue (FIFO), transfer, scrap, adjust, reversal; lots with expiry; counts; weighted average or FIFO valuation; low-stock and expiring alerts |
| **Purchases (phase 2b)** | Suppliers, purchases ordered first or bought on the spot, partial deliveries with transport folded into cost, close short, receipt reversal from the purchase only |
| **Production (phase 3a)** | Bulk sieving and mixing runs (cost flows from inputs, over-consumption blocked / allowed / sent for approval), batches with availability check, fillings, sowings, resowing (also while growing), finish → growing, cancellation by reversal |
| **Monthly workers (3b-1)** | Pay terms over time, daily attendance with half days, month closing (salary − absences × salary ÷ 30), advances and payments, reopening, worker balance |
| **Contracts & piece rate (3b-2)** | Task contracts (agreed amount, deadline, completion, settlement net of advances); piece-rate labour with frozen wage rules, approval and daily minimum; labour recorded on sieving, mixing, filling and sowing |

## 3. Checked with your numbers (browser, French and Arabic)

- Monthly: 30 000 DZD, 2 days absent → **28 000**; advances 2 000 + 3 000 → **23 000** to pay; half a day on 20 000 → **19 666,67**.
- Contract: 4 800 agreed − 2 000 advance → **2 800**, then *Soldé*.
- Piece rate: 12 t × 400 = **4 800**; 1 200 accepted × 2 = **2 400**; 4 h × 150 = **600**.
- Production: 1 t of soil (5 000 DA) → 850 kg sieved at **5,88 DA/kg**; mix 150 + 110 kg → 247 kg at **4,91 DA/kg**; sowing 120 sachets × 2 seeds at 12 000/kg = **20 g**.

Tests: 500 domain · 325 database · 98 i18n · 12 auth · 50 script tests, plus typecheck, build and the docs check — all green.

## 4. Reviews and what they caught

Every part had an independent review; all Critical and Important findings were fixed and re-tested before merging. Examples of real bugs caught before you ever saw them:
- Arabic users typing "1.500" would have saved 1,5 → now refused with an explanation.
- A purchase receipt could be reversed from the stock journal, leaving the purchase wrong → only from the purchase now.
- A two-item receipt linked each line to the other item's lot → fixed at the root (movements record their line).
- The same month's salary could be paid twice from two screens → overpayment refused, payments carry a request id.
- Cancelling a batch kept paying workers for its cancelled work → labour is cancelled with it.
- A per-day wage rule on sieving could have paid "6 000 days" → defaults only for matching units.
- Four nested database transactions that could hang approval screens.

## 5. Decisions made overnight (with your "do the recommended on all")

Recorded with reasons in `.superpowers/3a-ledger-final.md` and `.superpowers/3b-ledger-final.md`. Main ones: sieving/mixing in bulk; absences in half days; salary ÷ 30 by default (Settings can switch to the month's days); terms in force on the month's last day; days before a mid-month hire count as absent; contract status recomputed after every advance, payment or reversal; piece balances stay payable after a pay-type change; labour on a mixing run awaiting approval is kept as a draft and follows the run.

## 6. Known minor items (logged, not blocking)

- Below the stock alerts, the dashboard is still the template demo (replaced in phase 5).
- True simultaneous use cannot be tested on the test database; lock orders were checked by hand and by reviewers.
- GitHub was unreachable from this machine several times during the night; every push was retried until it went through.

## 7. Next — your input needed

**Phase 4 (care, germination, quality → ready seedlings)** is drafted in `docs/superpowers/specs/2026-10-15-phase-4-care-quality-design.md` with **7 questions** at the end (when care tasks start, irrigation per zone or per batch, water quantity, germination counting, who approves quality, partial readiness, photos). Nothing of phase 4 is built yet.
