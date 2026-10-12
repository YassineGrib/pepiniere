# Pépinière ERP — Design Spec (Multi-tenant SaaS)

- **Date:** 2026-10-12
- **Status:** Draft — awaiting review
- **Source material:** `New Text Document.txt` (functional spec v1.0, technical spec MVP v1.0, client questionnaire — 15 sections)
- **First tenant:** Pépinière Ain Zaroug (3 ha total, 1 ha in production)

---

## 1. Goal

A multi-tenant SaaS ERP for **forest & reforestation seedling nurseries** that tracks production **per batch**, from raw-material reception to sale and delivery. Stock, labor, care, quality and cost are linked to each batch.

The SaaS rule: **no nursery-specific value is hardcoded.** Every item that the client questionnaire asks about lives in tenant-editable Settings, for example:
- sachet sizes, fill weight, seeds/kg, germination %
- wage rates, recipes, quality criteria
- costing method and other policies

The questionnaire itself is also editable, by the platform owner.

### Success criteria
- A nursery can sign up, complete the onboarding questionnaire, and land in a working app whose catalogs and policies are pre-filled from its answers.
- Every questionnaire topic can be edited later in Settings, with no code change.
- MVP acceptance criteria AC-01…AC-15 pass, including the end-to-end scenario (§12).
- Arabic (RTL, default) and French (LTR) UI.
- UI/UX is identical in style to the Nexora template.

### Decisions already taken (from source)
| Topic | Decision |
|---|---|
| Plants | Forest & reforestation trees |
| Planting | Direct sowing into sachets |
| Tracking | By production batch |
| Wages | Different basis per task |
| Soil/sand measurement | Weight (kg stored, ton displayed) |
| Sachet sizes | Multiple, per species |
| Irrigation | Scheduled program + manual logging |
| Sales & deliveries | In MVP |
| Platform | Responsive web |
| Currency | DZD |

### Out of scope (MVP)
Full payroll & tax, statutory accounting, native mobile app, scale/weighbridge integration, external accounting integration, offline mode.

---

## 2. Stack

Taken from the existing **Nexora CRM template** (`nexoratanstack-10/main-files/nexora-crm`). All of its UI is reused.

| Layer | Choice |
|---|---|
| Framework | TanStack Start (SPA mode **off** → SSR + `createServerFn`), TanStack Router (file-based) |
| UI | React 19, TypeScript, Tailwind v4, shadcn/ui (Base UI) in `@workspace/ui`, TanStack Table, Recharts, Motion, lucide-react |
| Forms / validation | TanStack Form + zod (already in template) |
| Database | PostgreSQL + Drizzle ORM (migrations via drizzle-kit) |
| Auth & tenancy | Better Auth + organization plugin (orgs = nurseries, members, roles, invitations, 2FA) |
| Tests | Vitest (domain + server fns against a test Postgres), Playwright (key E2E flows) |
| Build | Vite, Turborepo, npm workspaces |

---

## 3. Repository layout

```
pepiniere/
├─ apps/web/
│  ├─ src/routes/
│  │  ├─ index.tsx, pricing…           public SaaS site (template landing)
│  │  ├─ auth.*                        template auth screens wired to Better Auth
│  │  ├─ onboarding.*                  questionnaire wizard for a new nursery
│  │  ├─ _app.*                        nursery app (template `_admin` layout)
│  │  └─ _platform.*                   super-admin: tenants, plans, questionnaire builder
│  ├─ src/components/<module>/         same per-module pattern as template (header/toolbar/table/columns/sheet/dialog)
│  └─ src/server/<module>.ts           server functions (thin)
├─ packages/ui/                        template kit; RTL pass only
├─ packages/db/                        Drizzle schema, RLS policies, migrations, seeds
├─ packages/domain/                    pure business rules, no I/O
├─ packages/i18n/                      ar.json, fr.json, typed `t()` keys, number/date formatters
└─ docs/                               ar/ + fr/ mirrored documentation, superpowers/ specs & plans
```

The template's CRM modules (leads, deals, contacts, companies) are removed after their patterns have been reused.

