import { afterEach, beforeEach, describe, expect, test } from "vitest"
import { eq } from "drizzle-orm"

import { DEFAULT_ROLES } from "@workspace/domain"

import { createTestDb } from "../client.ts"
import {
  careRecordBatches,
  careRecords,
  expenses,
  overheadAllocationLines,
  overheadMonths,
  productionBatches,
  sachetTypes,
  tenants,
  treeSpecies,
} from "../schema.ts"
import { runAsTenant, type TenantContext } from "../tenant.ts"

let testDb: Awaited<ReturnType<typeof createTestDb>>
let A: TenantContext
let B: TenantContext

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

  A = { tenantId: tenantA, userId: "owner-a", permissions: DEFAULT_ROLES.owner }
  B = { tenantId: tenantB, userId: "owner-b", permissions: DEFAULT_ROLES.owner }
})

afterEach(async () => {
  await testDb.close()
})

function errorMessage(err: unknown): string {
  const e = err as (Error & { cause?: Error }) | null | undefined
  return String(e?.cause?.message ?? e?.message ?? "")
}

async function seedPrerequisites(tenantId: string) {
  return testDb.asAdmin(async (admin) => {
    const [species] = await admin
      .insert(treeSpecies)
      .values({
        tenantId,
        nameAr: `صنوبر-${crypto.randomUUID()}`,
        nameFr: `Pin-${crypto.randomUUID()}`,
        category: "conifer",
      })
      .returning()
    if (!species) throw new Error("failed to seed species")

    const [sachet] = await admin
      .insert(sachetTypes)
      .values({
        tenantId,
        code: `ST-${crypto.randomUUID().slice(0, 8)}`,
        name: "Standard",
      })
      .returning()
    if (!sachet) throw new Error("failed to seed sachet type")

    const [batch] = await admin
      .insert(productionBatches)
      .values({
        tenantId,
        number: `B-${crypto.randomUUID().slice(0, 8)}`,
        speciesId: species.id,
        sachetTypeId: sachet.id,
        plannedSachets: 1000,
        status: "growing",
      })
      .returning()
    if (!batch) throw new Error("failed to seed batch")

    return { species, sachet, batch }
  })
}

