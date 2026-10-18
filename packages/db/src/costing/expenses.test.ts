import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest"
import { eq, desc } from "drizzle-orm"

import {
  currentMonthInAlgeria,
  DEFAULT_ROLES,
  ValidationError,
} from "@workspace/domain"

import { createTestDb } from "../client.ts"
import {
  auditLogs,
  employees,
  expenses,
  payrollMonths,
  tenants,
} from "../schema.ts"
import { PermissionDeniedError, type TenantContext } from "../tenant.ts"
import {
  createExpense,
  importPayrollExpense,
  listExpenses,
  reverseExpense,
} from "./expenses.ts"
import { getOverheadMonth } from "./overhead.ts"
import {
  CostsAlreadyReversedError,
  CostsCannotReverseReversalError,
  CostsDuplicateRequestError,
  CostsNoPayrollError,
  CostsNotFoundError,
  CostsPayrollAlreadyImportedError,
} from "./shared.ts"

let testDb: Awaited<ReturnType<typeof createTestDb>>
let A: TenantContext
let B: TenantContext
let accountant: TenantContext
let stockManager: TenantContext
let prodManager: TenantContext

beforeEach(async () => {
  testDb = await createTestDb()
  const rows = await testDb.asAdmin((admin) =>
    admin
      .insert(tenants)
      .values([
        { name: "Pépinière A", slug: `pepiniere-a-${crypto.randomUUID()}` },
        { name: "Pépinière B", slug: `pepiniere-b-${crypto.randomUUID()}` },
      ])
      .returning({ id: tenants.id })
  )
  const tenantA = rows[0]?.id
  const tenantB = rows[1]?.id
  if (!tenantA || !tenantB) throw new Error("failed to seed tenants")

  A = {
    tenantId: tenantA,
    userId: "owner-a",
    permissions: DEFAULT_ROLES.owner,
  }
  B = {
    tenantId: tenantB,
    userId: "owner-b",
    permissions: DEFAULT_ROLES.owner,
  }
  accountant = {
    tenantId: tenantA,
    userId: "accountant-a",
    permissions: DEFAULT_ROLES.accountant,
  }
  stockManager = {
    tenantId: tenantA,
    userId: "stock-mgr-a",
    permissions: DEFAULT_ROLES.stock_manager,
  }
  prodManager = {
    tenantId: tenantA,
    userId: "prod-mgr-a",
    permissions: DEFAULT_ROLES.production_manager,
  }
})

afterEach(async () => {
  await testDb.close()
})

function errorMessage(err: unknown): string {
  const e = err as (Error & { cause?: Error; fieldErrors?: Record<string, string>; key?: string }) | null | undefined
  return String(e?.fieldErrors?.month ?? e?.key ?? e?.cause?.message ?? e?.message ?? "")
}


// The worked example lives in November 2026: freeze the clock after it (Date only).
beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date("2026-12-15T10:00:00Z"))
})
afterAll(() => {
  vi.useRealTimers()
})