---

## 4. Multi-tenancy & security

- **Tenant = Better Auth organization.** A user can belong to several nurseries. The template's `team-switcher.tsx` becomes the nursery switcher.
- Every business table has `tenant_id uuid not null`.
- **Defense in depth:**
  1. The `tenantFn` server middleware resolves the session, the active organization and the member's permissions, and rejects anything that is missing.
  2. Each request runs in a transaction that executes `SET LOCAL app.tenant_id = …`. **Postgres RLS policies** on every tenant table restrict rows to `current_setting('app.tenant_id')`. The app connects with a non-owner DB role, so RLS cannot be bypassed.
- **Permissions:** checked on the server for every read and write (AC-12). Hiding a button in the UI is cosmetic only.
- **Roles (per nursery, editable):** Owner/Admin, Production Manager, Stock Manager, Labor Supervisor, Agronomist, Accountant, Sales, Viewer. Each role is a set of permission keys (`batch.create`, `batch.approve`, `stock.adjust`, `wages.view`…), and the defaults follow the spec's matrix. Platform super-admin is a separate flag on the user.
- **Audit log:** every approval, edit, cancellation and correction is logged with user, timestamp, entity, before/after (AC-14).

---

## 5. Settings model (the core SaaS requirement)

There are three layers.

### 5.1 Catalogs — typed, tenant-scoped tables that drive the logic
| Catalog | Key fields | Questionnaire § |
|---|---|---|
| `sachet_types` | code, name, length_cm, width_cm, thickness_micron, fill_weight_g, empty_weight_g, drain_holes, reusable, unit_price, default species, active | 2 |
| `materials` | name, category (soil, sand, fertilizer, amendment, insecticide, fungicide, herbicide, bag, consumable, other), base_unit, min_stock, tracks_lots, tracks_expiry | 3, 5 |
| `soil_recipes` + `recipe_items` | name, version, status (draft/approved/archived), batch_size_kg, items (material, qty_kg or %), expected_loss_%, fertilizer stage (during/after mixing), species | 3c |
| `tree_species` | local name AR/FR, scientific name, category, default sachet type, default recipe | 1, 4 |
| `seed_profiles` | species, seeds_per_kg, expected_germination_%, seeds_per_sachet, pre-treatment (none/soak/scarify/stratify + cost), germination_days, thinning rule (keep 1/keep all) | 4 |
| `treatment_protocols` | material, dose, dilution (water per dose), allowed species, growth stage, approved_by | 5 |
| `wage_rules` | task (sieving, mixing, filling, sowing, irrigation, treatment, weeding, sorting, misc), basis (per_ton, per_bag, per_hour, per_day, per_task, per_seedling), rate, pay_on (produced/accepted), daily_target, bonus_rule, min_daily | 6 |
| `care_programs` + steps | species/stage, type (irrigation, fertilization, treatment, weeding), recurrence, method (manual/sprinkler/drip) | 7 |
| `quality_criteria` | species, min age (days), min height cm, min stem mm, root criteria, hardening days | 8 |
| `stock_locations` | name, type (warehouse, raw-soil pile, sieved-soil pile, seed store, chemical store, bed/zone/greenhouse) | 11 |
| `price_lists` + items | customer segment (individual, contractor, administration…), species, sachet type/age, unit price | 12 |

### 5.2 Policies — `tenant_policies(key, value jsonb)` with typed defaults in code
| Key | Values (default first) |
|---|---|
| `costing.valuation` | `weighted_average` \| `fifo` |
| `costing.include_transport_in_material` | `true` \| `false` |
| `costing.overhead_allocation` | `per_sachet` \| `per_batch_days` \| `none` |
| `stock.allow_negative` | `false` \| `with_permission` |
| `production.over_consumption` | `needs_approval` \| `allow` \| `block` |
| `production.base_unit_of_output` | `healthy_seedling` \| `sown_sachet` \| `ready_seedling` |
| `wages.pay_period` | `weekly` \| `daily` \| `monthly` |
| `wages.require_supervisor_approval` | `true` \| `false` |
| `quality.count_method` | `full` \| `sample` (+ sample %) |
| `sales.reserve_on` | `confirmation` \| `manual` |
| `sales.returns_go_to` | `quality_review` \| `stock` |
| `numbering.batch_format` | `NUR-{YYYY}-{#####}` (and the same for PO, SO, delivery) |
| `locale.default_language` | `ar` \| `fr` |
| `display.weight_unit` | `ton` \| `kg` |

