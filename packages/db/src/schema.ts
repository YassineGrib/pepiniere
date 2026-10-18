import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core"
import { sql } from "drizzle-orm"

import type { QuestionBinding, QuestionOption, RepeaterColumn } from "@workspace/domain"

/**
 * Conventions (spec §6): every tenant table has tenant_id + RLS (see migrations/*_rls.sql);
 * quantities are numeric(14,3) in g / ml / unit; money is bigint centimes of DZD.
 */

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow()

const createdBy = () => text("created_by")

const tenantId = () =>
  uuid("tenant_id")
    .notNull()
    .references(() => tenants.id)

const quantity = (name: string) => numeric(name, { precision: 14, scale: 3, mode: "number" })

const stockQty = (name: string) => numeric(name, { precision: 14, scale: 3, mode: "string" })

const unitCost = (name: string) => numeric(name, { precision: 18, scale: 6, mode: "string" })

const money = (name: string) => bigint(name, { mode: "bigint" })

/** One row per nursery (= Better Auth organization). RLS: a tenant sees only its own row (0002). */
export const tenants = pgTable("tenants", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  locale: text("locale").notNull().default("ar"),
  // Better Auth organization fields (organization model = tenants).
  logo: text("logo"),
  metadata: text("metadata"),
  createdAt: createdAt(),
})

export const tenantPolicies = pgTable(
  "tenant_policies",
  {
    tenantId: tenantId(),
    key: text("key").notNull(),
    value: jsonb("value").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.key] })]
)

export const auditLogs = pgTable("audit_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: tenantId(),
  userId: text("user_id").notNull(),
  action: text("action").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id"),
  before: jsonb("before"),
  after: jsonb("after"),
  createdAt: createdAt(),
})

export const sachetTypes = pgTable(
  "sachet_types",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    lengthCm: numeric("length_cm", { precision: 6, scale: 1, mode: "number" }),
    widthCm: numeric("width_cm", { precision: 6, scale: 1, mode: "number" }),
    thicknessMicron: integer("thickness_micron"),
    fillWeightG: quantity("fill_weight_g"),
    emptyWeightG: quantity("empty_weight_g"),
    drainHoles: integer("drain_holes"),
    reusable: boolean("reusable").notNull().default(false),
    unitPrice: money("unit_price"),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
  },
  // Codes are unique per nursery, case-insensitively ("s-01" = "S-01").
  (t) => [uniqueIndex("sachet_types_tenant_code_ci").on(t.tenantId, sql`lower(${t.code})`)]
)

/** Tables protected by the tenant_isolation RLS policy. Keep in sync with the rls migration. */
export const TENANT_TABLES = ["tenant_policies", "audit_logs", "sachet_types"] as const

/*
 * Better Auth tables (fields per better-auth 1.7.7 getAuthTables + organization plugin).
 * Privileged access only: app_user has no grants on these tables (migration auth_grants).
 */

const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()

