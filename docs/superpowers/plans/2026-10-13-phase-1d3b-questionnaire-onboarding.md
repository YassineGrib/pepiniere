# Phase 1d-3b — Questionnaire Onboarding, Apply & Settings Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. **Execution:** delegated to Antigravity (`gemini-3.8-flash-high`, write-only mode); the orchestrator generates migrations, runs every gate uncached, verifies in the browser, commits and pushes `phase-1`. Every brief carries `.superpowers/briefs/LESSONS.txt`.

**Goal:** A new nursery answers the published questionnaire in an onboarding wizard (sections, progress "n / N", save & resume); "Apply" previews the changes its answers make to Settings and, on confirmation, writes them in one transaction; later, Settings → Questionnaire shows the answers, lets the nursery re-answer and re-apply with a diff, and lists unbound answers as notes. Closes AC-16.

**Architecture:** Domain `packages/domain/src/questionnaire/{answers,apply}.ts` — `normalizeAnswer(question, raw)` per question type and the pure `planApply(template, answers, current) → ApplyPlan` (list of typed upserts + a human diff), no I/O. DB: tenant-scoped `q_responses` (forced RLS) holding answers per template version; repository `packages/db/src/questionnaire/responses.ts` (`getResponse`, `saveAnswers`, `previewApply`, `applyResponse`) where `applyResponse` executes the plan through the EXISTING write paths (`updatePolicy`, catalog repository, sachet types, tenant name) inside one transaction and records `appliedAt`/`appliedVersion`. Web: route `/onboarding/questionnaire` (wizard) reached after nursery creation, and Settings section `questionnaire`.

**Spec:** `docs/superpowers/specs/2026-10-12-pepiniere-erp-design.md` §5.3 (tenant flow, apply, later editing), §12 AC-16; docs `docs/fr/10-saas-settings.md`, `docs/fr/11-questionnaire.md`; phase 1d-3a plan (bindings, template model).

## Global Constraints

- **Answers** (`q_responses`: id, tenant_id, template_id → questionnaire_templates, answers jsonb `{ [questionKey]: value }`, status `in_progress|applied`, updated_at, applied_at null, applied_by null; unique (tenant_id, template_id); forced RLS `tenant_isolation`; CRUD to app_user). Value shapes: text/long_text → string ≤4000; number → number (French comma accepted on input); choice → option value; multi_choice → option values (unique); boolean → boolean; repeater → array (≤100 rows) of `{ [columnKey]: value }` typed by column; file → not supported in this phase (question shown read-only with a "coming soon" note, never required). Invalid → `ValidationError` keyed `answers.<questionKey>` / `answers.<questionKey>.<row>.<column>`.
- **Save & resume:** saving a section stores its answers (partial answers allowed; `required` is enforced only on Apply). The wizard resumes at the first section with an unanswered required question.
- **Apply plan (pure):** for each answered question with a binding:
  - policy → `{ kind: "policy", key, value }` mapped to the stored shape (`stock.allow_negative`: "false" → `false`; `quality.count_method`: "full" → `{ method: "full" }`, "sample" → `{ method: "sample", samplePct: <current or policy default> }`), validated with `validatePolicyValue`.
  - tenant → `{ kind: "tenant", field: "name" }` (area → stored in tenant metadata JSON `area`).
  - catalog values (list of strings, one per line or multi_choice values) → one `create` per value not already present (case-insensitive match on the field) — never deletes or deactivates; for `tree_species.nameAr` also fills `nameFr` with the same text and requires a category → defaults to `other` (if the enum has no `other`, the item goes to a "needs completion" list instead of being created).
  - catalog rows (repeater) → one `create` per row through the catalog's own normaliser (engine catalogs: `normalizeRecord`; sachet_types: `normalizeSachetType`; wage_rules etc.); a row whose normaliser rejects it is not written and is reported in the diff with its error keys; rows matching an existing record by the catalog's unique field are reported as "exists — unchanged" (no updates in this phase).
  - soil_recipes / care_programs bindings → reported as "enter in Settings" items (no automatic creation: they need line items the questionnaire does not capture).
  - unbound answers → "notes" list.
