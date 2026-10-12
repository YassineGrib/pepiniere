import type { CatalogSpec } from "./fields.ts"

/** One pay rule per task (spec §5.1 wage_rules, docs 08-costing-wages). */
export const wageRules = {
  name: "wage_rules",
  table: "wage_rules",
  labelField: "task",
  uniqueField: "task",
  readPermission: "wages.view",
  fields: [
    {
      name: "task",
      kind: "enum",
      required: true,
      options: ["sieving", "mixing", "filling", "sowing", "irrigation", "treatment", "weeding", "sorting", "misc"],
    },
    {
      name: "basis",
      kind: "enum",
      required: true,
      options: ["per_ton", "per_bag", "per_hour", "per_day", "per_task", "per_seedling"],
    },
    { name: "rate", kind: "money", required: true },
    { name: "payOn", kind: "enum", required: true, options: ["produced", "accepted"] },
    { name: "dailyTarget", kind: "number", min: 0, max: 10_000_000, decimals: 3, showInTable: false },
    { name: "minDaily", kind: "money", showInTable: false },
    { name: "bonusRule", kind: "text", maxLength: 200, showInTable: false },
  ],
} as const satisfies CatalogSpec
