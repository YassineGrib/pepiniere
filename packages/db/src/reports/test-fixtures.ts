import { DEFAULT_ROLES } from "@workspace/domain"

import type { createTestDb } from "../client.ts"
import { createCatalogRecord } from "../catalogs/repository.ts"
import { cancelCareRecord, recordCare } from "../care/records.ts"
import { allocateOverhead } from "../costing/overhead.ts"
import {
  seedBatchA,
  seedCostingTenant,
  seedSownBatch,
  seedStandardNovemberExpenses,
} from "../costing/test-fixtures.ts"
import { postNurseryStock } from "../nursery-stock/posting.ts"
import { approveGerminationCount, createGerminationCount } from "../quality/germination.ts"
import { createCustomer } from "../sales/customers.ts"
import { createDelivery, dispatchDelivery } from "../sales/deliveries.ts"
import { issueInvoice } from "../sales/invoices.ts"
import { confirmOrder, createOrder } from "../sales/orders.ts"
import { recordPayment } from "../sales/payments.ts"
import { createReturn } from "../sales/returns.ts"
import {
  carePrograms,
  careProgramSteps,
  careSchedules,
  productionBatches,
  sachetTypes,
  treeSpecies,
} from "../schema.ts"
import { updatePolicy } from "../settings/policies.ts"
import type { TenantContext } from "../tenant.ts"
import type { EmployeeDetail } from "../wages/employees.ts"

export type ReportScenarioContexts = {
  A: TenantContext
  B: TenantContext
  accountant: TenantContext
  viewer: TenantContext
  sales: TenantContext
  stockManager: TenantContext
  agronomist: TenantContext
  wagesClerk: TenantContext
}

export type ScenarioBatch = { id: string; number: string }

export type ReportScenario = {
  ctx: ReportScenarioContexts
  /** NUR-2026-00001 (ready, 5 200 healthy, bed on hand 1 200 / reserved 500). */
  batchA: ScenarioBatch
  /** NUR-2026-00002 (growing, 4 000 sown, no healthy seedlings). */
  batchB: ScenarioBatch
  /** NUR-2026-00011 (closed 2026-11-10, 2 000 sown). */
  batchC: ScenarioBatch
  speciesId: string
  bedLocationId: string
  warehouseId: string
  /** 5a material ids (bags 9 900 on hand, seeds lot-tracked with `seedLotId`, fertilizer 25 kg left). */
  materials: {
    rawSoilId: string
    sievedSoilId: string
    peatId: string
    mixMId: string
    bagsId: string
    seedsId: string
    fertilizerId: string
  }
  seedLotId: string
  customerId: string
  orderIds: { cmd1: string; cmd2: string }
  deliveryIds: { bl1: string; bl2: string }
  invoiceId: string
  workers: { w1: EmployeeDetail; w2: EmployeeDetail; w3: EmployeeDetail }
  /** Tenant B ids, for "tenant B ids in filters → empty" checks. */
  tenantB: { speciesId: string; batchId: string }
}

/**
 * Seeds the end-to-end report scenario (spec §3, §6, Task 2 fixture).
 * Time should be faked to 2026-12-20 before seeding (e.g. in vitest beforeAll).
 */
