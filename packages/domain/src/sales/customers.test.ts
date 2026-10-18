import { describe, expect, test } from "vitest"
import { ValidationError } from "../errors.ts"
import {
  creditLimitCheck,
  customerBalance,
  normalizeCustomer,
} from "./customers.ts"

describe("customers domain", () => {
  test("normalizes a customer with a French credit limit", () => {
    const customer = normalizeCustomer({
      name: "Conservation des forêts de Blida",
      segment: "administration",
      phone: "+213 (0) 25 20 00 00",
      address: "Rue des Martyrs, Blida",
      wilaya: "Blida",
      taxIds: "NIF 000160012345678",
      creditLimit: "100 000,00",
      notes: "Client public prioritaire",
    })

    expect(customer).toEqual({
      name: "Conservation des forêts de Blida",
      segment: "administration",
      phone: "+213 (0) 25 20 00 00",
      address: "Rue des Martyrs, Blida",
      wilaya: "Blida",
      taxIds: "NIF 000160012345678",
      creditLimit: 10_000_000n,
      notes: "Client public prioritaire",
    })
  })

  test("unknown segment refused", () => {
    expect(() =>
      normalizeCustomer({
        name: "Client Test",
        segment: "vip",
      }),
    ).toThrowError(ValidationError)

    try {
      normalizeCustomer({
        name: "Client Test",
        segment: "vip",
      })
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError)
      expect((err as ValidationError).fieldErrors.segment).toBe(
        "errors.field.choice",
      )
    }
  })

  test("negative credit limit refused", () => {
    expect(() =>
      normalizeCustomer({
        name: "Client Test",
        segment: "individual",
        creditLimit: -500n,
      }),
    ).toThrowError(ValidationError)

    try {
      normalizeCustomer({
        name: "Client Test",
        segment: "individual",
        creditLimit: "-100,00",
      })
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError)
      expect((err as ValidationError).fieldErrors.creditLimit).toBe(
        "errors.field.range",
      )
    }
  })

  test("credit limit warning", () => {
    const resultExceeded = creditLimitCheck(0n, 18_000_000n, 10_000_000n)
    expect(resultExceeded).toEqual({
      exceeded: true,
      projected: 18_000_000n,
    })

    const resultNoLimit = creditLimitCheck(0n, 18_000_000n, null)
    expect(resultNoLimit).toEqual({
      exceeded: false,
      projected: 18_000_000n,
    })

    const resultWithinLimit = creditLimitCheck(2_000_000n, 3_000_000n, 10_000_000n)
    expect(resultWithinLimit).toEqual({
      exceeded: false,
      projected: 5_000_000n,
    })
  })

  test("balance subtracts payments and credits", () => {
    const balance = customerBalance({
      invoiced: 11_362_500n,
      netPaid: 6_000_000n,
      credits: 450_000n,
    })
    expect(balance).toBe(4_912_500n)
  })
})
