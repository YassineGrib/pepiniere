# Phase 1d-2d — Care Programs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. **Execution:** every task is delegated to Antigravity via `.claude/skills/agy-delegate` (model `gemini-3.8-flash-high`, `--dangerously-skip-permissions`) in **write-only mode** (agy's command runner does not return results here): agy writes files, the orchestrator generates migrations, runs every gate uncached, verifies in the browser, commits and pushes `phase-1`.

**Goal:** Nurseries define their agronomic care programs in Settings — irrigation, fertilization, treatment, weeding and root-pruning steps per species and growth stage, each with a start day, optional end day, repeat interval, method and dose — so that phase 4 can generate care schedules for every batch from them.

**Architecture:** Not the generic catalog engine (programs carry step line items). Mirrors the soil-recipes slice without a version lifecycle: Domain `packages/domain/src/care-programs.ts` (pure normalisation + cross-field rules), DB `care_programs` + `care_program_steps` (forced RLS) with repository `packages/db/src/care-programs/repository.ts` (list/get/create/update with all-or-nothing step replace/setActive, audited), Web server fns `apps/web/src/server/care-programs.ts`, screen `care-programs-settings.tsx` + `care-program-sheet.tsx`, Settings section `care-programs` under Production.

**Tech Stack:** unchanged.

**Spec:** `docs/superpowers/specs/2026-10-12-pepiniere-erp-design.md` §2 ("Irrigation: scheduled program + manual logging"), §5.1 (`care_programs` + steps: species/stage, type irrigation/fertilization/treatment/weeding, recurrence, method manual/sprinkler/drip), §5.3 (`care_schedules` generated from programs — phase 4, out of scope here); docs `docs/fr/01-production-process.md` (care repeats per program; root pruning recorded as a care operation), `docs/fr/09-permissions.md` (`care.schedule` creates programs), `docs/fr/11-questionnaire.md` §care (fixed vs weather-dependent program, fertilization program per species).

## Global Constraints

- Program fields: `name` text req ≤80, unique per nursery case-insensitive (`errors.catalog.duplicate`); `speciesId` optional reference tree_species (null = all species); `growthStage` enum `germination|seedling|growth|hardening|any` (req; same values as treatment protocols); `weatherDependent` boolean (default false — "the program varies with weather", questionnaire); `notes` text ≤500 optional; `active` boolean (deactivate, never delete).
- Step fields (1..40 steps per program): `type` enum `irrigation|fertilization|treatment|weeding|root_pruning` (req); `startDay` integer 0..730 (req, days after sowing); `endDay` integer 0..730 optional, must be ≥ startDay (`errors.care.endBeforeStart` on `steps.<i>.endDay`); `everyDays` integer 1..365 optional (null = one-off); `method` enum `manual|sprinkler|drip|foliar|soil` optional, **required when type = irrigation**; `materialId` optional reference materials, **required when type = fertilization**; `treatmentProtocolId` optional reference treatment_protocols, **required when type = treatment**; `quantity` number >0 ≤1 000 000, ≤3 decimals, optional; `quantityUnit` enum `l_per_m2|ml_per_sachet|g_per_sachet|g_per_l|ml_per_l|minutes` required when quantity is given (and forbidden-as-orphan: unit without quantity → `errors.care.unitWithoutQuantity`); `notes` text ≤200 optional. Step error keys are `steps.<index>.<field>`; `steps` itself gets `errors.care.noSteps` (0) or `errors.field.range` (>40).
- References are checked under RLS inside the transaction: visible and active for new links; a link already present on the program being updated may be kept if since deactivated. Foreign/inactive → `errors.field.reference` on the exact key.
- Permissions: writes `care.schedule`; reads none.
- Audit: `care_program.create|update|activate|deactivate` with before/after snapshots (steps included).
- Tables: `care_programs` (id, tenant_id, created_at, active, name, species_id → tree_species null, growth_stage, weather_dependent bool not null default false, notes), unique `(tenant_id, lower(name))`; `care_program_steps` (id, tenant_id, program_id → care_programs ON DELETE CASCADE, position int, type, start_day int, end_day int null, every_days int null, method null, material_id → materials null, treatment_protocol_id → treatment_protocols null, quantity numeric(14,3) null, quantity_unit null, notes null). Both forced RLS `tenant_isolation`, CRUD grant to app_user.
- Error keys (ar+fr): `errors.care.noSteps`, `errors.care.endBeforeStart`, `errors.care.unitWithoutQuantity`, `errors.care.notFound`.
- Gates (uncached): `npm test -- --force`, `npm run typecheck -- --force`, `npm run build`.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Type-dependent requirements**: an irrigation step without method, a fertilization step without material, a treatment step without protocol are each rejected on the exact `steps.<i>.<field>` key; switching a step's type in an update re-applies the rule. Test `type-dependent fields are required`.
2. **Step replace is all-or-nothing**: an update with one invalid step leaves every old step intact. Test `invalid update keeps existing steps`.
3. **Cross-nursery references in steps** (material, protocol) and on the program (species) are rejected per key. Test `rejects another nursery's protocol in steps`.
4. **Day ranges**: endDay < startDay rejected; endDay = startDay allowed; everyDays 0 rejected (range). Test `day range rules`.
5. **Deactivated references kept on update**: a program whose fertilizer material was later deactivated can still be edited (other fields) without being forced to change the step. Test `deactivated material can be kept on update`.

