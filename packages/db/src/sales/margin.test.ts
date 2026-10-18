import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest"

import { createTestDb } from "../client.ts"
import { PermissionDeniedError, runAsTenant, type TenantContext } from "../tenant.ts"
import { computeMargin, getOrderMargin } from "./margin.ts"
import { createReturn } from "./returns.ts"
import {
  scenarioA,
  seedConfirmedOrder,
  seedDispatchedDelivery,
  type ScenarioAContext,
} from "./test-fixtures.ts"

let testDb: Awaited<ReturnType<typeof createTestDb>>
let actors: ScenarioAContext
let A: TenantContext
let sales: TenantContext
let accountant: TenantContext

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date("2026-12-15T10:00:00Z"))
})

afterAll(() => {
  vi.useRealTimers()
})

beforeEach(async () => {
  testDb = await createTestDb()
  const base = await scenarioA(testDb)
  actors = base
  A = base.A
  sales = base.sales
  accountant = base.accountant
})

afterEach(async () => {
  await testDb.close()
})

describe("DB — sales margin", () => {
  test("AC-11 margin with two snapshots", async () => {
    const locA = actors.batch.locations["Planche A"]
    const locB = actors.batch.locations["Planche B"]
    if (!locA || !locB) throw new Error("locations not found")

    const { orderId, itemIds } = await seedConfirmedOrder(testDb, A, {
      customerId: actors.customer.id,
      number: "CMD-2026-00001",
      lines: [
        {
          batchId: actors.batch.batchId,
          qty: 4000,
          unitPrice: 4500n,
          reserve: [
            { locationId: locA, qty: 3000 },
            { locationId: locB, qty: 1000 },
          ],
        },
      ],
    })

    const itemId = itemIds[0]
    if (!itemId) throw new Error("sales item not found")

    await seedDispatchedDelivery(testDb, A, {
      orderId,
      number: "BL-2026-00001",
      date: "2026-12-01",
      items: [
        {
          itemId,
          locationId: locA,
          qty: 2500,
          unitCost: 1282n,
        },
      ],
    })

    await seedDispatchedDelivery(testDb, A, {
      orderId,
      number: "BL-2026-00002",
      date: "2026-12-05",
      items: [
        {
          itemId,
          locationId: locB,
          qty: 1500,
          unitCost: 1292n,
        },
      ],
    })

    const marginResult = await getOrderMargin(testDb.db, accountant, orderId)
    expect(marginResult.revenue).toBe(18000000n)
    expect(marginResult.costOfSales).toBe(5143000n)
    expect(marginResult.margin).toBe(12857000n)

    expect(marginResult.lines).toHaveLength(1)
    expect(marginResult.lines[0]?.batchNumber).toBe("NUR-2026-00012")
    expect(marginResult.lines[0]?.soldQty).toBe(4000)
    expect(marginResult.lines[0]?.revenue).toBe(18000000n)
    expect(marginResult.lines[0]?.costOfSales).toBe(5143000n)

    const computed = await runAsTenant(testDb.db, A, null, (tx) =>
      computeMargin(tx, A, { orderId })
    )
    expect(computed.revenue).toBe(18000000n)
    expect(computed.costOfSales).toBe(5143000n)
    expect(computed.margin).toBe(12857000n)
  })

  test("returns lower revenue and cost", async () => {
    const locA = actors.batch.locations["Planche A"]
    const locB = actors.batch.locations["Planche B"]
    const locQ = actors.batch.locations["Quarantaine"]
    if (!locA || !locB || !locQ) throw new Error("locations not found")

    const { orderId, itemIds } = await seedConfirmedOrder(testDb, A, {
      customerId: actors.customer.id,
      number: "CMD-2026-00001",
      lines: [
        {
          batchId: actors.batch.batchId,
          qty: 4000,
          unitPrice: 4500n,
          reserve: [
            { locationId: locA, qty: 3000 },
            { locationId: locB, qty: 1000 },
          ],
        },
      ],
    })

    const itemId = itemIds[0]
    if (!itemId) throw new Error("sales item not found")

    const { deliveryId: del1Id, deliveryItemIds: del1ItemIds } =
      await seedDispatchedDelivery(testDb, A, {
        orderId,
        number: "BL-2026-00001",
        date: "2026-12-01",
        items: [
          {
            itemId,
            locationId: locA,
            qty: 2500,
            unitCost: 1282n,
          },
        ],
      })

    const delItem1Id = del1ItemIds[0]
    if (!delItem1Id) throw new Error("delivery item id not found")

    await seedDispatchedDelivery(testDb, A, {
      orderId,
      number: "BL-2026-00002",
      date: "2026-12-05",
      items: [
        {
          itemId,
          locationId: locB,
          qty: 1500,
          unitCost: 1292n,
        },
      ],
    })

    await createReturn(testDb.db, sales, {
      deliveryId: del1Id,
      returnDate: "2026-12-06",
      reason: "Retour de 100 plants",
      // Default policy sales.returns_go_to = quality_review: returns land in quarantine
      items: [{ deliveryItemId: delItem1Id, qty: 100, locationId: locQ }],
    })

    const marginResult = await getOrderMargin(testDb.db, accountant, orderId)
    expect(marginResult.revenue).toBe(17550000n)
    expect(marginResult.costOfSales).toBe(5014800n)
    expect(marginResult.margin).toBe(12535200n)

    const computed = await runAsTenant(testDb.db, A, null, (tx) =>
      computeMargin(tx, A, { orderId })
    )
    expect(computed.revenue).toBe(17550000n)
    expect(computed.costOfSales).toBe(5014800n)
    expect(computed.margin).toBe(12535200n)
  })

  test("margin needs finance permission", async () => {
    const { orderId } = await seedConfirmedOrder(testDb, A, {
      customerId: actors.customer.id,
      number: "CMD-2026-00001",
      lines: [{ batchId: actors.batch.batchId, qty: 100, unitPrice: 4500n }],
    })

    await expect(getOrderMargin(testDb.db, sales, orderId)).rejects.toThrow(
      PermissionDeniedError
    )

    const ok = await getOrderMargin(testDb.db, accountant, orderId)
    expect(ok.revenue).toBe(0n)
    expect(ok.costOfSales).toBe(0n)
    expect(ok.margin).toBe(0n)
  })
})
