import type { CatalogSpec } from "./fields.ts"

/** Price lists per customer segment, tree species, and seedling age (spec §5.1). */
export const priceLists = {
  name: "price_lists",
  table: "price_lists",
  labelField: "segment",
  readPermission: "pricing.manage",
  fields: [
    {
      name: "segment",
      kind: "enum",
      required: true,
      options: ["individual", "contractor", "administration", "reforestation_company", "other"],
    },
    { name: "speciesId", kind: "reference", catalog: "tree_species", required: true },
    { name: "ageMonths", kind: "number", integer: true, min: 0, max: 120 },
    { name: "unitPrice", kind: "money", required: true },
  ],
} as const satisfies CatalogSpec
