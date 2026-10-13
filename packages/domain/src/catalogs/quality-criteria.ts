import type { CatalogSpec } from "./fields.ts"

/** Quality criteria per species: minimum dimensions and hardening days before dispatch (spec §5.1). */
export const qualityCriteria = {
  name: "quality_criteria",
  table: "quality_criteria",
  labelField: "speciesId",
  uniqueField: "speciesId",
  fields: [
    { name: "speciesId", kind: "reference", catalog: "tree_species", required: true },
    { name: "minAgeDays", kind: "number", integer: true, min: 0, max: 1095 },
    { name: "minHeightCm", kind: "number", min: 0, max: 500, decimals: 1 },
    { name: "minStemMm", kind: "number", min: 0, max: 100, decimals: 2 },
    { name: "rootCriteria", kind: "text", maxLength: 200, showInTable: false },
    { name: "hardeningDays", kind: "number", integer: true, min: 0, max: 365 },
  ],
} as const satisfies CatalogSpec
