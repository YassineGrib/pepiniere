import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest"
import { eq, desc } from "drizzle-orm"

import { DEFAULT_ROLES, ValidationError } from "@workspace/domain"

import { createTestDb } from "../client.ts"
import {
  auditLogs,
  expenses,
  overheadAllocationLines,
  overheadMonths,
  sachetTypes,
  stockLocations,
  tenants,
  treeSpecies,
} from "../schema.ts"
import { updatePolicy } from "../settings/policies.ts"
import { PermissionDeniedError, type TenantContext } from "../tenant.ts"
import { createExpense, reverseExpense } from "./expenses.ts"
import {
  allocateOverhead,
  getOverheadMonth,
  previewOverheadAllocation,
  reopenOverheadMonth,
} from "./overhead.ts"
import {
  CostsMonthAllocatedError,
  CostsMonthNotAllocatedError,
  CostsNoActiveBatchesError,
  CostsNothingToAllocateError,
  CostsOverheadDisabledError,
} from "./shared.ts"
import { seedSownBatch, seedStandardNovemberExpenses } from "./test-fixtures.ts"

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

  // Common species, sachet type and location for tenant A
  await testDb.asAdmin(async (admin) => {
    await admin.insert(treeSpecies).values({
      tenantId: A.tenantId,
      nameAr: "صنوبر حلبي",
      nameFr: "Pin d'Alep",
      category: "conifer",
    })

    await admin.insert(sachetTypes).values({
      tenantId: A.tenantId,
      code: "STD-20",
      name: "Standard 20cm",
    })

    await admin.insert(stockLocations).values({
      tenantId: A.tenantId,
      name: "Planche A",
      type: "production",
    })
  })
})

afterEach(async () => {
  await testDb.close()
})


// The worked example lives in November 2026: freeze the clock after it (Date only).
beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date("2026-12-15T10:00:00Z"))
})
afterAll(() => {
  vi.useRealTimers()
})