### 5.3 Questionnaire engine (platform-editable)
- `questionnaire_templates(id, version, status: draft/published, title_ar, title_fr)` → `q_sections` → `q_questions`.
- **Question fields:** `key`, `type` (text, number, choice, multi-choice, boolean, table/repeater, file), `label_ar`, `label_fr`, `help_ar/fr`, `options`, `unit`, `required`, `order`.
- **`binding`** (optional JSON) says where an answer goes:
  - `{ "target": "policy", "key": "costing.valuation" }`
  - `{ "target": "catalog", "catalog": "sachet_types", "mode": "rows", "fieldMap": {...} }` (repeater question → catalog rows)
  - `{ "target": "tenant", "field": "name" }`
- **Publishing** creates an immutable version. Tenants keep the version they answered, and the platform can prompt them to fill newly added questions.
- **Tenant flow:** the onboarding wizard (sections, progress "3 / 27", save & resume — as in the source mock) stores answers in `q_responses`. **"Apply"** runs `domain/questionnaire.apply()`, which upserts bound catalogs and policies in one transaction and records `applied_to`.
- **Later editing:** after onboarding, Settings is the source of truth. Settings → Questionnaire shows the answers, lets the tenant re-answer and re-apply (with a diff preview), and lists unbound answers as notes.
- **Seed content:** the full 15-section questionnaire from the source, in AR and FR, with bindings pre-set wherever a catalog or policy exists.

### 5.4 Settings UI
The template's `settings-sidebar.tsx` / `settings-content.tsx` pattern is extended. The section id lives in the URL (`/settings/$section`) so it can be deep-linked.
- **Account:** profile, security, appearance, language
- **Nursery:** general, members & roles, billing
- **Production:** sachets, materials, recipes, species & seeds, treatments, care programs, quality criteria
- **Workforce:** wage rules
- **Commerce:** price lists, locations
- **Rules:** policies, units, numbering
- **Questionnaire:** answers & re-apply

Each catalog page reuses the template's table + toolbar + sheet form + delete dialog pattern (`companies/*`).

---

## 6. Data model (operational)

All tables carry `tenant_id` plus `created_at` / `created_by`.
- **Quantities** are `numeric(14,3)` in base units: mass in **g**; volume in **ml**; count in **unit**. Soil is entered in kg or ton and stored in g, which avoids floats.
- **Money** is `bigint` centimes of DZD.

| Area | Tables |
|---|---|
| Purchasing | `suppliers`, `purchases` (draft → ordered → received/partially), `purchase_items` |
| Stock | `material_lots` (lot_code, supplier, expiry, unit_cost, seed lot germination %), `stock_movements` (append-only: type receipt/issue/transfer/adjustment/reversal/scrap, signed qty, lot, location, `unit_cost_snapshot`, `ref_type/ref_id`, `idempotency_key unique`, reason), `stock_counts` + lines |
| Production | `production_batches` (code, species, sachet_type, recipe_version, planned_sachets, status, location, parent_batch_id, expected_ready_date), `operations` (batch, type, status, started/completed, data jsonb per type), `operation_materials` (→ stock_movement), `mix_runs` (input kg, output kg, loss), `sieving_runs` (input, usable, waste), `sowing_records` (seed lot, sachets_sown, seeds_used, resowing flag) |
| Workforce | `employees` (permanent/seasonal), `labor_entries` (operation, employee or team, qty produced/accepted, `wage_rule_snapshot`, amount_due, status), `wage_payments`, `advances` |
| Care & quality | `care_schedules` (generated from programs, due_at, status), `care_records` (performed_at, employee, materials, notes), `quality_checks` (method, inspected, germinated, healthy, weak, rejected, reasons, photos) |
| Commerce | `customers`, `nursery_stock` (batch × location: on_hand, reserved), `sales_orders` + `sales_items` (batch, qty, unit_price, unit_cost_snapshot), `deliveries` + `delivery_items`, `payments` |
| Cross-cutting | `batch_status_history`, `audit_logs`, `attachments`, `tenant_counters` (numbering) |

