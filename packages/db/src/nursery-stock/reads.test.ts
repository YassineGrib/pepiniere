import { afterEach, beforeEach, describe, expect, test } from "vitest"

import { DEFAULT_ROLES } from "@workspace/domain"

import { createTestDb } from "../client.ts"
import {
  nurseryStock,
  nurseryStockMovements,
  productionBatches,
  sachetTypes,
  stockLocations,
  tenants,
  treeSpecies,
} from "../schema.ts"
import { type TenantContext } from "../tenant.ts"
import {
  listNurseryMovements,
  listNurseryStock,
} from "./reads.ts"

let testDb: Awaited<ReturnType<typeof createTestDb>>
let A: TenantContext
let agronomistA: TenantContext

beforeEach(async () => {
  testDb = await createTestDb()
  const rows = await testDb.asAdmin((admin) =>
    admin
      .insert(tenants)
      .values([
        { name: "Pépinière A", slug: `pepiniere-a-${crypto.randomUUID()}` },
      ])
      .returning({ id: tenants.id })
  )
  const tenantA = rows[0]?.id
  if (!tenantA) throw new Error("failed to seed tenant")

  A = { tenantId: tenantA, userId: "owner-a", permissions: DEFAULT_ROLES.owner }
  agronomistA = {
    tenantId: tenantA,
    userId: "agronomist-a",
    permissions: ["care.record", "batch.create", "reports.view.agronomy"],
  }
})

afterEach(async () => {
  await testDb.close()
})

