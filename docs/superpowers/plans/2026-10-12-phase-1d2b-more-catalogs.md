# Phase 1d-2b — Quality Criteria, Treatment Protocols, Price Lists Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. **Execution:** tasks are delegated to Antigravity via `.claude/skills/agy-delegate` (model `gemini-3.8-flash-high`, `--dangerously-skip-permissions`); the orchestrator reviews, re-runs gates uncached and commits.

**Goal:** Add three more Settings catalogs on the 1d-2a engine — **quality criteria** (per species), **treatment protocols** (approved doses), **price lists** (per customer segment and species) — with tables, RLS, audit, Settings screens and ar/fr labels. Also add an engine guard test that every spec field maps to a real table column.

**Architecture:** Pure extension of `docs/superpowers/plans/2026-10-12-phase-1d2a-catalog-engine.md`: one spec file per catalog in `packages/domain/src/catalogs/`, registry entries, Drizzle tables + generated migration + custom RLS migration, `CATALOG_TABLES` entries, i18n keys, sidebar sections rendered by the existing generic `CatalogSettings`. No new UI components.

**Tech Stack:** unchanged (domain/db/web packages, Drizzle 0.45, Vitest, TanStack Start).

**Spec:** `docs/superpowers/specs/2026-10-12-pepiniere-erp-design.md` §5.1 (quality_criteria, treatment_protocols, price_lists), §5.4.

## Global Constraints

- Catalog fields (enum values exactly as listed; i18n under `catalogs.<catalog>.…` in ar and fr):
  - **`quality_criteria`**: `speciesId` (reference tree_species, req, unique), `minAgeDays` (int 0..1095), `minHeightCm` (number 0..500), `minStemMm` (number 0..100), `rootCriteria` (text 200), `hardeningDays` (int 0..365). labelField `speciesId`.
  - **`treatment_protocols`**: `name` (text req 80, unique), `materialId` (reference materials, req), `speciesId` (reference tree_species, optional — blank = all species), `growthStage` enum `germination|seedling|growth|hardening|any` (req), `dose` (number 0..1,000,000, req), `doseUnit` enum `g_per_l|ml_per_l|g_per_sachet|ml_per_sachet|g_per_m2` (req), `dilution` (text 120), `approvedBy` (text req 80). labelField `name`.
  - **`price_lists`**: `segment` enum `individual|contractor|administration|reforestation_company|other` (req), `speciesId` (reference tree_species, req), `ageMonths` (int 0..120, optional), `unitPrice` (money, req). labelField `segment`. No single `uniqueField`; the table has a composite unique index on `(tenant_id, segment, species_id, coalesce(age_months, -1))` so a duplicate maps to `errors.catalog.duplicate` through the existing unique-violation mapping.
- `CATALOG_NAMES` gains `quality_criteria`, `treatment_protocols`, `price_lists`.
- Settings sections: `quality-criteria` and `treatments` under **Production**, `price-lists` under **Commerce**; i18n `settings.sections.qualityCriteria|treatments|priceLists` in ar and fr.
- Every new table: catalog base columns (`id`, `tenant_id`, `active`, `created_at`), forced RLS + `tenant_isolation` policy + app_user CRUD grant in a custom migration, exactly like `packages/db/migrations/0007_catalogs_rls.sql`.
- Gates (uncached): `npm test -- --force`, `npm run typecheck -- --force`, `npm run build`.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Spec ↔ column drift:** a spec field without a matching Drizzle column would produce broken SQL at runtime. Guard test `every catalog field maps to a column of its table` (Task 2).
2. **Composite price duplicates with null age:** two price rows for the same segment+species with blank `ageMonths` must conflict (plain unique treats NULLs as distinct). Test `duplicate price row with blank age is a conflict`.
3. **Optional reference blank = all species:** a treatment protocol with blank `speciesId` must save as `null`, and a foreign species id must still be rejected. Test `treatment for all species stores null species`.
4. **Reference to a material of another nursery** rejected. Test in Task 2.
5. **Parity/labels:** every new enum option has ar and fr labels (key-parity test + typecheck of `MessageKey` casts can't catch missing option keys — add a domain-level test that lists option keys and an i18n test that all `catalogs.<name>.options.<field>.<value>` exist for every registered spec).

---

### Task 1: Specs + registry (domain) and i18n coverage test

**Files:** Create `packages/domain/src/catalogs/{quality-criteria,treatment-protocols,price-lists}.ts`; modify `fields.ts` (`CATALOG_NAMES`), `registry.ts`; extend `packages/domain/src/catalogs/fields.test.ts` registry tests; create `packages/i18n/src/catalog-labels.test.ts` (imports `CATALOGS` from `@workspace/domain` — add `@workspace/domain` as a devDependency of `@workspace/i18n`) asserting that for every catalog, every field has `catalogs.<name>.fields.<field>` and every enum option has `catalogs.<name>.options.<field>.<value>` in **both** ar and fr catalogs, plus `catalogs.<name>.title|description`; add the ar/fr keys for the three new catalogs and the three settings section labels.

- [ ] Step 1: write the failing tests (spec registry checks for the new names; the i18n coverage test, which fails for the new catalogs until keys exist).
- [ ] Step 2: run `npm test -w @workspace/domain` and `npm test -w @workspace/i18n` → FAIL.
- [ ] Step 3: implement specs, registry, keys.
- [ ] Step 4: both PASS + `npm run typecheck -- --force`.
- [ ] Step 5: commit `feat(domain,i18n): quality criteria, treatment protocol and price list catalog specs`.

### Task 2: Tables, migrations, repository wiring (db)

**Files:** modify `packages/db/src/schema.ts` (3 tables, indexes: `quality_criteria_tenant_species` unique on (tenant_id, species_id); `treatment_protocols_tenant_name_ci` unique on (tenant_id, lower(name)); `price_lists_tenant_segment_species_age` unique on (tenant_id, segment, species_id, coalesce(age_months, -1))), generate `0008_more_catalogs.sql`, custom `0009_more_catalogs_rls.sql`; modify `packages/db/src/catalogs/repository.ts` (`CATALOG_TABLES`); extend `repository.test.ts`.

- [ ] Step 1: failing tests: `every catalog field maps to a column of its table` (iterate `CATALOGS`, check `CATALOG_TABLES[name][field.name]` is a column for every field); `quality criteria are unique per species`; `treatment for all species stores null species`; `rejects a treatment for another nursery's material`; `duplicate price row with blank age is a conflict` (and different `ageMonths` is allowed). Existing RLS coverage test must stay green.
- [ ] Step 2: FAIL. Step 3: implement (`npx drizzle-kit generate --name more_catalogs`, `--custom --name more_catalogs_rls`). Step 4: `npm test -- --force` → PASS.
- [ ] Step 5: commit `feat(db): tables and RLS for quality criteria, treatment protocols and price lists`.

### Task 3: Settings sections (web)

**Files:** `apps/web/src/components/settings/settings-sidebar.tsx` (3 sections, icons from lucide: `ShieldCheck`→ use `BadgeCheck` for quality, `FlaskConical` for treatments, `Tags` for price lists), `settings-content.tsx` (render `<CatalogSettings key=… catalog=…/>`).

- [ ] Step 1: implement. Step 2: `npm run typecheck -- --force && npm run build && npm test -- --force` → PASS.
- [ ] Step 3: orchestrator verifies in headless Edge: create a quality criterion for a species, a treatment protocol for "all species", a price row and a duplicate (conflict shown), in ar and fr.
- [ ] Step 4: commit `feat(web): settings screens for quality criteria, treatments and price lists`.
