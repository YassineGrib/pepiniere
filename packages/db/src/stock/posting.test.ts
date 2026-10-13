import { afterEach, beforeEach, describe, expect, test } from "vitest"
import { and, eq, inArray, sql } from "drizzle-orm"

import {
  ConflictError,
  DEFAULT_ROLES,
  parseScaled,
  QTY_SCALE,
  COST_SCALE,
  ValidationError,
} from "@workspace/domain"

import { createTestDb } from "../client.ts"
import {
  materialLots,
  materials,
  materialValuation,
  purchaseReceipts,
  stockBalances,
  stockLocations,
  stockMovements,
  suppliers,
  tenants,
  tenantPolicies,
} from "../schema.ts"
import { PermissionDeniedError, runAsTenant, type TenantContext } from "../tenant.ts"
import { createPurchase, getPurchase, orderPurchase } from "../purchasing/repository.ts"
import { receivePurchase } from "../purchasing/receiving.ts"
import { getCount, postCount, setCountedQty, startCount } from "./counts.ts"
import { postStock, reverseStock } from "./posting.ts"

let testDb: Awaited<ReturnType<typeof createTestDb>>
let A: TenantContext
let B: TenantContext
let stockManagerA: TenantContext
let viewerA: TenantContext

beforeEach(async () => {
  testDb = await createTestDb()
  const rows = await testDb.asAdmin((admin) =>
    admin
      .insert(tenants)
      .values([
        { name: "Pépinière A", slug: "pepiniere-a" },
        { name: "Pépinière B", slug: "pepiniere-b" },
      ])
      .returning({ id: tenants.id })
  )
  const tenantA = rows[0]?.id
  const tenantB = rows[1]?.id
  if (!tenantA || !tenantB) throw new Error("failed to seed tenants")

  A = { tenantId: tenantA, userId: "owner-a", permissions: DEFAULT_ROLES.owner }
  B = { tenantId: tenantB, userId: "owner-b", permissions: DEFAULT_ROLES.owner }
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
})

afterEach(async () => {
  await testDb.close()
})

