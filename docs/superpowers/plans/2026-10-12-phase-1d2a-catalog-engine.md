# Phase 1d-2a — Catalog Engine + Base Catalogs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A declarative catalog engine lets the nursery manage these lists in Settings: **materials, stock locations, tree species, seed profiles and wage rules**. One field specification per catalog drives server validation, storage, the table and the edit form. 1d-2b adds recipes, treatments, care programs, quality criteria and price lists on the same engine.

**Architecture:**
- **`packages/domain/src/catalogs/`:**
  - `fields.ts`: field kinds and the generic `normalizeRecord`, which reuses the 1d-1 rules for French decimals, money, ranges and enums.
  - One spec file per catalog, plus `registry.ts` mapping catalog name → spec.
  - Specs are plain data and serialisable, so the web UI imports the same specs.
- **`packages/db/src/catalogs/repository.ts`:** generic `listCatalog / createCatalogRecord / updateCatalogRecord / setCatalogRecordActive`.
  - They run through `runAsTenant` + `writeAudit`.
  - They do UUID guarding, unique-violation → `ConflictError`, and reference checks (a referenced id must be visible to the tenant).
  - New tables come from a Drizzle schema, a generated migration and a custom RLS migration. The RLS coverage test from 1a guards them automatically.
- **`apps/web`:**
  - Three server functions shared by all catalogs: `getCatalog`, `saveCatalogRecord`, `toggleCatalogRecord`.
  - One generic `CatalogSettings` screen (TanStack Table v9 + Sheet) rendering any spec.
  - Settings sidebar entries for the new sections.

**Tech Stack:** as in 1d-1 (zod 4, Drizzle 0.45, TanStack Start fns, TanStack Table v9, shadcn/ui, `@workspace/i18n`).

**Spec:** `docs/superpowers/specs/2026-10-12-pepiniere-erp-design.md` §5.1 (catalog fields), §5.4 (Settings groups), §6 (units/money). Follows `docs/superpowers/plans/2026-10-12-phase-1d1-settings-foundation.md` (errors, ActionResult, callAction, audit, conflict mapping).

## Global Constraints

