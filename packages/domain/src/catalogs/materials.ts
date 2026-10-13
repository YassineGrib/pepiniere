import type { CatalogSpec } from "./fields.ts"

/** Raw materials and supplies (spec §5.1 materials). Quantities are in the base unit. */
export const materials = {
  name: "materials",
  table: "materials",
  labelField: "name",
  uniqueField: "name",
  fields: [
    { name: "name", kind: "text", required: true, maxLength: 80 },
    {
      name: "category",
      kind: "enum",
      required: true,
      options: ["soil", "sand", "seed", "fertilizer", "amendment", "insecticide", "fungicide", "herbicide", "bag", "consumable", "other"],
    },
    { name: "baseUnit", kind: "enum", required: true, options: ["g", "ml", "unit"] },
    { name: "minStock", kind: "number", min: 0, max: 1_000_000_000, decimals: 3 },
    { name: "tracksLots", kind: "boolean", showInTable: false },
    { name: "tracksExpiry", kind: "boolean", showInTable: false },
  ],
} as const satisfies CatalogSpec
