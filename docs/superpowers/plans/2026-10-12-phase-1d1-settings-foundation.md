# Phase 1d-1 — Settings Foundation (Policies + Sachet Types) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A nursery owner edits the 14 policies and the sachet-type catalog in Settings, in Arabic or French. Every change is validated on the server, permission-checked, tenant-isolated and audited. This establishes the pattern that 1d-2 copies for every other catalog.

**Architecture:**
- **`packages/domain/src/errors.ts`:** typed domain errors carrying an i18n key.
- **`packages/domain/src/sachet-types.ts`:** zod input schema and unit/money normalisation (kg→g, "3,50"→350 centimes).
- **`packages/db/src/settings/{policies,sachet-types}.ts`:** repository functions `(db, ctx, input)` that run through `runAsTenant` and `writeAudit`, integration-tested on PGlite.
- **`apps/web`:**
  - Thin server functions behind `tenantFn`.
  - Settings becomes routed (`/settings/$section`).
  - The template's settings sidebar gains a **Nursery** group (Policies, Sachet types). Its demo sections (profile, security…) stay as they are.

**Tech Stack:** zod 4.6, Drizzle 0.45, TanStack Start server functions + middleware, TanStack Table, shadcn/ui (Sheet, Table, Select, Switch, Input), `@workspace/i18n`.

**Spec:** `docs/superpowers/specs/2026-10-12-pepiniere-erp-design.md` §5.1 (`sachet_types`), §5.2 (policies), §5.4 (Settings UI), §11 (errors). Docs: `docs/{ar,fr}/10-saas-settings.md`.

## Global Constraints

- Server functions never touch tenant tables except through repository functions that call `runAsTenant`. Writes require `settings.manage`; reads require no specific permission (`null`).
- Every create/update/deactivate writes one `audit_logs` row: `action` is `policy.update` / `sachet_type.create` / `sachet_type.update` / `sachet_type.deactivate`, with before/after JSON.
- Sachet types are never hard-deleted. Deactivating sets `active = false`. Codes are unique per nursery (case-insensitive; trimmed, upper-cased on save).
- Units:
  - Fill and empty weight are entered in **kg** (fill) and **g** (empty), and stored in g (`toBase`).
  - Price is entered as a DZD string (`"3,50"`) and stored as bigint centimes (`parseDZD`).
  - Lengths are in cm (≤ 1000), thickness in microns (integer, ≤ 2000), drain holes an integer from 0 to 50.
- Domain errors:
  - `ValidationError(fieldErrors: Record<string, MessageKey>)`
  - `ConflictError(key: MessageKey)`
  - `NotFoundError(key: MessageKey)`
  - `PermissionDeniedError` (existing). The `tenantFn` failure becomes `UnauthenticatedError`.
  - Server functions let them propagate. The client shows `t(error.key)` or field errors.
- `tenantFn` sets HTTP status 401 for unauthenticated calls instead of a generic 500.
- All new UI text lives in the ar/fr catalogs (the key-parity test enforces it). Policy labels and descriptions: `settings.policies.<key>.label|help`; option labels: `settings.policies.<key>.options.<value>`.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Cross-tenant ids:** updating or deactivating a sachet type by an id that belongs to another nursery must raise `NotFoundError` and change nothing. Test `cannot update another nursery's sachet type`.
2. **Duplicate code races and case:** `s-01` vs `S-01 ` must conflict. A DB unique violation must map to `ConflictError`, never a 500. Test `duplicate code (case/whitespace) is a conflict`.
3. **Comma decimals and blank optionals:** the UI sends `"1,2"` kg and empty strings for optional fields. These must parse (`1200 g`, `null`), not fail or store 0. Test `parses French decimals and blanks`.
4. **Policy writes without permission:** a `viewer` calling `updatePolicy` must get `PermissionDeniedError` and leave no audit row. Test `viewer cannot update a policy`.
5. **Garbage policy values from the client:** `updatePolicy("costing.valuation", "lifo")` must be rejected with a `ValidationError`, not stored. Test `rejects invalid policy value`.

---

## File Structure

| Path | Responsibility |
|---|---|
| `packages/domain/src/errors.ts` | `DomainError` base (`key`), `ValidationError`, `ConflictError`, `NotFoundError`, `UnauthenticatedError` |
| `packages/domain/src/sachet-types.ts` | `sachetTypeInputSchema` (zod), `normalizeSachetType(input) → SachetTypeValues` |
| `packages/db/src/settings/policies.ts` | `listPolicies`, `updatePolicy` |
| `packages/db/src/settings/sachet-types.ts` | `listSachetTypes`, `createSachetType`, `updateSachetType`, `setSachetTypeActive` |
| `packages/db/src/settings/*.test.ts` | integration tests |
| `apps/web/src/server/settings.ts` | server functions (thin) |
| `apps/web/src/routes/_admin.settings.tsx` (layout), `_admin.settings.index.tsx` (redirect), `_admin.settings.$section.tsx` | routed settings |
| `apps/web/src/components/settings/{policies-settings,sachet-types-settings,sachet-type-sheet}.tsx` | new screens |
| `apps/web/src/components/settings/{settings,settings-sidebar,settings-content,settings-header}.tsx` | routed + new group + translated header |
| `packages/i18n/src/messages/{ar,fr}.ts` | `settings.*`, `errors.*` keys |

