# Phase 1d-2c — Versioned Soil Recipes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. **Execution:** every task is delegated to Antigravity via `.claude/skills/agy-delegate` (model `gemini-3.8-flash-high`, `--dangerously-skip-permissions`); the orchestrator reviews, re-runs gates uncached, verifies in the browser, commits and pushes `phase-1`.

**Goal:** Nurseries manage their soil-mix recipes in Settings: a recipe has line items (material + quantity in kg), an expected loss %, the fertilizer stage, optional species; recipes are **versioned** — an approved version is immutable, changes go through a new draft version, approving a version archives the previously approved version of the same recipe.

**Architecture:** Not the generic catalog engine (line items + lifecycle). Domain: `packages/domain/src/recipes.ts` (input normalisation + lifecycle rules as pure functions). DB: `soil_recipes` + `soil_recipe_items` tables (RLS like every tenant table), repository `packages/db/src/recipes/repository.ts` with transactional lifecycle operations and audit. Web: server fns `apps/web/src/server/recipes.ts` (zod-validated, `action()` results), screen `apps/web/src/components/settings/recipes-settings.tsx` + `recipe-sheet.tsx` (line-item editor), Settings section `recipes` under Production.

**Tech Stack:** unchanged.

**Spec:** `docs/superpowers/specs/2026-10-12-pepiniere-erp-design.md` §5.1 (`soil_recipes` + `recipe_items`: name, version, status draft/approved/archived, items, expected loss, fertilizer stage, species), §6 integrity ("Approved recipes are immutable; editing one creates a new version"), §8 validation; docs `docs/fr/07-validation-rules.md` VR-PRD-08.

## Global Constraints

- Statuses: `draft | approved | archived`. Only `draft` can be edited or deleted. `approve(draft)` sets `approved`, `approvedAt`, `approvedBy` (user id), and in the same transaction sets the previously `approved` version of the same recipe family (same `name`, case-insensitive) to `archived`. `newVersion(approvedOrArchived)` creates a `draft` copy (same name, items copied) with `version = max(version of family) + 1`. At most one draft per family (a second `newVersion` while a draft exists → `ConflictError("errors.recipe.draftExists")`).
- Recipe input: `name` (text req ≤80), `fertilizerStage` enum `during_mixing|after_mixing|none` (req), `expectedLossPct` number 0..50 (optional), `speciesId` reference to tree_species (optional, must be visible+active for new links), `notes` text ≤500 optional, `items` array 1..30 of `{ materialId (reference materials, req, active), quantityKg number >0 ≤100000 }`; a material may appear only once per recipe (`errors.recipe.duplicateMaterial` on that item). Quantities stored in grams (`numeric(14,3)`), entered/displayed in kg with French decimal comma accepted.
- Derived: `batchSizeKg` = sum of item quantities (not stored separately).
- Write permission: `batch.approve` (production manager and owner — recipes belong to production, see docs/fr/09-permissions.md); read: none. Every create/update/approve/new-version/delete writes an audit row `soil_recipe.<action>` with snapshots.
- Error keys (ar+fr): `errors.recipe.notEditable`, `errors.recipe.draftExists`, `errors.recipe.duplicateMaterial`, `errors.recipe.noItems`, `errors.recipe.notFound`.
- Tables: `soil_recipes` (catalog-like base: id, tenant_id, created_at; plus name, version int, status, fertilizer_stage, expected_loss_pct numeric(5,2), species_id uuid null → tree_species, notes, approved_at timestamptz null, approved_by text null), unique `(tenant_id, lower(name), version)`; partial unique index "one approved per family" `(tenant_id, lower(name)) WHERE status = 'approved'` and "one draft per family" `(tenant_id, lower(name)) WHERE status = 'draft'`. `soil_recipe_items` (id, tenant_id, recipe_id → soil_recipes ON DELETE CASCADE, material_id → materials, quantity_g numeric(14,3) not null, position int not null), unique `(recipe_id, material_id)`. Both RLS-forced with `tenant_isolation`, CRUD grant to app_user.
- Gates (uncached): `npm test -- --force`, `npm run typecheck -- --force`, `npm run build`.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Editing an approved recipe** through the update endpoint must fail with `errors.recipe.notEditable` and change nothing (items included). Test `approved recipe is immutable`.
2. **Approve archives the previous version atomically**: after approving v2, v1 is archived and exactly one approved version exists; a concurrent second approve must hit the partial unique index → conflict, never two approved. Test `approving v2 archives v1`.
3. **Foreign or inactive materials in items** rejected per item (`items.<index>.materialId` → `errors.field.reference`). Test `rejects another nursery's material in items`.
4. **Line-item replace on update** is all-or-nothing (delete + insert inside the transaction); a validation error leaves the old items intact. Test `invalid update keeps existing items`.
5. **Case-insensitive family**: "Mélange A" and "mélange a" are the same family for versioning and uniqueness. Test `family is case-insensitive`.

