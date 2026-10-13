import type { CatalogSpec } from "./fields.ts"

/** Suppliers of seeds, materials, soil and consumables (spec §3 2b). */
export const suppliers = {
  name: "suppliers",
  table: "suppliers",
  labelField: "name",
  uniqueField: "name",
  writePermission: "stock.receive",
  fields: [
    { name: "name", kind: "text", required: true, maxLength: 120 },
    { name: "phone", kind: "text", maxLength: 40 },
    { name: "address", kind: "text", maxLength: 200 },
    { name: "notes", kind: "text", maxLength: 500 },
  ],
} as const satisfies CatalogSpec