---

### Task 1: Domain — care program normalisation

**Files:** `packages/domain/src/care-programs.ts` + `care-programs.test.ts`, export from `index.ts`.
**Produces:** `CARE_STEP_TYPES`, `CARE_METHODS`, `CARE_QUANTITY_UNITS`, `GROWTH_STAGES` (reuse the treatment protocol options list — export it from `catalogs/treatment-protocols.ts` if not exported, do not duplicate the literals); `type CareStepValues = { position; type; startDay; endDay: number|null; everyDays: number|null; method: string|null; materialId: string|null; treatmentProtocolId: string|null; quantity: number|null; quantityUnit: string|null; notes: string|null }`; `type CareProgramValues = { name; speciesId: string|null; growthStage; weatherDependent: boolean; notes: string|null; steps: CareStepValues[] }`; `normalizeCareProgram(input: unknown): CareProgramValues` — collects all errors then throws one `ValidationError`; reuses `parseOptionalNumber` (French comma, `decimals`), `isBlank`, UUID check as in recipes.ts.
- [ ] Tests first: valid program with 3 steps (irrigation every 2 days days 0..60 sprinkler; fertilization day 30 with material and quantity "2,5" g_per_l; treatment day 45 with protocol); type-dependent requirements (Review Focus 1); day range rules (Review Focus 4); unit without quantity; quantity with 4 decimals → `errors.field.decimals`; 0 steps → `errors.care.noSteps`; 41 steps → range; weatherDependent accepts true/false/"true"/"on", missing → false; enum smuggling → choice. See fail, implement, pass. Commit `feat(domain): care program normalisation`.

### Task 2: DB — tables, RLS, repository

**Files:** `packages/db/src/schema.ts` (2 tables), migrations `0012_care_programs.sql` (generated by orchestrator) + `0013_care_programs_rls.sql` (custom, content from agy), `packages/db/src/care-programs/repository.ts` + `repository.test.ts`, export from `index.ts`.
**Consumes:** Task 1 `normalizeCareProgram`, `CareProgramValues`.
**Produces:** `type CareProgramRow` (program fields + `active`, `createdAt`, `steps` ordered by position); `listCarePrograms(db, ctx, { includeInactive?: boolean })` ordered by lower(name); `getCareProgram(db, ctx, id)` (`NotFoundError("errors.care.notFound")`); `createCareProgram(db, ctx, input)`; `updateCareProgram(db, ctx, id, input)` (update + delete/insert steps in one transaction); `setCareProgramActive(db, ctx, id, active)`. Writes via `runAsTenant(…, "care.schedule")`, reads `null`; unique violations → `ConflictError("errors.catalog.duplicate")`.
- [ ] Tests (the 5 Review Focus tests by name + `viewer cannot create care programs`, `name is unique case-insensitively`, `list hides inactive unless asked`, `audit rows are written`, `steps keep their order`). Commit `feat(db): care programs with RLS and audited step replace`.

### Task 3: Web — server fns, i18n, screen

**Files:** `apps/web/src/server/care-programs.ts`, `apps/web/src/components/settings/{care-programs-settings,care-program-sheet}.tsx`, sidebar (`care-programs` after `recipes`, icon `Droplets`), content switch, ar/fr keys (`carePrograms.*`, step types, methods, units, growth stages reuse `catalogs.treatment_protocols.options.growthStage`, error keys), i18n label test.
- Screen: table (name, species or "all species", growth stage, step count, weather-dependent badge, active), show-inactive switch, add, row actions Edit / Deactivate|Activate. Sheet: program fields + step rows (type select; start day; end day; every N days; method select shown for irrigation (optional otherwise); material select shown for fertilization (and optional for others); protocol select shown for treatment; quantity + unit; notes; remove), "add step", errors under each row. Steps sorted by startDay on display only (position = entry order).
- [ ] Implement; gates; orchestrator browser check in ar/fr (create program with irrigation + fertilization + treatment steps, error when irrigation lacks method, edit, deactivate). Commit `feat(web): care programs in settings`.