export const users = pgTable("user", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

export const sessions = pgTable("session", {
  id: uuid("id").primaryKey().defaultRandom(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  token: text("token").notNull().unique(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  activeOrganizationId: uuid("active_organization_id"),
})

export const accounts = pgTable("account", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
  scope: text("scope"),
  password: text("password"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

export const verifications = pgTable("verification", {
  id: uuid("id").primaryKey().defaultRandom(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

export const members = pgTable("member", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => tenants.id, { onDelete: "cascade" }),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  role: text("role").notNull(),
  createdAt: createdAt(),
})

export const invitations = pgTable("invitation", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => tenants.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  role: text("role"),
  status: text("status").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
  inviterId: uuid("inviter_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
})

/** Model map for the Better Auth drizzle adapter (organization model renamed to tenants). */
export const authSchema = {
  user: users,
  session: sessions,
  account: accounts,
  verification: verifications,
  tenants,
  member: members,
  invitation: invitations,
}

/*
 * Catalogs managed by the generic catalog engine (@workspace/domain catalogs/*).
 * Column = snake_case of the spec field; every table is tenant-scoped with forced RLS (0007).
 */

const catalogBase = () => ({
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: tenantId(),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
})

export const materials = pgTable(
  "materials",
  {
    ...catalogBase(),
    name: text("name").notNull(),
    category: text("category").notNull(),
    baseUnit: text("base_unit").notNull(),
    minStock: quantity("min_stock"),
    tracksLots: boolean("tracks_lots").notNull().default(false),
    tracksExpiry: boolean("tracks_expiry").notNull().default(false),
  },
  (t) => [uniqueIndex("materials_tenant_name_ci").on(t.tenantId, sql`lower(${t.name})`)]
)

export const stockLocations = pgTable(
  "stock_locations",
  {
    ...catalogBase(),
    name: text("name").notNull(),
    type: text("type").notNull(),
  },
  (t) => [uniqueIndex("stock_locations_tenant_name_ci").on(t.tenantId, sql`lower(${t.name})`)]
)

export const treeSpecies = pgTable(
  "tree_species",
  {
    ...catalogBase(),
    nameAr: text("name_ar").notNull(),
    nameFr: text("name_fr").notNull(),
    scientificName: text("scientific_name"),
    category: text("category").notNull(),
  },
  (t) => [uniqueIndex("tree_species_tenant_name_ar_ci").on(t.tenantId, sql`lower(${t.nameAr})`)]
)

export const seedProfiles = pgTable(
  "seed_profiles",
  {
    ...catalogBase(),
    speciesId: uuid("species_id")
      .notNull()
      .references(() => treeSpecies.id),
    seedsPerKg: integer("seeds_per_kg"),
    expectedGerminationPct: numeric("expected_germination_pct", { precision: 5, scale: 2, mode: "number" }),
    seedsPerSachet: integer("seeds_per_sachet"),
    pretreatment: text("pretreatment").notNull(),
    pretreatmentCost: money("pretreatment_cost"),
    germinationDays: integer("germination_days"),
    thinningRule: text("thinning_rule").notNull(),
  },
  (t) => [uniqueIndex("seed_profiles_tenant_species").on(t.tenantId, t.speciesId)]
)

export const wageRules = pgTable(
  "wage_rules",
  {
    ...catalogBase(),
    task: text("task").notNull(),
    basis: text("basis").notNull(),
    rate: money("rate").notNull(),
    payOn: text("pay_on").notNull(),
    dailyTarget: quantity("daily_target"),
    minDaily: money("min_daily"),
    bonusRule: text("bonus_rule"),
  },
  (t) => [uniqueIndex("wage_rules_tenant_task").on(t.tenantId, t.task)]
)

export const qualityCriteria = pgTable(
  "quality_criteria",
  {
    ...catalogBase(),
    speciesId: uuid("species_id")
      .notNull()
      .references(() => treeSpecies.id),
    minAgeDays: integer("min_age_days"),
    minHeightCm: numeric("min_height_cm", { precision: 6, scale: 1, mode: "number" }),
    minStemMm: numeric("min_stem_mm", { precision: 6, scale: 2, mode: "number" }),
    rootCriteria: text("root_criteria"),
    hardeningDays: integer("hardening_days"),
  },
  (t) => [uniqueIndex("quality_criteria_tenant_species").on(t.tenantId, t.speciesId)]
)

export const treatmentProtocols = pgTable(
  "treatment_protocols",
  {
    ...catalogBase(),
    name: text("name").notNull(),
    materialId: uuid("material_id")
      .notNull()
      .references(() => materials.id),
    speciesId: uuid("species_id").references(() => treeSpecies.id),
    growthStage: text("growth_stage").notNull(),
    dose: quantity("dose").notNull(),
    doseUnit: text("dose_unit").notNull(),
    dilution: text("dilution"),
    approvedBy: text("approved_by").notNull(),
  },
  (t) => [uniqueIndex("treatment_protocols_tenant_name_ci").on(t.tenantId, sql`lower(${t.name})`)]
)

export const priceLists = pgTable(
  "price_lists",
  {
    ...catalogBase(),
    segment: text("segment").notNull(),
    speciesId: uuid("species_id")
      .notNull()
      .references(() => treeSpecies.id),
    ageMonths: integer("age_months"),
    unitPrice: money("unit_price").notNull(),
  },
  (t) => [
    uniqueIndex("price_lists_tenant_segment_species_age").on(
      t.tenantId,
      t.segment,
      t.speciesId,
      sql`coalesce(${t.ageMonths}, -1)`
    ),
  ]
)

export const suppliers = pgTable(
  "suppliers",
  {
    ...catalogBase(),
    name: text("name").notNull(),
    phone: text("phone"),
    address: text("address"),
    notes: text("notes"),
  },
  (t) => [uniqueIndex("suppliers_tenant_name_ci").on(t.tenantId, sql`lower(${t.name})`)]
)

/*
 * Versioned soil recipes (spec §5.1, §6 integrity).
 * Line items + lifecycle (draft / approved / archived); partial unique indexes enforce
 * at most one approved and at most one draft per family.
 */

export const soilRecipes = pgTable(
  "soil_recipes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    createdAt: createdAt(),
    name: text("name").notNull(),
    version: integer("version").notNull(),
    status: text("status").notNull().default("draft"),
    fertilizerStage: text("fertilizer_stage").notNull(),
    expectedLossPct: numeric("expected_loss_pct", { precision: 5, scale: 2, mode: "number" }),
    speciesId: uuid("species_id").references(() => treeSpecies.id),
    notes: text("notes"),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    approvedBy: text("approved_by"),
  },
  (t) => [
    uniqueIndex("soil_recipes_family_version").on(t.tenantId, sql`lower(${t.name})`, t.version),
    uniqueIndex("soil_recipes_one_approved")
      .on(t.tenantId, sql`lower(${t.name})`)
      .where(sql`status = 'approved'`),
    uniqueIndex("soil_recipes_one_draft")
      .on(t.tenantId, sql`lower(${t.name})`)
      .where(sql`status = 'draft'`),
  ]
)

export const soilRecipeItems = pgTable(
  "soil_recipe_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    recipeId: uuid("recipe_id")
      .notNull()
      .references(() => soilRecipes.id, { onDelete: "cascade" }),
    materialId: uuid("material_id")
      .notNull()
      .references(() => materials.id),
    quantityG: quantity("quantity_g").notNull(),
    position: integer("position").notNull(),
  },
  (t) => [uniqueIndex("soil_recipe_items_recipe_material").on(t.recipeId, t.materialId)]
)

/*
 * Care programs and steps (spec §5.1, §6 integrity).
 * Defines agronomic care programs per species and growth stage, with step line items.
 */

export const carePrograms = pgTable(
  "care_programs",
  {
    ...catalogBase(),
    name: text("name").notNull(),
    speciesId: uuid("species_id").references(() => treeSpecies.id),
    growthStage: text("growth_stage").notNull(),
    weatherDependent: boolean("weather_dependent").notNull().default(false),
    notes: text("notes"),
  },
  (t) => [uniqueIndex("care_programs_tenant_name_ci").on(t.tenantId, sql`lower(${t.name})`)]
)

export const careProgramSteps = pgTable("care_program_steps", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: tenantId(),
  programId: uuid("program_id")
    .notNull()
    .references(() => carePrograms.id, { onDelete: "cascade" }),
  position: integer("position").notNull(),
  type: text("type").notNull(),
  startDay: integer("start_day").notNull(),
  endDay: integer("end_day"),
  everyDays: integer("every_days"),
  method: text("method"),
  materialId: uuid("material_id").references(() => materials.id),
  treatmentProtocolId: uuid("treatment_protocol_id").references(() => treatmentProtocols.id),
  quantity: quantity("quantity"),
  quantityUnit: text("quantity_unit"),
  notes: text("notes"),
})

/*
 * Questionnaire engine tables (spec §5.3, platform-owned, no tenant_id, no RLS).
 * Versioned templates of sections and questions in Arabic and French.
 */

export const questionnaireTemplates = pgTable(
  "questionnaire_templates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    version: integer("version").notNull().unique(),
    status: text("status").notNull().default("draft"),
    titleAr: text("title_ar").notNull(),
    titleFr: text("title_fr").notNull(),
    createdAt: createdAt(),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdBy: text("created_by").notNull(),
  },
  (t) => [
    uniqueIndex("questionnaire_templates_one_draft")
      .on(t.status)
      .where(sql`status = 'draft'`),
    check(
      "questionnaire_templates_status_check",
      sql`${t.status} in ('draft', 'published', 'retired')`
    ),
  ]
)

export const qSections = pgTable("q_sections", {
  id: uuid("id").primaryKey().defaultRandom(),
  templateId: uuid("template_id")
    .notNull()
    .references(() => questionnaireTemplates.id, { onDelete: "cascade" }),
  position: integer("position").notNull(),
  titleAr: text("title_ar").notNull(),
  titleFr: text("title_fr").notNull(),
  descriptionAr: text("description_ar"),
  descriptionFr: text("description_fr"),
})

export const qQuestions = pgTable(
  "q_questions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sectionId: uuid("section_id")
      .notNull()
      .references(() => qSections.id, { onDelete: "cascade" }),
    templateId: uuid("template_id")
      .notNull()
      .references(() => questionnaireTemplates.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    key: text("key").notNull(),
    type: text("type").notNull(),
    labelAr: text("label_ar").notNull(),
    labelFr: text("label_fr").notNull(),
    helpAr: text("help_ar"),
    helpFr: text("help_fr"),
    required: boolean("required").notNull().default(false),
    unit: text("unit"),
    options: jsonb("options").$type<QuestionOption[] | null>(),
    columns: jsonb("columns").$type<RepeaterColumn[] | null>(),
    binding: jsonb("binding").$type<QuestionBinding | null>(),
  },
  (t) => [uniqueIndex("q_questions_template_key").on(t.templateId, t.key)]
)

/*
 * Nursery questionnaire responses (spec §5.3, AC-16).
 * Holds tenant's answers to a published template version; RLS tenant-isolated.
 */

export const qResponses = pgTable(
  "q_responses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    templateId: uuid("template_id")
      .notNull()
      .references(() => questionnaireTemplates.id),
    answers: jsonb("answers").$type<Record<string, unknown>>().notNull().default({}),
    status: text("status").notNull().default("in_progress"),
    updatedAt: updatedAt(),
    appliedAt: timestamp("applied_at", { withTimezone: true }),
    appliedBy: text("applied_by"),
  },
  (t) => [uniqueIndex("q_responses_tenant_template").on(t.tenantId, t.templateId)]
)

/*
 * Stock engine tables (spec §3 2a, append-only movements, balances, valuation, counts).
 * Quantities are numeric(14,3) mode "string"; unit costs are numeric(18,6) mode "string".
 */

export const materialLots = pgTable(
  "material_lots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    materialId: uuid("material_id")
      .notNull()
      .references(() => materials.id),
    lotCode: text("lot_code").notNull(),
    isAuto: boolean("is_auto").notNull().default(false),
    supplierId: uuid("supplier_id").references(() => suppliers.id),
    expiryDate: date("expiry_date"),
    germinationPct: numeric("germination_pct", { precision: 5, scale: 2, mode: "number" }),
    unitCost: unitCost("unit_cost"),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    uniqueIndex("material_lots_tenant_material_code_ci").on(
      t.tenantId,
      t.materialId,
      sql`lower(${t.lotCode})`
    ),
    check(
      "material_lots_germination_range",
      sql`${t.germinationPct} is null or (${t.germinationPct} between 0 and 100)`
    ),
  ]
)

