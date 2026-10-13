# Phase 1a — Domain Core & Tenant-Isolated Database Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Create `packages/domain` (units, money, policy registry, permissions) and `packages/db` (Drizzle schema for the tenancy core, Postgres RLS, and a `runAsTenant` gateway that enforces tenant isolation, permissions, and audit logging), all unit/integration tested with Vitest on PGlite.

**Architecture:**
- **`packages/domain`:** pure TypeScript with no I/O.
- **`packages/db`:** owns the schema, the migrations (drizzle-kit generated + one custom RLS migration) and the only entry point app code may use for tenant data: `runAsTenant(ctx, permission, fn)`.
  - It opens a transaction.
  - It checks the permission with `domain/permissions`.
  - It runs `SET LOCAL ROLE app_user` plus `set_config('app.tenant_id', …, true)`.
  - It runs `fn` and writes nothing else implicitly. Audit is explicit via `writeAudit`.
- Tests run on in-memory PGlite (real Postgres in WASM). Production uses `postgres-js` against PostgreSQL with the same migrations.

**Tech Stack:** TypeScript 6, Vitest 5, Drizzle ORM 0.45 + drizzle-kit 0.31, @electric-sql/pglite 0.5.9, npm workspaces.

**Spec:** `docs/superpowers/specs/2026-10-12-pepiniere-erp-design.md` (§4 tenancy, §5.2 policies, §6 storage conventions, §8 domain), docs `docs/fr/09-permissions.md` (keys + default role matrix), `docs/fr/04-data-model.md`.

**Scope note:** phase 1 is split into 1a (this plan), 1b (Better Auth + `tenantFn` server middleware, SPA mode off), 1c (i18n/RTL), and 1d (Settings UI, catalogs, questionnaire engine). 1a ships no UI.

## Global Constraints

- Every tenant table has `tenant_id uuid not null`. RLS is enabled **and forced**, with policy `tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid` for USING and WITH CHECK (spike-verified: without `nullif`, an unset tenant raises `invalid input syntax for type uuid`).
- The app DB role is `app_user` (NOLOGIN, non-owner); tenant queries run under `SET LOCAL ROLE app_user`.
- Quantities: `numeric(14,3)` in base units g / ml / unit. Money: `bigint` centimes DZD (1 DZD = 100).
- Policy keys and defaults are exactly spec §5.2 (first value is the default; `numbering.batch_format` default `NUR-{YYYY}-{#####}`).
- Permission keys are exactly `docs/fr/09-permissions.md`; default roles: `owner, production_manager, stock_manager, labor_supervisor, agronomist, accountant, sales, viewer`.
- Packages are ESM, `"type": "module"`, exported via `exports` like `@workspace/ui`; names `@workspace/domain`, `@workspace/db`.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Tenant id never set:** a query run outside `runAsTenant` (or with an empty tenant) must return zero rows, not error and not leak. Test `unset tenant sees nothing` in Task 4.
2. **Superuser bypass:** PGlite/Postgres superusers ignore RLS. Tests must run tenant queries through `runAsTenant` (which switches role), never as the bootstrap user. Test `cross-tenant insert is rejected` in Task 4.
3. **Float money:** `0.1 + 0.2` style errors when converting DZD strings. `parseDZD("12,50")` (French comma) must give `1250n`. Test in Task 1.
4. **Unknown/garbage policy values in DB:** a stored value outside the allowed set must fall back to the default, not crash. Test `invalid stored policy falls back to default` in Task 2.
5. **Permission check before side effects:** a denied call must not open the write path. Test `denied permission runs nothing` in Task 4.

---

## File Structure

| Path | Responsibility |
|---|---|
| `packages/domain/package.json`, `tsconfig.json`, `vitest.config.ts` | package setup |
| `packages/domain/src/units.ts` | dimensions, unit factors, `toBase`, `fromBase`, `convert` |
| `packages/domain/src/money.ts` | centimes helpers `parseDZD`, `formatDZD` |
| `packages/domain/src/policies.ts` | `POLICY_DEFINITIONS`, `resolvePolicies` |
| `packages/domain/src/permissions.ts` | `PERMISSIONS`, `DEFAULT_ROLES`, `can` |
| `packages/domain/src/index.ts` | re-exports |
| `packages/db/package.json`, `tsconfig.json`, `vitest.config.ts`, `drizzle.config.ts` | package setup |
| `packages/db/src/schema.ts` | `tenants`, `tenantPolicies`, `auditLogs`, `sachetTypes` (first catalog, proves the pattern) |
| `packages/db/migrations/*` | generated SQL + custom `rls` migration |
| `packages/db/src/client.ts` | `createTestDb()` (PGlite + migrate), `Db` type |
| `packages/db/src/tenant.ts` | `runAsTenant`, `TenantContext`, `PermissionDeniedError` |
| `packages/db/src/audit.ts` | `writeAudit` |
| root `package.json` / `turbo.json` | add `test` script + turbo `test` task |

---

### Task 1: `@workspace/domain` package with units and money