describe("expenses repository", () => {
  test("records November expenses and nets the reversed fuel", async () => {
    // water 1 200,00 -> 120 000 centimes
    await createExpense(testDb.db, A, {
      month: "2026-11",
      category: "water",
      amount: "1 200,00",
      label: "Facture ADE eau",
    })

    // energy 1 800,00 -> 180 000 centimes
    await createExpense(testDb.db, A, {
      month: "2026-11",
      category: "energy",
      amount: "1 800,00",
      label: "Facture Sonelgaz",
    })

    // fuel 500,00 -> 50 000 centimes
    const fuelWrong = await createExpense(testDb.db, A, {
      month: "2026-11",
      category: "fuel",
      amount: "500,00",
      label: "Carburant Naftal",
    })

    // reverse fuel ("montant erroné")
    const reversal = await reverseExpense(testDb.db, A, {
      expenseId: fuelWrong.id,
      reason: "montant erroné",
    })
    expect(reversal.reversesId).toBe(fuelWrong.id)
    expect(reversal.reason).toBe("montant erroné")

    // fuel 600,00 -> 60 000 centimes
    await createExpense(testDb.db, A, {
      month: "2026-11",
      category: "fuel",
      amount: "600,00",
      label: "Carburant Naftal rectifié",
    })

    // staff 8 500,00 -> 850 000 centimes
    await createExpense(testDb.db, A, {
      month: "2026-11",
      category: "permanent_staff",
      amount: "8 500,00",
      label: "Salaires permanents",
    })

    const monthView = await getOverheadMonth(testDb.db, A, "2026-11")
    expect(monthView.pool).toBe(1_210_000n)
    expect(monthView.byCategory.fuel).toBe(60_000n)
    expect(monthView.byCategory.water).toBe(120_000n)
    expect(monthView.byCategory.energy).toBe(180_000n)
    expect(monthView.byCategory.permanent_staff).toBe(850_000n)

    const list = await listExpenses(testDb.db, A, { month: "2026-11" })
    expect(list).toHaveLength(6)

    const listedFuelWrong = list.find((e) => e.id === fuelWrong.id)
    expect(listedFuelWrong?.reversedById).toBe(reversal.id)
    expect(listedFuelWrong?.createdByName).toBeNull()

    const listedReversal = list.find((e) => e.id === reversal.id)
    expect(listedReversal?.reversesId).toBe(fuelWrong.id)
    expect(listedReversal?.reversedById).toBeNull()

    // verify audit log
    const audits = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.tenantId, A.tenantId))
        .orderBy(desc(auditLogs.createdAt))
    )
    const reverseAudit = audits.find((a) => a.action === "expense.reverse")
    expect(reverseAudit).toBeDefined()
    expect(reverseAudit?.entityId).toBe(reversal.id)
  })

  test("a reversal cannot be reversed", async () => {
    const exp = await createExpense(testDb.db, A, {
      month: "2026-11",
      category: "fuel",
      amount: 50_000n,
      label: "Plein gasoil",
    })

    const reversal = await reverseExpense(testDb.db, A, {
      expenseId: exp.id,
      reason: "erreur de saisie",
    })

    await expect(
      reverseExpense(testDb.db, A, {
        expenseId: reversal.id,
        reason: "annulation de la contrepassation",
      })
    ).rejects.toThrow(CostsCannotReverseReversalError)
  })

  test("an expense is reversed only once", async () => {
    const exp = await createExpense(testDb.db, A, {
      month: "2026-11",
      category: "rent",
      amount: 100_000n,
      label: "Loyer hangar",
    })

    await reverseExpense(testDb.db, A, {
      expenseId: exp.id,
      reason: "doublon",
    })

    await expect(
      reverseExpense(testDb.db, A, {
        expenseId: exp.id,
        reason: "deuxième tentative",
      })
    ).rejects.toThrow(CostsAlreadyReversedError)
  })

  test("same request id returns the same expense", async () => {
    const reqId = crypto.randomUUID()

    const first = await createExpense(testDb.db, A, {
      month: "2026-11",
      category: "equipment",
      amount: 45_000n,
      label: "Filtres et pièces",
      requestId: reqId,
    })

    const second = await createExpense(testDb.db, A, {
      month: "2026-11",
      category: "equipment",
      amount: 45_000n,
      label: "Filtres et pièces",
      requestId: reqId,
    })

    expect(first.id).toBe(second.id)

    const rows = await testDb.asAdmin((admin) =>
      admin.select().from(expenses).where(eq(expenses.requestId, reqId))
    )
    expect(rows).toHaveLength(1)
  })

  test("a reused request id for another expense is refused", async () => {
    const reqId = crypto.randomUUID()

    await createExpense(testDb.db, A, {
      month: "2026-11",
      category: "equipment",
      amount: 45_000n,
      label: "Filtres et pièces",
      requestId: reqId,
    })

    await expect(
      createExpense(testDb.db, A, {
        month: "2026-11",
        category: "water",
        amount: 10_000n,
        label: "Facture eau",
        requestId: reqId,
      })
    ).rejects.toThrow(CostsDuplicateRequestError)

    const second = await createExpense(testDb.db, A, {
      month: "2026-11",
      category: "energy",
      amount: 15_000n,
      label: "Électricité",
    })

    await expect(
      reverseExpense(testDb.db, A, {
        expenseId: second.id,
        reason: "erreur de saisie",
        requestId: reqId,
      })
    ).rejects.toThrow(CostsDuplicateRequestError)
  })

  test("malformed expenseId in reverseExpense throws CostsNotFoundError", async () => {
    await expect(
      reverseExpense(testDb.db, A, {
        expenseId: "not-a-valid-uuid",
        reason: "erreur",
      })
    ).rejects.toThrow(CostsNotFoundError)
  })

  test("future month refused", async () => {
    const curMonth = currentMonthInAlgeria()
    const [yearStr, monthStr] = curMonth.split("-")
    const nextYear = Number(yearStr) + 1
    const futureMonth = `${nextYear}-${monthStr}`

    let caughtError: unknown
    try {
      await createExpense(testDb.db, A, {
        month: futureMonth,
        category: "water",
        amount: 10_000n,
        label: "Eau future",
      })
    } catch (err) {
      caughtError = err
    }

    expect(caughtError).toBeInstanceOf(ValidationError)
    expect(errorMessage(caughtError)).toContain("errors.costs.futureMonth")
  })

  test("payroll import takes the closed gross", async () => {
    // Seed one monthly employee
    const [emp] = await testDb.asAdmin((admin) =>
      admin
        .insert(employees)
        .values({
          tenantId: A.tenantId,
          name: "Ahmed Benali",
        })
        .returning()
    )
    if (!emp) throw new Error("failed to seed employee")

    // Seed closed payroll month: monthly salary 30 000,00 DA, 4 half-days absent -> gross 28 000,00 DA (2 800 000 centimes)
    await testDb.asAdmin((admin) =>
      admin.insert(payrollMonths).values({
        tenantId: A.tenantId,
        employeeId: emp.id,
        month: "2026-11",
        absentHalfDays: 4,
        monthlySalary: 3_000_000n,
        gross: 2_800_000n,
        advances: 0n,
        net: 2_800_000n,
        status: "closed",
        closedBy: A.userId,
      })
    )

    const imported = await importPayrollExpense(testDb.db, A, {
      month: "2026-11",
    })
    expect(imported.category).toBe("permanent_staff")
    expect(imported.amount).toBe(2_800_000n)
    expect(imported.source).toBe("payroll")
    expect(imported.label).toBe("Salaires mensuels 2026-11")

    // Second import is refused
    await expect(
      importPayrollExpense(testDb.db, A, { month: "2026-11" })
    ).rejects.toThrow(CostsPayrollAlreadyImportedError)

    // After reversing it, import works again
    await reverseExpense(testDb.db, A, {
      expenseId: imported.id,
      reason: "recalcul des pointages",
    })

    const secondImport = await importPayrollExpense(testDb.db, A, {
      month: "2026-11",
    })
    expect(secondImport.id).not.toBe(imported.id)
    expect(secondImport.amount).toBe(2_800_000n)
    expect(secondImport.source).toBe("payroll")
  })

  test("payroll import needs a closed month", async () => {
    await expect(
      importPayrollExpense(testDb.db, A, { month: "2026-10" })
    ).rejects.toThrow(CostsNoPayrollError)
  })

  test("stock manager can read but not record", async () => {
    await createExpense(testDb.db, A, {
      month: "2026-11",
      category: "fuel",
      amount: 15_000n,
      label: "Gasoil camion",
    })

    // stock_manager can list
    const list = await listExpenses(testDb.db, stockManager, { month: "2026-11" })
    expect(list).toHaveLength(1)

    // stock_manager cannot create
    let createError: unknown
    try {
      await createExpense(testDb.db, stockManager, {
        month: "2026-11",
        category: "fuel",
        amount: 10_000n,
        label: "Essence groupe",
      })
    } catch (err) {
      createError = err
    }
    expect(createError).toBeInstanceOf(PermissionDeniedError)
    expect((createError as PermissionDeniedError).permission).toBe("pricing.manage")
  })

  test("production manager cannot see expenses", async () => {
    let listError: unknown
    try {
      await listExpenses(testDb.db, prodManager, { month: "2026-11" })
    } catch (err) {
      listError = err
    }
    expect(listError).toBeInstanceOf(PermissionDeniedError)
    expect((listError as PermissionDeniedError).permission).toBe("reports.view.finance")
  })

  test("tenant B does not see tenant A expenses", async () => {
    await createExpense(testDb.db, A, {
      month: "2026-11",
      category: "water",
      amount: 25_000n,
      label: "Pompage A",
    })

    const bList = await listExpenses(testDb.db, B, { month: "2026-11" })
    expect(bList).toEqual([])

    const bMonth = await getOverheadMonth(testDb.db, B, "2026-11")
    expect(bMonth.pool).toBe(0n)
  })

  test("accountant reads expenses", async () => {
    await expect(listExpenses(testDb.db, accountant, { month: "2026-11" })).resolves.toEqual([])
  })
})