export const stockMovements = pgTable(
  "stock_movements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    groupId: uuid("group_id").notNull(),
    lineIndex: smallint("line_index").notNull().default(0),
    type: text("type").notNull(),
    materialId: uuid("material_id")
      .notNull()
      .references(() => materials.id),
    lotId: uuid("lot_id")
      .notNull()
      .references(() => materialLots.id),
    locationId: uuid("location_id")
      .notNull()
      .references(() => stockLocations.id),
    qty: stockQty("qty").notNull(),
    unitCost: unitCost("unit_cost").notNull(),
    value: bigint("value", { mode: "bigint" }).notNull(),
    reason: text("reason"),
    refType: text("ref_type"),
    refId: uuid("ref_id"),
    reversesId: uuid("reverses_id").references((): AnyPgColumn => stockMovements.id),
    idempotencyKey: text("idempotency_key"),
    postedAt: timestamp("posted_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    index("stock_movements_group").on(t.groupId),
    index("stock_movements_material_posted").on(t.tenantId, t.materialId, t.postedAt),
    index("stock_movements_tenant_ref").on(t.tenantId, t.refType, t.refId),
    index("stock_movements_tenant_lot").on(t.tenantId, t.lotId),
    uniqueIndex("stock_movements_idempotency")
      .on(t.tenantId, t.idempotencyKey)
      .where(sql`idempotency_key is not null`),
    uniqueIndex("stock_movements_reverses")
      .on(t.reversesId)
      .where(sql`reverses_id is not null`),
    check("stock_movements_qty_nonzero", sql`${t.qty} <> 0`),
    check(
      "stock_movements_type_check",
      sql`${t.type} in ('opening', 'receipt', 'issue', 'transfer_out', 'transfer_in', 'adjustment', 'scrap', 'reversal', 'production_out', 'production_in')`
    ),
  ]
)

export const stockBalances = pgTable(
  "stock_balances",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    materialId: uuid("material_id")
      .notNull()
      .references(() => materials.id),
    lotId: uuid("lot_id")
      .notNull()
      .references(() => materialLots.id),
    locationId: uuid("location_id")
      .notNull()
      .references(() => stockLocations.id),
    onHand: stockQty("on_hand").notNull().default("0"),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    uniqueIndex("stock_balances_key").on(t.tenantId, t.materialId, t.lotId, t.locationId),
  ]
)

export const materialValuation = pgTable(
  "material_valuation",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    materialId: uuid("material_id")
      .notNull()
      .references(() => materials.id),
    totalQty: stockQty("total_qty").notNull().default("0"),
    avgUnitCost: unitCost("avg_unit_cost").notNull().default("0"),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [uniqueIndex("material_valuation_key").on(t.tenantId, t.materialId)]
)

export const stockCounts = pgTable(
  "stock_counts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    label: text("label"),
    locationId: uuid("location_id").references(() => stockLocations.id),
    status: text("status").notNull().default("draft"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    postedAt: timestamp("posted_at", { withTimezone: true }),
    postingGroupId: uuid("posting_group_id"),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    check(
      "stock_counts_status_check",
      sql`${t.status} in ('draft', 'posted', 'cancelled')`
    ),
  ]
)

export const stockCountLines = pgTable(
  "stock_count_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    countId: uuid("count_id")
      .notNull()
      .references(() => stockCounts.id, { onDelete: "cascade" }),
    materialId: uuid("material_id")
      .notNull()
      .references(() => materials.id),
    lotId: uuid("lot_id")
      .notNull()
      .references(() => materialLots.id),
    locationId: uuid("location_id")
      .notNull()
      .references(() => stockLocations.id),
    systemQty: stockQty("system_qty").notNull(),
    countedQty: stockQty("counted_qty"),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    uniqueIndex("stock_count_lines_key").on(t.countId, t.materialId, t.lotId, t.locationId),
  ]
)

/*
 * Purchasing engine tables (spec §3 2b, purchases, items, receipts, lines, and numbering).
 */

export const tenantCounters = pgTable(
  "tenant_counters",
  {
    tenantId: tenantId(),
    key: text("key").notNull(),
    year: integer("year").notNull(),
    nextValue: integer("next_value").notNull().default(1),
  },
  (t) => [uniqueIndex("tenant_counters_key").on(t.tenantId, t.key, t.year)]
)

export const purchases = pgTable(
  "purchases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    number: text("number").notNull(),
    supplierId: uuid("supplier_id")
      .notNull()
      .references(() => suppliers.id),
    orderedAt: date("ordered_at").notNull(),
    supplierInvoiceRef: text("supplier_invoice_ref"),
    transportCost: money("transport_cost").notNull().default(sql`0`),
    status: text("status").notNull().default("draft"),
    closedShort: boolean("closed_short").notNull().default(false),
    notes: text("notes"),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    uniqueIndex("purchases_tenant_number").on(t.tenantId, t.number),
    check(
      "purchases_status_check",
      sql`${t.status} in ('draft', 'ordered', 'partially_received', 'received', 'cancelled')`
    ),
  ]
)

export const purchaseItems = pgTable(
  "purchase_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    purchaseId: uuid("purchase_id")
      .notNull()
      .references(() => purchases.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    materialId: uuid("material_id")
      .notNull()
      .references(() => materials.id),
    qty: stockQty("qty").notNull(),
    entryUnit: text("entry_unit").notNull(),
    unitPrice: money("unit_price").notNull(),
    unitCost: unitCost("unit_cost").notNull(),
    transportCostMicro: unitCost("transport_cost_micro").notNull().default("0"),
    receivedQty: stockQty("received_qty").notNull().default("0"),
  },
  (t) => [
    check("purchase_items_qty_positive", sql`${t.qty} > 0`),
  ]
)

export const purchaseReceipts = pgTable(
  "purchase_receipts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    purchaseId: uuid("purchase_id")
      .notNull()
      .references(() => purchases.id),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    notes: text("notes"),
    idempotencyKey: text("idempotency_key").notNull(),
    movementGroupId: uuid("movement_group_id").notNull(),
    reversedAt: timestamp("reversed_at", { withTimezone: true }),
    reversalGroupId: uuid("reversal_group_id"),
    reversalReason: text("reversal_reason"),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    uniqueIndex("purchase_receipts_idempotency").on(t.tenantId, t.idempotencyKey),
  ]
)

export const purchaseReceiptLines = pgTable(
  "purchase_receipt_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    receiptId: uuid("receipt_id")
      .notNull()
      .references(() => purchaseReceipts.id, { onDelete: "cascade" }),
    purchaseItemId: uuid("purchase_item_id")
      .notNull()
      .references(() => purchaseItems.id),
    qty: stockQty("qty").notNull(),
    locationId: uuid("location_id")
      .notNull()
      .references(() => stockLocations.id),
    lotId: uuid("lot_id")
      .notNull()
      .references(() => materialLots.id),
    movementId: uuid("movement_id")
      .notNull()
      .references(() => stockMovements.id),
  }
)

