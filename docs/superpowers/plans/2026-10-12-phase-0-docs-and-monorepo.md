# Phase 0 — Bilingual Documentation & Monorepo Bootstrap Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Produce the mirrored Arabic/French documentation set under `docs/`, with an automated consistency checker. Bring the Nexora template into the repo root as the project monorepo, rebranded, with the CRM modules removed and build, typecheck and lint passing.

**Architecture:**
- The docs are plain Markdown in `docs/ar/` and `docs/fr/` with identical file names. A dependency-free Node script (`scripts/check-docs.mjs`, tested with `node:test`) enforces that the two folders mirror each other, the front-matter, and the questionnaire bindings.
- The monorepo is the template copied verbatim (Turborepo + npm workspaces), then trimmed. No backend yet; that is phase 1.

**Tech Stack:** Node ≥ 20 (machine has 24.19), npm workspaces, Turborepo, TanStack Start/Router, React 19, Tailwind v4, shadcn/ui (`@workspace/ui`), Markdown + Mermaid.

**Spec:** `docs/superpowers/specs/2026-10-12-pepiniere-erp-design.md`. Source material is `New Text Document.txt` at the repo root. The template source is `nexoratanstack-10/main-files/nexora-crm/` (gitignored; it stays on disk as the UI pattern reference for later phases).

## Global Constraints

- Docs language: **Arabic** in `docs/ar/`, **French** in `docs/fr/`. Technical identifiers (table names, statuses, policy keys, routes) stay in English inside both.
- Doc file names (identical in both folders): `00-overview.md`, `01-production-process.md`, `02-functional-spec.md`, `03-architecture.md`, `04-data-model.md`, `05-states-transitions.md`, `06-screens.md`, `07-validation-rules.md`, `08-costing-wages.md`, `09-permissions.md`, `10-saas-settings.md`, `11-questionnaire.md`, `12-acceptance-criteria.md`, `13-roadmap.md`.
- Every doc starts with front-matter `---\ntitle: <title>\nlang: ar|fr\n---`; `lang` must equal its folder.
- Docs content = source file reorganized **and updated with the spec's decisions** (stack is TanStack Start + Drizzle + PostgreSQL + Better Auth, not Laravel; multi-tenant; mass stored in grams, money in centimes DZD; AR default RTL + FR). Where source and spec disagree, the spec wins.
- Never invent nursery numbers. Questionnaire answers already known: name `pepiniere ain zaroug`; area 3 ha total, 1 ha used. Everything else is a question.
- Currency DZD. Batch code format `NUR-{YYYY}-{#####}`.
- Monorepo lives at repo root `pepiniere/` (`apps/web`, `packages/ui`). Root package name `pepiniere`. Vite `base` is `/`.
- Template UI is reused unchanged in style; do not restyle components in this phase.
- Windows dev machine: paths contain spaces (`C:\Projects\in progress\pepiniere`), `core.autocrlf=true` (files may be CRLF on disk).
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **CRLF on disk:** with `autocrlf=true`, docs may be checked out with `\r\n`. The checker must parse front-matter and headings identically for CRLF and LF. Covered by Task 1, test `handles CRLF files`.
2. **UTF-8 BOM:** Windows editors often save Arabic Markdown with a BOM, which breaks a naive `---` front-matter match. The checker must strip it. Covered by Task 1, test `handles BOM`.
3. **Paths with spaces:** the repo path contains spaces. The checker must work when the root contains a space. Covered by Task 1: all fixtures live under a temp dir named `docs fixture`.
4. **Mirror drift in the questionnaire:** a question added in `ar` but forgotten in `fr` must fail with the section heading named. Covered by Task 1, test `reports questionnaire count mismatch per section`.
5. **Leftover template identity:** a stray `/nexora-tanstack/` base path or "Nexora" string after rebranding breaks favicons and shows the wrong name. Covered by Task 2, step "grep for leftovers".

---

## File Structure

