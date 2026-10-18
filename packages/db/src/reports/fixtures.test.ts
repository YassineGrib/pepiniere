import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest"
import { and, eq } from "drizzle-orm"

import { createTestDb } from "../client.ts"
import { getBatchCost } from "../costing/batch-cost.ts"
import {
  nurseryStock,
  careSchedules,
  nurseryStockMovements,
  qualityCheckLosses,
  qualityChecks,
} from "../schema.ts"
import { getDelivery } from "../sales/deliveries.ts"
import { getInvoice } from "../sales/invoices.ts"
import { getOrder } from "../sales/orders.ts"
import { loadCustomerBalances } from "../sales/shared.ts"
import { computeMargin } from "../sales/margin.ts"
import { PermissionDeniedError, runAsTenant } from "../tenant.ts"
import {
  algeriaDate,
  assertReportAccess,
  canReadReport,
  loadLossCauses,
  toReportTable,
  withReportTx,
} from "./shared.ts"
import { seedReportScenario } from "./test-fixtures.ts"

let testDb: Awaited<ReturnType<typeof createTestDb>>

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date("2026-12-20T10:00:00+01:00"))
})

afterAll(() => {
  vi.useRealTimers()
})

beforeEach(async () => {
  testDb = await createTestDb()
})

afterEach(async () => {
  await testDb.close()
})

