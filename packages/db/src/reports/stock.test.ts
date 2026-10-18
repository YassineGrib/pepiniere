import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest"
import { eq } from "drizzle-orm"

import { createTestDb } from "../client.ts"
import { materials, materialLots } from "../schema.ts"
import { seedCostingTenant } from "../costing/test-fixtures.ts"
import { createCatalogRecord } from "../catalogs/repository.ts"
import { createPurchase, getPurchase } from "../purchasing/repository.ts"
import { receivePurchase } from "../purchasing/receiving.ts"
import { PermissionDeniedError } from "../tenant.ts"
import { getStockReport } from "./stock.ts"
import { seedReportScenario, type ReportScenario } from "./test-fixtures.ts"

let testDb: Awaited<ReturnType<typeof createTestDb>>
let scenario: ReportScenario

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date("2026-12-20T10:00:00+01:00"))
})

afterAll(() => {
  vi.useRealTimers()
})

beforeEach(async () => {
  testDb = await createTestDb()
  scenario = await seedReportScenario(testDb)
})

afterEach(async () => {
  await testDb.close()
})

describe("Task 3b: Stock Report (getStockReport)", () => {
  test("balances and valuation", async () => {
    // Owner report
    const ownerReport = await getStockReport(testDb.db, scenario.ctx.A, {})
    expect(ownerReport.valuesVisible).toBe(true)
    expect(typeof ownerReport.totalValue).toBe("bigint")

    const ownerBags = ownerReport.balances.rows.find(
      (r) => r.materialId === scenario.materials.bagsId
    )
    expect(ownerBags).toBeDefined()
    expect(ownerBags?.qty).toBe("9900.000")
    expect(ownerBags?.value).toBe(1_485_000n)
    expect(ownerBags?.low).toBe(false)

    // Stock manager report
    const smReport = await getStockReport(testDb.db, scenario.ctx.stockManager, {})
    expect(smReport.valuesVisible).toBe(true)
    const smBags = smReport.balances.rows.find(
      (r) => r.materialId === scenario.materials.bagsId
    )
    expect(smBags?.qty).toBe("9900.000")
    expect(smBags?.value).toBe(1_485_000n)

    // Viewer report: values hidden
    const viewerReport = await getStockReport(testDb.db, scenario.ctx.viewer, {})
    expect(viewerReport.valuesVisible).toBe(false)
    expect("totalValue" in viewerReport).toBe(false)

    const viewerBags = viewerReport.balances.rows.find(
      (r) => r.materialId === scenario.materials.bagsId
    )
    expect(viewerBags).toBeDefined()
    expect(viewerBags?.qty).toBe("9900.000")
    expect("value" in (viewerBags ?? {})).toBe(false)
  })

  test("most consumed materials", async () => {
    // Period 2026-10-01..2026-11-30: bags 10 100 (6 100 + 4 000), fertilizer 25 kg
    const report = await getStockReport(testDb.db, scenario.ctx.A, {
      from: "2026-10-01",
      to: "2026-11-30",
    })

    const bags = report.consumption.rows.find(
      (r) => r.materialId === scenario.materials.bagsId
    )
    expect(bags).toBeDefined()
    expect(bags?.qtyOut).toBe("10100.000")
    expect(bags?.movements).toBe(2)
    expect(bags?.value).toBe(1_515_000n)

    const fert = report.consumption.rows.find(
      (r) => r.materialId === scenario.materials.fertilizerId
    )
    expect(fert).toBeDefined()
    expect(fert?.qtyOut).toBe("25000.000")
    expect(fert?.movements).toBe(1)
    expect(fert?.value).toBe(750_000n)

    // December: bump fertilization of 1 700 g was posted then reversed -> net 0
    const decReport = await getStockReport(testDb.db, scenario.ctx.A, {
      from: "2026-12-01",
      to: "2026-12-31",
    })
    const decFert = decReport.consumption.rows.find(
      (r) => r.materialId === scenario.materials.fertilizerId
    )
    expect(decFert).toBeUndefined()
  })

  test("movements by lot", async () => {
    const report = await getStockReport(testDb.db, scenario.ctx.A, {
      from: "2026-10-01",
      to: "2026-12-31",
      materialId: scenario.materials.seedsId,
    })

    // 5a fixture material names carry a uuid suffix ("Seeds Pin d'Alep-<uuid>"): compare with the stored name
    const [seeds] = await testDb.asAdmin((admin) =>
      admin
        .select({ name: materials.name })
        .from(materials)
        .where(eq(materials.id, scenario.materials.seedsId))
    )
    expect(seeds?.name.startsWith("Seeds Pin d'Alep")).toBe(true)

    // opening 2 000 (posted 2026-12-20), then the sowing issues of B (2026-11-16) and A (2026-10-06) dated by their operations
    expect(report.movements.rows.map((m) => m.date)).toEqual(["2026-12-20", "2026-11-16", "2026-10-06"])
    for (const m of report.movements.rows) {
      expect(m.materialName).toBe(seeds?.name)
      expect(m.lotCode).toBe("PIN-LOT-01")
    }

    // Verify ordering is newest first
    for (let i = 1; i < report.movements.rows.length; i++) {
      const prev = report.movements.rows[i - 1]
      const curr = report.movements.rows[i]
      if (prev && curr) {
        expect(prev.date >= curr.date).toBe(true)
      }
    }
  })

  test("purchases by supplier", async () => {
    // Separate tenant via seedCostingTenant
    const tenants = await seedCostingTenant(testDb)
    const { A, viewerA } = tenants

    const supplier = await createCatalogRecord(testDb.db, A, "suppliers", {
      name: "Sarl Agro-Sahel",
    })
    const mat = await createCatalogRecord(testDb.db, A, "materials", {
      name: "Bags",
      category: "bag",
      baseUnit: "unit",
      tracksLots: false,
      tracksExpiry: false,
    })
    const loc = await createCatalogRecord(testDb.db, A, "stock_locations", {
      name: "Warehouse",
      type: "warehouse",
    })

    const purchase = await createPurchase(testDb.db, A, {
      supplierId: supplier.id,
      orderedAt: "2026-11-02",
      items: [{ materialId: mat.id, qty: "1000", unitPrice: "1,60" }],
    })

    const detail = await getPurchase(testDb.db, A, purchase.id)
    const firstItem = detail.items[0]
    if (!firstItem) throw new Error("Purchase item missing")

    await receivePurchase(testDb.db, A, purchase.id, {
      idempotencyKey: `rcv-${crypto.randomUUID()}`,
      receiveNow: true,
      lines: [
        {
          purchaseItemId: firstItem.id,
          qty: "1000",
          locationId: loc.id,
        },
      ],
    })

    // Owner checks report
    const report = await getStockReport(testDb.db, A, {
      from: "2026-11-01",
      to: "2026-11-30",
    })

    const row = report.purchases.rows.find((r) => r.supplierId === supplier.id)
    expect(row).toBeDefined()
    expect(row?.supplierName).toBe("Sarl Agro-Sahel")
    expect(row?.purchases).toBe(1)
    expect(row?.lastOrderedAt).toBe("2026-11-02")
    expect(row?.ordered).toBe(160_000n)
    expect(row?.received).toBe(160_000n)

    // Viewer sees the supplier row without amounts
    const viewerRep = await getStockReport(testDb.db, viewerA, {
      from: "2026-11-01",
      to: "2026-11-30",
    })
    const vRow = viewerRep.purchases.rows.find((r) => r.supplierId === supplier.id)
    expect(vRow).toBeDefined()
    expect(vRow?.supplierName).toBe("Sarl Agro-Sahel")
    expect(vRow?.purchases).toBe(1)
    expect("ordered" in (vRow ?? {})).toBe(false)
    expect("received" in (vRow ?? {})).toBe(false)
  })

  test("low stock and expiring lots", async () => {
    // Set minStock on bags to 10 000
    await testDb.asAdmin((admin) =>
      admin
        .update(materials)
        .set({ minStock: 10000 })
        .where(eq(materials.id, scenario.materials.bagsId))
    )

    // Set seed lot expiry to 2027-01-10 (on 2026-12-20, diff is 21 days)
    await testDb.asAdmin((admin) =>
      admin
        .update(materialLots)
        .set({ expiryDate: "2027-01-10" })
        .where(eq(materialLots.id, scenario.seedLotId))
    )

    const report = await getStockReport(testDb.db, scenario.ctx.A, {})

    // Low stock
    const lowBag = report.lowStock.rows.find(
      (r) => r.materialId === scenario.materials.bagsId
    )
    expect(lowBag).toBeDefined()
    expect(lowBag?.qty).toBe("9900.000")
    expect(lowBag?.minStock).toBe("10000.000")

    // Expiring lots
    const expLot = report.expiringLots.rows.find(
      (r) => r.lotId === scenario.seedLotId
    )
    expect(expLot).toBeDefined()
    expect(expLot?.daysLeft).toBe(21)
    expect(expLot?.expiresOn).toBe("2027-01-10")
    expect(expLot?.lotCode).toBe("PIN-LOT-01")
  })

  test("stock report needs reports.view.stock", async () => {
    await expect(
      getStockReport(testDb.db, scenario.ctx.sales, {})
    ).rejects.toThrow(PermissionDeniedError)

    const tenantBReport = await getStockReport(testDb.db, scenario.ctx.B, {})
    expect(tenantBReport.balances.rows).toEqual([])
    expect(tenantBReport.consumption.rows).toEqual([])
    expect(tenantBReport.movements.rows).toEqual([])
    expect(tenantBReport.purchases.rows).toEqual([])
    expect(tenantBReport.lowStock.rows).toEqual([])
    expect(tenantBReport.expiringLots.rows).toEqual([])
    expect(tenantBReport.totalValue).toBe(0n)
  })
})
