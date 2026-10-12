# Pépinière ERP — Progress Report

*Date: 2026-10-12 · Branch: `phase-1` · GitHub: `YassineGrib/pepiniere` (private, fully synced)*

## 1. Summary

The SaaS foundation is built and working. Nurseries can register (in Arabic or French), log in, and stay strictly isolated from each other. The owner can edit the nursery's rules and **10 settings catalogs** directly in the app, with no code changes required.

**Phase 1 (foundation) is about 85% done.** What remains is soil recipes, care programs and the questionnaire engine. The operational modules (stock, production, care, sales) come next, in phases 2–5.

## 2. What exists today

| Area | Delivered |
|---|---|
| **Documentation** | 14 docs in Arabic and 14 in French (`docs/ar`, `docs/fr`), the design spec, 8 implementation plans, and a doc-consistency checker |
| **Accounts & nurseries** | Register a nursery, log in and out, protected pages, a recovery page if nursery creation fails. Nursery deletion through the API is blocked |
| **Data isolation** | Each nursery's data is isolated by the database itself (Postgres row-level security). A test fails if any table is ever left unprotected |
| **Permissions** | 8 roles and 20 permission keys, checked on the server. Wage rates are hidden without `wages.view`. Every change is written to the audit log |
| **Languages** | Arabic (right-to-left, default) and French. The whole template is mirrored for RTL, with an Arabic font and a language switcher. Language is detected on the server, so the page never renders in the wrong direction first |
| **Settings — rules** | 14 policies: costing method, negative stock, recipe overruns, wage period, quality sampling, sales and batch numbering. Each change is saved instantly and audited |
| **Settings — catalogs** | Sachet types, materials, stock locations, tree species, seed data, wage rules, quality criteria, treatment protocols, price lists |
| **Data rules** | French decimals (`1,2`), exact DZD money, weights stored in grams, duplicates and cross-nursery links rejected. Nothing is hard-deleted; records are deactivated instead |

## 3. Technical stack (as built)

- **Web app:** your Nexora template on TanStack Start (server functions), React 19, Tailwind, shadcn/ui.
- **Packages:**
  - `domain` — business rules
  - `db` — Drizzle and PostgreSQL
  - `auth` — Better Auth
  - `i18n` — Arabic and French
  - `ui` — template components
- **Database:** PostgreSQL in production. Development and tests use PGlite, because Docker isn't running on this machine. 10 migrations so far.

## 4. Quality

| Measure | Result |
|---|---|
| Automated tests | **151 package tests and 38 script tests, all passing** (final runs bypass the build cache) |
| Typecheck and build | Clean |
| Independent reviews | Every phase reviewed by a fresh reviewer. **0 Critical; 17 Important issues found, all 17 fixed**, with a test for each where possible |
| Mutation checks | Key safeguards were deliberately broken to confirm the tests catch them: isolation, permissions, duplicate rules, cross-nursery links |
| Browser checks | Every phase driven end to end in a real browser (headless Edge), in Arabic and French |

**Serious issues the reviews caught, all fixed:**
- Any query could read every nursery's data if it skipped the gateway.
- The nurseries table leaked all nursery names.
- A user could end up with an account but no nursery, with no way to recover.
- An owner could delete their own nursery's data through the API.
- The Settings screens froze when the session expired.
- Viewers could see wage rates.
- Database code leaked into the browser bundle.
- Policy values accepted junk.

## 5. How work is done now

Implementation is **delegated to Google Antigravity** (`agy`, Gemini 3.8 Flash High), at your request. I stay in charge of quality. For each task I:

1. write the brief;
2. check Antigravity's diff against it;
3. re-run every test myself;
4. verify the result in the browser;
5. commit and push `phase-1`.

So far, 4 tasks have gone through Antigravity, and all passed review on the first attempt.

## 6. Repository

- `main`: 3 commits (spec and plans)
- `phase-0`: 9 commits
- `phase-1`: 33 commits
- Everything is pushed; local and GitHub are identical.

## 7. Known limitations (non-blocking, recorded for later)

- **Template demo pages are still in English** (dashboard, reports, calendar, team, landing). They get replaced in phases 2–5.
- **13 lint errors inherited from the template.** They are false positives; a fix is planned (stricter typing).
- **Small validation gaps:**
  - extra decimals are silently rounded;
  - Arabic-Indic digits (`١٢٣`) aren't accepted;
  - sachet prices are visible to all members;
  - seed data has no sensible sort order.
- **Deployment not set up yet.** Production needs two database roles and an `.env` file (see `apps/web/.env.example`).

## 8. Next steps

| Step | Content |
|---|---|
| **Now** | Final review of phase 1d-2b (in progress) |
| **1d-2c** | Soil recipes with ingredient lines and versions. An approved recipe is locked; changes go through a new version. Planned and ready for Antigravity |
| **1d-2d** | Care programs: irrigation, fertilization and treatment schedules |
| **1d-3** | Questionnaire engine. You edit the questions, a new nursery answers them, and its Settings fill in automatically |
| **2 → 5** | Stock and purchases → production batches and wages → care and quality → costs, sales, deliveries, reports |

## 9. Needed from the client

These become the first real questionnaire answers and the test data:

1. Photos of the sachets, with their measurements.
2. The list of species and seeds, with prices.
3. One batch's complete history, from start to finish.
