import { afterEach, beforeEach, describe, expect, test } from "vitest"

import { DEFAULT_ROLES } from "@workspace/domain"

import { createTestDb } from "../client.ts"
import {
  materials,
  stockLocations,
  tenants,
} from "../schema.ts"
import { PermissionDeniedError, type TenantContext } from "../tenant.ts"
import { postStock, reverseStock } from "./posting.ts"
import { listBalances, listLots, listLowStock, listMovements } from "./reads.ts"

let testDb: Awaited<ReturnType<typeof createTestDb>>
let A: TenantContext
let stockManagerA: TenantContext
let viewerA: TenantContext
let unauthorizedA: TenantContext

beforeEach(async () => {
  testDb = await createTestDb()
  const rows = await testDb.asAdmin((admin) =>
    admin
      .insert(tenants)
      .values([{ name: "Pépinière A", slug: "pepiniere-a" }])
      .returning({ id: tenants.id })
  )
  const tenantA = rows[0]?.id
  if (!tenantA) throw new Error("failed to seed tenant")

  A = { tenantId: tenantA, userId: "owner-a", permissions: DEFAULT_ROLES.owner }
  stockManagerA = {
    tenantId: tenantA,
    userId: "sm-a",
    permissions: DEFAULT_ROLES.stock_manager,
  }
  viewerA = {
    tenantId: tenantA,
    userId: "viewer-a",
    permissions: DEFAULT_ROLES.viewer,
  }
  unauthorizedA = {
    tenantId: tenantA,
    userId: "no-perms",
    permissions: [],
  }
})

afterEach(async () => {
  await testDb.close()
})

async function seedPrerequisites(tenantId: string, opts?: { minStock?: number; tracksLots?: boolean; tracksExpiry?: boolean }) {
  return testDb.asAdmin(async (admin) => {
    const [mat] = await admin
      .insert(materials)
      .values({
        tenantId,
        name: `Material-${crypto.randomUUID()}`,
        category: "soil",
        baseUnit: "g",
        minStock: opts?.minStock ?? null,
        tracksLots: opts?.tracksLots ?? false,
        tracksExpiry: opts?.tracksExpiry ?? false,
      })
      .returning({ id: materials.id })

    const [loc1] = await admin
      .insert(stockLocations)
      .values({
        tenantId,
        name: `Hangar-1-${crypto.randomUUID()}`,
        type: "warehouse",
      })
      .returning({ id: stockLocations.id })

    const [loc2] = await admin
      .insert(stockLocations)
      .values({
        tenantId,
        name: `Hangar-2-${crypto.randomUUID()}`,
        type: "warehouse",
      })
      .returning({ id: stockLocations.id })

    if (!mat || !loc1 || !loc2) throw new Error("Failed to seed prerequisites")
    return { materialId: mat.id, locationId1: loc1.id, locationId2: loc2.id }
  })
}