export async function seedReportScenario(
  testDb: Awaited<ReturnType<typeof createTestDb>>
): Promise<ReportScenario> {
  // 1. Tenants, Batch A (Pin d'Alep), Batch B, Batch C, November expenses, overhead allocation
  const costingTenants = await seedCostingTenant(testDb)
  const { A, B, accountantA, viewerA, stockManagerA } = costingTenants

  const sales: TenantContext = {
    tenantId: A.tenantId,
    userId: "sales-a",
    permissions: DEFAULT_ROLES.sales,
  }
  const agronomist: TenantContext = {
    tenantId: A.tenantId,
    userId: "agronomist-a",
    permissions: DEFAULT_ROLES.agronomist,
  }
  const wagesClerk: TenantContext = {
    tenantId: A.tenantId,
    userId: "wages-clerk-a",
    permissions: ["wages.record"],
  }

  const fixtureA = await seedBatchA(testDb, A, { skipOverhead: true })
  const { batchA, batchB, species, sachetType, bedLocationId, w1, w2, w3 } = fixtureA

  // Batch C: 2 000 sown 2026-09-01, closed 2026-11-10
  const batchC = await seedSownBatch(testDb, A, {
    number: "NUR-2026-00011",
    sachets: 2000,
    sowDate: "2026-09-01",
    status: "closed",
    closedAt: new Date("2026-11-10T12:00:00+01:00"),
    speciesId: species.id,
    sachetTypeId: sachetType.id,
    locationId: bedLocationId,
  })

  // November expenses & allocate overhead -> A: 605 000n, B: 403 333n, C: 201 667n (A total 6 668 000n)
  await seedStandardNovemberExpenses(testDb, A)
  await allocateOverhead(testDb.db, A, { month: "2026-11" })

  // 2. Germination on A through real repositories: count 2026-10-20, full, inspected 6 000, germinated 5 400, approved
  const germ = await createGerminationCount(testDb.db, A, batchA.id, {
    date: "2026-10-20",
    method: "full",
    inspected: 6000,
    germinated: 5400,
  })
  await approveGerminationCount(testDb.db, A, germ.id)

  // 3. Nursery loss on A: postNurseryStock loss of 100 at the bed with cause drought (on hand 5 100)
  await postNurseryStock(testDb.db, A, {
    kind: "loss",
    idempotencyKey: `loss-a-${crypto.randomUUID()}`,
    batchId: batchA.id,
    locationId: bedLocationId,
    qty: 100,
    reason: "drought",
  })

  // 4. Commerce on A through the real 5b repositories (same flow as sales/ac10-11.test.ts).
  const customer = await createCustomer(testDb.db, A, {
    name: "Conservation des forêts de Blida",
    segment: "administration",
  })
  await createCatalogRecord(testDb.db, A, "price_lists", {
    segment: "administration",
    speciesId: species.id,
    ageMonths: "",
    unitPrice: "45,00",
  })

  // CMD-2026-00001 dated 2026-12-01, 4 000 @ 4 500n, confirmed → reserved on the bed (only cell)
  const order1 = await createOrder(testDb.db, A, {
    customerId: customer.id,
    orderDate: "2026-12-01",
    lines: [{ batchId: batchA.id, qty: 4000 }],
  })
  const confirmed1 = await confirmOrder(testDb.db, A, order1.id, {})
  const cmd1Line = confirmed1.lines[0]
  if (!cmd1Line) throw new Error("CMD-1 line missing")

  // BL-2026-00001: 2 500 dispatched 2026-12-01 → live snapshot 1 282n
  const bl1 = await createDelivery(testDb.db, A, {
    orderId: order1.id,
    deliveryDate: "2026-12-01",
    items: [{ itemId: cmd1Line.id, locationId: bedLocationId, qty: 2500 }],
  })
  const bl1Dispatched = await dispatchDelivery(testDb.db, A, bl1.id, { dispatchDate: "2026-12-01" })
  const bl1ItemId = bl1Dispatched.items[0]?.id
  if (!bl1ItemId) throw new Error("BL-1 item missing")

  // BL-2026-00002 must freeze 1 292n while batch A ends at 6 668 000n (plan Task 2 step 4 + Task 3c).
  // The real dispatch always snapshots the live unit cost, so the live cost is raised for the
  // dispatch only: a fertilization of 1 700 g (30 centimes/g = 51 000n) on A alone on 2026-12-02
  // (6 719 000n / 5 200 = 1 292n), then the care record is cancelled after BL-2 (cost back to
  // 6 668 000n; the stock movement is reversed, net fertilizer consumption in December is 0).
  const bumpCare = await recordCare(testDb.db, A, {
    idempotencyKey: `report-bump-${crypto.randomUUID()}`,
    recordDate: "2026-12-02",
    type: "fertilization",
    batchIds: [batchA.id],
    materials: [
      { materialId: fixtureA.materials.fertilizerId, locationId: fixtureA.warehouseId, qty: "1700", unit: "g" },
    ],
  })

  // BL-2026-00002: 1 500 dispatched 2026-12-05 → live snapshot 1 292n; CMD-1 delivered
  const bl2 = await createDelivery(testDb.db, A, {
    orderId: order1.id,
    deliveryDate: "2026-12-05",
    items: [{ itemId: cmd1Line.id, locationId: bedLocationId, qty: 1500 }],
  })
  await dispatchDelivery(testDb.db, A, bl2.id, { dispatchDate: "2026-12-05" })
  await cancelCareRecord(testDb.db, A, bumpCare.id, "saisie de test annulée")

  // FAC-2026-00001 for BL-1, cash, 2026-12-01, stamp 1 % → 11 250 000n / 0n / 112 500n / 11 362 500n
  await updatePolicy(testDb.db, A, "sales.stamp_duty", {
    enabled: true,
    rateBp: 100,
    minCentimes: 500,
    maxCentimes: 1_000_000,
  })
  const invoice = await issueInvoice(testDb.db, A, {
    deliveryId: bl1.id,
    invoiceDate: "2026-12-01",
    paymentTerms: "cash",
  })

  // Payment 60 000,00 DA on 2026-12-01, auto-allocated to FAC-1
  await recordPayment(testDb.db, A, {
    customerId: customer.id,
    payDate: "2026-12-01",
    amount: "60 000,00",
    method: "bank",
  })

  // Return of 100 plants from BL-1 on 2026-12-10, policy stock, back to the bed, default credit 450 000n
  await updatePolicy(testDb.db, A, "sales.returns_go_to", "stock")
  await createReturn(testDb.db, A, {
    deliveryId: bl1.id,
    returnDate: "2026-12-10",
    reason: "Plants excédentaires",
    items: [{ deliveryItemId: bl1ItemId, qty: 100, locationId: bedLocationId }],
  })

  // CMD-2026-00002 dated 2026-12-15, 500 @ 4 500n confirmed and reserved on the bed
  const order2 = await createOrder(testDb.db, A, {
    customerId: customer.id,
    orderDate: "2026-12-15",
    lines: [{ batchId: batchA.id, qty: 500 }],
  })
  await confirmOrder(testDb.db, A, order2.id, {})

  // 5. Care schedules on A (direct inserts: one care program with one step per type)
  const [program] = await testDb.asAdmin((admin) =>
    admin
      .insert(carePrograms)
      .values({
        tenantId: A.tenantId,
        name: "Programme Soins",
        speciesId: species.id,
        growthStage: "growing",
      })
      .returning()
  )
  if (!program) throw new Error("failed to insert care program")

  const steps = await testDb.asAdmin((admin) =>
    admin
      .insert(careProgramSteps)
      .values([
        { tenantId: A.tenantId, programId: program.id, position: 1, type: "irrigation", startDay: 1 },
        { tenantId: A.tenantId, programId: program.id, position: 2, type: "fertilization", startDay: 1 },
      ])
      .returning()
  )
  const stepIrrigation = steps[0]
  const stepFertilization = steps[1]
  if (!stepIrrigation || !stepFertilization) {
    throw new Error("failed to insert care program steps")
  }

  const schedules = await testDb.asAdmin((admin) =>
    admin
      .insert(careSchedules)
      .values([
        {
          tenantId: A.tenantId,
          batchId: batchA.id,
          programId: program.id,
          stepId: stepIrrigation.id,
          type: "irrigation",
          dueDate: "2026-12-05",
          status: "due",
          createdBy: A.userId,
        },
        {
          tenantId: A.tenantId,
          batchId: batchA.id,
          programId: program.id,
          stepId: stepIrrigation.id,
          type: "irrigation",
          dueDate: "2026-12-10",
          status: "due",
          createdBy: A.userId,
        },
        {
          tenantId: A.tenantId,
          batchId: batchA.id,
          programId: program.id,
          stepId: stepIrrigation.id,
          type: "irrigation",
          dueDate: "2026-12-12",
          status: "skipped",
          skipReason: "pluie",
          createdBy: A.userId,
        },
        {
          tenantId: A.tenantId,
          batchId: batchA.id,
          programId: program.id,
          stepId: stepFertilization.id,
          type: "fertilization",
          dueDate: "2026-12-28",
          status: "due",
          createdBy: A.userId,
        },
      ])
      .returning({ id: careSchedules.id })
  )
  const irrigationDone = schedules[0]
  if (!irrigationDone) throw new Error("failed to insert care schedules")

  // The 2026-12-05 irrigation is done through the real care record (no material, no labour: cost 0)
  await recordCare(testDb.db, A, {
    idempotencyKey: `report-irrigation-${crypto.randomUUID()}`,
    recordDate: "2026-12-05",
    type: "irrigation",
    batchIds: [batchA.id],
    waterLitres: "100",
    taskIds: [irrigationDone.id],
  })

  // 6. Tenant B: one species and one empty batch only
  const tenantB = await testDb.asAdmin(async (admin) => {
    const [speciesB] = await admin
      .insert(treeSpecies)
      .values({ tenantId: B.tenantId, nameFr: "Eucalyptus", nameAr: "كينا", category: "feuillu" })
      .returning({ id: treeSpecies.id })
    if (!speciesB) throw new Error("failed to insert species for tenant B")

    const [sachetTypeB] = await admin
      .insert(sachetTypes)
      .values({ tenantId: B.tenantId, code: "STD-B", name: "Standard B" })
      .returning({ id: sachetTypes.id })
    if (!sachetTypeB) throw new Error("failed to insert sachet type for tenant B")

    const [batchBRow] = await admin
      .insert(productionBatches)
      .values({
        tenantId: B.tenantId,
        number: "NUR-2026-00001",
        speciesId: speciesB.id,
        sachetTypeId: sachetTypeB.id,
        plannedSachets: 1000,
        status: "draft",
        createdBy: B.userId,
      })
      .returning({ id: productionBatches.id })
    if (!batchBRow) throw new Error("failed to insert batch for tenant B")
    return { speciesId: speciesB.id, batchId: batchBRow.id }
  })

  return {
    ctx: {
      A,
      B,
      accountant: accountantA,
      viewer: viewerA,
      sales,
      stockManager: stockManagerA,
      agronomist,
      wagesClerk,
    },
    batchA: { id: batchA.id, number: batchA.number },
    batchB: { id: batchB.id, number: batchB.number },
    batchC: { id: batchC.id, number: batchC.number },
    speciesId: species.id,
    bedLocationId,
    warehouseId: fixtureA.warehouseId,
    materials: fixtureA.materials,
    seedLotId: fixtureA.seedLot.id,
    customerId: customer.id,
    orderIds: { cmd1: order1.id, cmd2: order2.id },
    deliveryIds: { bl1: bl1.id, bl2: bl2.id },
    invoiceId: invoice.id,
    workers: { w1, w2, w3 },
    tenantB,
  }
}