/*
 * Production engine tables (spec §3 3a, runs, run inputs, batches, operations).
 */

export const productionRuns = pgTable(
  "production_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    number: text("number").notNull(),
    type: text("type").notNull(),
    runDate: date("run_date").notNull(),
    status: text("status").notNull().default("pending_approval"),
    recipeId: uuid("recipe_id").references(() => soilRecipes.id),
    outputMaterialId: uuid("output_material_id")
      .notNull()
      .references(() => materials.id),
    outputLocationId: uuid("output_location_id")
      .notNull()
      .references(() => stockLocations.id),
    outputQty: stockQty("output_qty").notNull(),
    wasteQty: stockQty("waste_qty").notNull().default("0"),
    outputLotId: uuid("output_lot_id").references(() => materialLots.id),
    outGroupId: uuid("out_group_id"),
    inGroupId: uuid("in_group_id"),
    overConsumption: boolean("over_consumption").notNull().default(false),
    approvedBy: text("approved_by"),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelReason: text("cancel_reason"),
    notes: text("notes"),
    idempotencyKey: text("idempotency_key"),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    uniqueIndex("production_runs_tenant_number").on(t.tenantId, t.number),
    uniqueIndex("production_runs_idempotency").on(t.tenantId, t.idempotencyKey),
    index("production_runs_tenant_output_lot").on(t.tenantId, t.outputLotId),
    check(
      "production_runs_type_check",
      sql`${t.type} in ('sieving', 'mixing')`
    ),
    check(
      "production_runs_status_check",
      sql`${t.status} in ('pending_approval', 'posted', 'cancelled')`
    ),
  ]
)

export const productionRunInputs = pgTable(
  "production_run_inputs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    runId: uuid("run_id")
      .notNull()
      .references(() => productionRuns.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    materialId: uuid("material_id")
      .notNull()
      .references(() => materials.id),
    locationId: uuid("location_id")
      .notNull()
      .references(() => stockLocations.id),
    lotId: uuid("lot_id").references(() => materialLots.id),
    qty: stockQty("qty").notNull(),
    expectedQty: stockQty("expected_qty"),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    index("production_run_inputs_run_id").on(t.runId),
  ]
)

export const productionBatches = pgTable(
  "production_batches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    number: text("number").notNull(),
    speciesId: uuid("species_id")
      .notNull()
      .references(() => treeSpecies.id),
    sachetTypeId: uuid("sachet_type_id")
      .notNull()
      .references(() => sachetTypes.id),
    recipeId: uuid("recipe_id").references(() => soilRecipes.id),
    plannedSachets: integer("planned_sachets").notNull(),
    locationId: uuid("location_id").references(() => stockLocations.id),
    status: text("status").notNull().default("draft"),
    expectedReadyDate: date("expected_ready_date"),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelReason: text("cancel_reason"),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    closeNote: text("close_note"),
    notes: text("notes"),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    uniqueIndex("production_batches_tenant_number").on(t.tenantId, t.number),
    check(
      "production_batches_status_check",
      sql`${t.status} in ('draft', 'planned', 'in_production', 'growing', 'quality_review', 'ready', 'closed', 'cancelled')`
    ),
    check(
      "production_batches_planned_sachets_positive",
      sql`${t.plannedSachets} > 0`
    ),
  ]
)

export const batchOperations = pgTable(
  "batch_operations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    batchId: uuid("batch_id")
      .notNull()
      .references(() => productionBatches.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    opDate: date("op_date").notNull(),
    status: text("status").notNull().default("posted"),
    movementGroupId: uuid("movement_group_id").notNull(),
    reversalGroupId: uuid("reversal_group_id"),
    cancelReason: text("cancel_reason"),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    goodSachets: integer("good_sachets"),
    damagedSachets: integer("damaged_sachets"),
    bagMaterialId: uuid("bag_material_id").references(() => materials.id),
    substrateMaterialId: uuid("substrate_material_id").references(() => materials.id),
    substrateQty: stockQty("substrate_qty"),
    seedLotId: uuid("seed_lot_id").references(() => materialLots.id),
    sachetsSown: integer("sachets_sown"),
    seedsPerSachet: integer("seeds_per_sachet"),
    seedsUsed: integer("seeds_used"),
    seedQty: stockQty("seed_qty"),
    resowing: boolean("resowing").notNull().default(false),
    notes: text("notes"),
    idempotencyKey: text("idempotency_key"),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    index("batch_operations_batch_id").on(t.batchId),
    index("batch_operations_tenant_op_date").on(t.tenantId, t.opDate),
    uniqueIndex("batch_operations_idempotency").on(t.tenantId, t.idempotencyKey),
    check(
      "batch_operations_type_check",
      sql`${t.type} in ('filling', 'sowing')`
    ),
    check(
      "batch_operations_status_check",
      sql`${t.status} in ('posted', 'cancelled')`
    ),
  ]
)

/*
 * Wages & labor tables (spec §9, phase 3b-1).
 * Workers catalog, pay terms history, daily attendance, payroll month closing, and wage payments.
 */

export const employees = pgTable(
  "employees",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    name: text("name").notNull(),
    phone: text("phone"),
    notes: text("notes"),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    uniqueIndex("employees_tenant_name_ci").on(t.tenantId, sql`lower(${t.name})`),
  ]
)

export const employeePayTerms = pgTable(
  "employee_pay_terms",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id),
    payType: text("pay_type").notNull(),
    monthlySalary: money("monthly_salary"),
    effectiveFrom: date("effective_from").notNull(),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    uniqueIndex("employee_pay_terms_key").on(t.employeeId, t.effectiveFrom),
    check(
      "employee_pay_terms_type_check",
      sql`${t.payType} in ('monthly', 'contract', 'piece')`
    ),
    check(
      "employee_pay_terms_salary_check",
      sql`${t.payType} <> 'monthly' or (${t.monthlySalary} is not null and ${t.monthlySalary} > 0)`
    ),
  ]
)

export const attendance = pgTable(
  "attendance",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id),
    date: date("date").notNull(),
    status: text("status").notNull(),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    uniqueIndex("attendance_key").on(t.employeeId, t.date),
    check(
      "attendance_status_check",
      sql`${t.status} in ('present', 'absent', 'half_absent')`
    ),
  ]
)

export const payrollMonths = pgTable(
  "payroll_months",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id),
    month: text("month").notNull(),
    absentHalfDays: integer("absent_half_days").notNull().default(0),
    monthlySalary: money("monthly_salary").notNull(),
    gross: money("gross").notNull(),
    advances: money("advances").notNull().default(sql`0`),
    net: money("net").notNull(),
    status: text("status").notNull().default("closed"),
    closedBy: text("closed_by"),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    uniqueIndex("payroll_months_key").on(t.employeeId, t.month),
    check(
      "payroll_months_status_check",
      sql`${t.status} in ('closed', 'reopened')`
    ),
    check(
      "payroll_months_month_check",
      sql`${t.month} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`
    ),
  ]
)