describe("stock reads service", () => {
  test("costs hidden without finance permission", async () => {
    const { materialId, locationId1 } = await seedPrerequisites(A.tenantId, { tracksLots: false })

    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "10000",
          unit: "g",
          costMicro: 5_000_000n,
        },
      ],
    })

    // Viewer has reports.view.stock, but neither stock.receive nor reports.view.finance
    const viewerBalances = await listBalances(testDb.db, viewerA, { materialId })
    expect(viewerBalances).toHaveLength(1)
    expect(viewerBalances[0]?.unitCost).toBeNull()
    expect(viewerBalances[0]?.value).toBeNull()

    const viewerLots = await listLots(testDb.db, viewerA, { materialId })
    expect(viewerLots).toHaveLength(1)
    expect(viewerLots[0]?.unitCost).toBeNull()

    const viewerMovements = await listMovements(testDb.db, viewerA, { materialId })
    expect(viewerMovements.rows).toHaveLength(1)
    expect(viewerMovements.rows[0]?.unitCost).toBeNull()
    expect(viewerMovements.rows[0]?.value).toBeNull()

    // Stock manager has stock.receive (though not reports.view.finance) -> costs and values ARE visible
    const smBalances = await listBalances(testDb.db, stockManagerA, { materialId })
    expect(smBalances[0]?.unitCost).toBe("5.000000")
    expect(smBalances[0]?.value).not.toBeNull()

    const smLots = await listLots(testDb.db, stockManagerA, { materialId })
    expect(smLots[0]?.unitCost).toBe("5.000000")

    const smMovements = await listMovements(testDb.db, stockManagerA, { materialId })
    expect(smMovements.rows[0]?.unitCost).toBe("5.000000")
    expect(smMovements.rows[0]?.value).not.toBeNull()

    // Owner has full permissions -> costs and values are visible
    const ownerBalances = await listBalances(testDb.db, A, { materialId })
    expect(ownerBalances[0]?.unitCost).toBe("5.000000")
    expect(ownerBalances[0]?.value).not.toBeNull()

    const ownerLots = await listLots(testDb.db, A, { materialId })
    expect(ownerLots[0]?.unitCost).toBe("5.000000")

    const ownerMovements = await listMovements(testDb.db, A, { materialId })
    expect(ownerMovements.rows[0]?.unitCost).toBe("5.000000")
    expect(ownerMovements.rows[0]?.value).not.toBeNull()
  })

  test("viewer without stock read permission is denied", async () => {
    let error: unknown = null
    try {
      await listBalances(testDb.db, unauthorizedA)
    } catch (err) {
      error = err
    }
    expect(error).toBeInstanceOf(PermissionDeniedError)
    expect((error as PermissionDeniedError).permission).toBe("reports.view.stock")
  })

  test("listBalances filters by lowOnly and flags expiry", async () => {
    // Material 1: minStock = 50 000 g, balance will be 20 000 g -> low = true
    const { materialId: mat1, locationId1: loc1 } = await seedPrerequisites(A.tenantId, {
      minStock: 50000,
      tracksLots: true,
      tracksExpiry: true,
    })

    // Material 2: minStock = 10 000 g, balance will be 40 000 g -> low = false
    const { materialId: mat2, locationId1: loc2 } = await seedPrerequisites(A.tenantId, {
      minStock: 10000,
      tracksLots: true,
      tracksExpiry: true,
    })

    // Post opening on mat1 with expired lot
    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-mat1-${crypto.randomUUID()}`,
      lines: [
        {
          materialId: mat1,
          locationId: loc1,
          lotCode: "LOT-EXP",
          expiryDate: "2020-01-01",
          qty: "20000",
          unit: "g",
          costMicro: 1_000_000n,
        },
      ],
    })

    // Post opening on mat2 with lot expiring soon (within 10 days)
    const futureDate = new Date()
    futureDate.setDate(futureDate.getDate() + 5)
    const futureDateStr = futureDate.toISOString().slice(0, 10)

    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-mat2-${crypto.randomUUID()}`,
      lines: [
        {
          materialId: mat2,
          locationId: loc2,
          lotCode: "LOT-SOON",
          expiryDate: futureDateStr,
          qty: "40000",
          unit: "g",
          costMicro: 2_000_000n,
        },
      ],
    })

    const allBalances = await listBalances(testDb.db, A)
    const row1 = allBalances.find((b) => b.materialId === mat1)
    const row2 = allBalances.find((b) => b.materialId === mat2)

    expect(row1?.low).toBe(true)
    expect(row1?.expired).toBe(true)
    expect(row1?.expiringSoon).toBe(false)

    expect(row2?.low).toBe(false)
    expect(row2?.expired).toBe(false)
    expect(row2?.expiringSoon).toBe(true)

    // lowOnly filter
    const lowOnlyBalances = await listBalances(testDb.db, A, { lowOnly: true })
    expect(lowOnlyBalances.some((b) => b.materialId === mat1)).toBe(true)
    expect(lowOnlyBalances.some((b) => b.materialId === mat2)).toBe(false)
  })

  test("listLots respects includeEmpty and aggregates onHand across locations", async () => {
    const { materialId, locationId1, locationId2 } = await seedPrerequisites(A.tenantId, {
      tracksLots: false,
    })

    // Open 10 000 g in loc1
    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-lots-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "10000",
          unit: "g",
          costMicro: 1_000_000n,
        },
      ],
    })

    // Transfer 4 000 g to loc2 -> total across loc1 and loc2 is still 10 000 g
    await postStock(testDb.db, A, {
      kind: "transfer",
      idempotencyKey: `transfer-lots-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          toLocationId: locationId2,
          qty: "4000",
          unit: "g",
        },
      ],
    })

    const lots = await listLots(testDb.db, A, { materialId })
    expect(lots).toHaveLength(1)
    expect(lots[0]?.onHand).toBe("10000.000")

    // Consume all 10 000 g (issue 6 000 from loc1, 4 000 from loc2)
    await postStock(testDb.db, A, {
      kind: "issue",
      idempotencyKey: `issue-lots-1-${crypto.randomUUID()}`,
      lines: [{ materialId, locationId: locationId1, qty: "6000", unit: "g" }],
    })
    await postStock(testDb.db, A, {
      kind: "issue",
      idempotencyKey: `issue-lots-2-${crypto.randomUUID()}`,
      lines: [{ materialId, locationId: locationId2, qty: "4000", unit: "g" }],
    })

    // Default includeEmpty = false -> lot has 0 onHand, so excluded
    const emptyExcluded = await listLots(testDb.db, A, { materialId })
    expect(emptyExcluded).toHaveLength(0)

    // includeEmpty = true -> lot is included with onHand 0.000
    const emptyIncluded = await listLots(testDb.db, A, { materialId, includeEmpty: true })
    expect(emptyIncluded).toHaveLength(1)
    expect(emptyIncluded[0]?.onHand).toBe("0.000")
  })

  test("listMovements paginates with cursor and marks reversed movements", async () => {
    const { materialId, locationId1 } = await seedPrerequisites(A.tenantId, { tracksLots: false })

    const openRes = await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-mov-1-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "10000",
          unit: "g",
          costMicro: 1_000_000n,
        },
      ],
    })

    const issueRes = await postStock(testDb.db, A, {
      kind: "issue",
      idempotencyKey: `issue-mov-2-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "2000",
          unit: "g",
        },
      ],
    })

    // Reverse the issue
    const issueMvId = issueRes.movementIds[0]
    if (!issueMvId) throw new Error("Missing issue movement id")
    await reverseStock(testDb.db, A, issueMvId, "mistake")

    // listMovements with limit 2
    const page1 = await listMovements(testDb.db, A, { materialId, limit: 2 })
    expect(page1.rows).toHaveLength(2)
    expect(page1.nextCursor).not.toBeNull()

    const page2 = await listMovements(testDb.db, A, {
      materialId,
      limit: 2,
      cursor: page1.nextCursor ?? undefined,
    })
    expect(page2.rows).toHaveLength(1)
    expect(page2.nextCursor).toBeNull()

    // Total 3 movements: opening, issue, reversal
    const allMovs = await listMovements(testDb.db, A, { materialId, limit: 10 })
    expect(allMovs.rows).toHaveLength(3)

    const reversedMov = allMovs.rows.find((m) => m.id === issueMvId)
    expect(reversedMov?.reversed).toBe(true)

    const openMov = allMovs.rows.find((m) => m.id === openRes.movementIds[0])
    expect(openMov?.reversed).toBe(false)
  })

  test("listMovements and listLots include baseUnit and listMovements filters by groupId", async () => {
    const { materialId, locationId1, locationId2 } = await seedPrerequisites(A.tenantId, {
      tracksLots: false,
    })

    const openRes = await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-baseunit-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "5000",
          unit: "g",
          costMicro: 1_000_000n,
        },
      ],
    })

    const transferRes = await postStock(testDb.db, A, {
      kind: "transfer",
      idempotencyKey: `transfer-baseunit-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          toLocationId: locationId2,
          qty: "2000",
          unit: "g",
        },
      ],
    })

    // 1. listLots includes baseUnit
    const lots = await listLots(testDb.db, A, { materialId })
    expect(lots).toHaveLength(1)
    expect(lots[0]?.baseUnit).toBe("g")

    // 2. listMovements includes baseUnit
    const allMovs = await listMovements(testDb.db, A, { materialId })
    expect(allMovs.rows.length).toBeGreaterThan(0)
    for (const row of allMovs.rows) {
      expect(row.baseUnit).toBe("g")
    }

    // 3. listMovements filters by groupId
    const groupFiltered = await listMovements(testDb.db, A, { groupId: transferRes.groupId })
    expect(groupFiltered.rows).toHaveLength(2)
    for (const row of groupFiltered.rows) {
      expect(row.groupId).toBe(transferRes.groupId)
      expect(row.baseUnit).toBe("g")
    }

    const openFiltered = await listMovements(testDb.db, A, { groupId: openRes.groupId })
    expect(openFiltered.rows).toHaveLength(1)
    expect(openFiltered.rows[0]?.groupId).toBe(openRes.groupId)
  })

  test("materials never received or fully issued appear as low stock", async () => {
    // 1. Material never received (0 on hand, minStock 50)
    const { materialId: matNever, locationId1: locId } = await seedPrerequisites(A.tenantId, {
      minStock: 50,
      tracksLots: false,
    })

    // 2. Material fully issued (50 received then 50 issued -> 0 on hand, minStock 30)
    const { materialId: matIssued } = await seedPrerequisites(A.tenantId, {
      minStock: 30,
      tracksLots: false,
    })
    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-issued-${crypto.randomUUID()}`,
      lines: [
        {
          materialId: matIssued,
          locationId: locId,
          qty: "50",
          unit: "g",
          unitPrice: "10",
        },
      ],
    })
    await postStock(testDb.db, A, {
      kind: "issue",
      idempotencyKey: `issue-all-${crypto.randomUUID()}`,
      lines: [
        {
          materialId: matIssued,
          locationId: locId,
          qty: "50",
          unit: "g",
        },
      ],
    })

    // 3. Material adequately stocked (100 on hand, minStock 20) -> should NOT appear
    const { materialId: matStocked } = await seedPrerequisites(A.tenantId, {
      minStock: 20,
      tracksLots: false,
    })
    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-stocked-${crypto.randomUUID()}`,
      lines: [
        {
          materialId: matStocked,
          locationId: locId,
          qty: "100",
          unit: "g",
          unitPrice: "10",
        },
      ],
    })

    // 4. Query listLowStock
    const lowStock = await listLowStock(testDb.db, A)
    const ids = lowStock.map((r) => r.materialId)
    expect(ids).toContain(matNever)
    expect(ids).toContain(matIssued)
    expect(ids).not.toContain(matStocked)

    const rowNever = lowStock.find((r) => r.materialId === matNever)
    expect(rowNever).toBeDefined()
    expect(rowNever?.onHand).toBe("0.000")
    expect(rowNever?.minStock).toBe("50.000")

    const rowIssued = lowStock.find((r) => r.materialId === matIssued)
    expect(rowIssued).toBeDefined()
    expect(rowIssued?.onHand).toBe("0.000")
    expect(rowIssued?.minStock).toBe("30.000")

    // 5. Read permission rule check
    await expect(listLowStock(testDb.db, unauthorizedA)).rejects.toThrow(PermissionDeniedError)
  })
})
