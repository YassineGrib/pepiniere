import type { CatalogSpec } from "./fields.ts"

export const GROWTH_STAGES = ["germination", "seedling", "growth", "hardening", "any"] as const
export type GrowthStage = (typeof GROWTH_STAGES)[number]

/** Approved treatment protocols per material, species and growth stage (spec §5.1). */
export const treatmentProtocols = {
  name: "treatment_protocols",
  table: "treatment_protocols",
  labelField: "name",
  uniqueField: "name",
  fields: [
    { name: "name", kind: "text", required: true, maxLength: 80 },
    { name: "materialId", kind: "reference", catalog: "materials", required: true },
    { name: "speciesId", kind: "reference", catalog: "tree_species" },
    {
      name: "growthStage",
      kind: "enum",
      required: true,
      options: GROWTH_STAGES,
    },
    { name: "dose", kind: "number", min: 0.001, max: 1_000_000, decimals: 3, required: true },
    {
      name: "doseUnit",
      kind: "enum",
      required: true,
      options: ["g_per_l", "ml_per_l", "g_per_sachet", "ml_per_sachet", "g_per_m2"],
    },
    { name: "dilution", kind: "text", maxLength: 120, showInTable: false },
    { name: "approvedBy", kind: "text", required: true, maxLength: 80 },
  ],
} as const satisfies CatalogSpec
