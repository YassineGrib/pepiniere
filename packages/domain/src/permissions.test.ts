import { describe, expect, test } from "vitest"

import { DEFAULT_ROLES, PERMISSIONS, ROLE_KEYS, can } from "./permissions.ts"

describe("permissions", () => {
  test("there are 21 permission keys and 8 roles", () => {
    expect(PERMISSIONS).toHaveLength(21)
    expect(ROLE_KEYS).toEqual([
      "owner",
      "production_manager",
      "stock_manager",
      "labor_supervisor",
      "agronomist",
      "accountant",
      "sales",
      "viewer",
    ])
  })

  test("only owner has stock.negative by default", () => {
    for (const role of ROLE_KEYS) {
      if (role === "owner") {
        expect(DEFAULT_ROLES.owner).toContain("stock.negative")
      } else {
        expect(DEFAULT_ROLES[role]).not.toContain("stock.negative")
      }
    }
  })

  test("owner has every permission", () => {
    expect([...DEFAULT_ROLES.owner].sort()).toEqual([...PERMISSIONS].sort())
  })

  test("viewer can only view non-financial reports", () => {
    expect([...DEFAULT_ROLES.viewer].sort()).toEqual(
      PERMISSIONS.filter((p) => p.startsWith("reports.view.") && p !== "reports.view.finance").sort()
    )
  })

  test("stock manager handles stock but cannot approve batches", () => {
    expect(DEFAULT_ROLES.stock_manager).toEqual(
      expect.arrayContaining(["stock.issue", "stock.receive", "stock.adjust"])
    )
    expect(DEFAULT_ROLES.stock_manager).not.toContain("batch.approve")
  })

  test("accountant records wages and manages pricing", () => {
    expect(DEFAULT_ROLES.accountant).toEqual(
      expect.arrayContaining(["wages.record", "wages.view", "pricing.manage", "reports.view.finance"])
    )
  })

  test("sales creates orders and approves deliveries", () => {
    expect(DEFAULT_ROLES.sales).toEqual(expect.arrayContaining(["sales.create", "delivery.approve"]))
  })

  test("labor supervisor records wages and care", () => {
    expect(DEFAULT_ROLES.labor_supervisor).toEqual(
      expect.arrayContaining(["wages.record", "wages.view", "care.record"])
    )
    expect(DEFAULT_ROLES.labor_supervisor).not.toContain("care.schedule")
  })

  test("only the owner manages members and settings", () => {
    for (const role of ROLE_KEYS.filter((r) => r !== "owner")) {
      expect(DEFAULT_ROLES[role]).not.toContain("members.manage")
      expect(DEFAULT_ROLES[role]).not.toContain("settings.manage")
    }
  })

  test("every default role only uses known permissions", () => {
    for (const role of ROLE_KEYS) {
      for (const p of DEFAULT_ROLES[role]) expect(PERMISSIONS).toContain(p)
    }
  })

  test("can() is an exact match", () => {
    expect(can([], "batch.create")).toBe(false)
    expect(can(["batch.create"], "batch.create")).toBe(true)
    expect(can(["batch"], "batch.create")).toBe(false)
  })
})

describe("price and wage confidentiality (09-permissions security rule)", () => {
  test("only owner and accountant see financial reports by default", () => {
    const withFinance = ROLE_KEYS.filter((r) => DEFAULT_ROLES[r].includes("reports.view.finance"))
    expect(withFinance).toEqual(["owner", "accountant"])
  })

  test("production manager sees production reports only", () => {
    expect(DEFAULT_ROLES.production_manager.filter((p) => p.startsWith("reports.view."))).toEqual([
      "reports.view.production",
    ])
  })
})
