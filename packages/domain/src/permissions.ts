/** Permission keys and default roles (docs/fr/09-permissions.md). Roles are editable per nursery. */

export const PERMISSIONS = [
  "members.manage",
  "settings.manage",
  "batch.create",
  "batch.approve",
  "stock.issue",
  "stock.receive",
  "stock.adjust",
  "wages.view",
  "wages.record",
  "care.schedule",
  "care.record",
  "quality.approve",
  "pricing.manage",
  "sales.create",
  "delivery.approve",
  "reports.view.production",
  "reports.view.stock",
  "reports.view.agronomy",
  "reports.view.finance",
  "reports.view.sales",
] as const

export type Permission = (typeof PERMISSIONS)[number]

export const ROLE_KEYS = [
  "owner",
  "production_manager",
  "stock_manager",
  "labor_supervisor",
  "agronomist",
  "accountant",
  "sales",
  "viewer",
] as const

export type RoleKey = (typeof ROLE_KEYS)[number]

/**
 * Matrix reading: "Oui", "Partiel", "Saisie", "Selon la tâche" and "Traitements assignés" grant the
 * permission; "Lecture" grants only the matching reports.view.* key; "Sur délégation" and "Non" grant
 * nothing by default. Partial settings scopes are not modelled yet (single settings.manage key).
 */
export const DEFAULT_ROLES: Record<RoleKey, readonly Permission[]> = {
  owner: PERMISSIONS,
  production_manager: [
    "batch.create",
    "batch.approve",
    "stock.issue",
    "wages.view",
    "wages.record",
    "care.schedule",
    "care.record",
    "quality.approve",
    "reports.view.production",
    "reports.view.finance",
    "reports.view.sales",
  ],
  stock_manager: [
    "stock.issue",
    "stock.receive",
    "stock.adjust",
    "reports.view.stock",
    "reports.view.finance",
  ],
  labor_supervisor: ["wages.view", "wages.record", "care.record", "reports.view.production"],
  agronomist: [
    "batch.create",
    "stock.issue",
    "wages.view",
    "wages.record",
    "care.schedule",
    "care.record",
    "quality.approve",
    "reports.view.agronomy",
    "reports.view.finance",
  ],
  accountant: [
    "wages.view",
    "wages.record",
    "pricing.manage",
    "reports.view.production",
    "reports.view.stock",
    "reports.view.agronomy",
    "reports.view.finance",
    "reports.view.sales",
  ],
  sales: ["sales.create", "delivery.approve", "reports.view.sales"],
  viewer: [
    "reports.view.production",
    "reports.view.stock",
    "reports.view.agronomy",
    "reports.view.finance",
    "reports.view.sales",
  ],
}

export function can(granted: readonly string[], required: Permission) {
  return granted.includes(required)
}