**Files:** Create `packages/domain/{package.json,tsconfig.json,vitest.config.ts}`, `src/units.ts`, `src/money.ts`, `src/index.ts`, tests `src/units.test.ts`, `src/money.test.ts`. Modify root `package.json` (script `"test": "turbo test"`), `turbo.json` (task `"test": {}`).

**Interfaces — Produces:**
- `type Dimension = "mass" | "volume" | "count"`; `type Unit = "g" | "kg" | "t" | "ml" | "l" | "unit"`
- `UNIT_DIMENSION: Record<Unit, Dimension>`; base units: g, ml, unit; factors: kg = 1000 g, t = 1 000 000 g, l = 1000 ml.
- `toBase(value: number, unit: Unit): number`, `fromBase(base: number, unit: Unit): number`, `convert(value: number, from: Unit, to: Unit): number` — throws `UnitMismatchError` (exported class, `.from`, `.to`) across dimensions. Results rounded to 3 decimals (matches `numeric(14,3)`).
- `parseDZD(input: string): bigint` (accepts `"12"`, `"12.5"`, `"12,50"`, `"1 234,56"`; rejects negatives and >2 decimals with `RangeError`), `formatDZD(centimes: bigint, locale: "ar-DZ" | "fr-DZ"): string` (Intl currency DZD, 2 decimals).

- [ ] **Step 1: Failing tests:** `convert(2.5, "t", "kg") === 2500`; `toBase(2500, "kg") === 2_500_000`; `fromBase(2_500_000, "t") === 2.5`; `convert(1, "kg", "l")` throws `UnitMismatchError`; `convert(0.1234567, "kg", "g") === 123.457`; `parseDZD("12,50") === 1250n`; `parseDZD("1 234,56") === 123456n`; `parseDZD("0.1") + parseDZD("0.2") === 30n`; `parseDZD("-1")` and `parseDZD("1.234")` throw `RangeError`; `formatDZD(123456n, "fr-DZ")` contains `1` `234,56` and `DZD`.
- [ ] **Step 2:** `npx vitest run` in `packages/domain` → FAIL (modules missing).
- [ ] **Step 3:** Implement. `parseDZD` parses with string ops only (strip spaces/NBSP, comma→dot, split integer/fraction), never `parseFloat`.
- [ ] **Step 4:** `npm test -w @workspace/domain` → PASS; `npm run typecheck` → PASS.
- [ ] **Step 5:** Commit `feat(domain): add units and money helpers`.

---

### Task 2: Policy registry

**Files:** Create `packages/domain/src/policies.ts`, `src/policies.test.ts`; export from `index.ts`.

**Interfaces — Produces:**
- `POLICY_DEFINITIONS` — `as const` object keyed by the 14 spec §5.2 keys, each `{ values: readonly [...] , default }` for enums, `{ type: "boolean", default }` for booleans, `{ type: "pattern", default }` for `numbering.batch_format`; `quality.count_method` value shape `{ method: "full" } | { method: "sample", samplePct: number }` (default `{ method: "full" }`).
- `type PolicyKey = keyof typeof POLICY_DEFINITIONS`; `type Policies = { [K in PolicyKey]: PolicyValue<K> }`.
- `resolvePolicies(stored: Array<{ key: string; value: unknown }>): Policies` — starts from defaults; applies stored rows whose key is known and value valid; ignores unknown keys and invalid values.
- `validatePolicyValue(key: PolicyKey, value: unknown): boolean`.

- [ ] **Step 1: Failing tests:** `resolvePolicies([])["costing.valuation"] === "weighted_average"`; all 14 keys present with spec defaults; stored `{key:"costing.valuation", value:"fifo"}` applies; `invalid stored policy falls back to default` (`value:"lifo"` → `"weighted_average"`); unknown key ignored; `quality.count_method` `{method:"sample", samplePct:10}` valid, `samplePct: 0` or `> 100` invalid; `numbering.batch_format` must contain `{#` placeholder else invalid.
- [ ] **Step 2:** run → FAIL. **Step 3:** implement. **Step 4:** run → PASS + typecheck.
- [ ] **Step 5:** Commit `feat(domain): add tenant policy registry with spec defaults`.

---

### Task 3: Permissions and default roles

**Files:** Create `packages/domain/src/permissions.ts`, `src/permissions.test.ts`; export from `index.ts`.

**Interfaces — Produces:**
- `PERMISSIONS` (`as const` array): `members.manage, settings.manage, batch.create, batch.approve, stock.issue, stock.receive, stock.adjust, wages.view, wages.record, care.schedule, care.record, quality.approve, pricing.manage, sales.create, delivery.approve, reports.view.production, reports.view.stock, reports.view.agronomy, reports.view.finance, reports.view.sales`; `type Permission`.
- `ROLE_KEYS` (8 roles above); `DEFAULT_ROLES: Record<RoleKey, readonly Permission[]>` derived from the `09-permissions` matrix, reading "Oui/Partiel/Saisie/Selon la tâche/Traitements assignés" as granted, "Lecture" as the matching `reports.view.*` only, "Sur délégation"/"Non" as not granted. `owner` gets every permission.
- `can(granted: readonly string[], required: Permission): boolean` — exact match; unknown strings in `granted` ignored.