export const wagePayments = pgTable(
  "wage_payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id),
    requestId: uuid("request_id"),
    payDate: date("pay_date").notNull(),
    kind: text("kind").notNull(),
    amount: money("amount").notNull(),
    method: text("method").notNull(),
    targetType: text("target_type").notNull(),
    targetRef: text("target_ref"),
    note: text("note"),
    reversesId: uuid("reverses_id").references((): AnyPgColumn => wagePayments.id),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    check(
      "wage_payments_kind_check",
      sql`${t.kind} in ('advance', 'payment')`
    ),
    check(
      "wage_payments_method_check",
      sql`${t.method} in ('cash', 'bank', 'other')`
    ),
    check(
      "wage_payments_target_check",
      sql`${t.targetType} in ('month', 'contract', 'piece')`
    ),
    check(
      "wage_payments_amount_check",
      sql`${t.amount} > 0`
    ),
    uniqueIndex("wage_payments_reverses")
      .on(t.reversesId)
      .where(sql`reverses_id is not null`),
    uniqueIndex("wage_payments_request")
      .on(t.tenantId, t.requestId)
      .where(sql`request_id is not null`),
  ]
)

export const wageContracts = pgTable(
  "wage_contracts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id),
    description: text("description").notNull(),
    agreedAmount: money("agreed_amount").notNull(),
    startDate: date("start_date").notNull(),
    deadline: date("deadline").notNull(),
    runId: uuid("run_id").references(() => productionRuns.id),
    batchId: uuid("batch_id").references(() => productionBatches.id),
    status: text("status").notNull().default("open"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    settledAt: timestamp("settled_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelReason: text("cancel_reason"),
    notes: text("notes"),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    index("wage_contracts_tenant_employee").on(t.tenantId, t.employeeId),
    index("wage_contracts_tenant_batch").on(t.tenantId, t.batchId),
    index("wage_contracts_tenant_run").on(t.tenantId, t.runId),
    check(
      "wage_contracts_amount_check",
      sql`${t.agreedAmount} > 0`
    ),
    check(
      "wage_contracts_dates_check",
      sql`${t.deadline} >= ${t.startDate}`
    ),
    check(
      "wage_contracts_link_check",
      sql`${t.runId} is null or ${t.batchId} is null`
    ),
    check(
      "wage_contracts_status_check",
      sql`${t.status} in ('open', 'completed', 'settled', 'cancelled')`
    ),
  ]
)

export const laborEntries = pgTable(
  "labor_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id),
    requestId: uuid("request_id"),
    workDate: date("work_date").notNull(),
    task: text("task").notNull(),
    sourceType: text("source_type").notNull(),
    sourceId: uuid("source_id"),
    qtyProduced: stockQty("qty_produced").notNull(),
    qtyAccepted: stockQty("qty_accepted"),
    basis: text("basis"),
    rate: money("rate"),
    payOn: text("pay_on"),
    dailyTarget: stockQty("daily_target"),
    minDaily: money("min_daily"),
    amount: money("amount").notNull().default(sql`0`),
    bonus: money("bonus").notNull().default(sql`0`),
    paid: boolean("paid").notNull().default(true),
    status: text("status").notNull().default("draft"),
    approvedBy: text("approved_by"),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    cancelReason: text("cancel_reason"),
    notes: text("notes"),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    index("labor_entries_tenant_employee_work_date").on(t.tenantId, t.employeeId, t.workDate),
    index("labor_entries_tenant_work_date").on(t.tenantId, t.workDate),
    index("labor_entries_tenant_source").on(t.tenantId, t.sourceType, t.sourceId),
    uniqueIndex("labor_entries_request")
      .on(t.tenantId, t.requestId, t.employeeId)
      .where(sql`request_id is not null`),
    check(
      "labor_entries_task_check",
      sql`${t.task} in ('sieving', 'mixing', 'filling', 'sowing', 'irrigation', 'treatment', 'weeding', 'sorting', 'misc')`
    ),
    check(
      "labor_entries_source_type_check",
      sql`${t.sourceType} in ('run', 'operation', 'manual', 'care')`
    ),
    check(
      "labor_entries_status_check",
      sql`${t.status} in ('draft', 'approved', 'cancelled')`
    ),
    check("labor_entries_amount_check", sql`${t.amount} >= 0`),
    check("labor_entries_bonus_check", sql`${t.bonus} >= 0`),
    check("labor_entries_qty_check", sql`${t.qtyProduced} >= 0`),
    check(
      "labor_entries_accepted_check",
      sql`${t.qtyAccepted} is null or ${t.qtyAccepted} <= ${t.qtyProduced}`
    ),
  ]
)

/*
 * Care tables (spec §5, §6, Phase 4a).
 * Care records, care schedules (tasks generated from care programs), and affected batch shares.
 */

export const careRecords = pgTable(
  "care_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    recordDate: date("record_date").notNull(),
    type: text("type").notNull(),
    waterLitres: stockQty("water_litres"),
    movementGroupId: uuid("movement_group_id"),
    status: text("status").notNull().default("posted"),
    cancelReason: text("cancel_reason"),
    notes: text("notes"),
    idempotencyKey: text("idempotency_key"),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    uniqueIndex("care_records_idempotency").on(t.tenantId, t.idempotencyKey),
    check(
      "care_records_type_check",
      sql`${t.type} in ('irrigation', 'fertilization', 'treatment', 'weeding', 'root_pruning')`
    ),
    check(
      "care_records_status_check",
      sql`${t.status} in ('posted', 'cancelled')`
    ),
    check(
      "care_records_water_litres_check",
      sql`${t.waterLitres} is null or ${t.waterLitres} >= 0`
    ),
  ]
)

export const careSchedules = pgTable(
  "care_schedules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    batchId: uuid("batch_id")
      .notNull()
      .references(() => productionBatches.id),
    programId: uuid("program_id")
      .notNull()
      .references(() => carePrograms.id),
    stepId: uuid("step_id")
      .notNull()
      .references(() => careProgramSteps.id),
    type: text("type").notNull(),
    dueDate: date("due_date").notNull(),
    status: text("status").notNull().default("due"),
    postponedTo: date("postponed_to"),
    skipReason: text("skip_reason"),
    careRecordId: uuid("care_record_id").references(() => careRecords.id),
    sourceOperationId: uuid("source_operation_id").references(() => batchOperations.id),
    resowing: boolean("resowing").notNull().default(false),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    uniqueIndex("care_schedules_key").on(t.tenantId, t.batchId, t.stepId, t.dueDate),
    index("care_schedules_tenant_status_due_date").on(t.tenantId, t.status, t.dueDate),
    index("care_schedules_tenant_source_op").on(t.tenantId, t.sourceOperationId),
    check(
      "care_schedules_type_check",
      sql`${t.type} in ('irrigation', 'fertilization', 'treatment', 'weeding', 'root_pruning')`
    ),
    check(
      "care_schedules_status_check",
      sql`${t.status} in ('due', 'done', 'skipped', 'postponed', 'cancelled')`
    ),
  ]
)

export const careRecordBatches = pgTable(
  "care_record_batches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    careRecordId: uuid("care_record_id")
      .notNull()
      .references(() => careRecords.id, { onDelete: "cascade" }),
    batchId: uuid("batch_id")
      .notNull()
      .references(() => productionBatches.id),
    sachets: integer("sachets").notNull(),
    shareMicro: bigint("share_micro", { mode: "bigint" }).notNull(),
  },
  (t) => [
    uniqueIndex("care_record_batches_key").on(t.careRecordId, t.batchId),
    index("care_record_batches_tenant_batch").on(t.tenantId, t.batchId),
    check(
      "care_record_batches_sachets_check",
      sql`${t.sachets} >= 0`
    ),
    check(
      "care_record_batches_share_check",
      sql`${t.shareMicro} between 0 and 1000000`
    ),
  ]
)

/*
 * Quality & ready seedling tables (spec §4–§10, Phase 4b).
 * Germination counts, quality checks, quality check losses, nursery stock balances, and append-only nursery stock movements.
 */

