import { describe, expect, test } from "vitest"

import { materials } from "./materials.ts"

describe("materials catalog", () => {
  test("category options include seed after sand", () => {
    const categoryField = materials.fields.find((f) => f.name === "category")
    expect(categoryField?.options).toEqual([
      "soil",
      "sand",
      "seed",
      "fertilizer",
      "amendment",
      "insecticide",
      "fungicide",
      "herbicide",
      "bag",
      "consumable",
      "other",
    ])
  })
})