describe("nursery stock reads", () => {
  test("listNurseryStock returns balances with available figures and supports filters", async () => {
  const { batchId, speciesId, locAId, locBId } = await testDb.asAdmin(async (admin) => {
    const [species] = await admin
      .insert(treeSpecies)
      .values({
        tenantId: A.tenantId,
        nameAr: "صنوبر حلبي",
        nameFr: "Pin d'Alep",
        category: "conifere",
        active: true,
      })
      .returning({ id: treeSpecies.id })
    if (!species) throw new Error("No species")

    const [sachetType] = await admin
      .insert(sachetTypes)
      .values({
        tenantId: A.tenantId,
        code: `ST-${crypto.randomUUID().slice(0, 8)}`,
        name: "Sachet",
        active: true,
      })
      .returning({ id: sachetTypes.id })
    if (!sachetType) throw new Error("No sachetType")

    const [batch] = await admin
      .insert(productionBatches)
      .values({
        tenantId: A.tenantId,
        number: `NUR-${crypto.randomUUID().slice(0, 8)}`,
        speciesId: species.id,
        sachetTypeId: sachetType.id,
        plannedSachets: 1000,
        status: "ready",
      })
      .returning({ id: productionBatches.id })
    if (!batch) throw new Error("No batch")

    const [locA] = await admin
      .insert(stockLocations)
      .values({
        tenantId: A.tenantId,
        name: "Planche A",
        type: "growing_bed",
        active: true,
      })
      .returning({ id: stockLocations.id })
    if (!locA) throw new Error("No locA")

    const [locB] = await admin
      .insert(stockLocations)
      .values({
        tenantId: A.tenantId,
        name: "Planche B",
        type: "growing_bed",
        active: true,
      })
      .returning({ id: stockLocations.id })
    if (!locB) throw new Error("No locB")

    // Insert nursery stock balances: 500 @ A (0 reserved), 350 @ B (50 reserved)
    await admin.insert(nurseryStock).values([
      {
        tenantId: A.tenantId,
        batchId: batch.id,
        locationId: locA.id,
        onHand: 500,
        reserved: 0,
      },
      {
        tenantId: A.tenantId,
        batchId: batch.id,
        locationId: locB.id,
        onHand: 350,
        reserved: 50,
      },
    ])

    return { batchId: batch.id, speciesId: species.id, locAId: locA.id, locBId: locB.id }
  })

  // List all
  const allStock = await listNurseryStock(testDb.db, agronomistA)
  expect(allStock.length).toBe(2)

  const rowA = allStock.find((r) => r.locationId === locAId)
  expect(rowA?.onHand).toBe(500)
  expect(rowA?.reserved).toBe(0)
  expect(rowA?.available).toBe(500)
  expect(rowA?.batchStatus).toBe("ready")

  const rowB = allStock.find((r) => r.locationId === locBId)
  expect(rowB?.onHand).toBe(350)
  expect(rowB?.reserved).toBe(50)
  expect(rowB?.available).toBe(300)

  // Filter by location
  const filteredLoc = await listNurseryStock(testDb.db, agronomistA, { locationId: locAId })
  expect(filteredLoc.length).toBe(1)
  expect(filteredLoc[0]?.locationId).toBe(locAId)

  // Filter by batch
  const filteredBatch = await listNurseryStock(testDb.db, agronomistA, { batchId })
  expect(filteredBatch.length).toBe(2)

  // Filter by species
  const filteredSpecies = await listNurseryStock(testDb.db, agronomistA, { speciesId })
  expect(filteredSpecies.length).toBe(2)
})

test("listNurseryMovements returns movement logs with filters", async () => {
  const { batchId, locId } = await testDb.asAdmin(async (admin) => {
    const [species] = await admin
      .insert(treeSpecies)
      .values({
        tenantId: A.tenantId,
        nameAr: "صنوبر حلبي",
        nameFr: "Pin d'Alep",
        category: "conifere",
        active: true,
      })
      .returning({ id: treeSpecies.id })
    if (!species) throw new Error("No species")

    const [sachetType] = await admin
      .insert(sachetTypes)
      .values({
        tenantId: A.tenantId,
        code: `ST-${crypto.randomUUID().slice(0, 8)}`,
        name: "Sachet",
        active: true,
      })
      .returning({ id: sachetTypes.id })
    if (!sachetType) throw new Error("No sachetType")

    const [batch] = await admin
      .insert(productionBatches)
      .values({
        tenantId: A.tenantId,
        number: `NUR-${crypto.randomUUID().slice(0, 8)}`,
        speciesId: species.id,
        sachetTypeId: sachetType.id,
        plannedSachets: 500,
        status: "ready",
      })
      .returning({ id: productionBatches.id })
    if (!batch) throw new Error("No batch")

    const [loc] = await admin
      .insert(stockLocations)
      .values({
        tenantId: A.tenantId,
        name: "Planche A",
        type: "growing_bed",
        active: true,
      })
      .returning({ id: stockLocations.id })
    if (!loc) throw new Error("No loc")

    const groupId = crypto.randomUUID()
    await admin.insert(nurseryStockMovements).values([
      {
        tenantId: A.tenantId,
        groupId,
        batchId: batch.id,
        locationId: loc.id,
        type: "ready_in",
        qty: 500,
        refType: "quality_check",
      },
      {
        tenantId: A.tenantId,
        groupId: crypto.randomUUID(),
        batchId: batch.id,
        locationId: loc.id,
        type: "loss",
        qty: -20,
        reason: "disease",
      },
    ])

    return { batchId: batch.id, locId: loc.id }
  })

  const movements = await listNurseryMovements(testDb.db, agronomistA, { batchId })
  expect(movements.length).toBe(2)

  const locMovements = await listNurseryMovements(testDb.db, agronomistA, { locationId: locId })
  expect(locMovements.length).toBe(2)

  const lossMovements = await listNurseryMovements(testDb.db, agronomistA, { batchId, type: "loss" })
  expect(lossMovements.length).toBe(1)
  expect(lossMovements[0]?.qty).toBe(-20)
  expect(lossMovements[0]?.reason).toBe("disease")
})

test("quarantine cells show no availability", async () => {
  const { locQuarantineId } = await testDb.asAdmin(async (admin) => {
    const [species] = await admin
      .insert(treeSpecies)
      .values({
        tenantId: A.tenantId,
        nameAr: "صنوبر حلبي",
        nameFr: "Pin d'Alep",
        category: "conifere",
        active: true,
      })
      .returning({ id: treeSpecies.id })
    if (!species) throw new Error("No species")

    const [sachetType] = await admin
      .insert(sachetTypes)
      .values({
        tenantId: A.tenantId,
        code: `ST-${crypto.randomUUID().slice(0, 8)}`,
        name: "Sachet",
        active: true,
      })
      .returning({ id: sachetTypes.id })
    if (!sachetType) throw new Error("No sachetType")

    const [batch] = await admin
      .insert(productionBatches)
      .values({
        tenantId: A.tenantId,
        number: `NUR-${crypto.randomUUID().slice(0, 8)}`,
        speciesId: species.id,
        sachetTypeId: sachetType.id,
        plannedSachets: 100,
        status: "ready",
      })
      .returning({ id: productionBatches.id })
    if (!batch) throw new Error("No batch")

    const [locQuarantine] = await admin
      .insert(stockLocations)
      .values({
        tenantId: A.tenantId,
        name: "Quarantaine",
        type: "quarantine",
        active: true,
      })
      .returning({ id: stockLocations.id })
    if (!locQuarantine) throw new Error("No locQuarantine")

    await admin.insert(nurseryStock).values({
      tenantId: A.tenantId,
      batchId: batch.id,
      locationId: locQuarantine.id,
      onHand: 100,
      reserved: 0,
    })

    return { locQuarantineId: locQuarantine.id }
  })

  const stock = await listNurseryStock(testDb.db, agronomistA, { locationId: locQuarantineId })
  expect(stock.length).toBe(1)
  expect(stock[0]?.onHand).toBe(100)
  expect(stock[0]?.reserved).toBe(0)
  expect(stock[0]?.available).toBe(0)
})
})
