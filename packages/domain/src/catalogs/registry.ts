import type { CatalogName, CatalogSpec } from "./fields.ts"
import { materials } from "./materials.ts"
import { priceLists } from "./price-lists.ts"
import { qualityCriteria } from "./quality-criteria.ts"
import { seedProfiles } from "./seed-profiles.ts"
import { stockLocations } from "./stock-locations.ts"
import { suppliers } from "./suppliers.ts"
import { treatmentProtocols } from "./treatment-protocols.ts"
import { treeSpecies } from "./tree-species.ts"
import { wageRules } from "./wage-rules.ts"

/** All catalogs editable in Settings, by name. */
export const CATALOGS: Readonly<Record<CatalogName, CatalogSpec>> = {
  materials,
  stock_locations: stockLocations,
  tree_species: treeSpecies,
  seed_profiles: seedProfiles,
  wage_rules: wageRules,
  quality_criteria: qualityCriteria,
  treatment_protocols: treatmentProtocols,
  price_lists: priceLists,
  suppliers,
}

export type { CatalogName }
export { suppliers }

export function isCatalogName(value: unknown): value is CatalogName {
  return typeof value === "string" && Object.hasOwn(CATALOGS, value)
}
