# Phase 1d-3a — Questionnaire Engine & Platform Builder Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. **Execution:** delegated to Antigravity (`gemini-3.8-flash-high`, write-only mode — agy's command runner does not return results here); the orchestrator generates migrations, runs every gate uncached, verifies in the browser, commits and pushes `phase-1`.

**Goal:** The platform owner maintains the onboarding questionnaire in the app — versioned templates of sections and questions in Arabic and French, each question optionally bound to a policy, a catalog or a nursery field — and version 1 is seeded from `docs/{ar,fr}/11-questionnaire.md`. (Tenant answering, "Apply" and Settings → Questionnaire are phase 1d-3b.)

**Architecture:** Domain `packages/domain/src/questionnaire/` (question & binding model, `validateTemplate`, binding targets registry derived from `POLICY_DEFINITIONS` + `CATALOGS` + non-engine catalogs). DB: platform-owned (not tenant-scoped) tables `questionnaire_templates`, `q_sections`, `q_questions`; app_user gets SELECT only; writes go through the privileged pool behind a platform-admin check. Seed: `scripts/build-questionnaire-seed.mjs` parses both docs into `packages/db/src/questionnaire/seed-v1.json`, loaded idempotently by a seed function. Web: platform area `/_platform/questionnaire` (builder) visible only to platform admins.

**Tech Stack:** unchanged.

**Spec:** `docs/superpowers/specs/2026-10-12-pepiniere-erp-design.md` §5.3 (questionnaire engine), §3 (`_platform.*` super-admin routes), §12 AC-16; docs `docs/fr/10-saas-settings.md`, `docs/fr/11-questionnaire.md` (binding tags).

## Global Constraints

- **Platform admin** (spec gap — ruling): a user is a platform admin when their verified email is listed in env `PLATFORM_ADMIN_EMAILS` (comma-separated, case-insensitive). Exposed as `viewer.isPlatformAdmin` from `getViewer`. Platform routes and server fns reject everyone else with `errors.permission`.
- **Template lifecycle:** `draft → published → retired`. At most one draft at a time (`errors.questionnaire.draftExists`). Published versions are immutable (`errors.questionnaire.notEditable`). `newDraft()` clones the latest published version (sections + questions, new ids, `version = max + 1`). `publish(draft)` runs `validateTemplate` (any error → `ValidationError` keyed by `sections.<i>.questions.<j>.<field>`), then sets `published`, `publishedAt`, and retires nothing (older published versions stay readable for tenants that answered them). `retire(published)` only when a newer published version exists.
- **Question model:** `key` (slug `[a-z0-9_]{2,60}`, unique within the template), `type` `text|long_text|number|choice|multi_choice|boolean|repeater|file`, `labelAr`/`labelFr` (req, ≤500), `helpAr`/`helpFr` (≤1000, optional), `required` boolean, `unit` (≤20, optional, number only), `options` (choice/multi_choice: 2..30 `{ value: slug, labelAr, labelFr }`, unique values), `columns` (repeater only: 1..15 `{ key: slug, type: text|number|choice|boolean, labelAr, labelFr, options? }`), `position`, `binding` (nullable).
- **Bindings** (validated against a registry, never free strings at publish time):
  - `{ target: "policy", key }` — key ∈ `POLICY_DEFINITIONS`; question type must match the policy kind: enum → `choice` whose option values ⊆ the policy's allowed values; boolean → `boolean`; number → `number`.
  - `{ target: "catalog", catalog, mode: "rows", fieldMap: { <columnKey>: <field> } }` — `repeater` questions only; catalog ∈ `CATALOG_NAMES ∪ {sachet_types, soil_recipes, care_programs}`; every mapped field exists in that catalog's field list (engine catalogs: `CATALOGS[name].fields`; the three others: a static list exported next to their domain modules).
  - `{ target: "catalog", catalog, mode: "values", field }` — `text`/`long_text`/`multi_choice` questions whose answer is a list of values for one field (e.g. tree species names, price-list segments).
  - `{ target: "tenant", field }` — field ∈ `name|area`.
  - `null` → kept as a note.
  - Error keys: `errors.questionnaire.binding.unknownTarget|unknownKey|typeMismatch|unknownField|optionNotAllowed`.