### Integrity rules (enforced in DB and in domain)
- Posted stock or financial movements are never updated or deleted. Corrections are reversal movements.
- Every consumption references a stock movement, and through it an operation and a batch.
- `unit_cost_snapshot` is frozen at consumption time, so later price changes never change past batch costs.
- Approved recipes are immutable; editing one creates a new version.
- Unique `idempotency_key` on movements and approvals, plus row locks (`SELECT … FOR UPDATE`) on balances, make double-submits and concurrent requests safe (AC-13).

---

## 7. State machines (`packages/domain/batch-machine`)

**Batch:** `draft → planned → in_production → growing ⇄ quality_review → ready → closed`, and `cancelled`.
- **draft → planned:** requires species, sachet type, recipe version, planned qty, and a material availability check.
- **planned → in_production:** triggered by the first operation start.
- **in_production → growing:** sowing has been approved.
- **quality_review → ready:** requires an approved quality check with healthy count > 0. The ready qty enters `nursery_stock`.
- **ready → closed:** no remaining on-hand stock, or a manual close with a reconciliation note.
- **Cancel:** free while draft or planned. After production has started, cancelling requires a permission plus reversal or scrap of the remaining materials.
- **Sub-batches:** a split creates child batches with `parent_batch_id`. Cost is allocated pro rata by sachets.

**Operation:** `pending → in_progress → completed` (+ `blocked`, `cancelled`). Completing an operation posts its stock movements and labor entries atomically.

**Sales order:** `draft → confirmed → partially_delivered → delivered`, + `cancelled`.
**Delivery:** `draft → prepared → dispatched → delivered`, + `cancelled` before dispatch.

---

## 8. Domain rules (`packages/domain`, 100% unit-tested)

| Module | Responsibility |
|---|---|
| `units` | Conversions within a dimension only (mass, volume, count). Refuses cross-dimension math. |
| `stock` | Available = on_hand − reserved. Valuation by policy (weighted average / FIFO). Builds reversal entries. |
| `costing` | Batch cost = Σ materials + Σ labor + Σ care + overhead (by policy). Cumulative by stage, never recomputing already-posted cost. Cost per sachet, per healthy seedling, per sold seedling. Margin per order and per species. |
| `wages` | `amount = qty(basis, produced/accepted) × rate`, plus bonus over target and min daily. Team entries are split by policy (equal / by qty). |
| `forecast` | `seeds = kg × seeds_per_kg`; `expected_germinated = seeds_sown × germ%`; `expected_ready = germinated × (1 − historical loss%)`; `sachets_per_ton = 1 000 000 g / fill_weight_g × (1 − loss%)`. Historical rates come from closed batches, with a simple average (no ML). |
| `validation` | All rules from source §6, e.g. healthy + rejected ≤ inspected; sown ≤ filled; seed use ≤ lot balance; delivery ≤ remaining confirmed qty. |
| `questionnaire` | `apply(template, responses) → upserts[]`, plus a diff against current settings. |

---

## 9. Screens

Every screen is built from template components. The navigation in `config/navigation.ts` is replaced with:

| Group | Screens (template pattern reused) |
|---|---|
| Overview | Dashboard: KPIs (sachets filled today, batches in growth, late care tasks, low stock, ready seedlings), production chart, upcoming tasks (from `dashboard/*`) |
| Production | Batches list (table, `leads`) · Batch board by status (kanban, `deals/pipeline`) · Batch detail with tabs: overview, materials, operations, labor, care, quality, costs, history (`companies/details`) · New batch form (`leads/new`) |
| Operations | Sieving · Mixing · Filling · Sowing entry forms (sheets); mobile-friendly |
| Care | Care calendar (`calendar/*`) with due/late tasks, record execution |
| Quality | Checks list + entry form, photos |
| Stock | Materials & balances · Lots · Movements · Stock counts · Purchases & receiving · Suppliers |
| Workforce | Employees (`team/*`) · Labor entries · Wages due/paid |
| Commerce | Seedling stock · Customers · Sales orders · Deliveries · Payments |
| Analytics | Reports (`reports/*`): production, workers, stock, financial & agronomic |
| Admin | Settings (§5.4) · Audit log |
| Platform (super-admin) | Tenants · Plans · Questionnaire templates builder (sections/questions drag-reorder, AR/FR, binding picker) |

Export to Excel/PDF and printing batch labels are phase 5.

---

## 10. i18n & RTL
- `packages/i18n` holds typed keys with an `ar` (default) and an `fr` dictionary. User preference is stored on the user, and the nursery default comes from policy.
- The root route sets `<html lang dir>`.
- One-time pass over the template: physical → logical Tailwind classes (`ml/mr → ms/me`, `left/right → start/end`, `text-left → text-start`), and mirror directional icons (chevrons).
- Numbers, dates and currency are formatted with `Intl` for `ar-DZ` / `fr-DZ`.
- An Arabic font is added alongside Geist (e.g. IBM Plex Sans Arabic via `@fontsource`).
- Catalog names that users enter have AR/FR fields where they are shown to customers (species), and a single field elsewhere.

---

## 11. Error handling
- Server functions return typed errors (`ValidationError`, `PermissionDenied`, `Conflict`, `NotFound`), and the UI maps them to inline field errors or toasts.
- Domain rule violations carry an i18n key plus params, never raw strings.
- Transactions roll back fully. The UI never shows a partially posted operation.

---

## 12. Testing & acceptance
- **Unit:** every function in `packages/domain`.
- **Integration:** server functions against an ephemeral Postgres, including an **RLS test that proves tenant A cannot read or write tenant B**, a permission-denied test per role, and a concurrent double-issue test.
- **E2E (Playwright):** the source's end-to-end scenario: receive soil, seeds and bags → create batch → sieve → mix → fill → sow → irrigate → germination check → approve healthy → sales order with reservation → partial delivery → complete delivery → verify stock, costs, margin and audit log reconcile exactly.
- **Acceptance:** AC-01…AC-15 from the source, plus:
  - **AC-16:** a new tenant completing the questionnaire gets catalogs and policies populated from bound answers.
  - **AC-17:** the platform admin edits or adds a question and publishes a new version; existing tenants are prompted for the new question only.
  - **AC-18:** UI fully usable in Arabic RTL and French LTR on mobile and desktop.

---

## 13. Roadmap
| Phase | Deliverable |
|---|---|
| 0 | Documentation folder (`docs/ar`, `docs/fr`), monorepo from template, CRM modules removed |
| 1 | DB + RLS, Better Auth + orgs + roles, i18n/RTL, Settings shell, catalogs, policies, questionnaire engine + builder + onboarding |
| 2 | Stock & purchasing |
| 3 | Production: batches, sieving, mixing, filling, sowing, labor & wages |
| 4 | Care programs & schedules, quality checks |
| 5 | Costing, seedling stock, sales, deliveries, payments, dashboard & reports, exports |

Each phase gets its own implementation plan.

---

## 14. Documentation deliverable (phase 0)
`docs/README.md` (bilingual index) plus mirrored `docs/ar/*.md` and `docs/fr/*.md`:

`00-overview`, `01-production-process`, `02-functional-spec`, `03-architecture`, `04-data-model` (Mermaid ERD), `05-states-transitions`, `06-screens`, `07-validation-rules`, `08-costing-wages`, `09-permissions`, `10-saas-settings`, `11-questionnaire` (each question tagged with its binding target), `12-acceptance-criteria`, `13-roadmap`.

The content is reorganized from the source file and updated with this spec's decisions.