export const germinationCounts = pgTable(
  "germination_counts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    batchId: uuid("batch_id")
      .notNull()
      .references(() => productionBatches.id),
    countDate: date("count_date").notNull(),
    method: text("method").notNull(),
    samplePct: integer("sample_pct"),
    inspected: integer("inspected").notNull(),
    germinated: integer("germinated").notNull(),
    estimatedGerminated: integer("estimated_germinated"),
    status: text("status").notNull().default("draft"),
    approvedBy: text("approved_by"),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    cancelReason: text("cancel_reason"),
    notes: text("notes"),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    index("germination_counts_tenant_batch").on(t.tenantId, t.batchId),
    check(
      "germination_counts_method_check",
      sql`${t.method} in ('full', 'sample')`
    ),
    check(
      "germination_counts_sample_pct_check",
      sql`${t.samplePct} is null or (${t.samplePct} between 1 and 100)`
    ),
    check(
      "germination_counts_inspected_positive",
      sql`${t.inspected} > 0`
    ),
    check(
      "germination_counts_germinated_check",
      sql`${t.germinated} >= 0 and ${t.germinated} <= ${t.inspected}`
    ),
    check(
      "germination_counts_status_check",
      sql`${t.status} in ('draft', 'approved', 'cancelled')`
    ),
  ]
)

export const qualityChecks = pgTable(
  "quality_checks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    batchId: uuid("batch_id")
      .notNull()
      .references(() => productionBatches.id),
    checkDate: date("check_date").notNull(),
    method: text("method").notNull(),
    samplePct: integer("sample_pct"),
    inspected: integer("inspected").notNull(),
    healthy: integer("healthy").notNull(),
    weak: integer("weak").notNull(),
    rejected: integer("rejected").notNull(),
    estimatedHealthy: integer("estimated_healthy"),
    criteria: jsonb("criteria"),
    status: text("status").notNull().default("draft"),
    approvedBy: text("approved_by"),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    cancelReason: text("cancel_reason"),
    notes: text("notes"),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    index("quality_checks_tenant_batch").on(t.tenantId, t.batchId),
    check(
      "quality_checks_method_check",
      sql`${t.method} in ('full', 'sample')`
    ),
    check(
      "quality_checks_sample_pct_check",
      sql`${t.samplePct} is null or (${t.samplePct} between 1 and 100)`
    ),
    check(
      "quality_checks_inspected_positive",
      sql`${t.inspected} > 0`
    ),
    check(
      "quality_checks_healthy_check",
      sql`${t.healthy} >= 0`
    ),
    check(
      "quality_checks_weak_check",
      sql`${t.weak} >= 0`
    ),
    check(
      "quality_checks_rejected_check",
      sql`${t.rejected} >= 0`
    ),
    check(
      "quality_checks_counts_check",
      sql`${t.healthy} + ${t.weak} + ${t.rejected} = ${t.inspected}`
    ),
    check(
      "quality_checks_status_check",
      sql`${t.status} in ('draft', 'approved', 'cancelled')`
    ),
  ]
)

export const qualityCheckLosses = pgTable(
  "quality_check_losses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    checkId: uuid("check_id")
      .notNull()
      .references(() => qualityChecks.id, { onDelete: "cascade" }),
    cause: text("cause").notNull(),
    count: integer("count").notNull(),
  },
  (t) => [
    index("quality_check_losses_check_id").on(t.checkId),
    check(
      "quality_check_losses_cause_check",
      sql`${t.cause} in ('disease', 'drought', 'pests', 'damage', 'other')`
    ),
    check(
      "quality_check_losses_count_check",
      sql`${t.count} >= 0`
    ),
  ]
)

export const nurseryStock = pgTable(
  "nursery_stock",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    batchId: uuid("batch_id")
      .notNull()
      .references(() => productionBatches.id),
    locationId: uuid("location_id")
      .notNull()
      .references(() => stockLocations.id),
    onHand: integer("on_hand").notNull().default(0),
    reserved: integer("reserved").notNull().default(0),
  },
  (t) => [
    uniqueIndex("nursery_stock_key").on(t.tenantId, t.batchId, t.locationId),
    check(
      "nursery_stock_on_hand_check",
      sql`${t.onHand} >= 0`
    ),
    check(
      "nursery_stock_reserved_check",
      sql`${t.reserved} >= 0`
    ),
    check(
      "nursery_stock_reserved_le_on_hand",
      sql`${t.reserved} <= ${t.onHand}`
    ),
  ]
)

export const nurseryStockMovements = pgTable(
  "nursery_stock_movements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    groupId: uuid("group_id").notNull(),
    batchId: uuid("batch_id")
      .notNull()
      .references(() => productionBatches.id),
    locationId: uuid("location_id")
      .notNull()
      .references(() => stockLocations.id),
    type: text("type").notNull(),
    qty: integer("qty").notNull(),
    reason: text("reason"),
    refType: text("ref_type"),
    refId: uuid("ref_id"),
    reversesId: uuid("reverses_id").references((): AnyPgColumn => nurseryStockMovements.id),
    idempotencyKey: text("idempotency_key"),
    postedAt: timestamp("posted_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    index("nursery_stock_movements_group").on(t.groupId),
    index("nursery_stock_movements_batch_posted").on(t.tenantId, t.batchId, t.postedAt),
    index("nursery_stock_movements_tenant_type_posted").on(t.tenantId, t.type, t.postedAt),
    uniqueIndex("nursery_stock_movements_idempotency")
      .on(t.tenantId, t.idempotencyKey)
      .where(sql`idempotency_key is not null`),
    uniqueIndex("nursery_stock_movements_reverses")
      .on(t.reversesId)
      .where(sql`reverses_id is not null`),
    check("nursery_stock_movements_qty_nonzero", sql`${t.qty} <> 0`),
    check(
      "nursery_stock_movements_type_check",
      sql`${t.type} in ('ready_in', 'transfer_out', 'transfer_in', 'loss', 'adjustment', 'reversal', 'sale', 'return')`
    ),
    check(
      "nursery_stock_movements_sale_sign",
      sql`${t.type} <> 'sale' or ${t.qty} < 0`
    ),
    check(
      "nursery_stock_movements_return_sign",
      sql`${t.type} <> 'return' or ${t.qty} > 0`
    ),
  ]
)

/*
 * Costing tables (spec §3, §4, §7, Phase 5a).
 * Monthly expense log, overhead months and batch overhead allocation lines.
 */

export const expenses = pgTable(
  "expenses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    month: text("month").notNull(),
    category: text("category").notNull(),
    amount: money("amount").notNull(),
    label: text("label").notNull(),
    notes: text("notes"),
    source: text("source").notNull().default("manual"),
    reason: text("reason"),
    reversesId: uuid("reverses_id").references((): AnyPgColumn => expenses.id),
    requestId: uuid("request_id"),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    index("expenses_tenant_month").on(t.tenantId, t.month),
    uniqueIndex("expenses_reverses")
      .on(t.reversesId)
      .where(sql`reverses_id is not null`),
    uniqueIndex("expenses_request")
      .on(t.tenantId, t.requestId)
      .where(sql`request_id is not null`),
    check(
      "expenses_month_check",
      sql`${t.month} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`
    ),
    check(
      "expenses_category_check",
      sql`${t.category} in ('water', 'energy', 'fuel', 'equipment', 'rent', 'permanent_staff', 'transport', 'other')`
    ),
    check("expenses_amount_check", sql`${t.amount} > 0`),
    check(
      "expenses_source_check",
      sql`${t.source} in ('manual', 'payroll')`
    ),
    check(
      "expenses_reversal_reason",
      sql`${t.reversesId} is null or (${t.reason} is not null and length(${t.reason}) between 1 and 200)`
    ),
  ]
)

