import {
  bigint,
  boolean,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core"

/**
 * Conventions (spec §6): every tenant table has tenant_id + RLS (see migrations/*_rls.sql);
 * quantities are numeric(14,3) in g / ml / unit; money is bigint centimes of DZD.
 */

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow()

const tenantId = () =>
  uuid("tenant_id")
    .notNull()
    .references(() => tenants.id)

const quantity = (name: string) => numeric(name, { precision: 14, scale: 3, mode: "number" })

const money = (name: string) => bigint(name, { mode: "bigint" })

/** Platform table: one row per nursery. Not tenant-scoped (no RLS). */
export const tenants = pgTable("tenants", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  locale: text("locale").notNull().default("ar"),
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
  (t) => [unique().on(t.tenantId, t.code)]
)

/** Tables protected by the tenant_isolation RLS policy. Keep in sync with the rls migration. */
export const TENANT_TABLES = ["tenant_policies", "audit_logs", "sachet_types"] as const