| Path | Responsibility |
|---|---|
| `scripts/check-docs.mjs` | `checkDocs(root)` + CLI; validates docs rules R1–R6 |
| `scripts/check-docs.test.mjs` | `node:test` suite for the checker using temp fixtures |
| `package.json` (root, from template) | adds scripts `docs:check`, `test:scripts` |
| `apps/web/**`, `packages/ui/**`, `turbo.json`, `tsconfig.json`, `.prettierrc`, `.prettierignore`, `.npmrc`, `package-lock.json` | copied from template |
| `apps/web/src/lib/format.ts` | `formatCompactDZD` (replaces `formatDealValue` used by team components) |
| `apps/web/src/config/site.ts`, `config/navigation.ts`, `routes/__root.tsx`, `vite.config.ts` | rebrand + nav trimmed to surviving routes |
| `docs/README.md` | bilingual index linking all 28 docs |
| `docs/ar/*.md`, `docs/fr/*.md` | the 14 mirrored documents |

---

### Task 1: Docs consistency checker

**Files:**
- Create: `scripts/check-docs.mjs`
- Create: `scripts/check-docs.test.mjs`
- Create: `package.json` (temporary minimal root: `{"name":"pepiniere","private":true,"type":"module","scripts":{"docs:check":"node scripts/check-docs.mjs","test:scripts":"node --test scripts/"}}`). Task 2 merges it with the template's root `package.json`.

**Interfaces:**
- Produces: `export async function checkDocs(rootDir: string): Promise<Array<{ file: string; message: string }>>`, where `rootDir` is the repo root and `file` is a path relative to it with forward slashes. CLI: `node scripts/check-docs.mjs [rootDir=cwd]` prints `file: message` per issue and exits with code 1 if there are issues, 0 with `docs OK (N files)` otherwise.
- Constant `DOC_FILES` (the 14 names from Global Constraints), exported.

Rules:
- **R1:** each of `DOC_FILES` exists in both `docs/ar` and `docs/fr`. An extra `.md` in either folder is reported as `unexpected file`.
- **R2:** front-matter is present with non-empty `title`, and `lang` equals the folder.
- **R3:** the count of `## ` headings is equal between mirrors.
- **R4:** in `11-questionnaire.md`, per `## ` section (by index), the count of question lines (`/^\d+\.\s/`) is equal between mirrors. Every question line contains a binding tag matching ``/`→ (policy|catalog|tenant|note)(:[A-Za-z0-9_.]+)?`/``. `note` takes no target; the others require one.
- **R5:** `04-data-model.md` contains a fenced ` ```mermaid ` block.
- **R6:** `docs/README.md` contains a link to every `ar/<file>` and `fr/<file>`.

- [ ] **Step 1: Write the failing tests** in `scripts/check-docs.test.mjs`. A helper `makeFixture(overrides)` writes a complete valid tree (README + 14×2 docs with front-matter, 1 `## ` heading each, a mermaid block in `04`, and `11` with one section holding two tagged questions) under `fs.mkdtemp(join(os.tmpdir(), 'docs fixture '))`; `overrides` maps relative path → content, or `null` to delete. Tests:
  - `valid tree has no issues` → `assert.deepEqual(await checkDocs(root), [])`
  - `missing fr mirror` (delete `docs/fr/03-architecture.md`) → an issue with `file === 'docs/fr/03-architecture.md'` and a message containing `missing`
  - `unexpected file` (add `docs/ar/99-extra.md`) → message contains `unexpected file`
  - `lang mismatch` (fr file with `lang: ar`) → message contains `lang`
  - `heading count mismatch` (extra `## ` in `docs/ar/02-functional-spec.md`) → issue on that pair
  - `reports questionnaire count mismatch per section` (3 questions in ar section 1, 2 in fr) → message contains the ar section heading text
  - `question without binding` → message contains `binding`
  - `note with target is invalid` (`` `→ note:x` ``) → issue
  - `missing mermaid` → issue on `docs/ar/04-data-model.md`
  - `README missing link` → issue on `docs/README.md` naming `fr/13-roadmap.md`
  - `handles CRLF files` (whole valid tree written with `\r\n`) → `[]`
  - `handles BOM` (prefix `\uFEFF` to every doc) → `[]`

- [ ] **Step 2: Run tests to verify they fail**
  Run: `node --test scripts/`
  Expected: FAIL (`Cannot find module ... check-docs.mjs`)

- [ ] **Step 3: Implement `checkDocs` and the CLI in `scripts/check-docs.mjs`.** Use only `node:fs/promises` and `node:path`. Normalize every file with `.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')` before parsing. Detect CLI mode with `import.meta.url === pathToFileURL(process.argv[1]).href`.