- **Tables (platform-owned, no tenant_id, no RLS):** `questionnaire_templates` (id, version int unique, status, title_ar, title_fr, created_at, published_at null, created_by text); `q_sections` (id, template_id → templates ON DELETE CASCADE, position, title_ar, title_fr, description_ar null, description_fr null); `q_questions` (id, section_id → q_sections ON DELETE CASCADE, template_id (denormalised, for the unique key), position, key, type, label_ar, label_fr, help_ar, help_fr, required bool, unit, options jsonb, columns jsonb, binding jsonb), unique `(template_id, key)`. Grants: `GRANT SELECT` to app_user only; the app writes them with the privileged connection (`authDb`). The RLS-coverage test must keep passing (these tables have no tenant_id) — add them to an explicit "platform tables" allow-list in that test.
- **Seed v1:** generated from `docs/fr/11-questionnaire.md` + `docs/ar/11-questionnaire.md` (14 answerable sections — section 15 "Livrables" is narrative and skipped — 223 numbered questions, parity enforced). Rules: each `## n.` heading → section; numbered line → question; the `` `→ …` `` tag → binding (`policy:<k>` → policy; `tenant:<f>` → tenant; `catalog:<t>.<f>` → field binding; `note` → null). **Every `###` subsection whose questions all bind fields of the same catalog becomes ONE repeater question** whose columns are those fields (column labels = the question texts) with a `rows` binding. A policy-bound question becomes `choice`/`boolean`/`number` per the policy kind, with options from the policy's values and labels from the i18n policy option labels. Keys: `s<section>_q<n>` (repeaters: `s<section>_<catalog>`). The generated JSON is committed; a test asserts it passes `validateTemplate`, has 14 sections, bilingual labels on every question, and that re-running the builder reproduces it byte-for-byte.
- Gates (uncached): `npm test -- --force`, `npm run typecheck -- --force`, `npm run build`. Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Published immutability:** every write path (section/question add/edit/reorder/delete, template title) on a published version → `errors.questionnaire.notEditable`, nothing changed. Test `published template is immutable`.
2. **Binding/type mismatches are caught at publish**, not at apply: a `text` question bound to an enum policy, a `choice` whose options include a value the policy does not allow, a `rows` binding mapping to a field the catalog lacks. Test `publish rejects invalid bindings`.
3. **Non-admins cannot reach the builder** — server fns and the route both refuse; a nursery owner is not a platform admin. Test `non-admin cannot edit templates` (repository-level check) + browser check.
4. **Tenant reads cannot write**: app_user has SELECT only — an INSERT via the tenant connection fails. Test `app_user cannot write questionnaire tables`.
5. **Seed is deterministic and valid**: builder output stable; ar/fr parity; every binding validates. Test `seed v1 is valid and reproducible`.

---

### Task 1: Domain — question & binding model, validateTemplate, targets registry

**Files:** `packages/domain/src/questionnaire/{model,bindings,validate}.ts` + tests, `index.ts` export; export static field lists for `sachet_types`, `soil_recipes`, `care_programs` from their domain modules.
**Produces:** types `QuestionType`, `QuestionBinding`, `TemplateDraft`; `BINDING_TARGETS` (`policies`, `catalogs: Record<name, string[]>`, `tenantFields`); `validateTemplate(t: TemplateDraft): void` (throws `ValidationError`); `normalizeQuestion(input: unknown): QuestionValues`; `normalizeSection(input: unknown)`.
- [ ] Tests first for every rule in Global Constraints (keys, options, columns, each binding error key, the policy kind matrix). Commit `feat(domain): questionnaire model and binding validation`.

### Task 2: Seed builder

**Files:** `scripts/build-questionnaire-seed.mjs` + `scripts/build-questionnaire-seed.test.mjs` (repo's scripts test runner), output `packages/db/src/questionnaire/seed-v1.json`.
**Consumes:** Task 1 (`validateTemplate` used by the db-side seed test in Task 3).
- [ ] Tests first (parity, 15 sections, repeater grouping of the "Fiche …" subsections, policy question typing, deterministic output). Commit `feat(scripts): questionnaire v1 seed from the docs`.

### Task 3: DB — tables, grants, repository, seed loader

**Files:** schema (3 tables), migrations `0014_questionnaire.sql` (generated) + `0015_questionnaire_grants.sql` (custom), `packages/db/src/questionnaire/{repository,seed}.ts` + tests, RLS-coverage allow-list.
**Produces:** `PlatformContext = { userId: string; isPlatformAdmin: boolean }`; `listTemplates(db)`, `getTemplate(db, id)` (sections + questions ordered), `getLatestPublished(db)`; platform writes (all require `isPlatformAdmin`, else `PermissionDeniedError`): `createDraft(db, pctx)` (clone latest published, or empty v1 when none), `updateTemplateTitle`, `addSection|updateSection|moveSection|deleteSection`, `addQuestion|updateQuestion|moveQuestion|deleteQuestion`, `publishTemplate`, `retireTemplate`; `seedQuestionnaireV1(db)` (idempotent: inserts v1 published from seed JSON only when no template exists).
- [ ] Tests: the 5 Review Focus tests + `draft clones the latest published`, `only one draft`, `reorder keeps positions dense`, `seed is idempotent`. Commit `feat(db): versioned questionnaire templates with platform-only writes`.

### Task 4: Web — platform admin flag, builder screens

**Files:** `apps/web/src/server/{platform,questionnaire-admin}.ts`, `getViewer` gains `isPlatformAdmin`, routes `_platform.tsx` (guard) + `_platform.questionnaire.index.tsx` (versions list: version, status, published at, question count; actions New draft / Open / Publish / Retire) + `_platform.questionnaire.$id.tsx` (builder: sections sidebar, question list per section with move up/down, question sheet: type, key, labels ar/fr, help, required, unit, options editor, columns editor for repeaters, binding editor — target select → then policy key / catalog + mode + field(s) / tenant field — populated from `BINDING_TARGETS`; publish shows validation errors next to the offending questions), nav link "Platform" in the user menu only for platform admins, i18n ar/fr `platform.*` + `errors.questionnaire.*`, `apps/web/.env.example` gains `PLATFORM_ADMIN_EMAILS`; dev server boot calls `seedQuestionnaireV1`.
- [ ] Gates; browser check (admin: open v1, new draft, edit a label, bind a choice question to a policy with a wrong option → publish error shown, fix, publish v2; non-admin owner: no menu link and `/platform/questionnaire` refused). Commit `feat(web): platform questionnaire builder`.