- **Field kinds** (`FieldSpec.kind`):
  - `text` (`maxLength`, `required`, `ltr?`)
  - `number` (`min`, `max`, `integer?`, `unit?` display label key; stored as entered, or converted when `storeAs` is given, e.g. kg→g)
  - `money` (DZD string → bigint centimes, max 10^12)
  - `enum` (`options: readonly string[]`)
  - `boolean`
  - `reference` (`catalog: CatalogName`; stored as uuid; the label is shown from the referenced record's `labelField`)
- **Blanks:** an optional blank is `null`. A required blank gives `errors.field.required`. Error keys are reused from 1d-1 (`errors.field.required|number|range|money`), plus `errors.field.choice` for a bad enum and `errors.field.reference` for an unknown or foreign reference.
- **Uniqueness:** each spec names at most one `uniqueField`. It is enforced by a case-insensitive unique index on `(tenant_id, lower(<col>))` for text, or `(tenant_id, <col>)` for enum/reference. A violation maps to `ConflictError("errors.catalog.duplicate")`.
- **Common columns:** every catalog table has `id uuid pk`, `tenant_id` (FK tenants, RLS forced, `tenant_isolation` policy), `active boolean default true`, `created_at`. Nothing is hard-deleted.
- **Writes** need `settings.manage`; reads need none. Audit actions are `<catalog>.create|update|activate|deactivate` with before/after snapshots (bigint → string).
- **Catalog fields** (enum values exactly as listed; i18n labels under `catalogs.<catalog>.fields.<field>` and `catalogs.<catalog>.options.<field>.<value>`):
  - **`materials`**
    - `name` (text, req, 80, unique)
    - `category` enum: soil, sand, fertilizer, amendment, insecticide, fungicide, herbicide, bag, consumable, other (req)
    - `baseUnit` enum: g, ml, unit (req)
    - `minStock` (number ≥ 0, ≤ 1e9, optional, in the base unit)
    - `tracksLots` (bool)
    - `tracksExpiry` (bool)
  - **`stock_locations`**
    - `name` (text, req, 80, unique)
    - `type` enum: warehouse, raw_soil_pile, sieved_soil_pile, seed_store, chemical_store, bed, zone, greenhouse, quarantine (req)
  - **`tree_species`**
    - `nameAr` (text, req, 80, unique)
    - `nameFr` (text, req, 80)
    - `scientificName` (text, 120, ltr)
    - `category` enum: conifer, broadleaf, fruit, shrub, other (req)
  - **`seed_profiles`**
    - `speciesId` (reference tree_species, req, unique)
    - `seedsPerKg` (int, 1..10,000,000)
    - `expectedGerminationPct` (number 0..100)
    - `seedsPerSachet` (int 1..20)
    - `pretreatment` enum: none, soak, scarify, stratify (req)
    - `pretreatmentCost` (money)
    - `germinationDays` (int 0..730)
    - `thinningRule` enum: keep_one, keep_all (req)
  - **`wage_rules`**
    - `task` enum: sieving, mixing, filling, sowing, irrigation, treatment, weeding, sorting, misc (req, unique: one rule per task)
    - `basis` enum: per_ton, per_bag, per_hour, per_day, per_task, per_seedling (req)
    - `rate` (money, req)
    - `payOn` enum: produced, accepted (req)
    - `dailyTarget` (number 0..1e7)
    - `minDaily` (money)
    - `bonusRule` (text 200)
- **Settings sidebar groups** (spec §5.4):
  - **Nursery**: Policies
  - **Production**: Sachet types, Materials, Species, Seed profiles
  - **Workforce**: Wage rules
  - **Commerce**: Stock locations
  - Account and Workspace demo groups unchanged.
  - Section ids: `materials`, `species`, `seed-profiles`, `wage-rules`, `locations`.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Foreign references:** a seed profile pointing at another nursery's species id (or a random uuid, or a non-uuid) must fail with `errors.field.reference`, never insert. Test `rejects a reference to another nursery's species`.
2. **Unique by reference/enum:** a second wage rule for `filling`, or a second seed profile for the same species, must be a conflict, while another nursery may reuse it. Test `one wage rule per task per nursery`.
3. **Deactivated references:** a deactivated species stays selectable for its *existing* profiles (and is displayed with its name), but is not offered for *new* ones. Test `deactivated species still labels existing profiles`.
4. **Unknown catalog names from the client:** `getCatalog("users")` or `"__proto__"` must be rejected, never reach a table. Test `rejects unknown catalog names`.
5. **Enum smuggling:** `category: "plutonium"` must give `errors.field.choice`. Test in the normalizeRecord suite.

---

## File Structure

| Path | Responsibility |
|---|---|
| `packages/domain/src/catalogs/fields.ts` | `FieldSpec`, `CatalogSpec`, `normalizeRecord(spec, input)`, `CatalogValues` |
| `packages/domain/src/catalogs/{materials,stock-locations,tree-species,seed-profiles,wage-rules}.ts` | specs |
| `packages/domain/src/catalogs/registry.ts` | `CATALOGS`, `CatalogName`, `isCatalogName` |
| `packages/domain/src/catalogs/*.test.ts` | normalisation tests |
| `packages/db/src/schema.ts` | 5 tables |
| `packages/db/migrations/0006_catalogs.sql` (generated), `0007_catalogs_rls.sql` (custom) | DDL + RLS + grants |
| `packages/db/src/catalogs/repository.ts` (+ `.test.ts`) | generic CRUD |
| `packages/db/src/catalogs/tables.ts` | `CATALOG_TABLES: Record<CatalogName, PgTable>` |
| `apps/web/src/server/catalogs.ts` | `getCatalog`, `saveCatalogRecord`, `toggleCatalogRecord` |
| `apps/web/src/components/settings/catalog-settings.tsx`, `catalog-record-sheet.tsx` | generic screen + form |
| `apps/web/src/components/settings/{settings-sidebar,settings-content}.tsx` | new sections |
| `packages/i18n/src/messages/{ar,fr}.ts` | `catalogs.*`, new settings section/group keys, `errors.field.choice`, `errors.field.reference`, `errors.catalog.duplicate` |

---

### Task 1: Field engine + catalog specs (domain)

**Interfaces — Produces:**
- `FieldSpec = { name: string; kind: "text" | "number" | "money" | "enum" | "boolean" | "reference"; required?: boolean; maxLength?: number; min?: number; max?: number; integer?: boolean; storeAs?: { from: Unit; to: Unit }; options?: readonly string[]; catalog?: CatalogName; ltr?: boolean; showInTable?: boolean }`
- `CatalogSpec = { name: CatalogName; table: string; fields: readonly FieldSpec[]; uniqueField?: string; labelField: string }`
- `normalizeRecord(spec, input: unknown): Record<string, string | number | boolean | bigint | null>`:
  - Throws `ValidationError(fieldErrors)`.
  - Unknown input keys are ignored, and every spec field is present in the output.
  - Reference fields only check the uuid shape here (the existence check is in the db).
- `CATALOGS: { materials, stock_locations, tree_species, seed_profiles, wage_rules }`; `type CatalogName`; `isCatalogName(v: unknown)` uses `Object.hasOwn`.

- [ ] **Step 1: Failing tests** (`fields.test.ts`):
  - Text is trimmed, required, and respects `maxLength`.
  - Number `"1,5"` → 1.5; integer `"2.5"` → number error; range checks.
  - Money `"3,50"` → 350n; over-max → range.
  - Enum `"plutonium"` → `errors.field.choice`.
  - Boolean non-boolean → `errors.validation` (shape).
  - Reference `"not-a-uuid"` → `errors.field.reference`; blank optional → null.
  - Extra keys ignored.
  - `isCatalogName("__proto__") === false`, `isCatalogName("materials") === true`.
  - Every spec's `uniqueField` and `labelField` exist in its fields.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS + typecheck.
- [ ] **Step 5:** Commit `feat(domain): declarative catalog field engine and base catalog specs`.

---

### Task 2: Tables, RLS and the generic repository (db)

**Interfaces:**
- Consumes: `CATALOGS`, `normalizeRecord`, errors (Task 1); `runAsTenant`, `writeAudit`, `auditSnapshot`, `isUniqueViolation` (1a/1d-1).
- Produces:
  - Drizzle tables `materials`, `stockLocations`, `treeSpecies`, `seedProfiles`, `wageRules`. Column names are snake_case of the field names, money is `bigint`, numbers are `numeric(14,3)` (mode number) or `integer` when `integer: true`, and references are `uuid` FKs.
  - Unique indexes per Global Constraints.
  - `CATALOG_TABLES`
  - `type CatalogRow = Record<string, unknown> & { id: string; active: boolean }`
  - `listCatalog(db, ctx, name, opts?: { includeInactive?: boolean }): Promise<CatalogRow[]>` (ordered by labelField)
  - `createCatalogRecord(db, ctx, name, input)` and `updateCatalogRecord(db, ctx, name, id, input)`. Both normalise inside the transaction after the permission check. Each reference must exist in its target table under RLS, else `ValidationError({ [field]: "errors.field.reference" })`. A new record may not reference an inactive row; an update may keep its existing inactive reference.
  - `setCatalogRecordActive(db, ctx, name, id, active)`
  - Unknown names → `NotFoundError("errors.catalog.unknown")`.

- [ ] **Step 1: Failing tests** (`repository.test.ts`, tenants A/B, owner and viewer):
  - `create + list materials` (B sees none; audit `materials.create`)
  - `duplicate material name (case) is a conflict`
  - `one wage rule per task per nursery` (B may create `filling`)
  - `rejects a reference to another nursery's species` (also a random uuid)
  - `seed profile per species is unique`
  - `deactivated species still labels existing profiles` (deactivate the species; updating the existing profile while keeping the species is OK; creating a new profile for it gives a reference error)
  - `cross-tenant update is NotFound`
  - `viewer cannot write catalogs`
  - `rejects unknown catalog names` (`"users"`, `"__proto__"`)
  - The existing RLS coverage test must still pass with the new tables.
- [ ] **Step 2:** FAIL. **Step 3:** Implement (`drizzle-kit generate --name catalogs` + `--custom --name catalogs_rls`). **Step 4:** `npm test -- --force` → PASS.
- [ ] **Step 5:** Commit `feat(db): catalog tables with RLS and a generic audited repository`.

---

### Task 3: Generic server functions + catalog screens

**Interfaces:**
- Consumes: Task 2 repository; `tenantFn`, `ActionResult`, `callAction`, `rejectionKey` (1d-1); `CATALOGS`; `useI18n`.
- Produces:
  - `getCatalog` (GET, `{ name: string; includeInactive?: boolean }`) → `{ rows: CatalogDto[]; references: Record<field, { id; label; active }[]> }`. Rows are serialised (bigint → string). For each reference field the referenced catalog is listed including inactive rows, so existing labels can render.
  - `saveCatalogRecord` (POST, `{ name; id?; values: Record<string, unknown> }`) → `ActionResult<CatalogDto>`
  - `toggleCatalogRecord` (POST, `{ name; id; active }`) → `ActionResult<CatalogDto>`
  - Inputs are validated with zod (`name` string, `id` string, `active` boolean, `values` record). Catalog names go through `isCatalogName`.
  - **`CatalogSettings({ catalog: CatalogName })`:** a card with title and description keys `catalogs.<name>.title|description`, a "show inactive" switch, an add button (only with `settings.manage`), and a TanStack Table v9 of `showInTable` fields.
    - Enum values render as translated labels, money via `formatDZD`, numbers via `formatNumber`, booleans as a badge, references as the referenced label (translated for species: `nameAr`/`nameFr` by locale).
    - Row actions: edit / deactivate / activate.
  - **`CatalogRecordSheet`:**
    - Renders one control per field: Input for text/number/money (`dir="ltr"` for numeric), Select for enum/reference, Switch for boolean.
    - References offer only active records, plus the record's current value.
    - It shows field errors and form errors, and converts stored units back for editing (bigint centimes → `"3,50"` with the locale's decimal separator).
  - Sidebar and content: new sections wired as in Global Constraints.

- [ ] **Step 1:** Implement, with i18n keys for all five catalogs (titles, descriptions, fields, enum options) in ar and fr.
- [ ] **Step 2:** `npm run typecheck && npm run build && npm test -- --force` → PASS.
- [ ] **Step 3: Verify in headless Edge** (ar, then fr screenshots):
  - Create materials (Terre / تراب, category soil, unit g) and a location.
  - Create a species (صنوبر حلبي / Pin d’Alep, *Pinus halepensis*, conifer), then a seed profile referencing it ("1,5" germination days rejected as non-integer → field error shown; 75% germination accepted).
  - Create wage rules for filling (per_bag, "2,00") and a duplicate filling rule → conflict shown.
  - Deactivate the species: the profile table still shows its name, and the "new profile" species select does not offer it.
- [ ] **Step 4:** Commit `feat(web): generic catalog settings for materials, locations, species, seed profiles and wage rules`.