- [ ] **Step 4: Run tests to verify they pass**
  Run: `node --test scripts/`
  Expected: all 12 pass.

- [ ] **Step 5: Commit**
  ```bash
  git add scripts package.json
  git commit -m "chore: add bilingual docs consistency checker"
  ```

---

### Task 2: Import template as the monorepo, rebrand, strip CRM

**Files:**
- Copy from `nexoratanstack-10/main-files/nexora-crm/` to repo root: `apps/`, `packages/`, `turbo.json`, `tsconfig.json`, `.prettierrc`, `.prettierignore`, `.npmrc`, `package-lock.json`, `package.json`. Exclude `node_modules`, `.turbo`, `.output`, `.tanstack`, and the template's `README.md` and `.gitignore`.
- Modify: root `package.json`: `name` → `pepiniere`; keep template scripts; add `docs:check` and `test:scripts` from Task 1; add `"type": "module"`; remove the bogus `"web": "^0.0.1"` dependency.
- Modify: `.gitignore`: append the template's entries (`dist-ssr`, `*.local`, `.tanstack`, `.wrangler`, `.vinxi`, `__unconfig*`, `todos.json`, `*.tsbuildinfo`, `.DS_Store`).
- Delete: `apps/web/src/routes/_admin.{leads,deals,contacts,companies}.*.tsx`, `apps/web/src/components/{leads,deals,contacts,companies}/`, `apps/web/public/screenshots/`.
- Create: `apps/web/src/lib/format.ts`.
- Modify: `apps/web/src/components/team/{team-member-card,team-stats,team-table}.tsx` (import swap), `apps/web/src/config/site.ts`, `apps/web/src/config/navigation.ts`, `apps/web/src/routes/__root.tsx`, `apps/web/vite.config.ts`, every file under `apps/web/src/components/{auth,landing,settings,team}` and `app-sidebar.tsx` / `router.tsx` that contains "Nexora".
- Regenerate: `apps/web/src/routeTree.gen.ts` (via build/dev).

**Interfaces:**
- Produces: `export function formatCompactDZD(value: number): string` in `apps/web/src/lib/format.ts`. Behavior matches the template's `formatDealValue` but uses currency `DZD` and locale `fr-DZ`.
- Produces: `siteConfig = { name: "Pépinière ERP", description: "ERP de production pour pépinières forestières — نظام تسيير إنتاج المشاتل" }`. Later phases read `siteConfig.name` for branding.
- Produces: navigation groups limited to routes that exist: Overview (`/dashboard`), Analytics (`/reports`), Engagement (`/activities`, `/calendar`), Workspace (`/team`), Settings (`/settings`). Auth demo links are removed from the sidebar (the routes stay).

- [ ] **Step 1: Copy the template** with `robocopy` or `cp -r` using the exclusions above, then `npm install` at the root.
  Expected: install completes; `node_modules/@workspace/ui` resolves.

- [ ] **Step 2: Baseline check before edits**
  Run: `npm run typecheck && npm run build`
  Expected: both succeed on the untouched template. If they fail, stop and report; the template itself is broken.

- [ ] **Step 3: Commit the untouched import** (`chore: import Nexora UI template as monorepo base`) so the trim diff is reviewable on its own.

- [ ] **Step 4: Delete the CRM routes and components, add `formatCompactDZD`, swap the three team imports, trim navigation, set `vite.config.ts` `base: "/"`, and rebrand** `site.ts`, the `__root.tsx` title/description and all "Nexora" strings to use `siteConfig.name` or "Pépinière ERP". Also remove the `HeaderCreate` menu items that point to CRM entities (keep the component with an empty-state item "Bientôt" until phase 3 defines create actions).

- [ ] **Step 5: Grep for leftovers**
  Run: `grep -rniE "nexora|components/(leads|deals|contacts|companies)|formatDealValue" apps packages --include=*.ts --include=*.tsx --include=*.json --include=*.css`
  Expected: no output.

- [ ] **Step 6: Verify**
  Run: `npm run typecheck && npm run lint && npm run build && npm run test:scripts`
  Expected: all succeed.

- [ ] **Step 7: Smoke-run** `npm run dev` and open `http://localhost:3000/` and `/dashboard`, `/settings`, `/team`, `/auth/login`. Expected: each renders, the sidebar shows only the trimmed groups, the tab title says "Pépinière ERP", and favicons load (no 404 in the console).

