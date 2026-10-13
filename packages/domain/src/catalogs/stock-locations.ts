import type { CatalogSpec } from "./fields.ts"

/** Warehouses, soil piles, stores, beds and greenhouses (spec §5.1 stock_locations). */
export const stockLocations = {
  name: "stock_locations",
  table: "stock_locations",
  labelField: "name",
  uniqueField: "name",
  fields: [
    { name: "name", kind: "text", required: true, maxLength: 80 },
    {
      name: "type",
      kind: "enum",
      required: true,
      options: [
        "warehouse",
        "raw_soil_pile",
        "sieved_soil_pile",
        "seed_store",
        "chemical_store",
        "bed",
        "zone",
        "greenhouse",
        "quarantine",
      ],
    },
  ],
} as const satisfies CatalogSpec