describe("overhead repository", () => {
  test("per sachet allocation of November", async () => {
    // Seed Batches A, B, C for November
    // C: NUR-2026-00011 2 000 sown 2026-09-01, closed 2026-11-10 12:00 Algeria
    await seedSownBatch(testDb, A, {
      number: "NUR-2026-00011",
      sachets: 2000,
      sowDate: "2026-09-01",
      status: "closed",
      closedAt: new Date("2026-11-10T12:00:00+01:00"),
    })

    // A: NUR-2026-00012 6 000 sown 2026-10-06, growing
    await seedSownBatch(testDb, A, {
      number: "NUR-2026-00012",
      sachets: 6000,
      sowDate: "2026-10-06",
      status: "growing",
    })

    // B: NUR-2026-00013 4 000 sown 2026-11-16, growing
    await seedSownBatch(testDb, A, {
      number: "NUR-2026-00013",
      sachets: 4000,
      sowDate: "2026-11-16",
      status: "growing",
    })

    await seedStandardNovemberExpenses(testDb, A)

    const allocated = await allocateOverhead(testDb.db, A, { month: "2026-11" })
    expect(allocated.month).toBe("2026-11")
    expect(allocated.status).toBe("allocated")
    expect(allocated.method).toBe("per_sachet")
    expect(allocated.pool).toBe(1_210_000n)
    expect(allocated.allocatedAt).toBeInstanceOf(Date)

    expect(allocated.lines).toHaveLength(3)

    // Ordered by number: NUR-2026-00011 (C), NUR-2026-00012 (A), NUR-2026-00013 (B)
    const [lineC, lineA, lineB] = allocated.lines
    if (!lineC || !lineA || !lineB) throw new Error("expected 3 lines")

    expect(lineC.batchNumber).toBe("NUR-2026-00011")
    expect(lineC.weight).toBe(2_000n)
    expect(lineC.amount).toBe(201_667n)
    expect(lineC.speciesName).toBe("Pin d'Alep")
    expect(lineC.speciesNameFr).toBe("Pin d'Alep")
    expect(lineC.speciesNameAr).toBe("صنوبر حلبي")

    expect(lineA.batchNumber).toBe("NUR-2026-00012")
    expect(lineA.weight).toBe(6_000n)
    expect(lineA.amount).toBe(605_000n)

    expect(lineB.batchNumber).toBe("NUR-2026-00013")
    expect(lineB.weight).toBe(4_000n)
    expect(lineB.amount).toBe(403_333n)

    expect(lineC.amount + lineA.amount + lineB.amount).toBe(1_210_000n)

    // Verify lines were persisted in overhead_allocation_lines
    const storedLines = await testDb.asAdmin((admin) =>
      admin.select().from(overheadAllocationLines)
    )
    expect(storedLines).toHaveLength(3)
  })

  test("per batch days allocation of November", async () => {
    await seedSownBatch(testDb, A, {
      number: "NUR-2026-00011",
      sachets: 2000,
      sowDate: "2026-09-01",
      status: "closed",
      closedAt: new Date("2026-11-10T12:00:00+01:00"),
    })
    await seedSownBatch(testDb, A, {
      number: "NUR-2026-00012",
      sachets: 6000,
      sowDate: "2026-10-06",
      status: "growing",
    })
    await seedSownBatch(testDb, A, {
      number: "NUR-2026-00013",
      sachets: 4000,
      sowDate: "2026-11-16",
      status: "growing",
    })

    await seedStandardNovemberExpenses(testDb, A)

    // Set policy to per_batch_days
    await updatePolicy(testDb.db, A, "costing.overhead_allocation", "per_batch_days")

    const allocated = await allocateOverhead(testDb.db, A, { month: "2026-11" })
    expect(allocated.method).toBe("per_batch_days")
    expect(allocated.pool).toBe(1_210_000n)

    const [lineC, lineA, lineB] = allocated.lines
    if (!lineC || !lineA || !lineB) throw new Error("expected 3 lines")

    // Weights: A: 6000 * 30 = 180 000, B: 4000 * 15 = 60 000, C: 2000 * 10 = 20 000
    expect(lineA.batchNumber).toBe("NUR-2026-00012")
    expect(lineA.weight).toBe(180_000n)
    expect(lineA.amount).toBe(837_692n)

    expect(lineB.batchNumber).toBe("NUR-2026-00013")
    expect(lineB.weight).toBe(60_000n)
    expect(lineB.amount).toBe(279_231n)

    expect(lineC.batchNumber).toBe("NUR-2026-00011")
    expect(lineC.weight).toBe(20_000n)
    expect(lineC.amount).toBe(93_077n)

    expect(lineA.amount + lineB.amount + lineC.amount).toBe(1_210_000n)
  })

  test("preview writes nothing", async () => {
    await seedSownBatch(testDb, A, {
      number: "NUR-2026-00012",
      sachets: 6000,
      sowDate: "2026-10-06",
    })
    await seedStandardNovemberExpenses(testDb, A)

    const preview = await previewOverheadAllocation(testDb.db, A, "2026-11")
    expect(preview).toHaveLength(1)
    expect(preview[0]?.amount).toBe(1_210_000n)

    const monthView = await getOverheadMonth(testDb.db, A, "2026-11")
    expect(monthView.status).toBe("open")
    expect(monthView.lines).toEqual([])

    const linesInDb = await testDb.asAdmin((admin) =>
      admin.select().from(overheadAllocationLines)
    )
    expect(linesInDb).toEqual([])
  })

  test("allocated month is frozen", async () => {
    await seedSownBatch(testDb, A, {
      number: "NUR-2026-00012",
      sachets: 6000,
      sowDate: "2026-10-06",
    })
    await seedStandardNovemberExpenses(testDb, A)

    await allocateOverhead(testDb.db, A, { month: "2026-11" })

    // createExpense refused on allocated month
    await expect(
      createExpense(testDb.db, A, {
        month: "2026-11",
        category: "other",
        amount: 10_000n,
        label: "Dépense tardive",
      })
    ).rejects.toThrow(CostsMonthAllocatedError)

    // reverseExpense refused on allocated month
    const [anyExpense] = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(expenses)
        .where(eq(expenses.month, "2026-11"))
        .limit(1)
    )
    if (!anyExpense) throw new Error("expected expense")

    await expect(
      reverseExpense(testDb.db, A, {
        expenseId: anyExpense.id,
        reason: "annulation tardive",
      })
    ).rejects.toThrow(CostsMonthAllocatedError)

    // allocate again refused on allocated month
    await expect(
      allocateOverhead(testDb.db, A, { month: "2026-11" })
    ).rejects.toThrow(CostsMonthAllocatedError)
  })

  test("reopen unlocks and reallocation recomputes", async () => {
    await seedSownBatch(testDb, A, {
      number: "NUR-2026-00011",
      sachets: 2000,
      sowDate: "2026-09-01",
      status: "closed",
      closedAt: new Date("2026-11-10T12:00:00+01:00"),
    })
    await seedSownBatch(testDb, A, {
      number: "NUR-2026-00012",
      sachets: 6000,
      sowDate: "2026-10-06",
      status: "growing",
    })
    await seedSownBatch(testDb, A, {
      number: "NUR-2026-00013",
      sachets: 4000,
      sowDate: "2026-11-16",
      status: "growing",
    })
    await seedStandardNovemberExpenses(testDb, A)

    await allocateOverhead(testDb.db, A, { month: "2026-11" })

    // Reopen with reason
    const reopened = await reopenOverheadMonth(testDb.db, A, {
      month: "2026-11",
      reason: "facture oubliée",
    })
    expect(reopened.status).toBe("open")
    expect(reopened.lines).toEqual([])
    expect(reopened.reopenReason).toBe("facture oubliée")

    // Audit row overhead.reopen holds the lines and pool before
    const audits = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.action, "overhead.reopen"))
        .orderBy(desc(auditLogs.createdAt))
    )
    expect(audits).toHaveLength(1)
    const reopenAudit = audits[0]
    expect(reopenAudit).toBeDefined()
    const beforeData = reopenAudit?.before as { pool?: string; lines?: unknown[] }
    expect(beforeData.pool).toBe("1210000")
    expect(beforeData.lines).toHaveLength(3)

    // Add other 1 200,00 -> 120 000n
    await createExpense(testDb.db, A, {
      month: "2026-11",
      category: "other",
      amount: "1 200,00",
      label: "Frais bancaires oubliés",
    })

    // Re-allocate
    const reallocated = await allocateOverhead(testDb.db, A, { month: "2026-11" })
    expect(reallocated.pool).toBe(1_330_000n)

    const [lineC, lineA, lineB] = reallocated.lines
    if (!lineC || !lineA || !lineB) throw new Error("expected 3 lines")

    expect(lineA.batchNumber).toBe("NUR-2026-00012")
    expect(lineA.amount).toBe(665_000n)

    expect(lineB.batchNumber).toBe("NUR-2026-00013")
    expect(lineB.amount).toBe(443_333n)

    expect(lineC.batchNumber).toBe("NUR-2026-00011")
    expect(lineC.amount).toBe(221_667n)

    expect(lineA.amount + lineB.amount + lineC.amount).toBe(1_330_000n)
  })

  test("reopen needs a reason", async () => {
    await seedSownBatch(testDb, A, {
      number: "NUR-2026-00012",
      sachets: 6000,
      sowDate: "2026-10-06",
    })
    await seedStandardNovemberExpenses(testDb, A)
    await allocateOverhead(testDb.db, A, { month: "2026-11" })

    await expect(
      reopenOverheadMonth(testDb.db, A, { month: "2026-11", reason: "" })
    ).rejects.toThrow(ValidationError)

    await expect(
      reopenOverheadMonth(testDb.db, A, { month: "2026-11", reason: "x".repeat(201) })
    ).rejects.toThrow(ValidationError)
  })

  test("reopen of an open month refused", async () => {
    await expect(
      reopenOverheadMonth(testDb.db, A, { month: "2026-11", reason: "pas encore réparti" })
    ).rejects.toThrow(CostsMonthNotAllocatedError)
  })

  test("overhead disabled by policy", async () => {
    await seedSownBatch(testDb, A, {
      number: "NUR-2026-00012",
      sachets: 6000,
      sowDate: "2026-10-06",
    })
    await seedStandardNovemberExpenses(testDb, A)

    await updatePolicy(testDb.db, A, "costing.overhead_allocation", "none")

    await expect(
      allocateOverhead(testDb.db, A, { month: "2026-11" })
    ).rejects.toThrow(CostsOverheadDisabledError)

    await expect(
      previewOverheadAllocation(testDb.db, A, "2026-11")
    ).rejects.toThrow(CostsOverheadDisabledError)
  })

  test("nothing to allocate", async () => {
    await seedSownBatch(testDb, A, {
      number: "NUR-2026-00012",
      sachets: 6000,
      sowDate: "2026-10-06",
    })

    // No expenses recorded for 2026-08
    await expect(
      allocateOverhead(testDb.db, A, { month: "2026-08" })
    ).rejects.toThrow(CostsNothingToAllocateError)
  })

  test("no active batch", async () => {
    // Only a batch closed before November started (e.g. 2026-10-31)
    await seedSownBatch(testDb, A, {
      number: "NUR-2026-00009",
      sachets: 1000,
      sowDate: "2026-08-01",
      status: "closed",
      closedAt: new Date("2026-10-31T18:00:00+01:00"),
    })

    await seedStandardNovemberExpenses(testDb, A)

    await expect(
      allocateOverhead(testDb.db, A, { month: "2026-11" })
    ).rejects.toThrow(CostsNoActiveBatchesError)
  })

  test("cancelled and planned batches are left out", async () => {
    // Active batch
    const active = await seedSownBatch(testDb, A, {
      number: "NUR-2026-00012",
      sachets: 6000,
      sowDate: "2026-10-06",
      status: "growing",
    })

    // Cancelled batch with initial sowing
    await seedSownBatch(testDb, A, {
      number: "NUR-2026-00010",
      sachets: 2000,
      sowDate: "2026-10-01",
      status: "cancelled",
    })

    // Planned batch with initial sowing
    await seedSownBatch(testDb, A, {
      number: "NUR-2026-00014",
      sachets: 3000,
      sowDate: "2026-10-01",
      status: "planned",
    })

    await seedStandardNovemberExpenses(testDb, A)

    const allocated = await allocateOverhead(testDb.db, A, { month: "2026-11" })
    expect(allocated.lines).toHaveLength(1)
    expect(allocated.lines[0]?.batchId).toBe(active.id)
    expect(allocated.lines[0]?.amount).toBe(1_210_000n)
  })

  test("accountant allocates, stock manager cannot", async () => {
    await seedSownBatch(testDb, A, {
      number: "NUR-2026-00012",
      sachets: 6000,
      sowDate: "2026-10-06",
    })
    await seedStandardNovemberExpenses(testDb, A)

    // stock_manager cannot allocate
    let stockError: unknown
    try {
      await allocateOverhead(testDb.db, stockManager, { month: "2026-11" })
    } catch (err) {
      stockError = err
    }
    expect(stockError).toBeInstanceOf(PermissionDeniedError)
    expect((stockError as PermissionDeniedError).permission).toBe("pricing.manage")

    // accountant can allocate
    const allocated = await allocateOverhead(testDb.db, accountant, {
      month: "2026-11",
    })
    expect(allocated.status).toBe("allocated")
  })

  test("production manager cannot read overhead", async () => {
    await expect(getOverheadMonth(testDb.db, prodManager, "2026-11")).rejects.toBeInstanceOf(PermissionDeniedError)
  })

  test("overhead months are kept per tenant", async () => {
    await createExpense(testDb.db, A, { month: "2026-11", category: "water", amount: 120_000n, label: "Eau" })
    const bMonth = await getOverheadMonth(testDb.db, B, "2026-11")
    expect(bMonth.pool).toBe(0n)
    const rows = await testDb.asAdmin((admin) =>
      admin.select({ tenantId: overheadMonths.tenantId }).from(overheadMonths).where(eq(overheadMonths.month, "2026-11"))
    )
    expect(rows.every((r) => r.tenantId === A.tenantId)).toBe(true)
  })
})
