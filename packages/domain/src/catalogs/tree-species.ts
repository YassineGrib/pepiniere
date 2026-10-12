import type { CatalogSpec } from "./fields.ts"

/** Tree species, named in Arabic and French for customer-facing documents (spec §5.1, §10). */
export const treeSpecies = {
  name: "tree_species",
  table: "tree_species",
  labelField: "nameAr",
  uniqueField: "nameAr",
  fields: [
    { name: "nameAr", kind: "text", required: true, maxLength: 80 },
    { name: "nameFr", kind: "text", required: true, maxLength: 80 },
    { name: "scientificName", kind: "text", maxLength: 120, ltr: true },
    { name: "category", kind: "enum", required: true, options: ["conifer", "broadleaf", "fruit", "shrub", "other"] },
  ],
} as const satisfies CatalogSpec