- [ ] **Step 8: Commit** (`chore: rebrand template and remove CRM modules`)

---

### Task 3: README + overview, process, functional spec, architecture (docs 00–03)

**Files:** Create `docs/README.md`, `docs/{ar,fr}/{00-overview,01-production-process,02-functional-spec,03-architecture}.md`. Also create **stub** files for 04–13 in both languages (front-matter + `## ` title heading + the line `<!-- stub -->`), so the checker passes from this task on. Later tasks replace the stubs.

Content map:
- **README:** title AR + FR; what the project is (2 lines each language); a table of the 14 docs with links to `ar/` and `fr/`; a link to the spec and plans; "how to keep docs in sync: run `npm run docs:check`".
- **00-overview:** project definition and goals (source lines 10–28); decisions table (spec §1 "Decisions already taken"); out of scope (spec §1); first tenant facts (name, 3 ha / 1 ha); success criteria (spec §1).
- **01-production-process:** the 8 stages (source lines 30–71), each with inputs, outputs, records, and the responsible role; the operational rule on sub-batches and repeated care; a comparison table with a typical forest nursery cycle (sowing in sachets vs. seedbed + transplanting, hardening off, root pruning) noting which variant this nursery uses (direct sowing).
- **02-functional-spec:** modules 1–6 (source lines 73–173), the batch data card (lines 175–240), and the MVP scope list (spec §1).
- **03-architecture:** spec §2, §3, §4, §10, §11. Include the repo tree, the request flow (form → server fn → zod → permission → transaction → audit), tenancy with RLS, and i18n/RTL rules.

- [ ] **Step 1: Write the ar files, then the fr files** (same headings in the same order).
- [ ] **Step 2: Run** `npm run docs:check`. Expected: `docs OK (28 files)`.
- [ ] **Step 3: Commit** (`docs: add overview, process, functional spec, architecture (ar/fr)`)

---

### Task 4: Data model and state machines (docs 04–05)

**Files:** Replace stubs `docs/{ar,fr}/04-data-model.md`, `docs/{ar,fr}/05-states-transitions.md`.

Content map:
- **04-data-model:**
  - Storage conventions (spec §6: g/ml/unit as `numeric(14,3)`, money in `bigint` centimes, `tenant_id` everywhere, RLS).
  - Table catalog grouped as in spec §5.1, §5.2, §5.3 and §6. Each table has its purpose and key fields.
  - A Mermaid `erDiagram` covering at minimum: tenants, materials, material_lots, stock_movements, suppliers, purchases, purchase_items, soil_recipes, recipe_items, tree_species, seed_profiles, sachet_types, production_batches, operations, operation_materials, sowing_records, employees, labor_entries, wage_rules, care_schedules, care_records, quality_checks, nursery_stock, customers, sales_orders, sales_items, deliveries, delivery_items, questionnaire_templates, q_sections, q_questions, q_responses, tenant_policies.
  - Integrity rules (spec §6).
- **05-states-transitions:** spec §7. One Mermaid `stateDiagram-v2` per machine (batch, operation, sales order, delivery) plus a table of transition → guard → required permission.

- [ ] **Step 1: Write the ar files, then the fr files.**
- [ ] **Step 2: Run** `npm run docs:check`. Expected: `docs OK (28 files)`.
- [ ] **Step 3: Commit** (`docs: add data model and state machines (ar/fr)`)

---

### Task 5: Screens, validation, costing & wages, permissions (docs 06–09)

**Files:** Replace stubs 06–09 in both languages.

Content map:
- **06-screens:** spec §9 table, plus the batch detail tabs (source lines 1041–1058). For each screen, name the template component folder it reuses (`apps/web/src/components/...`; for removed CRM patterns, reference `nexoratanstack-10/main-files/nexora-crm/apps/web/src/components/<module>`).
- **07-validation-rules:** source lines 1060–1118, grouped (stock, production, workers, quality, sales), with each rule given an id `VR-STK-01`, `VR-PRD-01`, `VR-WRK-01`, `VR-QLT-01`, `VR-SAL-01`…
- **08-costing-wages:** the formulas from source lines 315–364 and 1120–1174 and spec §8 (`costing`, `wages`, `forecast`), written as plain-text formulas plus one worked example per formula. Example values are explicitly labeled as illustrative (e.g. 1 t mix, 1 kg fill → 1,000 sachets before loss), not nursery data. Lists the policy keys that change each formula (spec §5.2).
- **09-permissions:** the role matrix (source lines 1176–1347), with roles renamed to the spec §4 list, plus the permission keys (`batch.create`, `batch.approve`, `stock.issue`, `stock.adjust`, `wages.view`, `wages.record`, `care.schedule`, `care.record`, `quality.approve`, `pricing.manage`, `sales.create`, `delivery.approve`, `reports.view.*`, `settings.manage`, `members.manage`) and a note that roles are editable per nursery.