---

### Task 1: Domain errors + sachet-type input

**Files:** Create `packages/domain/src/errors.ts` and `sachet-types.ts` with tests. Add the `zod` dependency to `packages/domain`. Export both from `index.ts`.

**Interfaces — Produces:**
- `class DomainError extends Error { readonly key: string }`.
  - Subclasses: `ValidationError` (`fieldErrors: Record<string, string>`, key `"errors.validation"`), `ConflictError(key)`, `NotFoundError(key)`, `UnauthenticatedError()` (key `"errors.unauthenticated"`).
  - Keys are `string` here; the domain package does not depend on i18n. The web layer narrows them to `MessageKey`.
- `sachetTypeInputSchema`: a zod object with fields `code` (1–20 chars), `name` (1–80), `lengthCm?`, `widthCm?`, `thicknessMicron?`, `fillWeightKg?`, `emptyWeightG?`, `drainHoles?`, `reusable` (boolean), `unitPriceDzd?` (string). Optional numeric fields accept `number | string` (French comma) or `""` → `undefined`.
- `type SachetTypeInput = z.input<typeof sachetTypeInputSchema>`.
- `normalizeSachetType(input: unknown): SachetTypeValues`:
  - Throws `ValidationError` with field keys `"errors.field.required"`, `"errors.field.number"`, `"errors.field.range"`, `"errors.field.money"`.
  - `SachetTypeValues = { code: string; name: string; lengthCm: number | null; widthCm: number | null; thicknessMicron: number | null; fillWeightG: number | null; emptyWeightG: number | null; drainHoles: number | null; reusable: boolean; unitPrice: bigint | null }`.

- [ ] **Step 1: Failing tests:**
  - `parses French decimals and blanks`: `{code:" s-01 ", name:"Petit", fillWeightKg:"1,2", unitPriceDzd:"3,50", lengthCm:"", reusable:false}` → `code "S-01"`, `fillWeightG 1200`, `unitPrice 350n`, `lengthCm null`.
  - Missing name → `ValidationError` with `fieldErrors.name === "errors.field.required"`.
  - `lengthCm: 5000` → range error.
  - `thicknessMicron: "80.5"` → `errors.field.number` (integer required).
  - `unitPriceDzd: "abc"` → `errors.field.money`.
  - `new ConflictError("errors.sachetType.duplicateCode").key` matches.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS + typecheck.
- [ ] **Step 5:** Commit `feat(domain): typed domain errors and sachet-type input normalisation`.

---

### Task 2: Repositories for policies and sachet types

**Files:** Create `packages/db/src/settings/{policies,sachet-types}.ts` with tests; export from `packages/db/src/index.ts`.

**Interfaces:**
- Consumes: `runAsTenant`, `writeAudit`, `TenantContext` (1a); `resolvePolicies`, `validatePolicyValue`, `PolicyKey`, `Policies`, `normalizeSachetType`, `ValidationError`, `ConflictError`, `NotFoundError` (domain).
- Produces:
  - `listPolicies(db, ctx): Promise<Policies>`
  - `updatePolicy(db, ctx, key: string, value: unknown): Promise<Policies>`. It throws `ValidationError({ value: "errors.policy.invalid" })` for an unknown key or invalid value. It upserts `tenant_policies` (`onConflictDoUpdate`), audits `policy.update` with before/after, and returns the resolved policies.
  - `type SachetTypeRow = typeof sachetTypes.$inferSelect`
  - `listSachetTypes(db, ctx, opts?: { includeInactive?: boolean }): Promise<SachetTypeRow[]>`, ordered by code.
  - `createSachetType(db, ctx, input: unknown): Promise<SachetTypeRow>`
  - `updateSachetType(db, ctx, id: string, input: unknown): Promise<SachetTypeRow>`. It throws `NotFoundError("errors.sachetType.notFound")` when no row is visible.
  - `setSachetTypeActive(db, ctx, id: string, active: boolean): Promise<SachetTypeRow>`
  - A unique violation (pg code `23505`, read from `error.cause.code`) is mapped to `ConflictError("errors.sachetType.duplicateCode")`. A `lower(code)` unique index enforces case-insensitivity; it comes from a new generated migration replacing the `(tenant_id, code)` unique with a unique index on `(tenant_id, lower(code))`.