- [ ] **Step 1: Failing tests:** owner has all 20; `viewer` has only `reports.view.*` (5) and nothing else; `stock_manager` has `stock.issue, stock.receive, stock.adjust` but not `batch.approve`; `accountant` has `wages.record, wages.view, pricing.manage, reports.view.finance`; `sales` has `sales.create, delivery.approve`; `labor_supervisor` has `wages.record`, `wages.view` (needed to record amounts) and `care.record`; `can([], "batch.create") === false`; `can(["batch.create"], "batch.create") === true`; every role's list ⊆ `PERMISSIONS`.
- [ ] **Step 2:** FAIL. **Step 3:** implement. **Step 4:** PASS + typecheck.
- [ ] **Step 5:** Commit `feat(domain): add permission keys and default role matrix`.

---

### Task 4: `@workspace/db` — schema, RLS migration, `runAsTenant`, audit

**Files:** Create `packages/db/{package.json,tsconfig.json,vitest.config.ts,drizzle.config.ts}`, `src/schema.ts`, `src/client.ts`, `src/tenant.ts`, `src/audit.ts`, `src/index.ts`, `migrations/` (generated + custom), tests `src/tenant.test.ts`.

**Interfaces:**
- Consumes: `can`, `Permission` from `@workspace/domain`.
- Produces:
  - `schema.ts`: `tenants(id uuid pk default gen_random_uuid(), name text not null, slug text unique not null, locale text not null default 'ar', created_at timestamptz default now())` (no RLS: platform table); `tenantPolicies(tenant_id, key text, value jsonb, updated_at; pk(tenant_id,key))`; `auditLogs(id uuid pk, tenant_id, user_id text not null, action text not null, entity_type text not null, entity_id text, before jsonb, after jsonb, created_at)`; `sachetTypes(id uuid pk, tenant_id, code text not null, name text not null, length_cm numeric(6,1), width_cm numeric(6,1), thickness_micron integer, fill_weight_g numeric(14,3), empty_weight_g numeric(14,3), drain_holes integer, reusable boolean default false, unit_price bigint, active boolean default true, created_at; unique(tenant_id, code))`. All tenant tables FK `tenant_id → tenants.id`.
  - custom migration `rls`: `create role app_user nologin` (guarded `if not exists` via DO block); grants on all four tables (`select` only on `tenants`); for `tenant_policies`, `audit_logs`, `sachet_types`: `enable` + `force row level security` + policy `tenant_isolation` (Global Constraints expression).
  - `createTestDb(): Promise<{ db: Db; close(): Promise<void> }>` — new in-memory PGlite, runs `migrate` from `packages/db/migrations`.
  - `type TenantContext = { tenantId: string; userId: string; permissions: readonly string[] }`
  - `class PermissionDeniedError extends Error { permission: Permission }`
  - `runAsTenant<T>(db: Db, ctx: TenantContext, required: Permission | null, fn: (tx: Tx) => Promise<T>): Promise<T>` — checks `can` **before** opening the transaction (throws `PermissionDeniedError`); then `db.transaction`: `set local role app_user`, `select set_config('app.tenant_id', ctx.tenantId, true)`, `return fn(tx)`. `required: null` = read with no specific permission.
  - `writeAudit(tx: Tx, ctx: TenantContext, entry: { action: string; entityType: string; entityId?: string; before?: unknown; after?: unknown }): Promise<void>`.

- [ ] **Step 1: Failing tests** (`src/tenant.test.ts`, fresh `createTestDb()` per test, two tenants A/B inserted as bootstrap user):
  - `tenant sees only its own sachet types` (insert one per tenant via `runAsTenant`; A lists → only A's code).
  - `cross-tenant insert is rejected` (A context inserting row with B's tenant_id → throws, message matches `/row-level security/`).
  - `unset tenant sees nothing` (transaction with `set local role app_user` and no tenant → `[]`, no throw).
  - `denied permission runs nothing` (ctx without `settings.manage`, required `settings.manage`, fn sets a flag → throws `PermissionDeniedError`, flag still false).
  - `writeAudit records user, action and entity under the tenant` (then B sees no audit rows).
  - `tenant_policies round-trip feeds resolvePolicies` (store `costing.valuation=fifo` for A → `resolvePolicies(rows)["costing.valuation"] === "fifo"`; B gets default).
- [ ] **Step 2:** `npm test -w @workspace/db` → FAIL (modules missing).
- [ ] **Step 3:** Write `schema.ts`; run `npx drizzle-kit generate` (dialect postgresql, out `./migrations`); run `npx drizzle-kit generate --custom --name rls` and fill it with the RLS SQL; implement `client.ts` (drizzle `pglite` driver + `drizzle-orm/pglite/migrator`), `tenant.ts`, `audit.ts`.
- [ ] **Step 4:** `npm test -w @workspace/db` → 6 PASS; root `npm test` → all packages PASS; `npm run typecheck` → PASS.
- [ ] **Step 5:** Commit `feat(db): add tenancy core schema with forced RLS and runAsTenant gateway`.
