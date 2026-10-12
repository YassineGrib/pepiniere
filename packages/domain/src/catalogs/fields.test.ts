import { describe, expect, test } from "vitest"

import { ValidationError } from "../errors.ts"
import { normalizeRecord, type CatalogSpec } from "./fields.ts"
import { CATALOGS, isCatalogName } from "./registry.ts"

const spec: CatalogSpec = {
  name: "materials",
  table: "test",
  labelField: "name",
  uniqueField: "name",
  fields: [
    { name: "name", kind: "text", required: true, maxLength: 10 },
    { name: "qty", kind: "number", min: 0, max: 100 },
    { name: "count", kind: "number", integer: true, min: 1, max: 20 },
    { name: "fill", kind: "number", min: 0, max: 1000, storeAs: { from: "kg", to: "g" } },
    { name: "price", kind: "money" },
    { name: "kind", kind: "enum", options: ["a", "b"], required: true },
    { name: "flag", kind: "boolean" },
    { name: "ref", kind: "reference", catalog: "tree_species" },
  ],
}

function errorsOf(input: unknown) {
  try {
    normalizeRecord(spec, input)
  } catch (error) {
    if (error instanceof ValidationError) return error.fieldErrors
    throw error
  }
  throw new Error("expected ValidationError")
}

const ok = { name: "Terre", kind: "a", flag: false }

describe("normalizeRecord", () => {
  test("normalises every field and ignores unknown keys", () => {
    expect(
      normalizeRecord(spec, {
        ...ok,
        name: "  Terre ",
        qty: "1,5",
        count: "3",
        fill: "1,2",
        price: "3,50",
        ref: "",
        extra: "ignored",
      })
    ).toEqual({ name: "Terre", qty: 1.5, count: 3, fill: 1200, price: 350n, kind: "a", flag: false, ref: null })
  })

  test("text is required and bounded", () => {
    expect(errorsOf({ ...ok, name: "  " })).toMatchObject({ name: "errors.field.required" })
    expect(errorsOf({ ...ok, name: "x".repeat(11) })).toMatchObject({ name: "errors.field.range" })
  })

  test("numbers: integer and range rules", () => {
    expect(errorsOf({ ...ok, count: "2.5" })).toMatchObject({ count: "errors.field.number" })
    expect(errorsOf({ ...ok, count: "0" })).toMatchObject({ count: "errors.field.range" })
    expect(errorsOf({ ...ok, qty: "abc" })).toMatchObject({ qty: "errors.field.number" })
  })

  test("numbers: decimals rule", () => {
    const decimalsSpec: CatalogSpec = {
      name: "materials",
      table: "test",
      labelField: "val",
      fields: [{ name: "val", kind: "number", decimals: 2 }],
    }
    expect(normalizeRecord(decimalsSpec, { val: "3,45" })).toEqual({ val: 3.45 })
    try {
      normalizeRecord(decimalsSpec, { val: "3,456" })
      expect.unreachable()
    } catch (error) {
      expect(error).toBeInstanceOf(ValidationError)
      expect((error as ValidationError).fieldErrors).toMatchObject({ val: "errors.field.decimals" })
    }
  })

  test("money: format and maximum", () => {
    expect(errorsOf({ ...ok, price: "abc" })).toMatchObject({ price: "errors.field.money" })
    expect(errorsOf({ ...ok, price: "999999999999999999" })).toMatchObject({ price: "errors.field.range" })
  })

  test("enum smuggling is rejected", () => {
    expect(errorsOf({ ...ok, kind: "plutonium" })).toMatchObject({ kind: "errors.field.choice" })
    expect(errorsOf({ ...ok, kind: "" })).toMatchObject({ kind: "errors.field.required" })
  })

  test("boolean must be a boolean", () => {
    expect(errorsOf({ ...ok, flag: "yes" })).toMatchObject({ flag: "errors.validation" })
  })

  test("reference must look like a uuid", () => {
    expect(errorsOf({ ...ok, ref: "not-a-uuid" })).toMatchObject({ ref: "errors.field.reference" })
    expect(normalizeRecord(spec, { ...ok, ref: "0b7f5a52-6a6a-4c6e-9c3f-1f2a3b4c5d6e" }).ref).toBe(
      "0b7f5a52-6a6a-4c6e-9c3f-1f2a3b4c5d6e"
    )
  })

  test("non-object input is a validation error", () => {
    expect(() => normalizeRecord(spec, "nope")).toThrow(ValidationError)
  })
})

describe("registry", () => {
  test("isCatalogName only accepts registered catalogs", () => {
    expect(isCatalogName("materials")).toBe(true)
    expect(isCatalogName("quality_criteria")).toBe(true)
    expect(isCatalogName("treatment_protocols")).toBe(true)
    expect(isCatalogName("price_lists")).toBe(true)
    expect(isCatalogName("users")).toBe(false)
    expect(isCatalogName("__proto__")).toBe(false)
    expect(isCatalogName(undefined)).toBe(false)
  })

  test("every spec names existing unique and label fields", () => {
    for (const catalog of Object.values(CATALOGS)) {
      const names = catalog.fields.map((f) => f.name)
      expect(names, catalog.name).toContain(catalog.labelField)
      if (catalog.uniqueField) expect(names, catalog.name).toContain(catalog.uniqueField)
    }
  })

  test("references point at registered catalogs", () => {
    for (const catalog of Object.values(CATALOGS)) {
      for (const field of catalog.fields) {
        if (field.kind === "reference") expect(isCatalogName(field.catalog), `${catalog.name}.${field.name}`).toBe(true)
      }
    }
  })
})