- [ ] **Step 1: Write the ar files, then the fr files.**
- [ ] **Step 2: Run** `npm run docs:check`. Expected: `docs OK (28 files)`.
- [ ] **Step 3: Commit** (`docs: add screens, validation, costing, permissions (ar/fr)`)

---

### Task 6: SaaS settings and questionnaire (docs 10–11)

**Files:** Replace stubs 10–11 in both languages.

Content map:
- **10-saas-settings:**
  - The three layers (spec §5): every catalog with its fields, and every policy key with its allowed values and default.
  - The questionnaire engine: question types, the binding JSON shapes (copy the three examples from spec §5.3), versioning/publish, the onboarding → apply → Settings flow with diff preview, and unbound answers as notes.
  - The Settings sidebar groups (spec §5.4).
- **11-questionnaire:**
  - All 15 sections from source lines 1506–2220, one `## ` heading per section, in source order. Instructions for filling it in (source lines 1511–1520) go in the intro, before the first `## `.
  - Every question is a numbered line ending with exactly one binding tag. Examples:
    - `1. ما الاسم التجاري للمشتل وموقعه؟ \`→ tenant:name\``
    - Sachet card fields → `` `→ catalog:sachet_types.length_cm` `` etc.
    - Seed card → `` `→ catalog:seed_profiles.seeds_per_kg` `` etc.
    - Wage table → `` `→ catalog:wage_rules.rate` ``
    - §14 philosophy questions → the matching `policy:` keys from spec §5.2.
    - Anything with no settings target → `` `→ note` ``.
  - Known answers appear as `> الإجابة الحالية: …` / `> Réponse actuelle : …` under questions 1–2. Question 3's answer is incomplete ("ادادا (") and is recorded as not yet answered.
  - Card-style blocks (sachet card, seed card, wage table, production history) become numbered questions, one per field, so they are countable and bound.

- [ ] **Step 1: Write the ar files, then the fr files.** The French translation must keep question order and count identical per section.
- [ ] **Step 2: Run** `npm run docs:check`. Expected: `docs OK (28 files)`. R4 validates counts and bindings.
- [ ] **Step 3: Cross-check bindings against the spec:**
  Run: `grep -ohE "→ (policy|catalog|tenant):[A-Za-z0-9_.]+" docs/ar/11-questionnaire.md | sort -u`
  Expected: every `policy:` key appears in spec §5.2, and every `catalog:<table>` names a table in spec §5.1. Fix any that don't.
- [ ] **Step 4: Commit** (`docs: add SaaS settings model and bound questionnaire (ar/fr)`)

---

### Task 7: Acceptance criteria and roadmap (docs 12–13)

**Files:** Replace stubs 12–13 in both languages.

Content map:
- **12-acceptance-criteria:** AC-01…AC-15 (source lines 1349–1440) plus AC-16…AC-18 (spec §12); the end-to-end scenario (source lines 1442–1465); the test layers (spec §12: unit, integration incl. RLS/permission/concurrency, E2E).
- **13-roadmap:** phases 0–5 (spec §13), each with its deliverables, its ACs, and its status (phase 0 = in progress). Then "next steps with the client": the three priority data items from source line 2220 (sachet photos and measurements, species/seed list with prices, one full batch history).

- [ ] **Step 1: Write the ar files, then the fr files.**
- [ ] **Step 2: Run** `npm run docs:check && npm run test:scripts`. Expected: `docs OK (28 files)`, tests pass, and `grep -rl "stub" docs/ar docs/fr` prints nothing.
- [ ] **Step 3: Commit** (`docs: add acceptance criteria and roadmap (ar/fr)`)