export const overheadMonths = pgTable(
  "overhead_months",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    month: text("month").notNull(),
    status: text("status").notNull().default("open"),
    method: text("method"),
    pool: money("pool"),
    allocatedAt: timestamp("allocated_at", { withTimezone: true }),
    allocatedBy: text("allocated_by"),
    reopenedAt: timestamp("reopened_at", { withTimezone: true }),
    reopenedBy: text("reopened_by"),
    reopenReason: text("reopen_reason"),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    uniqueIndex("overhead_months_key").on(t.tenantId, t.month),
    check(
      "overhead_months_month_check",
      sql`${t.month} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`
    ),
    check(
      "overhead_months_status_check",
      sql`${t.status} in ('open', 'allocated')`
    ),
    check(
      "overhead_months_method_check",
      sql`${t.method} is null or ${t.method} in ('per_sachet', 'per_batch_days')`
    ),
    check(
      "overhead_months_allocated_fields",
      sql`${t.status} <> 'allocated' or (${t.method} is not null and ${t.pool} is not null)`
    ),
  ]
)

export const overheadAllocationLines = pgTable(
  "overhead_allocation_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    monthId: uuid("month_id")
      .notNull()
      .references(() => overheadMonths.id, { onDelete: "cascade" }),
    batchId: uuid("batch_id")
      .notNull()
      .references(() => productionBatches.id),
    weight: bigint("weight", { mode: "bigint" }).notNull(),
    shareMicro: bigint("share_micro", { mode: "bigint" }).notNull(),
    amount: money("amount").notNull().default(sql`0`),
  },
  (t) => [
    uniqueIndex("overhead_allocation_lines_key").on(t.monthId, t.batchId),
    index("overhead_allocation_lines_tenant_batch").on(t.tenantId, t.batchId),
    check("overhead_allocation_lines_weight_check", sql`${t.weight} > 0`),
    check(
      "overhead_allocation_lines_share_check",
      sql`${t.shareMicro} between 0 and 1000000`
    ),
    check("overhead_allocation_lines_amount_check", sql`${t.amount} >= 0`),
  ]
)

/*
 * Commerce tables (spec §5, §7, Phase 5b).
 * Customers, sales orders, lines, reservations, deliveries, delivery items,
 * invoices, customer payments, allocations, sales returns and return items.
 */

export const customers = pgTable(
  "customers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    name: text("name").notNull(),
    segment: text("segment").notNull(),
    phone: text("phone"),
    address: text("address"),
    wilaya: text("wilaya"),
    taxIds: text("tax_ids"),
    creditLimit: money("credit_limit"),
    active: boolean("active").notNull().default(true),
    notes: text("notes"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    uniqueIndex("customers_tenant_name_ci").on(t.tenantId, sql`lower(${t.name})`),
    check(
      "customers_segment_check",
      sql`${t.segment} in ('individual', 'contractor', 'administration', 'reforestation_company', 'other')`
    ),
    check(
      "customers_credit_limit_check",
      sql`${t.creditLimit} is null or ${t.creditLimit} >= 0`
    ),
  ]
)

export const salesOrders = pgTable(
  "sales_orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    number: text("number").notNull(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id),
    orderDate: date("order_date").notNull(),
    status: text("status").notNull().default("draft"),
    closedShort: boolean("closed_short").notNull().default(false),
    closeReason: text("close_reason"),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    confirmedBy: text("confirmed_by"),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelReason: text("cancel_reason"),
    notes: text("notes"),
    requestId: uuid("request_id"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    uniqueIndex("sales_orders_number").on(t.tenantId, t.number),
    uniqueIndex("sales_orders_request")
      .on(t.tenantId, t.requestId)
      .where(sql`request_id is not null`),
    index("sales_orders_tenant_customer").on(t.tenantId, t.customerId),
    index("sales_orders_tenant_status").on(t.tenantId, t.status),
    check(
      "sales_orders_status_check",
      sql`${t.status} in ('draft', 'confirmed', 'partially_delivered', 'delivered', 'cancelled')`
    ),
  ]
)

export const salesItems = pgTable(
  "sales_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => salesOrders.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    batchId: uuid("batch_id")
      .notNull()
      .references(() => productionBatches.id),
    qty: integer("qty").notNull(),
    listPrice: money("list_price"),
    unitPrice: money("unit_price").notNull(),
    priceNote: text("price_note"),
    reservedQty: integer("reserved_qty").notNull().default(0),
    dispatchedQty: integer("dispatched_qty").notNull().default(0),
    returnedQty: integer("returned_qty").notNull().default(0),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    uniqueIndex("sales_items_order_batch").on(t.orderId, t.batchId),
    uniqueIndex("sales_items_order_position").on(t.orderId, t.position),
    index("sales_items_tenant_batch").on(t.tenantId, t.batchId),
    check("sales_items_qty_check", sql`${t.qty} > 0`),
    check("sales_items_unit_price_check", sql`${t.unitPrice} >= 0`),
    check("sales_items_reserved_qty_check", sql`${t.reservedQty} >= 0`),
    check("sales_items_dispatched_qty_check", sql`${t.dispatchedQty} >= 0`),
    check("sales_items_returned_qty_check", sql`${t.returnedQty} >= 0`),
    check(
      "sales_items_reserved_dispatched",
      sql`${t.reservedQty} + ${t.dispatchedQty} <= ${t.qty}`
    ),
    check(
      "sales_items_returned",
      sql`${t.returnedQty} <= ${t.dispatchedQty}`
    ),
    check(
      "sales_items_price_note",
      sql`${t.listPrice} is null or ${t.unitPrice} = ${t.listPrice} or ${t.priceNote} is not null`
    ),
  ]
)

export const salesReservations = pgTable(
  "sales_reservations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    itemId: uuid("item_id")
      .notNull()
      .references(() => salesItems.id, { onDelete: "cascade" }),
    batchId: uuid("batch_id")
      .notNull()
      .references(() => productionBatches.id),
    locationId: uuid("location_id")
      .notNull()
      .references(() => stockLocations.id),
    qty: integer("qty").notNull(),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    uniqueIndex("sales_reservations_item_location").on(t.itemId, t.locationId),
    index("sales_reservations_cell").on(t.tenantId, t.batchId, t.locationId),
    check("sales_reservations_qty_check", sql`${t.qty} > 0`),
  ]
)

export const deliveries = pgTable(
  "deliveries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    number: text("number").notNull(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => salesOrders.id),
    status: text("status").notNull().default("draft"),
    deliveryDate: date("delivery_date").notNull(),
    recipient: text("recipient"),
    vehicle: text("vehicle"),
    driver: text("driver"),
    notes: text("notes"),
    preparedAt: timestamp("prepared_at", { withTimezone: true }),
    preparedBy: text("prepared_by"),
    dispatchedAt: timestamp("dispatched_at", { withTimezone: true }),
    dispatchedBy: text("dispatched_by"),
    receivedAt: timestamp("received_at", { withTimezone: true }),
    receivedBy: text("received_by"),
    receivedByName: text("received_by_name"),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelReason: text("cancel_reason"),
    requestId: uuid("request_id"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    uniqueIndex("deliveries_number").on(t.tenantId, t.number),
    uniqueIndex("deliveries_request")
      .on(t.tenantId, t.requestId)
      .where(sql`request_id is not null`),
    index("deliveries_tenant_order").on(t.tenantId, t.orderId),
    index("deliveries_tenant_delivery_date").on(t.tenantId, t.deliveryDate),
    check(
      "deliveries_status_check",
      sql`${t.status} in ('draft', 'prepared', 'dispatched', 'delivered', 'cancelled')`
    ),
    check(
      "deliveries_dispatched_fields",
      sql`${t.status} not in ('dispatched', 'delivered') or ${t.dispatchedAt} is not null`
    ),
  ]
)

