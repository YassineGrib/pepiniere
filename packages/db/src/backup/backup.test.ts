import { afterAll, beforeAll, describe, expect, test, vi } from "vitest"
import { sql } from "drizzle-orm"

import { createTestDb } from "../client.ts"
import { customers } from "../schema.ts"
import { runAsTenant, type TenantContext } from "../tenant.ts"
import { getBatchCost } from "../costing/batch-cost.ts"
import {
  seedBatchA,
  seedSownBatch,
  seedStandardNovemberExpenses,
} from "../costing/test-fixtures.ts"
import { allocateOverhead } from "../costing/overhead.ts"
import {
  scenarioA,
  seedConfirmedOrder,
  seedDispatchedDelivery,
  seedIssuedInvoice,
} from "../sales/test-fixtures.ts"
import { runReconciliation, reconciliationMismatches } from "./reconcile.ts"

describe("AC-15 backup and restore", () => {
  let sourceDb: Awaited<ReturnType<typeof createTestDb>>
  let restoredDb: Awaited<ReturnType<typeof createTestDb>>
  let tenantB: TenantContext
  let batchAIdTenantB: string
  let sourceRecon: Record<string, unknown[]>
  let restoredRecon: Record<string, unknown[]>

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date("2026-12-15T10:00:00Z"))

    // 1. Create source database
    sourceDb = await createTestDb()

    // 2. Seed scenario A on tenant A + 1 dispatched delivery + 1 issued invoice
    const scen = await scenarioA(sourceDb)
    tenantB = scen.B

    const locPlancheA = scen.batch.locations["Planche A"]
    if (!locPlancheA) throw new Error("Planche A location not found")

    const order = await seedConfirmedOrder(sourceDb, scen.A, {
      customerId: scen.customer.id,
      lines: [
        {
          batchId: scen.batch.batchId,
          qty: 1000,
          unitPrice: 4500n,
          reserve: [{ locationId: locPlancheA, qty: 1000 }],
        },
      ],
    })

    const itemId = order.itemIds[0]
    if (!itemId) throw new Error("Order item not found")

    const del = await seedDispatchedDelivery(sourceDb, scen.A, {
      orderId: order.orderId,
      date: "2026-10-18",
      items: [
        {
          itemId,
          locationId: locPlancheA,
          qty: 500,
          unitCost: 1282n,
        },
      ],
    })

    await seedIssuedInvoice(sourceDb, scen.A, {
      deliveryId: del.deliveryId,
      invoiceDate: "2026-10-18",
      paymentTerms: "cash",
      totals: {
        subtotal: 2_250_000n,
        tvaAmount: 0n,
        stampAmount: 0n,
        total: 2_250_000n,
      },
    })

    // 3. Seed Batch A on second tenant (tenant B) with real November allocation
    const fixtureB = await seedBatchA(sourceDb, scen.B, { skipOverhead: true })
    batchAIdTenantB = fixtureB.batchA.id

    await seedSownBatch(sourceDb, scen.B, {
      number: "NUR-2026-00011",
      sachets: 2000,
      sowDate: "2026-09-01",
      status: "closed",
      closedAt: new Date("2026-11-10T12:00:00+01:00"),
    })

    await seedStandardNovemberExpenses(sourceDb, scen.B)
    await allocateOverhead(sourceDb.db, scen.B, { month: "2026-11" })

    // 4. Dump source database
    const dumpBlob = await sourceDb.dump()

    // 5. Restore into fresh test database
    restoredDb = await createTestDb({ loadDataDir: dumpBlob })

    // 6. Run reconciliation on both as superuser (asAdmin)
    sourceRecon = await sourceDb.asAdmin((admin) => runReconciliation(admin))
    restoredRecon = await restoredDb.asAdmin((admin) => runReconciliation(admin))
  })

  afterAll(async () => {
    if (sourceDb) await sourceDb.close()
    if (restoredDb) await restoredDb.close()
    vi.useRealTimers()
  })

  test("restored backup reconciles", async () => {
    expect(restoredRecon).toEqual(sourceRecon)

    const mismatches = reconciliationMismatches(restoredRecon)
    expect(mismatches).toEqual([])

    const cost = await getBatchCost(restoredDb.db, tenantB, batchAIdTenantB)
    expect(cost.total).toBe(6_668_000n)
  })

  test("restored backup keeps isolation and journals", async () => {
    // Tenant B owner sees 0 customers (tenant A customer is isolated by RLS)
    const bCustomers = await runAsTenant(restoredDb.db, tenantB, null, async (tx) => {
      return tx.select().from(customers)
    })
    expect(bCustomers).toHaveLength(0)

    // Grants survive the restore: the app role still cannot update the append-only payments
    const denied = await restoredDb.db.execute(sql`update customer_payments set amount = 9999`).then(
      () => null,
      (err: unknown) => err as Error & { cause?: Error }
    )
    expect(denied?.cause?.message ?? denied?.message).toMatch(/permission denied/)

    // rls_tables and triggers lists identical
    expect(restoredRecon["rls_tables"]).toEqual(sourceRecon["rls_tables"])
    expect(restoredRecon["triggers"]).toEqual(sourceRecon["triggers"])
    const rlsCount = (restoredRecon["rls_tables"] as unknown[])?.length ?? 0
    const triggerCount = (restoredRecon["triggers"] as unknown[])?.length ?? 0
    expect(rlsCount).toBeGreaterThan(0)
    expect(triggerCount).toBeGreaterThan(0)
  })
})