async function seedPrerequisites(tenantId: string, opts?: { tracksLots?: boolean; tracksExpiry?: boolean }) {
  return testDb.asAdmin(async (admin) => {
    const [mat] = await admin
      .insert(materials)
      .values({
        tenantId,
        name: `Material-${crypto.randomUUID()}`,
        category: "soil",
        baseUnit: "g",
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

describe("stock posting service", () => {
  test("fifo issue splits across lots", async () => {
    await testDb.asAdmin((admin) =>
      admin.insert(tenantPolicies).values({
        tenantId: A.tenantId,
        key: "costing.valuation",
        value: "fifo",
      })
    )

    const { materialId, locationId1 } = await seedPrerequisites(A.tenantId, { tracksLots: false })

    // Open 3 lots of 50 000 g each at different costs: 4, 5, 6 centimes/g
    const op1 = await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-1-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "50000",
          unit: "g",
          costMicro: 4_000_000n,
        },
      ],
    })

    const op2 = await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-2-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "50000",
          unit: "g",
          costMicro: 5_000_000n,
        },
      ],
    })

    const op3 = await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-3-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "50000",
          unit: "g",
          costMicro: 6_000_000n,
        },
      ],
    })

    const [mv1] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(stockMovements).where(eq(stockMovements.id, op1.movementIds[0] ?? ""))
    )
    const [mv2] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(stockMovements).where(eq(stockMovements.id, op2.movementIds[0] ?? ""))
    )
    const [mv3] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(stockMovements).where(eq(stockMovements.id, op3.movementIds[0] ?? ""))
    )
    const lot1Id = mv1?.lotId
    const lot2Id = mv2?.lotId
    const lot3Id = mv3?.lotId
    if (!lot1Id || !lot2Id || !lot3Id) throw new Error("Missing seeded lots")

    // Issue 120 000 g without specifying lotId -> FIFO splits across lot1 (50), lot2 (50), lot3 (20)
    const issueResult = await postStock(testDb.db, A, {
      kind: "issue",
      idempotencyKey: `issue-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "120000",
          unit: "g",
        },
      ],
    })

    expect(issueResult.movementIds).toHaveLength(3)

    const movements = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(stockMovements).where(eq(stockMovements.groupId, issueResult.groupId))
    )

    expect(movements).toHaveLength(3)
    const mvByLot = new Map(movements.map((m) => [m.lotId, m]))

    // Lot 1: -50.000 g @ 4 centimes = 200 000 centimes
    const m1 = mvByLot.get(lot1Id)
    expect(m1?.qty).toBe("-50000.000")
    expect(m1?.unitCost).toBe("4.000000")
    expect(m1?.value).toBe(-200000n)

    // Lot 2: -50.000 g @ 5 centimes = 250 000 centimes
    const m2 = mvByLot.get(lot2Id)
    expect(m2?.qty).toBe("-50000.000")
    expect(m2?.unitCost).toBe("5.000000")
    expect(m2?.value).toBe(-250000n)

    // Lot 3: -20.000 g @ 6 centimes = 120 000 centimes
    const m3 = mvByLot.get(lot3Id)
    expect(m3?.qty).toBe("-20000.000")
    expect(m3?.unitCost).toBe("6.000000")
    expect(m3?.value).toBe(-120000n)

    const totalValue = movements.reduce((sum, m) => sum + m.value, 0n)
    expect(totalValue).toBe(-570000n)
  })

  test("reversal refused when stock was consumed", async () => {
    const { materialId, locationId1 } = await seedPrerequisites(A.tenantId, { tracksLots: false })

    const openResult = await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "100000",
          unit: "g",
          costMicro: 5_000_000n,
        },
      ],
    })

    const openMovementId = openResult.movementIds[0]
    if (!openMovementId) throw new Error("missing open movement id")

    // Issue 60 000 g -> remaining is 40 000 g
    await postStock(testDb.db, A, {
      kind: "issue",
      idempotencyKey: `issue-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "60000",
          unit: "g",
        },
      ],
    })

    // Reversing the opening of 100 000 g would leave -60 000 g -> refused!
    let error: unknown = null
    try {
      await reverseStock(testDb.db, A, openMovementId, "test reversal")
    } catch (err) {
      error = err
    }

    expect(error).toBeInstanceOf(ValidationError)
    const valErr = error as ValidationError
    expect(valErr.fieldErrors.movementId).toBe("errors.stock.insufficient")
    expect(valErr.params?.available).toBe("40000.000")

    // Assert weighted average is unchanged
    const [val] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(materialValuation).where(eq(materialValuation.materialId, materialId))
    )
    expect(val?.totalQty).toBe("40000.000")
    expect(val?.avgUnitCost).toBe("5.000000")
  })

  test("idempotency key returns the first posting", async () => {
    const { materialId, locationId1 } = await seedPrerequisites(A.tenantId, { tracksLots: false })
    const key = `idem-${crypto.randomUUID()}`

    const first = await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: key,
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
    expect(first.replayed).toBe(false)

    // Second call with the same idempotency key and a different payload
    const second = await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: key,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "99999",
          unit: "g",
          costMicro: 9_000_000n,
        },
      ],
    })

    expect(second.replayed).toBe(true)
    expect(second.groupId).toBe(first.groupId)
    expect(second.movementIds).toEqual(first.movementIds)

    const allMovements = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(stockMovements).where(eq(stockMovements.materialId, materialId))
    )
    expect(allMovements).toHaveLength(1)

    // Multi-movement posting replay preserves exact movementIds order
    const multiKey = `idem-multi-${crypto.randomUUID()}`
    const multiFirst = await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: multiKey,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "1000",
          unit: "g",
          costMicro: 1_000_000n,
        },
        {
          materialId,
          locationId: locationId1,
          qty: "2000",
          unit: "g",
          costMicro: 2_000_000n,
        },
      ],
    })
    expect(multiFirst.movementIds).toHaveLength(2)

    const multiSecond = await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: multiKey,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "9999",
          unit: "g",
          costMicro: 9_000_000n,
        },
      ],
    })
    expect(multiSecond.replayed).toBe(true)
    expect(multiSecond.movementIds).toEqual(multiFirst.movementIds)
  })

  test("second issue sees the reduced balance", async () => {
    const { materialId, locationId1 } = await seedPrerequisites(A.tenantId, { tracksLots: false })

    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "100000",
          unit: "g",
          costMicro: 2_000_000n,
        },
      ],
    })

    // Issue 1: 60 000 g -> passes, 40 000 g remains
    await postStock(testDb.db, A, {
      kind: "issue",
      idempotencyKey: `issue-1-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "60000",
          unit: "g",
        },
      ],
    })

    // Issue 2: 50 000 g -> fails because 50 000 > 40 000
    let error: unknown = null
    try {
      await postStock(testDb.db, A, {
        kind: "issue",
        idempotencyKey: `issue-2-${crypto.randomUUID()}`,
        lines: [
          {
            materialId,
            locationId: locationId1,
            qty: "50000",
            unit: "g",
          },
        ],
      })
    } catch (err) {
      error = err
    }

    expect(error).toBeInstanceOf(ValidationError)
    const valErr = error as ValidationError
    expect(valErr.fieldErrors["lines.0.qty"]).toBe("errors.stock.insufficient")
    expect(valErr.params?.available).toBe("40000.000")
  })

  test("opening stock creates a lot and balance", async () => {
    const { materialId, locationId1 } = await seedPrerequisites(A.tenantId, { tracksLots: false })

    const result = await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "50000",
          unit: "g",
          costMicro: 3_000_000n,
        },
      ],
    })

    expect(result.movementIds).toHaveLength(1)

    const lots = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(materialLots).where(eq(materialLots.materialId, materialId))
    )
    expect(lots).toHaveLength(1)
    expect(lots[0]?.isAuto).toBe(true)
    expect(lots[0]?.unitCost).toBe("3.000000")

    const balances = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(stockBalances).where(eq(stockBalances.materialId, materialId))
    )
    expect(balances).toHaveLength(1)
    expect(balances[0]?.onHand).toBe("50000.000")

    const [val] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(materialValuation).where(eq(materialValuation.materialId, materialId))
    )
    expect(val?.totalQty).toBe("50000.000")
    expect(val?.avgUnitCost).toBe("3.000000")
  })

  test("tracked lot requires code and expiry", async () => {
    const { materialId, locationId1 } = await seedPrerequisites(A.tenantId, {
      tracksLots: true,
      tracksExpiry: true,
    })

    let error: unknown = null
    try {
      await postStock(testDb.db, A, {
        kind: "opening",
        idempotencyKey: `open-${crypto.randomUUID()}`,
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
    } catch (err) {
      error = err
    }

    expect(error).toBeInstanceOf(ValidationError)
    const valErr = error as ValidationError
    expect(valErr.fieldErrors["lines.0.lotCode"]).toBe("errors.field.required")
    expect(valErr.fieldErrors["lines.0.expiryDate"]).toBe("errors.stock.expiryRequired")
  })

  test("transfer moves lot to the other location at the same cost", async () => {
    const { materialId, locationId1, locationId2 } = await seedPrerequisites(A.tenantId, {
      tracksLots: false,
    })

    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "100000",
          unit: "g",
          costMicro: 5_000_000n,
        },
      ],
    })

    const transferResult = await postStock(testDb.db, A, {
      kind: "transfer",
      idempotencyKey: `transfer-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          toLocationId: locationId2,
          qty: "30000",
          unit: "g",
        },
      ],
    })

    expect(transferResult.movementIds).toHaveLength(2)

    const movements = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .select()
        .from(stockMovements)
        .where(eq(stockMovements.groupId, transferResult.groupId))
        .orderBy(stockMovements.id)
    )

    expect(movements).toHaveLength(2)
    const outLeg = movements.find((m) => m.type === "transfer_out")
    const inLeg = movements.find((m) => m.type === "transfer_in")

    expect(outLeg?.locationId).toBe(locationId1)
    expect(outLeg?.qty).toBe("-30000.000")
    expect(outLeg?.unitCost).toBe("5.000000")

    expect(inLeg?.locationId).toBe(locationId2)
    expect(inLeg?.qty).toBe("30000.000")
    expect(inLeg?.unitCost).toBe("5.000000")

    const b1 = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .select()
        .from(stockBalances)
        .where(
          and(eq(stockBalances.materialId, materialId), eq(stockBalances.locationId, locationId1))
        )
    )
    expect(b1[0]?.onHand).toBe("70000.000")

    const b2 = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .select()
        .from(stockBalances)
        .where(
          and(eq(stockBalances.materialId, materialId), eq(stockBalances.locationId, locationId2))
        )
    )
    expect(b2[0]?.onHand).toBe("30000.000")
  })

  test("scrap needs a reason", async () => {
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
          costMicro: 1_000_000n,
        },
      ],
    })

    // Scrap with missing reason
    let errNoReason: unknown = null
    try {
      await postStock(testDb.db, A, {
        kind: "scrap",
        idempotencyKey: `scrap-1-${crypto.randomUUID()}`,
        lines: [
          {
            materialId,
            locationId: locationId1,
            qty: "1000",
            unit: "g",
          },
        ],
      })
    } catch (err) {
      errNoReason = err
    }
    expect(errNoReason).toBeInstanceOf(ValidationError)
    expect((errNoReason as ValidationError).fieldErrors["lines.0.reason"]).toBe(
      "errors.field.required"
    )

    // Scrap with invalid reason choice
    let errInvalidReason: unknown = null
    try {
      await postStock(testDb.db, A, {
        kind: "scrap",
        idempotencyKey: `scrap-2-${crypto.randomUUID()}`,
        lines: [
          {
            materialId,
            locationId: locationId1,
            qty: "1000",
            unit: "g",
            reason: "invalid_choice",
          },
        ],
      })
    } catch (err) {
      errInvalidReason = err
    }
    expect(errInvalidReason).toBeInstanceOf(ValidationError)
    expect((errInvalidReason as ValidationError).fieldErrors["lines.0.reason"]).toBe(
      "errors.field.choice"
    )

    // Scrap with valid reason: damaged
    const validScrap = await postStock(testDb.db, A, {
      kind: "scrap",
      idempotencyKey: `scrap-3-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "1000",
          unit: "g",
          reason: "damaged",
        },
      ],
    })
    expect(validScrap.movementIds).toHaveLength(1)
  })

  test("negative allowed with permission only", async () => {
    const { materialId, locationId1 } = await seedPrerequisites(A.tenantId, { tracksLots: false })

    // Open initial stock 10 000 g so an auto lot exists
    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-${crypto.randomUUID()}`,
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

    // Consume all 10 000 g
    await postStock(testDb.db, A, {
      kind: "issue",
      idempotencyKey: `issue-initial-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "10000",
          unit: "g",
        },
      ],
    })

    // Set policy to with_permission
    await testDb.asAdmin((admin) =>
      admin.insert(tenantPolicies).values({
        tenantId: A.tenantId,
        key: "stock.allow_negative",
        value: "with_permission",
      })
    )

    // 1. Owner A has stock.negative -> passes
    const ownerIssue = await postStock(testDb.db, A, {
      kind: "issue",
      idempotencyKey: `issue-neg-owner-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "5000",
          unit: "g",
        },
      ],
    })
    expect(ownerIssue.movementIds).toHaveLength(1)

    // 2. Stock manager does NOT have stock.negative -> fails
    let smError: unknown = null
    try {
      await postStock(testDb.db, stockManagerA, {
        kind: "issue",
        idempotencyKey: `issue-neg-sm-${crypto.randomUUID()}`,
        lines: [
          {
            materialId,
            locationId: locationId1,
            qty: "5000",
            unit: "g",
          },
        ],
      })
    } catch (err) {
      smError = err
    }
    expect(smError).toBeInstanceOf(ValidationError)
    expect((smError as ValidationError).fieldErrors["lines.0.qty"]).toBe("errors.stock.insufficient")

    // 3. Set policy to false -> owner fails too
    await testDb.asAdmin((admin) =>
      admin
        .insert(tenantPolicies)
        .values({
          tenantId: A.tenantId,
          key: "stock.allow_negative",
          value: false,
        })
        .onConflictDoUpdate({
          target: [tenantPolicies.tenantId, tenantPolicies.key],
          set: { value: false },
        })
    )

    let ownerBlockedError: unknown = null
    try {
      await postStock(testDb.db, A, {
        kind: "issue",
        idempotencyKey: `issue-neg-owner-blocked-${crypto.randomUUID()}`,
        lines: [
          {
            materialId,
            locationId: locationId1,
            qty: "5000",
            unit: "g",
          },
        ],
      })
    } catch (err) {
      ownerBlockedError = err
    }
    expect(ownerBlockedError).toBeInstanceOf(ValidationError)
    expect((ownerBlockedError as ValidationError).fieldErrors["lines.0.qty"]).toBe(
      "errors.stock.insufficient"
    )
  })

  test("viewer cannot issue", async () => {
    const { materialId, locationId1 } = await seedPrerequisites(A.tenantId, { tracksLots: false })

    let error: unknown = null
    try {
      await postStock(testDb.db, viewerA, {
        kind: "issue",
        idempotencyKey: `issue-viewer-${crypto.randomUUID()}`,
        lines: [
          {
            materialId,
            locationId: locationId1,
            qty: "1000",
            unit: "g",
          },
        ],
      })
    } catch (err) {
      error = err
    }

    expect(error).toBeInstanceOf(PermissionDeniedError)
    expect((error as PermissionDeniedError).permission).toBe("stock.issue")
  })

  test("balance equals sum of movements after a mixed sequence", async () => {
    // Run the sequence under both valuation policies: weighted_average and fifo
    for (const valuationPolicy of ["weighted_average", "fifo"] as const) {
      const tenantRows = await testDb.asAdmin((admin) =>
        admin
          .insert(tenants)
          .values({ name: `Tenant-${valuationPolicy}`, slug: `tenant-${valuationPolicy}-${crypto.randomUUID()}` })
          .returning({ id: tenants.id })
      )
      const tId = tenantRows[0]?.id
      if (!tId) throw new Error("failed to create tenant")
      const ctx: TenantContext = { tenantId: tId, userId: "owner", permissions: DEFAULT_ROLES.owner }

      await testDb.asAdmin((admin) =>
        admin.insert(tenantPolicies).values({
          tenantId: tId,
          key: "costing.valuation",
          value: valuationPolicy,
        })
      )

      const { materialId, locationId1, locationId2 } = await seedPrerequisites(tId, {
        tracksLots: false,
      })

      // 1. Opening 1: 100 000 g @ 5 centimes/g (costMicro = 5 000 000)
      const op1 = await postStock(testDb.db, ctx, {
        kind: "opening",
        idempotencyKey: `seq-open-1-${valuationPolicy}`,
        lines: [
          {
            materialId,
            locationId: locationId1,
            qty: "100000",
            unit: "g",
            costMicro: 5_000_000n,
          },
        ],
      })

      // 2. Opening 2: 100 000 g @ 7 centimes/g (costMicro = 7 000 000)
      const op2 = await postStock(testDb.db, ctx, {
        kind: "opening",
        idempotencyKey: `seq-open-2-${valuationPolicy}`,
        lines: [
          {
            materialId,
            locationId: locationId1,
            qty: "100000",
            unit: "g",
            costMicro: 7_000_000n,
          },
        ],
      })

      // Get lot IDs
      const op1Mv = await runAsTenant(testDb.db, ctx, null, (tx) =>
        tx.select().from(stockMovements).where(eq(stockMovements.id, op1.movementIds[0] ?? ""))
      )
      const op2Mv = await runAsTenant(testDb.db, ctx, null, (tx) =>
        tx.select().from(stockMovements).where(eq(stockMovements.id, op2.movementIds[0] ?? ""))
      )
      const lot1Id = op1Mv[0]?.lotId
      const lot2Id = op2Mv[0]?.lotId
      if (!lot1Id || !lot2Id) throw new Error("Missing seeded lots")

      // 3. Issue 150 000 g across lots (takes 100 000 from lot 1, 50 000 from lot 2)
      const issue = await postStock(testDb.db, ctx, {
        kind: "issue",
        idempotencyKey: `seq-issue-${valuationPolicy}`,
        lines: [
          {
            materialId,
            locationId: locationId1,
            qty: "150000",
            unit: "g",
          },
        ],
      })

      // 4. Transfer 20 000 g from loc1 to loc2 (takes 20 000 from lot 2)
      await postStock(testDb.db, ctx, {
        kind: "transfer",
        idempotencyKey: `seq-transfer-${valuationPolicy}`,
        lines: [
          {
            materialId,
            locationId: locationId1,
            toLocationId: locationId2,
            qty: "20000",
            unit: "g",
          },
        ],
      })

      // 5. Positive adjustment: +10 000 g into lot 2 at loc1
      await postStock(testDb.db, ctx, {
        kind: "adjustment",
        idempotencyKey: `seq-adj-pos-${valuationPolicy}`,
        lines: [
          {
            materialId,
            locationId: locationId1,
            lotId: lot2Id,
            qty: "10000",
            unit: "g",
            reason: "count discrepancy",
          },
        ],
      })

      // 6. Negative adjustment: -5 000 g from lot 2 at loc1
      await postStock(testDb.db, ctx, {
        kind: "adjustment",
        idempotencyKey: `seq-adj-neg-${valuationPolicy}`,
        lines: [
          {
            materialId,
            locationId: locationId1,
            lotId: lot2Id,
            qty: "-5000",
            unit: "g",
            reason: "spillage",
          },
        ],
      })

      // 7. Scrap: -5 000 g from lot 2 at loc1
      await postStock(testDb.db, ctx, {
        kind: "scrap",
        idempotencyKey: `seq-scrap-${valuationPolicy}`,
        lines: [
          {
            materialId,
            locationId: locationId1,
            lotId: lot2Id,
            qty: "5000",
            unit: "g",
            reason: "damaged",
          },
        ],
      })

      // 8. Reverse the issue from step 3
      const issueFirstMvId = issue.movementIds[0]
      if (!issueFirstMvId) throw new Error("Missing issue movement id")
      await reverseStock(testDb.db, ctx, issueFirstMvId, "reverse issue")

      // Verify invariant 1: for every (material, lot, location), on_hand = sum(movements.qty)
      const balances = await runAsTenant(testDb.db, ctx, null, (tx) =>
        tx.select().from(stockBalances).where(eq(stockBalances.materialId, materialId))
      )

      let sumOfAllOnHand = 0n
      for (const b of balances) {
        const mvSumRow = await runAsTenant(testDb.db, ctx, null, (tx) =>
          tx
            .select({ sumQty: sql<string>`coalesce(sum(${stockMovements.qty}), 0)` })
            .from(stockMovements)
            .where(
              and(
                eq(stockMovements.materialId, b.materialId),
                eq(stockMovements.lotId, b.lotId),
                eq(stockMovements.locationId, b.locationId)
              )
            )
        )
        const expectedOnHandMilli = parseScaled(mvSumRow[0]?.sumQty ?? "0", QTY_SCALE)
        const actualOnHandMilli = parseScaled(b.onHand, QTY_SCALE)
        expect(actualOnHandMilli).toBe(expectedOnHandMilli)
        sumOfAllOnHand += actualOnHandMilli
      }

      // Verify invariant 2: material_valuation.total_qty = sum(on_hand)
      const [valuation] = await runAsTenant(testDb.db, ctx, null, (tx) =>
        tx.select().from(materialValuation).where(eq(materialValuation.materialId, materialId))
      )
      const valTotalMilli = parseScaled(valuation?.totalQty ?? "0", QTY_SCALE)
      expect(valTotalMilli).toBe(sumOfAllOnHand)
      expect(valTotalMilli).toBe(200_000_000n) // 200 000 g

      // Under weighted average, verify expected average unit cost
      if (valuationPolicy === "weighted_average") {
        const avgCostMicro = parseScaled(valuation?.avgUnitCost ?? "0", COST_SCALE)
        expect(avgCostMicro).toBe(6_000_000n) // 6 centimes/g
      }
    }
  })

  test("lots of another nursery are rejected", async () => {
    const { materialId: matA, locationId1: locA } = await seedPrerequisites(A.tenantId, {
      tracksLots: true,
    })
    const { materialId: matB } = await seedPrerequisites(B.tenantId, { tracksLots: true })

    const [lotB] = await testDb.asAdmin((admin) =>
      admin
        .insert(materialLots)
        .values({
          tenantId: B.tenantId,
          materialId: matB,
          lotCode: "LOT-B",
        })
        .returning({ id: materialLots.id })
    )
    if (!lotB) throw new Error("failed to seed lot B")

    let error: unknown = null
    try {
      await postStock(testDb.db, A, {
        kind: "issue",
        idempotencyKey: `issue-wrong-tenant-${crypto.randomUUID()}`,
        lines: [
          {
            materialId: matA,
            locationId: locA,
            lotId: lotB.id,
            qty: "1000",
            unit: "g",
          },
        ],
      })
    } catch (err) {
      error = err
    }

    expect(error).toBeInstanceOf(ValidationError)
    const valErr = error as ValidationError
    expect(valErr.fieldErrors["lines.0.lotId"]).toBe("errors.field.reference")
  })

  test("duplicate tracked lot code is rejected", async () => {
    const { materialId, locationId1 } = await seedPrerequisites(A.tenantId, {
      tracksLots: true,
    })

    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-tracked-1-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          lotCode: "LOT-XYZ-1",
          qty: "1000",
          unit: "g",
          costMicro: 1_000_000n,
        },
      ],
    })

    // Try posting the same lot code case-insensitively
    let error: unknown = null
    try {
      await postStock(testDb.db, A, {
        kind: "opening",
        idempotencyKey: `open-tracked-2-${crypto.randomUUID()}`,
        lines: [
          {
            materialId,
            locationId: locationId1,
            lotCode: "lot-xyz-1",
            qty: "1000",
            unit: "g",
            costMicro: 1_000_000n,
          },
        ],
      })
    } catch (err) {
      error = err
    }

    expect(error).toBeInstanceOf(ValidationError)
    const valErr = error as ValidationError
    expect(valErr.fieldErrors["lines.0.lotCode"]).toBe("errors.stock.lotCodeTaken")
  })

  test("negative stock remainder lands on the most recently received lot", async () => {
    await testDb.asAdmin((admin) =>
      admin.insert(tenantPolicies).values({
        tenantId: A.tenantId,
        key: "stock.allow_negative",
        value: "with_permission",
      })
    )

    const { materialId, locationId1 } = await seedPrerequisites(A.tenantId, { tracksLots: false })

    // Lot 1 received first: 10 000 g @ 1.000000
    const op1 = await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-neg-lot1-${crypto.randomUUID()}`,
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

    // Lot 2 received second: 10 000 g @ 2.000000
    const op2 = await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-neg-lot2-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "10000",
          unit: "g",
          costMicro: 2_000_000n,
        },
      ],
    })

    const [mv1] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(stockMovements).where(eq(stockMovements.id, op1.movementIds[0] ?? ""))
    )
    const [mv2] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(stockMovements).where(eq(stockMovements.id, op2.movementIds[0] ?? ""))
    )
    const lot1Id = mv1?.lotId
    const lot2Id = mv2?.lotId
    if (!lot1Id || !lot2Id) throw new Error("Missing seeded lots")

    // Issue 35 000 g (total on hand is only 20 000 g across both lots)
    // FIFO consumes 10 000 g from lot 1, 10 000 g from lot 2,
    // and the remaining 15 000 g goes to the most recently received lot (lot 2),
    // driving lot 2's balance negative to -15 000 g.
    const issueRes = await postStock(testDb.db, A, {
      kind: "issue",
      idempotencyKey: `issue-neg-remainder-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "35000",
          unit: "g",
        },
      ],
    })

    expect(issueRes.movementIds).toHaveLength(3)

    // Check balances
    const b1 = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .select()
        .from(stockBalances)
        .where(
          and(
            eq(stockBalances.materialId, materialId),
            eq(stockBalances.lotId, lot1Id),
            eq(stockBalances.locationId, locationId1)
          )
        )
    )
    expect(b1[0]?.onHand).toBe("0.000")

    const b2 = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .select()
        .from(stockBalances)
        .where(
          and(
            eq(stockBalances.materialId, materialId),
            eq(stockBalances.lotId, lot2Id),
            eq(stockBalances.locationId, locationId1)
          )
        )
    )
    expect(b2[0]?.onHand).toBe("-15000.000")
  })

  test("incoming stock is never refused for a negative balance", async () => {
    // Policy with_permission
    await testDb.asAdmin((admin) =>
      admin.insert(tenantPolicies).values({
        tenantId: A.tenantId,
        key: "stock.allow_negative",
        value: "with_permission",
      })
    )

    const { materialId, locationId1 } = await seedPrerequisites(A.tenantId, { tracksLots: false })

    // Open initial stock 10 000 g to create an auto lot
    const op = await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-inc-neg-${crypto.randomUUID()}`,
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

    const [mvOpen] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(stockMovements).where(eq(stockMovements.id, op.movementIds[0] ?? ""))
    )
    const lotId = mvOpen?.lotId
    if (!lotId) throw new Error("Missing seeded lot")

    // Owner issues 40 000 g (30 000 g more than on hand 10 000 g) -> balance becomes -30 000 g
    const overIssue = await postStock(testDb.db, A, {
      kind: "issue",
      idempotencyKey: `issue-over-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "40000",
          unit: "g",
        },
      ],
    })

    const [balAfterIssue] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .select()
        .from(stockBalances)
        .where(
          and(
            eq(stockBalances.materialId, materialId),
            eq(stockBalances.lotId, lotId),
            eq(stockBalances.locationId, locationId1)
          )
        )
    )
    expect(balAfterIssue?.onHand).toBe("-30000.000")

    // Switch policy to false
    await testDb.asAdmin((admin) =>
      admin
        .insert(tenantPolicies)
        .values({
          tenantId: A.tenantId,
          key: "stock.allow_negative",
          value: false,
        })
        .onConflictDoUpdate({
          target: [tenantPolicies.tenantId, tenantPolicies.key],
          set: { value: false },
        })
    )

    // Stock manager posts a positive adjustment of +10 000 g on that lot -> succeeds, balance -20 000 g
    const adjResult = await postStock(testDb.db, stockManagerA, {
      kind: "adjustment",
      idempotencyKey: `adj-pos-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          lotId,
          qty: "10000",
          unit: "g",
          reason: "partial recovery",
        },
      ],
    })
    expect(adjResult.movementIds).toHaveLength(1)

    const [balAfterAdj] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .select()
        .from(stockBalances)
        .where(
          and(
            eq(stockBalances.materialId, materialId),
            eq(stockBalances.lotId, lotId),
            eq(stockBalances.locationId, locationId1)
          )
        )
    )
    expect(balAfterAdj?.onHand).toBe("-20000.000")

    // Reversing the over-issue succeeds
    const overIssueFirstMvId = overIssue.movementIds[0]
    if (!overIssueFirstMvId) throw new Error("Missing over-issue movement id")
    const revResult = await reverseStock(testDb.db, A, overIssueFirstMvId, "reverse over-issue")
    expect(revResult.groupId).toBeDefined()

    const [balAfterRev] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .select()
        .from(stockBalances)
        .where(
          and(
            eq(stockBalances.materialId, materialId),
            eq(stockBalances.lotId, lotId),
            eq(stockBalances.locationId, locationId1)
          )
        )
    )
    expect(balAfterRev?.onHand).toBe("20000.000")
  })

  test("negative adjustment without lot uses fifo", async () => {
    const { materialId, locationId1 } = await seedPrerequisites(A.tenantId, { tracksLots: false })

    // Open two lots: 50 000 g @ 4.000000, 50 000 g @ 6.000000
    const op1 = await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-adj-fifo-1-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "50000",
          unit: "g",
          costMicro: 4_000_000n,
        },
      ],
    })

    const op2 = await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-adj-fifo-2-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "50000",
          unit: "g",
          costMicro: 6_000_000n,
        },
      ],
    })

    const [mv1] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(stockMovements).where(eq(stockMovements.id, op1.movementIds[0] ?? ""))
    )
    const [mv2] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(stockMovements).where(eq(stockMovements.id, op2.movementIds[0] ?? ""))
    )
    const lot1Id = mv1?.lotId
    const lot2Id = mv2?.lotId
    if (!lot1Id || !lot2Id) throw new Error("Missing seeded lots")

    // Negative adjustment of -60 000 g without lotId -> FIFO splits: 50 000 from lot 1, 10 000 from lot 2
    const adjResult = await postStock(testDb.db, A, {
      kind: "adjustment",
      idempotencyKey: `adj-fifo-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "-60000",
          unit: "g",
          reason: "inventory audit correction",
        },
      ],
    })

    expect(adjResult.movementIds).toHaveLength(2)

    const movements = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(stockMovements).where(eq(stockMovements.groupId, adjResult.groupId))
    )
    expect(movements).toHaveLength(2)
    for (const m of movements) {
      expect(m.type).toBe("adjustment")
    }

    const b1 = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .select()
        .from(stockBalances)
        .where(
          and(
            eq(stockBalances.materialId, materialId),
            eq(stockBalances.lotId, lot1Id),
            eq(stockBalances.locationId, locationId1)
          )
        )
    )
    expect(b1[0]?.onHand).toBe("0.000")

    const b2 = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .select()
        .from(stockBalances)
        .where(
          and(
            eq(stockBalances.materialId, materialId),
            eq(stockBalances.lotId, lot2Id),
            eq(stockBalances.locationId, locationId1)
          )
        )
    )
    expect(b2[0]?.onHand).toBe("40000.000")
  })

  test("tracked adjustment requires a lot", async () => {
    const { materialId, locationId1 } = await seedPrerequisites(A.tenantId, { tracksLots: true })

    let error: unknown = null
    try {
      await postStock(testDb.db, A, {
        kind: "adjustment",
        idempotencyKey: `adj-tracked-no-lot-${crypto.randomUUID()}`,
        lines: [
          {
            materialId,
            locationId: locationId1,
            qty: "-1000",
            unit: "g",
            reason: "correction",
          },
        ],
      })
    } catch (err) {
      error = err
    }

    expect(error).toBeInstanceOf(ValidationError)
    const valErr = error as ValidationError
    expect(valErr.fieldErrors["lines.0.lotId"]).toBe("errors.stock.lotRequired")
  })

  test("reversal of a group touching one balance both ways is order independent", async () => {
    const { materialId, locationId1: locX, locationId2: locY } = await seedPrerequisites(A.tenantId, {
      tracksLots: false,
    })
    const [locZRow] = await testDb.asAdmin((admin) =>
      admin
        .insert(stockLocations)
        .values({
          tenantId: A.tenantId,
          name: `Hangar-3-${crypto.randomUUID()}`,
          type: "warehouse",
        })
        .returning({ id: stockLocations.id })
    )
    const locZ = locZRow?.id
    if (!locZ) throw new Error("failed to seed locZ")

    // Open 10 000 g at location X
    const op = await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-xyz-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locX,
          qty: "10000",
          unit: "g",
          costMicro: 2_000_000n,
        },
      ],
    })
    const [openMv] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(stockMovements).where(eq(stockMovements.id, op.movementIds[0] ?? ""))
    )
    const lotId = openMv?.lotId
    if (!lotId) throw new Error("Missing seeded lot")

    // One transfer request with two lines: X -> Y (10 000 g) then Y -> Z (10 000 g)
    const transfer = await postStock(testDb.db, A, {
      kind: "transfer",
      idempotencyKey: `transfer-xyz-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locX,
          toLocationId: locY,
          lotId,
          qty: "10000",
          unit: "g",
        },
        {
          materialId,
          locationId: locY,
          toLocationId: locZ,
          lotId,
          qty: "10000",
          unit: "g",
        },
      ],
    })

    // At this point: X has 0, Y has 0, Z has 10 000 g
    const transferFirstMvId = transfer.movementIds[0]
    if (!transferFirstMvId) throw new Error("Missing transfer movement id")

    // Reversing the whole transfer group touches Y both ways (-10 000 and +10 000). Reversing succeeds!
    const revResult = await reverseStock(testDb.db, A, transferFirstMvId, "reversal test")
    expect(revResult.groupId).toBeDefined()

    // Assert final balances: X has 10 000 g, Y has 0, Z has 0
    const bX = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .select()
        .from(stockBalances)
        .where(and(eq(stockBalances.materialId, materialId), eq(stockBalances.locationId, locX)))
    )
    expect(bX[0]?.onHand).toBe("10000.000")

    const bY = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .select()
        .from(stockBalances)
        .where(and(eq(stockBalances.materialId, materialId), eq(stockBalances.locationId, locY)))
    )
    expect(bY[0]?.onHand).toBe("0.000")

    const bZ = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .select()
        .from(stockBalances)
        .where(and(eq(stockBalances.materialId, materialId), eq(stockBalances.locationId, locZ)))
    )
    expect(bZ[0]?.onHand).toBe("0.000")
  })

  test("duplicate lot code within one request is rejected", async () => {
    const { materialId, locationId1 } = await seedPrerequisites(A.tenantId, {
      tracksLots: true,
    })

    let error: unknown = null
    try {
      await postStock(testDb.db, A, {
        kind: "opening",
        idempotencyKey: `open-dup-req-${crypto.randomUUID()}`,
        lines: [
          {
            materialId,
            locationId: locationId1,
            lotCode: "LOT-DUP-1",
            qty: "1000",
            unit: "g",
            costMicro: 1_000_000n,
          },
          {
            materialId,
            locationId: locationId1,
            lotCode: "lot-dup-1",
            qty: "2000",
            unit: "g",
            costMicro: 1_000_000n,
          },
        ],
      })
    } catch (err) {
      error = err
    }

    expect(error).toBeInstanceOf(ValidationError)
    const valErr = error as ValidationError
    expect(valErr.fieldErrors["lines.1.lotCode"]).toBe("errors.stock.lotCodeTaken")
  })

  test("result lines map movements to their request line", async () => {
    await testDb.asAdmin((admin) =>
      admin.insert(tenantPolicies).values({
        tenantId: A.tenantId,
        key: "costing.valuation",
        value: "fifo",
      })
    )

    const { materialId: mat1Id, locationId1: locId } = await seedPrerequisites(A.tenantId, {
      tracksLots: false,
    })

    const [mat2Row] = await testDb.asAdmin((admin) =>
      admin
        .insert(materials)
        .values({
          tenantId: A.tenantId,
          name: `Material-Seeds-${crypto.randomUUID()}`,
          category: "seeds",
          baseUnit: "g",
          tracksLots: false,
        })
        .returning({ id: materials.id })
    )
    const mat2Id = mat2Row!.id

    // 1. Opening with 2 lines of different materials
    const openIdemKey = `open-2mat-${crypto.randomUUID()}`
    const openResult = await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: openIdemKey,
      lines: [
        {
          materialId: mat1Id,
          locationId: locId,
          qty: "50000",
          unit: "g",
          costMicro: 4_000_000n,
        },
        {
          materialId: mat2Id,
          locationId: locId,
          qty: "30000",
          unit: "g",
          costMicro: 5_000_000n,
        },
      ],
    })

    expect(openResult.lines).toHaveLength(2)
    expect(openResult.lines[0]?.index).toBe(0)
    expect(openResult.lines[0]?.movementIds).toHaveLength(1)
    expect(openResult.lines[1]?.index).toBe(1)
    expect(openResult.lines[1]?.movementIds).toHaveLength(1)

    const openMv0Id = openResult.lines[0]!.movementIds[0]!
    const openMv1Id = openResult.lines[1]!.movementIds[0]!

    const [openMv0] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(stockMovements).where(eq(stockMovements.id, openMv0Id))
    )
    const [openMv1] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(stockMovements).where(eq(stockMovements.id, openMv1Id))
    )

    expect(openMv0?.materialId).toBe(mat1Id)
    expect(openMv0?.lineIndex).toBe(0)
    expect(openMv1?.materialId).toBe(mat2Id)
    expect(openMv1?.lineIndex).toBe(1)

    // Replay opening check
    const openReplay = await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: openIdemKey,
      lines: [
        {
          materialId: mat1Id,
          locationId: locId,
          qty: "50000",
          unit: "g",
          costMicro: 4_000_000n,
        },
        {
          materialId: mat2Id,
          locationId: locId,
          qty: "30000",
          unit: "g",
          costMicro: 5_000_000n,
        },
      ],
    })
    expect(openReplay.replayed).toBe(true)
    expect(openReplay.lines).toEqual(openResult.lines)
    expect(openReplay.movementIds).toEqual(openResult.movementIds)

    const mat1Lot1Id = openMv0!.lotId
    const mat2LotId = openMv1!.lotId

    // 2. Open a second lot for mat1 so it can split on issue
    const open2Result = await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-mat1-lot2-${crypto.randomUUID()}`,
      lines: [
        {
          materialId: mat1Id,
          locationId: locId,
          qty: "50000",
          unit: "g",
          costMicro: 6_000_000n,
        },
      ],
    })
    const mat1Lot2MvId = open2Result.lines[0]!.movementIds[0]!
    const [openMv2] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(stockMovements).where(eq(stockMovements.id, mat1Lot2MvId))
    )
    const mat1Lot2Id = openMv2!.lotId

    // 3. Untracked FIFO issue with 2 lines:
    // line 0: mat1 qty 70 000 g -> splits into 2 movements: 50 000 from lot1, 20 000 from lot2
    // line 1: mat2 qty 10 000 g -> 1 movement: 10 000 from mat2's lot
    const issueIdemKey = `issue-split-${crypto.randomUUID()}`
    const issueResult = await postStock(testDb.db, A, {
      kind: "issue",
      idempotencyKey: issueIdemKey,
      lines: [
        {
          materialId: mat1Id,
          locationId: locId,
          qty: "70000",
          unit: "g",
        },
        {
          materialId: mat2Id,
          locationId: locId,
          qty: "10000",
          unit: "g",
        },
      ],
    })

    expect(issueResult.lines).toHaveLength(2)
    expect(issueResult.lines[0]?.index).toBe(0)
    expect(issueResult.lines[0]?.movementIds).toHaveLength(2)
    expect(issueResult.lines[1]?.index).toBe(1)
    expect(issueResult.lines[1]?.movementIds).toHaveLength(1)

    // Check movements for line 0 (mat1)
    const issueLine0Mvs = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .select()
        .from(stockMovements)
        .where(inArray(stockMovements.id, issueResult.lines[0]!.movementIds))
    )
    expect(issueLine0Mvs).toHaveLength(2)
    for (const mv of issueLine0Mvs) {
      expect(mv.materialId).toBe(mat1Id)
      expect(mv.lineIndex).toBe(0)
    }
    const line0Lots = new Set(issueLine0Mvs.map((m) => m.lotId))
    expect(line0Lots.has(mat1Lot1Id)).toBe(true)
    expect(line0Lots.has(mat1Lot2Id)).toBe(true)

    // Check movement for line 1 (mat2)
    const [issueLine1Mv] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .select()
        .from(stockMovements)
        .where(eq(stockMovements.id, issueResult.lines[1]!.movementIds[0]!))
    )
    expect(issueLine1Mv?.materialId).toBe(mat2Id)
    expect(issueLine1Mv?.lotId).toBe(mat2LotId)
    expect(issueLine1Mv?.lineIndex).toBe(1)

    // Replay issue check
    const issueReplay = await postStock(testDb.db, A, {
      kind: "issue",
      idempotencyKey: issueIdemKey,
      lines: [
        {
          materialId: mat1Id,
          locationId: locId,
          qty: "70000",
          unit: "g",
        },
        {
          materialId: mat2Id,
          locationId: locId,
          qty: "10000",
          unit: "g",
        },
      ],
    })
    expect(issueReplay.replayed).toBe(true)
    expect(issueReplay.lines).toEqual(issueResult.lines)
    expect(issueReplay.movementIds).toEqual(issueResult.movementIds)
  })

  test("receipt movements cannot be reversed from the journal", async () => {
    const [supplier] = await testDb.asAdmin((admin) =>
      admin.insert(suppliers).values({ tenantId: A.tenantId, name: "Supplier 1", active: true }).returning()
    )
    if (!supplier) throw new Error("Missing supplier")

    const { materialId, locationId1 } = await seedPrerequisites(A.tenantId)

    const p = await createPurchase(testDb.db, A, {
      supplierId: supplier.id,
      orderedAt: "2026-05-10",
      items: [
        {
          materialId,
          qty: "100",
          unit: "g",
          unitPrice: "50",
        },
      ],
    })
    await orderPurchase(testDb.db, A, p.id)

    const pDetail = await getPurchase(testDb.db, A, p.id)
    const itemId = pDetail.items[0]?.id
    if (!itemId) throw new Error("Missing item")

    const receipt = await receivePurchase(testDb.db, A, p.id, {
      idempotencyKey: `rec-test-${crypto.randomUUID()}`,
      lines: [
        {
          purchaseItemId: itemId,
          qty: "100",
          unit: "g",
          locationId: locationId1,
        },
      ],
    })

    const [receiptRow] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(purchaseReceipts).where(eq(purchaseReceipts.id, receipt.id))
    )
    if (!receiptRow) throw new Error("Missing receipt")

    const [movement] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(stockMovements).where(eq(stockMovements.groupId, receiptRow.movementGroupId))
    )
    if (!movement) throw new Error("Missing movement")

    // Attempt to reverse from journal (standalone reverseStock without outerTx)
    await expect(reverseStock(testDb.db, A, movement.id, "Reverse attempt")).rejects.toThrow(ConflictError)
    await expect(reverseStock(testDb.db, A, movement.id, "Reverse attempt")).rejects.toThrow(
      "errors.stock.reverseFromSource"
    )

    // Verify purchase item received_qty, receipt reversed_at and stock unchanged
    const pAfter = await getPurchase(testDb.db, A, p.id)
    expect(pAfter.items[0]?.receivedQty).toBe("100.000")

    const [receiptAfter] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(purchaseReceipts).where(eq(purchaseReceipts.id, receipt.id))
    )
    expect(receiptAfter?.reversedAt).toBeNull()

    const [balanceAfter] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(stockBalances).where(eq(stockBalances.materialId, materialId))
    )
    expect(balanceAfter?.onHand).toBe("100.000")
  })

  test("count adjustments cannot be reversed from the journal", async () => {
    const { materialId, locationId1 } = await seedPrerequisites(A.tenantId)

    // Initial stock opening so we have a lot and balance
    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "50",
          unitPrice: "10",
        },
      ],
    })

    const count = await startCount(testDb.db, A, { locationId: locationId1 })
    const countDetail = await getCount(testDb.db, A, count.id)
    const line = countDetail.lines[0]
    if (!line) throw new Error("Missing snapshotted line")

    await setCountedQty(testDb.db, A, count.id, line.id, "40")
    const postCountResult = await postCount(testDb.db, A, count.id)
    expect(postCountResult.groupId).not.toBeNull()
    if (!postCountResult.groupId) throw new Error("Expected non-null postCount groupId")
    const groupId = postCountResult.groupId

    const [adjMovement] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(stockMovements).where(eq(stockMovements.groupId, groupId))
    )
    if (!adjMovement) throw new Error("Missing adj movement")

    await expect(reverseStock(testDb.db, A, adjMovement.id, "Count reverse attempt")).rejects.toThrow(ConflictError)
    await expect(reverseStock(testDb.db, A, adjMovement.id, "Count reverse attempt")).rejects.toThrow(
      "errors.stock.reverseFromSource"
    )
  })

  test("receipt with another nursery's supplier is rejected", async () => {
    // Seed supplier under tenant B
    const [supplierB] = await testDb.asAdmin((admin) =>
      admin.insert(suppliers).values({ tenantId: B.tenantId, name: "Supplier B", active: true }).returning()
    )
    if (!supplierB) throw new Error("Missing supplier B")

    const { materialId, locationId1 } = await seedPrerequisites(A.tenantId)

    // Tenant A attempts to post receipt with tenant B's supplier
    await expect(
      postStock(testDb.db, A, {
        kind: "receipt",
        idempotencyKey: `rec-cross-${crypto.randomUUID()}`,
        lines: [
          {
            materialId,
            locationId: locationId1,
            qty: "10",
            supplierId: supplierB.id,
          },
        ],
      })
    ).rejects.toThrow(ValidationError)

    try {
      await postStock(testDb.db, A, {
        kind: "receipt",
        idempotencyKey: `rec-cross-${crypto.randomUUID()}`,
        lines: [
          {
            materialId,
            locationId: locationId1,
            qty: "10",
            supplierId: supplierB.id,
          },
        ],
      })
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError)
      expect((err as ValidationError).fieldErrors["lines.0.supplierId"]).toBe("errors.field.reference")
    }
  })

  test("production kinds post with batch.create only", async () => {
    const { materialId, locationId1 } = await seedPrerequisites(A.tenantId)
    const productionManagerA: TenantContext = {
      tenantId: A.tenantId,
      userId: "pm-a",
      permissions: DEFAULT_ROLES.production_manager,
    }

    // stock_manager does not have batch.create -> refused
    await expect(
      postStock(testDb.db, stockManagerA, {
        kind: "production_in",
        idempotencyKey: `prod-in-perm-${crypto.randomUUID()}`,
        lines: [
          {
            materialId,
            locationId: locationId1,
            qtyMilli: 100000n,
            costMicro: 500000n,
          },
        ],
      })
    ).rejects.toThrow(PermissionDeniedError)

    await expect(
      postStock(testDb.db, stockManagerA, {
        kind: "production_out",
        idempotencyKey: `prod-out-perm-${crypto.randomUUID()}`,
        lines: [
          {
            materialId,
            locationId: locationId1,
            qtyMilli: 100000n,
          },
        ],
      })
    ).rejects.toThrow(PermissionDeniedError)

    // production_manager has batch.create -> allowed
    const postResult = await postStock(testDb.db, productionManagerA, {
      kind: "production_in",
      idempotencyKey: `prod-in-perm-ok-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qtyMilli: 100000n,
          costMicro: 500000n,
        },
      ],
    })
    expect(postResult.groupId).toBeDefined()
    expect(postResult.movementIds).toHaveLength(1)
  })

  test("production movements cannot be reversed from the journal", async () => {
    const { materialId, locationId1 } = await seedPrerequisites(A.tenantId)
    const productionManagerA: TenantContext = {
      tenantId: A.tenantId,
      userId: "pm-a",
      permissions: DEFAULT_ROLES.production_manager,
    }

    // Post a production_in with refType "production_run"
    const inResult = await postStock(testDb.db, productionManagerA, {
      kind: "production_in",
      idempotencyKey: `prod-in-run-${crypto.randomUUID()}`,
      refType: "production_run",
      refId: crypto.randomUUID(),
      lines: [
        {
          materialId,
          locationId: locationId1,
          qtyMilli: 200000n,
          costMicro: 400000n,
        },
      ],
    })
    const mvId = inResult.movementIds[0]
    if (!mvId) throw new Error("Missing movement ID")

    // Standalone reverseStock (journal reversal) is refused with ConflictError
    await expect(reverseStock(testDb.db, A, mvId, "Journal reversal attempt")).rejects.toThrow(
      ConflictError
    )
    await expect(reverseStock(testDb.db, A, mvId, "Journal reversal attempt")).rejects.toThrow(
      "errors.stock.reverseFromSource"
    )

    // Post a production_out with refType "batch_operation"
    const outResult = await postStock(testDb.db, productionManagerA, {
      kind: "production_out",
      idempotencyKey: `prod-out-op-${crypto.randomUUID()}`,
      refType: "batch_operation",
      refId: crypto.randomUUID(),
      lines: [
        {
          materialId,
          locationId: locationId1,
          qtyMilli: 50000n,
        },
      ],
    })
    const outMvId = outResult.movementIds[0]
    if (!outMvId) throw new Error("Missing out movement ID")

    await expect(reverseStock(testDb.db, A, outMvId, "Journal reversal attempt")).rejects.toThrow(
      ConflictError
    )
    await expect(reverseStock(testDb.db, A, outMvId, "Journal reversal attempt")).rejects.toThrow(
      "errors.stock.reverseFromSource"
    )

    // Calling with outerTx succeeds (as a production manager)
    await runAsTenant(testDb.db, productionManagerA, "batch.create", async (tx) => {
      const reversed = await reverseStock(testDb.db, productionManagerA, outMvId, "Source doc reversal", tx)
      expect(reversed.groupId).toBeDefined()
    })
  })

  test("production_in creates an auto lot at the given cost", async () => {
    const { materialId, locationId1 } = await seedPrerequisites(A.tenantId)
    const productionManagerA: TenantContext = {
      tenantId: A.tenantId,
      userId: "pm-a",
      permissions: DEFAULT_ROLES.production_manager,
    }

    // 850 kg output at cost 0,588235 centime/g = 588 235 micro
    const postResult = await postStock(testDb.db, productionManagerA, {
      kind: "production_in",
      idempotencyKey: `prod-in-cost-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qtyMilli: 850000n,
          costMicro: 588235n,
        },
      ],
    })
    expect(postResult.movementIds).toHaveLength(1)
    const mvId = postResult.movementIds[0]
    if (!mvId) throw new Error("Missing movement id")

    const [mv] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(stockMovements).where(eq(stockMovements.id, mvId))
    )
    if (!mv) throw new Error("Missing movement row")
    expect(mv.type).toBe("production_in")
    expect(mv.qty).toBe("850.000")
    expect(mv.unitCost).toBe("0.588235")

    // Verify auto lot was created with the given unit cost
    const [lot] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(materialLots).where(eq(materialLots.id, mv.lotId))
    )
    if (!lot) throw new Error("Missing lot row")
    expect(lot.isAuto).toBe(true)
    expect(lot.unitCost).toBe("0.588235")
    expect(lot.lotCode).toMatch(/^AUTO-\d{8}-\d+$/)

    // Verify valuation updated with incoming cost
    const [val] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(materialValuation).where(eq(materialValuation.materialId, materialId))
    )
    if (!val) throw new Error("Missing valuation row")
    expect(val.totalQty).toBe("850.000")
    expect(val.avgUnitCost).toBe("0.588235")

    // Verify stock balance
    const [bal] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(stockBalances).where(eq(stockBalances.lotId, lot.id))
    )
    if (!bal) throw new Error("Missing balance row")
    expect(bal.onHand).toBe("850.000")
  })
})

