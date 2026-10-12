import type { CatalogName, CatalogSpec } from "./fields.ts"
import { materials } from "./materials.ts"
import { seedProfiles } from "./seed-profiles.ts"
import { stockLocations } from "./stock-locations.ts"
import { treeSpecies } from "./tree-species.ts"
import { wageRules } from "./wage-rules.ts"

/** All catalogs editable in Settings, by name. */
export const CATALOGS: Readonly<Record<CatalogName, CatalogSpec>> = {
  materials,
  stock_locations: stockLocations,
  tree_species: treeSpecies,
  seed_profiles: seedProfiles,
  wage_rules: wageRules,
}

export type { CatalogName }

export function isCatalogName(value: unknown): value is CatalogName {
  return typeof value === "string" && Object.hasOwn(CATALOGS, value)
}