---

### Task 1: Domain — recipe input + lifecycle rules

**Files:** `packages/domain/src/recipes.ts` + `recipes.test.ts`, export from `index.ts`.
**Produces:** `normalizeRecipe(input: unknown): RecipeValues` (throws `ValidationError` with keys like `name`, `items`, `items.2.quantityKg`, `items.1.materialId`); `RecipeValues = { name; fertilizerStage; expectedLossPct: number|null; speciesId: string|null; notes: string|null; items: { materialId: string; quantityG: number; position: number }[] }`; `batchSizeKg(items)`; `canEdit(status)`, `RECIPE_STATUSES`.
- [ ] Tests first (French decimals "12,5" kg → 12500 g; no items → `errors.recipe.noItems`; duplicate material → `items.1.materialId: errors.recipe.duplicateMaterial`; quantity 0 → range; >30 items → range; bad uuid → reference; enum smuggling → choice), see fail, implement, pass, typecheck. Commit `feat(domain): soil recipe input normalisation and lifecycle rules`.

### Task 2: DB — tables, RLS, repository with lifecycle

**Files:** `packages/db/src/schema.ts` (2 tables), migrations `0010_soil_recipes.sql` (generated) + `0011_soil_recipes_rls.sql` (custom, like 0009), `packages/db/src/recipes/repository.ts` + `repository.test.ts`, export from `index.ts`.
**Produces:** `listRecipes(db, ctx, { includeArchived?: boolean })` → recipes with `items` and computed `batchSizeKg`; `getRecipe(db, ctx, id)`; `createRecipe(db, ctx, input)` (version 1, draft; `ConflictError("errors.catalog.duplicate")` if the family exists); `updateRecipe(db, ctx, id, input)` (draft only); `approveRecipe(db, ctx, id)`; `newRecipeVersion(db, ctx, id)`; `deleteRecipeDraft(db, ctx, id)`. All via `runAsTenant(…, "batch.approve" | null for reads)`, references checked under RLS (reuse the approach of `packages/db/src/catalogs/repository.ts` checkReferences), unique violations mapped, audit rows written.
- [ ] Tests first (the 5 Review Focus tests + `viewer cannot create recipes`, `newVersion copies items and bumps version`, `second draft for a family is a conflict`, `delete only drafts`), RLS coverage test stays green. Commit `feat(db): versioned soil recipes with RLS and audited lifecycle`.

### Task 3: Web — server fns, i18n, recipes screen

**Files:** `apps/web/src/server/recipes.ts`, `apps/web/src/components/settings/{recipes-settings,recipe-sheet}.tsx`, sidebar (`recipes` section under Production, icon `FlaskRound`), content switch, ar/fr keys (`recipes.*` screen texts, statuses, fertilizer stages, error keys above, `settings.sections.recipes`).
- Screen: table (name, version, status badge, batch size kg, item count, species), "show archived" switch, actions per status: draft → Edit / Approve / Delete; approved → New version; archived → New version (disabled if a draft exists). Sheet: name, fertilizer stage select, expected loss %, species select (optional), notes, item rows (material select from active materials + quantity kg input + remove), "add material" button, live total kg. Field/item errors displayed under the row.
- [ ] Implement; gates; orchestrator browser check in ar/fr (create draft with 2 materials, approve, try edit → not offered; new version → v2 draft, approve → v1 archived). Commit `feat(web): versioned soil recipes in settings`.