- [ ] **Step 1: Failing tests** (`createTestDb`, tenants A/B via `asAdmin`, owner and viewer contexts):
  - `listPolicies returns spec defaults`
  - `updatePolicy stores and audits`: `costing.valuation` → `fifo`; then `listPolicies` gives `fifo` and one audit row `policy.update` with before `weighted_average`
  - `rejects invalid policy value`
  - `rejects unknown policy key`
  - `viewer cannot update a policy` (`PermissionDeniedError`; audit count 0)
  - `create + list sachet types` (values normalised; B sees none)
  - `duplicate code (case/whitespace) is a conflict` (`"S-01"`, then `" s-01"`)
  - `cannot update another nursery's sachet type` (B updates A's id → `NotFoundError`; A's row unchanged)
  - `deactivate hides from default list but keeps the row` (`includeInactive` shows it; audit `sachet_type.deactivate`)
- [ ] **Step 2:** FAIL. **Step 3:** Implement, including `npx drizzle-kit generate --name sachet_code_ci`. **Step 4:** `npm test -w @workspace/db` → PASS.
- [ ] **Step 5:** Commit `feat(db): policy and sachet-type repositories with audit and conflict mapping`.

---

### Task 3: Server functions + routed Settings + screens

**Files:** listed in File Structure under `apps/web` and `packages/i18n`.

**Interfaces:**
- Consumes: Task 2 repositories; `tenantFn` (context `{ tenant, appDb }`); `useI18n`.
- Produces:
  - **`server/settings.ts`:**
    - `getPolicies` (GET) → `Policies`
    - `savePolicy` (POST, input `{ key: string; value: unknown }`) → `Policies`
    - `getSachetTypes` (GET, input `{ includeInactive?: boolean }`) → rows serialised with `unitPrice` as a string of centimes and `fillWeightG` as a number
    - `saveSachetType` (POST, input `{ id?: string; values: SachetTypeInput }`)
    - `toggleSachetType` (POST, `{ id, active }`)
    - Domain errors are re-thrown as `{ key, fieldErrors? }` (serialisable) via one helper `asClientError(error)`.
  - **`tenantFn`:** calls `setResponseStatus(401)` and throws `UnauthenticatedError` when not ready.
  - **Routes:** `/settings` redirects to `/settings/policies`. `/settings/$section` validates the section against `SETTING_SECTIONS` and otherwise throws a not-found. The sidebar uses `<Link>` (active state from the param).
  - **Settings sidebar groups:**
    - **Nursery**: Policies, Sachet types
    - **Account**: profile, security, notifications, appearance (template demo)
    - **Workspace**: billing, data (template demo)
    - Demo-only CRM entries (pipeline, integrations, api-webhooks, workspace) are removed from the sidebar.
  - **`PoliciesSettings`:** one card per policy group (costing, stock, production, wages, quality, sales, numbering, display/locale).
    - Enums use a `Select` with translated option labels; booleans use a `Switch`.
    - `quality.count_method` uses a `Select` plus a sample % input when `sample` is chosen; `numbering.batch_format` uses a text input with a hint.
    - Each change saves immediately (optimistic and disabled while saving) and shows a "saved" or error message.
    - Read-only for users without `settings.manage` (the viewer's permissions come from `getViewer`, which gains a `permissions` field).
  - **`SachetTypesSettings`:** a TanStack Table with code, name, L×W cm, fill (kg), price (DZD via `formatDZD`), reusable and active badge. It has an "Add sachet type" button, row actions "Edit" / "Deactivate" / "Activate", and a "Show inactive" toggle.
  - **`SachetTypeSheet`:** form with labelled inputs (units in the labels). It shows field errors from `fieldErrors` and conflict errors at the top.

- [ ] **Step 1:** Implement.
- [ ] **Step 2:** Run `npm run typecheck && npm run build && npm test` → PASS.
- [ ] **Step 3: Verify on the dev server** with headless Edge (puppeteer-core in the scratchpad):
  - Register a nursery in **ar** and open `/settings/policies`.
  - Change `costing.valuation` to FIFO, reload, and confirm it persisted.
  - Open `/settings/sachet-types`. Add `S-01`, "1,2" kg, "3,50" DZD; the row shows `1.2`/`1,2` kg and the localized DZD.
  - Add `s-01` again: the duplicate error shows in Arabic.
  - Deactivate the row: it is hidden and reappears with "show inactive".
  - Take screenshots of both pages in ar and fr.
  - `curl` POST to the `savePolicy` server function without a cookie returns 401.
- [ ] **Step 4:** Commit `feat(web): routed settings with editable policies and sachet-type catalog`.
