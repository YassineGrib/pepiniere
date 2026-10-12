import type { CatalogSpec } from "./fields.ts"

/** Seed data per species: yield and germination drive production forecasts (spec §5.1, §8). */
export const seedProfiles = {
  name: "seed_profiles",
  table: "seed_profiles",
  labelField: "speciesId",
  uniqueField: "speciesId",
  fields: [
    { name: "speciesId", kind: "reference", catalog: "tree_species", required: true },
    { name: "seedsPerKg", kind: "number", integer: true, min: 1, max: 10_000_000 },
    { name: "expectedGerminationPct", kind: "number", min: 0, max: 100, decimals: 2 },
    { name: "seedsPerSachet", kind: "number", integer: true, min: 1, max: 20 },
    { name: "pretreatment", kind: "enum", required: true, options: ["none", "soak", "scarify", "stratify"] },
    { name: "pretreatmentCost", kind: "money", showInTable: false },
    { name: "germinationDays", kind: "number", integer: true, min: 0, max: 730 },
    { name: "thinningRule", kind: "enum", required: true, options: ["keep_one", "keep_all"], showInTable: false },
  ],
} as const satisfies CatalogSpec