describe("costing schema, constraints, and RLS", () => {
  test("expenses are isolated per tenant", async () => {
    const [expA] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .insert(expenses)
        .values({
          tenantId: A.tenantId,
          month: "2026-11",
          category: "fuel",
          amount: 60000n,
          label: "Carburant tracteur",
          source: "manual",
        })
        .returning()
    )
    if (!expA) throw new Error("failed to insert expense A")

    const bExpenses = await runAsTenant(testDb.db, B, null, (tx) =>
      tx.select().from(expenses)
    )
    expect(bExpenses).toEqual([])

    const aExpenses = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(expenses)
    )
    expect(aExpenses).toHaveLength(1)
    const firstA = aExpenses[0]
    if (!firstA) throw new Error("expected expense for tenant A")
    expect(firstA.id).toBe(expA.id)
  })

  test("expenses cannot be updated or deleted", async () => {
    const [expA] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .insert(expenses)
        .values({
          tenantId: A.tenantId,
          month: "2026-11",
          category: "water",
          amount: 120000n,
          label: "Facture eau",
        })
        .returning()
    )
    if (!expA) throw new Error("failed to insert expense")

    // UPDATE on expenses is forbidden for app_user
    let updateError: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx
          .update(expenses)
          .set({ amount: 999999n })
          .where(eq(expenses.id, expA.id))
      )
    } catch (err) {
      updateError = err
    }
    expect(updateError).not.toBeNull()
    expect(errorMessage(updateError)).toMatch(/permission denied|append-only/i)

    // DELETE on expenses is forbidden for app_user
    let deleteError: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx.delete(expenses).where(eq(expenses.id, expA.id))
      )
    } catch (err) {
      deleteError = err
    }
    expect(deleteError).not.toBeNull()
    expect(errorMessage(deleteError)).toMatch(/permission denied|append-only/i)

    // Admin UPDATE blocked by trigger
    let adminUpdateError: unknown = null
    try {
      await testDb.asAdmin((admin) =>
        admin
          .update(expenses)
          .set({ amount: 999999n })
          .where(eq(expenses.id, expA.id))
      )
    } catch (err) {
      adminUpdateError = err
    }
    expect(adminUpdateError).not.toBeNull()
    expect(errorMessage(adminUpdateError)).toMatch(/expenses is append-only/i)

    // Admin DELETE blocked by trigger
    let adminDeleteError: unknown = null
    try {
      await testDb.asAdmin((admin) =>
        admin
          .delete(expenses)
          .where(eq(expenses.id, expA.id))
      )
    } catch (err) {
      adminDeleteError = err
    }
    expect(adminDeleteError).not.toBeNull()
    expect(errorMessage(adminDeleteError)).toMatch(/expenses is append-only/i)
  })

  test("expense amount must be positive", async () => {
    let zeroError: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx.insert(expenses).values({
          tenantId: A.tenantId,
          month: "2026-11",
          category: "fuel",
          amount: 0n,
          label: "Carburant",
        })
      )
    } catch (err) {
      zeroError = err
    }
    expect(zeroError).not.toBeNull()
    expect(errorMessage(zeroError)).toMatch(/expenses_amount_check|check constraint/i)

    let negativeError: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx.insert(expenses).values({
          tenantId: A.tenantId,
          month: "2026-11",
          category: "fuel",
          amount: -5000n,
          label: "Carburant négatif",
        })
      )
    } catch (err) {
      negativeError = err
    }
    expect(negativeError).not.toBeNull()
    expect(errorMessage(negativeError)).toMatch(/expenses_amount_check|check constraint/i)
  })

  test("one overhead month per tenant and month", async () => {
    await runAsTenant(testDb.db, A, null, (tx) =>
      tx.insert(overheadMonths).values({
        tenantId: A.tenantId,
        month: "2026-11",
        status: "open",
      })
    )

    let duplicateError: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx.insert(overheadMonths).values({
          tenantId: A.tenantId,
          month: "2026-11",
          status: "open",
        })
      )
    } catch (err) {
      duplicateError = err
    }
    expect(duplicateError).not.toBeNull()
    expect(errorMessage(duplicateError)).toMatch(/overhead_months_key|unique|duplicate/i)

    // Tenant B succeeds for the same month (tenant isolation)
    const [monthB] = await runAsTenant(testDb.db, B, null, (tx) =>
      tx
        .insert(overheadMonths)
        .values({
          tenantId: B.tenantId,
          month: "2026-11",
          status: "open",
        })
        .returning()
    )
    if (!monthB) throw new Error("failed to insert month for tenant B")
    expect(monthB.month).toBe("2026-11")
  })

  test("allocated month needs method and pool", async () => {
    // status = allocated but method is null
    let errorNoMethod: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx.insert(overheadMonths).values({
          tenantId: A.tenantId,
          month: "2026-11",
          status: "allocated",
          pool: 1210000n,
        })
      )
    } catch (err) {
      errorNoMethod = err
    }
    expect(errorNoMethod).not.toBeNull()
    expect(errorMessage(errorNoMethod)).toMatch(/overhead_months_allocated_fields|check constraint/i)

    // status = allocated but pool is null
    let errorNoPool: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx.insert(overheadMonths).values({
          tenantId: A.tenantId,
          month: "2026-11",
          status: "allocated",
          method: "per_sachet",
        })
      )
    } catch (err) {
      errorNoPool = err
    }
    expect(errorNoPool).not.toBeNull()
    expect(errorMessage(errorNoPool)).toMatch(/overhead_months_allocated_fields|check constraint/i)

    // status = allocated with both method and pool succeeds
    const [allocated] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .insert(overheadMonths)
        .values({
          tenantId: A.tenantId,
          month: "2026-11",
          status: "allocated",
          method: "per_sachet",
          pool: 1210000n,
        })
        .returning()
    )
    if (!allocated) throw new Error("failed to insert allocated month")
    expect(allocated.status).toBe("allocated")
    expect(allocated.method).toBe("per_sachet")
    expect(allocated.pool).toBe(1210000n)
  })

  test("allocation line share is bounded", async () => {
    const { batch } = await seedPrerequisites(A.tenantId)
    const [month] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .insert(overheadMonths)
        .values({
          tenantId: A.tenantId,
          month: "2026-11",
          status: "open",
        })
        .returning()
    )
    if (!month) throw new Error("failed to insert month")

    // share_micro > 1_000_000 refused (1 000 001)
    let errorOver: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx.insert(overheadAllocationLines).values({
          tenantId: A.tenantId,
          monthId: month.id,
          batchId: batch.id,
          weight: 6000n,
          shareMicro: 1000001n,
          amount: 605000n,
        })
      )
    } catch (err) {
      errorOver = err
    }
    expect(errorOver).not.toBeNull()
    expect(errorMessage(errorOver)).toMatch(/overhead_allocation_lines_share_check|check constraint/i)

    // share_micro < 0 refused (-1)
    let errorUnder: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx.insert(overheadAllocationLines).values({
          tenantId: A.tenantId,
          monthId: month.id,
          batchId: batch.id,
          weight: 6000n,
          shareMicro: -1n,
          amount: 605000n,
        })
      )
    } catch (err) {
      errorUnder = err
    }
    expect(errorUnder).not.toBeNull()
    expect(errorMessage(errorUnder)).toMatch(/overhead_allocation_lines_share_check|check constraint/i)

    // valid share 1_000_000n succeeds
    const [valid] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .insert(overheadAllocationLines)
        .values({
          tenantId: A.tenantId,
          monthId: month.id,
          batchId: batch.id,
          weight: 6000n,
          shareMicro: 1000000n,
          amount: 605000n,
        })
        .returning()
    )
    if (!valid) throw new Error("failed to insert allocation line")
    expect(valid.shareMicro).toBe(1000000n)
  })

  test("care record batch share is bounded", async () => {
    const { batch } = await seedPrerequisites(A.tenantId)
    const [care] = await testDb.asAdmin((admin) =>
      admin
        .insert(careRecords)
        .values({
          tenantId: A.tenantId,
          recordDate: "2026-10-20",
          type: "irrigation",
          status: "posted",
        })
        .returning()
    )
    if (!care) throw new Error("failed to insert care record")

    // share_micro -1 refused
    let errorShareUnder: unknown = null
    try {
      await testDb.asAdmin((admin) =>
        admin.insert(careRecordBatches).values({
          tenantId: A.tenantId,
          careRecordId: care.id,
          batchId: batch.id,
          sachets: 500,
          shareMicro: -1n,
        })
      )
    } catch (err) {
      errorShareUnder = err
    }
    expect(errorShareUnder).not.toBeNull()
    expect(errorMessage(errorShareUnder)).toMatch(/care_record_batches_share_check|check constraint/i)

    // share_micro 1_000_001 refused
    let errorShareOver: unknown = null
    try {
      await testDb.asAdmin((admin) =>
        admin.insert(careRecordBatches).values({
          tenantId: A.tenantId,
          careRecordId: care.id,
          batchId: batch.id,
          sachets: 500,
          shareMicro: 1000001n,
        })
      )
    } catch (err) {
      errorShareOver = err
    }
    expect(errorShareOver).not.toBeNull()
    expect(errorMessage(errorShareOver)).toMatch(/care_record_batches_share_check|check constraint/i)

    // sachets -1 refused
    let errorSachets: unknown = null
    try {
      await testDb.asAdmin((admin) =>
        admin.insert(careRecordBatches).values({
          tenantId: A.tenantId,
          careRecordId: care.id,
          batchId: batch.id,
          sachets: -1,
          shareMicro: 500000n,
        })
      )
    } catch (err) {
      errorSachets = err
    }
    expect(errorSachets).not.toBeNull()
    expect(errorMessage(errorSachets)).toMatch(/care_record_batches_sachets_check|check constraint/i)

    // valid care_record_batch succeeds
    const [valid] = await testDb.asAdmin((admin) =>
      admin
        .insert(careRecordBatches)
        .values({
          tenantId: A.tenantId,
          careRecordId: care.id,
          batchId: batch.id,
          sachets: 500,
          shareMicro: 1000000n,
        })
        .returning()
    )
    if (!valid) throw new Error("failed to insert valid care record batch")
    expect(valid.shareMicro).toBe(1000000n)
    expect(valid.sachets).toBe(500)
  })
})