- **Apply execution:** one transaction; requires `settings.manage` (owner/admin); every write goes through the existing repository function so its own permission, validation, RLS and audit apply; an audit row `questionnaire.apply` with the plan summary. Re-applying is idempotent (creates only what is missing, policies set to the answered value).
- **Onboarding flow:** after nursery creation the owner lands on `/onboarding/questionnaire` (skippable — "do it later" goes to the dashboard and Settings shows a banner until applied). Version shown is the latest published at the time the response was started; if a newer version is published later, Settings → Questionnaire offers "answer new questions".
- Error keys ar+fr: `errors.questionnaire.answer.invalid`, `errors.questionnaire.required` (Apply blocked: list of unanswered required questions), `errors.questionnaire.noPublished`.
- Gates (uncached): `npm test -- --force`, `npm run typecheck -- --force`, `npm run build`, `npm run test:scripts`. Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Apply never destroys settings**: an answer listing 2 species when the nursery already has 5 creates nothing new and deactivates nothing; a policy re-apply with the same answer writes no change. Test `apply is additive and idempotent`.
2. **Apply is all-or-nothing**: if any planned write fails unexpectedly (e.g. a duplicate created concurrently), nothing from the plan persists. Test `apply rolls back on failure`.
3. **Bad rows don't block good rows in the preview, but Apply only writes valid ones** and reports the rejected rows with their keys. Test `invalid repeater rows are reported, valid rows applied`.
4. **Policy shape mapping**: "false"/"sample" answers reach the stored shapes; the preview shows the human labels. Test `policy answers map to stored shapes`.
5. **Cross-tenant isolation of responses**: another nursery's response is invisible and cannot be applied. Test `responses are tenant-isolated`.

---

### Task 1: Domain — answers & apply plan

**Files:** `packages/domain/src/questionnaire/{answers,apply}.ts` + tests.
**Produces:** `normalizeAnswer(question, raw)`, `normalizeAnswers(template, raw)`, `missingRequired(template, answers): string[]`, `planApply(template, answers, current: CurrentSettings): ApplyPlan` with `ApplyPlan = { writes: PlannedWrite[]; rejected: { questionKey; row?: number; errors: Record<string,string> }[]; manual: { questionKey; catalog }[]; notes: { questionKey; value }[]; unchanged: { questionKey; detail }[] }` and `CurrentSettings = { policies; tenant: { name; area }; catalogs: Record<name, { key: string }[]> }` (keys = existing unique values, lower-cased in the domain, compared in SQL in the repository).
- [ ] Tests first for every value shape, required, each binding kind, the two policy shape mappings, additive/idempotent planning. Commit `feat(domain): questionnaire answers and apply plan`.

### Task 2: DB — responses table, repository, apply

**Files:** schema (`q_responses`), migrations (generated + RLS custom), `packages/db/src/questionnaire/responses.ts` + tests.
**Produces:** `getResponse(db, ctx, templateId?)`, `saveAnswers(db, ctx, templateId, sectionAnswers)`, `previewApply(db, ctx, responseId)`, `applyResponse(db, ctx, responseId)`.
- [ ] Tests: the 5 Review Focus tests + `apply requires settings.manage`, `required answers block apply`, `resume returns saved answers`. Commit `feat(db): questionnaire responses with transactional apply`.

### Task 3: Web — onboarding wizard, apply preview, Settings → Questionnaire

**Files:** `apps/web/src/server/questionnaire.ts`, route `onboarding.questionnaire.tsx`, components `questionnaire/{wizard,question-field,repeater-field,apply-preview}.tsx`, Settings section `questionnaire` (+ banner when not applied), redirect after nursery creation, i18n ar/fr.
- [ ] Gates; browser check ar/fr: new nursery → wizard → answer sections 1–2 (name, sachet table with 2 rows, one invalid) → save & leave → resume at the right section → Apply preview lists 1 sachet created, 1 rejected row with its error, notes → confirm → Settings shows the sachet and the policy; re-apply → no changes. Commit `feat(web): questionnaire onboarding and apply`.
