import { describe, expect, test } from "vitest"

import { ValidationError } from "../errors.ts"
import { normalizeRecord } from "./fields.ts"
import { CATALOGS } from "./registry.ts"
import { suppliers } from "./suppliers.ts"

describe("suppliers catalog spec", () => {
  test("spec definition matches requirements", () => {
    expect(suppliers.name).toBe("suppliers")
    expect(suppliers.table).toBe("suppliers")
    expect(suppliers.labelField).toBe("name")
    expect(suppliers.uniqueField).toBe("name")
    expect(suppliers.writePermission).toBe("stock.receive")
    expect(CATALOGS.suppliers).toBe(suppliers)
  })

  test("normalizes valid supplier inputs", () => {
    const input = {
      name: "  Sarl Agro Graines  ",
      phone: "0555 12 34 56",
      address: "Zone Industrielle Oued Smar, Alger",
      notes: "Fournisseur principal de semences certifiées",
    }
    const normalized = normalizeRecord(suppliers, input)
    expect(normalized).toEqual({
      name: "Sarl Agro Graines",
      phone: "0555 12 34 56",
      address: "Zone Industrielle Oued Smar, Alger",
      notes: "Fournisseur principal de semences certifiées",
    })
  })

  test("nullable fields normalize to null when omitted or blank", () => {
    const normalized = normalizeRecord(suppliers, { name: "Fournisseur Minimal" })
    expect(normalized).toEqual({
      name: "Fournisseur Minimal",
      phone: null,
      address: null,
      notes: null,
    })
  })

  test("requires name and enforces length limits", () => {
    expect(() => normalizeRecord(suppliers, { name: "" })).toThrow(ValidationError)
    expect(() => normalizeRecord(suppliers, { name: "   " })).toThrow(ValidationError)

    // Name <= 120
    const longName = "A".repeat(121)
    expect(() => normalizeRecord(suppliers, { name: longName })).toThrow(ValidationError)

    // Phone <= 40
    expect(() =>
      normalizeRecord(suppliers, { name: "Valid Name", phone: "1".repeat(41) })
    ).toThrow(ValidationError)

    // Address <= 200
    expect(() =>
      normalizeRecord(suppliers, { name: "Valid Name", address: "A".repeat(201) })
    ).toThrow(ValidationError)

    // Notes <= 500
    expect(() =>
      normalizeRecord(suppliers, { name: "Valid Name", notes: "A".repeat(501) })
    ).toThrow(ValidationError)
  })
})