describe("Report shared helpers and scenario fixture (Task 2)", () => {
  test("report scenario seeds the reconciled state", async () => {
    const scenario = await seedReportScenario(testDb)

    // 1. getBatchCost(A) total 6 668 000n, perHealthy 1 282n
    const cost = await getBatchCost(testDb.db, scenario.ctx.A, scenario.batchA.id)
    expect(cost.total).toBe(6_668_000n)
    expect(cost.perHealthy).toBe(1282n)

    // 2. bed on hand 1 200, reserved 500
    const [stock] = await testDb.asAdmin((admin) =>
      admin
        .select({ onHand: nurseryStock.onHand, reserved: nurseryStock.reserved })
        .from(nurseryStock)
        .where(
          and(
            eq(nurseryStock.tenantId, scenario.ctx.A.tenantId),
            eq(nurseryStock.batchId, scenario.batchA.id),
            eq(nurseryStock.locationId, scenario.bedLocationId)
          )
        )
    )
    expect(stock?.onHand).toBe(1200)
    expect(stock?.reserved).toBe(500)

    // 3. loadCustomerBalances 4 912 500n
    const balances = await runAsTenant(testDb.db, scenario.ctx.A, null, (tx) =>
      loadCustomerBalances(tx, scenario.ctx.A, [scenario.customerId])
    )
    expect(balances.get(scenario.customerId)?.balance).toBe(4_912_500n)

    // 4. computeMargin({ customerId }) revenue 17 550 000n, cost 5 014 800n, margin 12 535 200n
    const margin = await runAsTenant(testDb.db, scenario.ctx.A, null, (tx) =>
      computeMargin(tx, scenario.ctx.A, { customerId: scenario.customerId })
    )
    expect(margin.revenue).toBe(17_550_000n)
    expect(margin.costOfSales).toBe(5_014_800n)
    expect(margin.margin).toBe(12_535_200n)

    // 5. documents numbered and frozen as the plan describes
    const { A } = scenario.ctx
    expect(scenario.batchA.number).toBe("NUR-2026-00001")
    expect(scenario.batchB.number).toBe("NUR-2026-00002")
    expect(scenario.batchC.number).toBe("NUR-2026-00011")
    const cmd1 = await getOrder(testDb.db, A, scenario.orderIds.cmd1)
    expect(cmd1.number).toBe("CMD-2026-00001")
    expect(cmd1.orderDate).toBe("2026-12-01")
    expect(cmd1.status).toBe("delivered")
    const cmd2 = await getOrder(testDb.db, A, scenario.orderIds.cmd2)
    expect(cmd2.number).toBe("CMD-2026-00002")
    expect(cmd2.status).toBe("confirmed")
    expect(cmd2.lines[0]?.reservedQty).toBe(500)
    const bl1 = await getDelivery(testDb.db, A, scenario.deliveryIds.bl1)
    expect(bl1.number).toBe("BL-2026-00001")
    expect(bl1.items.map((i) => [i.qty, i.unitCostSnapshot])).toEqual([[2500, 1282n]])
    const bl2 = await getDelivery(testDb.db, A, scenario.deliveryIds.bl2)
    expect(bl2.number).toBe("BL-2026-00002")
    expect(bl2.items.map((i) => [i.qty, i.unitCostSnapshot])).toEqual([[1500, 1292n]])
    const invoice = await getInvoice(testDb.db, A, scenario.invoiceId)
    expect(invoice.number).toBe("FAC-2026-00001")
    expect([invoice.subtotal, invoice.tvaAmount, invoice.stampAmount, invoice.total]).toEqual([
      11_250_000n,
      0n,
      112_500n,
      11_362_500n,
    ])
    expect(invoice.dueDate).toBe("2026-12-01")

    // 6. care schedules: done (linked to a care record), late, skipped, upcoming
    const schedules = await testDb.asAdmin((admin) =>
      admin
        .select({
          type: careSchedules.type,
          dueDate: careSchedules.dueDate,
          status: careSchedules.status,
          careRecordId: careSchedules.careRecordId,
        })
        .from(careSchedules)
        .where(eq(careSchedules.batchId, scenario.batchA.id))
        .orderBy(careSchedules.dueDate)
    )
    expect(schedules.map((r) => [r.type, r.dueDate, r.status, r.careRecordId !== null])).toEqual([
      ["irrigation", "2026-12-05", "done", true],
      ["irrigation", "2026-12-10", "due", false],
      ["irrigation", "2026-12-12", "skipped", false],
      ["fertilization", "2026-12-28", "due", false],
    ])
  })

  test("report access follows the group keys", async () => {
    const scenario = await seedReportScenario(testDb)
    const { viewer, sales, wagesClerk, stockManager, accountant } = scenario.ctx

    // viewer: production/stock/sales/agronomy true, finance/workers false
    expect(canReadReport(viewer, "production")).toBe(true)
    expect(canReadReport(viewer, "stock")).toBe(true)
    expect(canReadReport(viewer, "sales")).toBe(true)
    expect(canReadReport(viewer, "agronomy")).toBe(true)
    expect(canReadReport(viewer, "finance")).toBe(false)
    expect(canReadReport(viewer, "workers")).toBe(false)
    expect(() => assertReportAccess(viewer, "finance")).toThrow(PermissionDeniedError)
    expect(() => assertReportAccess(viewer, "workers")).toThrow(PermissionDeniedError)

    // sales: sales true, finance false
    expect(canReadReport(sales, "sales")).toBe(true)
    expect(canReadReport(sales, "finance")).toBe(false)
    expect(() => assertReportAccess(sales, "finance")).toThrow(PermissionDeniedError)

    // wagesClerk: workers true
    expect(canReadReport(wagesClerk, "workers")).toBe(true)
    expect(canReadReport(wagesClerk, "production")).toBe(false)
    expect(() => assertReportAccess(wagesClerk, "production")).toThrow(PermissionDeniedError)

    // stockManager: stock true, production false
    expect(canReadReport(stockManager, "stock")).toBe(true)
    expect(canReadReport(stockManager, "production")).toBe(false)
    expect(() => assertReportAccess(stockManager, "production")).toThrow(PermissionDeniedError)

    // accountant: all true
    expect(canReadReport(accountant, "production")).toBe(true)
    expect(canReadReport(accountant, "workers")).toBe(true)
    expect(canReadReport(accountant, "stock")).toBe(true)
    expect(canReadReport(accountant, "finance")).toBe(true)
    expect(canReadReport(accountant, "sales")).toBe(true)
    expect(canReadReport(accountant, "agronomy")).toBe(true)
  })

  test("report tables flag truncation", () => {
    // 2 001 items -> 2 000 rows + truncated
    const items2001 = Array.from({ length: 2001 }, (_, i) => ({ id: i }))
    const table2001 = toReportTable(items2001)
    expect(table2001.rows.length).toBe(2000)
    expect(table2001.truncated).toBe(true)

    // 2 000 -> not truncated
    const items2000 = Array.from({ length: 2000 }, (_, i) => ({ id: i }))
    const table2000 = toReportTable(items2000)
    expect(table2000.rows.length).toBe(2000)
    expect(table2000.truncated).toBe(false)
  })

  test("loss causes by source", async () => {
    const scenario = await seedReportScenario(testDb)

    // period 2026-12-01..2026-12-31 -> [nursery drought 100]
    const filter = {
      from: "2026-12-01",
      to: "2026-12-31",
      speciesId: null,
      batchId: null,
      customerId: null,
      employeeId: null,
      materialId: null,
      supplierId: null,
    }

    const initialLosses = await runAsTenant(testDb.db, scenario.ctx.A, null, (tx) =>
      loadLossCauses(tx, scenario.ctx.A, filter)
    )
    expect(initialLosses).toEqual([
      { source: "nursery", cause: "drought", qty: 100 },
    ])

    // a return:damage loss of 20 (asAdmin movement) -> source return, cause damage, 20
    await testDb.asAdmin((admin) =>
      admin.insert(nurseryStockMovements).values({
        tenantId: scenario.ctx.A.tenantId,
        groupId: crypto.randomUUID(),
        batchId: scenario.batchA.id,
        locationId: scenario.bedLocationId,
        type: "loss",
        qty: -20,
        reason: "return:damage",
        postedAt: new Date("2026-12-15T12:00:00Z"),
        createdBy: scenario.ctx.A.userId,
      })
    )

    // a quality check with 30 pests losses approved in the period -> source quality
    const [qc] = await testDb.asAdmin((admin) =>
      admin
        .insert(qualityChecks)
        .values({
          tenantId: scenario.ctx.A.tenantId,
          batchId: scenario.batchA.id,
          checkDate: "2026-12-18",
          method: "full",
          inspected: 30,
          healthy: 0,
          weak: 0,
          rejected: 30,
          status: "approved",
          approvedBy: scenario.ctx.A.userId,
          approvedAt: new Date("2026-12-18T10:00:00Z"),
        })
        .returning()
    )
    if (!qc) throw new Error("failed to insert quality check")

    await testDb.asAdmin((admin) =>
      admin.insert(qualityCheckLosses).values({
        tenantId: scenario.ctx.A.tenantId,
        checkId: qc.id,
        cause: "pests",
        count: 30,
      })
    )

    const updatedLosses = await runAsTenant(testDb.db, scenario.ctx.A, null, (tx) =>
      loadLossCauses(tx, scenario.ctx.A, filter)
    )

    expect(updatedLosses).toEqual([
      { source: "nursery", cause: "drought", qty: 100 },
      { source: "quality", cause: "pests", qty: 30 },
      { source: "return", cause: "damage", qty: 20 },
    ])
  })

  test("withReportTx validates permissions, normalizes filter, and executes inside transaction", async () => {
    const scenario = await seedReportScenario(testDb)

    // Disallowed role throws
    await expect(
      withReportTx(testDb.db, scenario.ctx.viewer, "finance", {}, async () => "ok")
    ).rejects.toThrow(PermissionDeniedError)

    // Allowed role executes and appends filter
    const res = await withReportTx(
      testDb.db,
      scenario.ctx.accountant,
      "finance",
      { from: "2026-12-01", to: "2026-12-20" },
      async (_tx, filter) => {
        return { data: 42, receivedFrom: filter.from }
      }
    )
    expect(res.data).toBe(42)
    expect(res.filter.from).toBe("2026-12-01")
    expect(res.filter.to).toBe("2026-12-20")
  })

  test("algeriaDate returns SQL expression for timezone conversion", () => {
    const expr = algeriaDate(nurseryStockMovements.postedAt)
    expect(expr).toBeDefined()
  })
})