export const deliveryItems = pgTable(
  "delivery_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    deliveryId: uuid("delivery_id")
      .notNull()
      .references(() => deliveries.id, { onDelete: "cascade" }),
    itemId: uuid("item_id")
      .notNull()
      .references(() => salesItems.id),
    batchId: uuid("batch_id")
      .notNull()
      .references(() => productionBatches.id),
    locationId: uuid("location_id")
      .notNull()
      .references(() => stockLocations.id),
    qty: integer("qty").notNull(),
    unitCostSnapshot: money("unit_cost_snapshot"),
    returnedQty: integer("returned_qty").notNull().default(0),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    uniqueIndex("delivery_items_delivery_item_location").on(
      t.deliveryId,
      t.itemId,
      t.locationId
    ),
    index("delivery_items_tenant_item").on(t.tenantId, t.itemId),
    check("delivery_items_qty_check", sql`${t.qty} > 0`),
    check(
      "delivery_items_returned_qty_check",
      sql`${t.returnedQty} between 0 and ${t.qty}`
    ),
  ]
)

export const invoices = pgTable(
  "invoices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    number: text("number").notNull(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id),
    deliveryId: uuid("delivery_id")
      .notNull()
      .references(() => deliveries.id),
    invoiceDate: date("invoice_date").notNull(),
    dueDate: date("due_date").notNull(),
    paymentTerms: text("payment_terms").notNull(),
    subtotal: money("subtotal").notNull(),
    tvaAmount: money("tva_amount").notNull(),
    stampAmount: money("stamp_amount").notNull(),
    total: money("total").notNull(),
    tvaRateBp: integer("tva_rate_bp").notNull(),
    headerText: text("header_text").notNull().default(""),
    status: text("status").notNull().default("issued"),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelledBy: text("cancelled_by"),
    cancelReason: text("cancel_reason"),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    uniqueIndex("invoices_number").on(t.tenantId, t.number),
    uniqueIndex("invoices_delivery_issued")
      .on(t.deliveryId)
      .where(sql`status = 'issued'`),
    index("invoices_tenant_customer").on(t.tenantId, t.customerId),
    index("invoices_tenant_due_date").on(t.tenantId, t.dueDate),
    check(
      "invoices_payment_terms_check",
      sql`${t.paymentTerms} in ('cash', 'credit')`
    ),
    check(
      "invoices_status_check",
      sql`${t.status} in ('issued', 'cancelled')`
    ),
    check("invoices_subtotal_check", sql`${t.subtotal} >= 0`),
    check("invoices_tva_amount_check", sql`${t.tvaAmount} >= 0`),
    check("invoices_stamp_amount_check", sql`${t.stampAmount} >= 0`),
    check("invoices_total_check", sql`${t.total} >= 0`),
    check(
      "invoices_total_sum_check",
      sql`${t.total} = ${t.subtotal} + ${t.tvaAmount} + ${t.stampAmount}`
    ),
    check(
      "invoices_tva_rate_bp_check",
      sql`${t.tvaRateBp} between 0 and 10000`
    ),
    check("invoices_due_date_check", sql`${t.dueDate} >= ${t.invoiceDate}`),
  ]
)

export const customerPayments = pgTable(
  "customer_payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id),
    payDate: date("pay_date").notNull(),
    amount: money("amount").notNull(),
    method: text("method").notNull(),
    reference: text("reference"),
    note: text("note"),
    requestId: uuid("request_id"),
    reversesId: uuid("reverses_id").references((): AnyPgColumn => customerPayments.id),
    reason: text("reason"),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    uniqueIndex("customer_payments_reverses")
      .on(t.reversesId)
      .where(sql`reverses_id is not null`),
    uniqueIndex("customer_payments_request")
      .on(t.tenantId, t.requestId)
      .where(sql`request_id is not null`),
    index("customer_payments_tenant_customer").on(t.tenantId, t.customerId),
    check("customer_payments_amount_check", sql`${t.amount} > 0`),
    check(
      "customer_payments_method_check",
      sql`${t.method} in ('cash', 'bank', 'cheque', 'other')`
    ),
    check(
      "customer_payments_reversal_reason",
      sql`${t.reversesId} is null or (${t.reason} is not null and length(${t.reason}) between 1 and 200)`
    ),
  ]
)

export const paymentAllocations = pgTable(
  "payment_allocations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    paymentId: uuid("payment_id")
      .notNull()
      .references(() => customerPayments.id),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id),
    amount: money("amount").notNull(),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    uniqueIndex("payment_allocations_payment_invoice").on(t.paymentId, t.invoiceId),
    index("payment_allocations_tenant_invoice").on(t.tenantId, t.invoiceId),
    check("payment_allocations_amount_check", sql`${t.amount} > 0`),
  ]
)

export const salesReturns = pgTable(
  "sales_returns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    deliveryId: uuid("delivery_id")
      .notNull()
      .references(() => deliveries.id),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id),
    returnDate: date("return_date").notNull(),
    reason: text("reason").notNull(),
    routing: text("routing").notNull(),
    creditAmount: money("credit_amount").notNull().default(sql`0`),
    requestId: uuid("request_id"),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    uniqueIndex("sales_returns_request")
      .on(t.tenantId, t.requestId)
      .where(sql`request_id is not null`),
    index("sales_returns_tenant_customer").on(t.tenantId, t.customerId),
    index("sales_returns_tenant_delivery").on(t.tenantId, t.deliveryId),
    index("sales_returns_tenant_return_date").on(t.tenantId, t.returnDate),
    check(
      "sales_returns_routing_check",
      sql`${t.routing} in ('stock', 'quality_review', 'discard')`
    ),
    check("sales_returns_credit_amount_check", sql`${t.creditAmount} >= 0`),
  ]
)

export const salesReturnItems = pgTable(
  "sales_return_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    returnId: uuid("return_id")
      .notNull()
      .references(() => salesReturns.id, { onDelete: "cascade" }),
    deliveryItemId: uuid("delivery_item_id")
      .notNull()
      .references(() => deliveryItems.id),
    batchId: uuid("batch_id")
      .notNull()
      .references(() => productionBatches.id),
    locationId: uuid("location_id").references(() => stockLocations.id),
    qty: integer("qty").notNull(),
    unitPrice: money("unit_price").notNull(),
    unitCostSnapshot: money("unit_cost_snapshot"),
    releasedQty: integer("released_qty").notNull().default(0),
    createdAt: createdAt(),
    createdBy: createdBy(),
  },
  (t) => [
    index("sales_return_items_tenant_return").on(t.tenantId, t.returnId),
    index("sales_return_items_delivery_item").on(t.deliveryItemId),
    uniqueIndex("sales_return_items_return_item").on(t.returnId, t.deliveryItemId),
    check("sales_return_items_qty_check", sql`${t.qty} > 0`),
    check("sales_return_items_unit_price_check", sql`${t.unitPrice} >= 0`),
    check(
      "sales_return_items_released_qty_check",
      sql`${t.releasedQty} between 0 and ${t.qty}`
    ),
  ]
)
