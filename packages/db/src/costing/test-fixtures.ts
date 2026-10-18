import { and, eq } from "drizzle-orm"

import { DEFAULT_ROLES } from "@workspace/domain"

import type { createTestDb } from "../client.ts"
import {
  batchOperations,
  materialLots,
  materials,
  overheadAllocationLines,
  overheadMonths,
  productionBatches,
  productionRuns,
  sachetTypes,
  seedProfiles,
  soilRecipeItems,
  soilRecipes,
  stockLocations,
  tenants,
  treeSpecies,
  wageRules,
} from "../schema.ts"
import type { TenantContext } from "../tenant.ts"
import { createEmployee } from "../wages/employees.ts"
import { postStock } from "../stock/posting.ts"
import { createMixingRun, createSievingRun } from "../production/runs.ts"
import { createBatch, finishProduction, planBatch } from "../production/batches.ts"
import { addFilling, addSowing } from "../production/operations.ts"
import { recordCare } from "../care/records.ts"
import { approveQualityCheck, createQualityCheck } from "../quality/checks.ts"
import { updatePolicy } from "../settings/policies.ts"
import { createExpense, reverseExpense } from "./expenses.ts"

export async function seedMaterial(
  db: Awaited<ReturnType<typeof createTestDb>>,
  tenantId: string,
  name: string,
  category: string,
  baseUnit = "g",
  tracksLots = false
): Promise<string> {
  return db.asAdmin(async (admin) => {
    const [mat] = await admin
      .insert(materials)
      .values({
        tenantId,
        name: `${name}-${crypto.randomUUID()}`,
        category,
        baseUnit,
        tracksLots,
      })
      .returning({ id: materials.id })
    if (!mat) throw new Error("Failed to seed material")
    return mat.id
  })
}

export async function seedLocation(
  db: Awaited<ReturnType<typeof createTestDb>>,
  tenantId: string,
  name: string,
  type = "warehouse"
): Promise<string> {
  return db.asAdmin(async (admin) => {
    const [loc] = await admin
      .insert(stockLocations)
      .values({
        tenantId,
        name: `${name}-${crypto.randomUUID()}`,
        type,
      })
      .returning({ id: stockLocations.id })
    if (!loc) throw new Error("Failed to seed location")
    return loc.id
  })
}

export async function seedRule(
  db: Awaited<ReturnType<typeof createTestDb>>,
  tenantId: string,
  task: string,
  basis: string,
  rateCentimes: bigint,
  payOn = "produced"
) {
  return db.asAdmin(async (admin) => {
    const [row] = await admin
      .insert(wageRules)
      .values({
        tenantId,
        task,
        basis,
        rate: rateCentimes,
        payOn,
      })
      .returning()
    if (!row) throw new Error("Failed to seed wage rule")
    return row
  })
}

export async function seedCostingTenant(dbHandle: Awaited<ReturnType<typeof createTestDb>>) {
  const rows = await dbHandle.asAdmin((admin) =>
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

  const A: TenantContext = {
    tenantId: tenantA,
    userId: "owner-a",
    permissions: DEFAULT_ROLES.owner,
  }
  const B: TenantContext = {
    tenantId: tenantB,
    userId: "owner-b",
    permissions: DEFAULT_ROLES.owner,
  }
  const pmA: TenantContext = {
    tenantId: tenantA,
    userId: "pm-a",
    permissions: DEFAULT_ROLES.production_manager,
  }
  const viewerA: TenantContext = {
    tenantId: tenantA,
    userId: "viewer-a",
    permissions: DEFAULT_ROLES.viewer,
  }
  const accountantA: TenantContext = {
    tenantId: tenantA,
    userId: "accountant-a",
    permissions: DEFAULT_ROLES.accountant,
  }
  const stockManagerA: TenantContext = {
    tenantId: tenantA,
    userId: "stock-manager-a",
    permissions: DEFAULT_ROLES.stock_manager,
  }

  return {
    A,
    B,
    pmA,
    viewerA,
    accountantA,
    stockManagerA,
    roles: {
      owner: A,
      accountant: accountantA,
      stockManager: stockManagerA,
      productionManager: pmA,
      viewer: viewerA,
    },
  }
}

/**
 * Fixture for the full batch A (spec §4.2, §4.4, §4.5, Review Focus 2, plan Task 3b).
 * Sets up opening stock, piece workers, wage rules, sieving S, mixing M,
 * batch A (filling, sowing, finish production), batch B, care record (fertilization on A+B),
 * two approved quality checks on A, and an allocated overhead month row for November.
 */
export async function seedBatchA(
  dbHandle: Awaited<ReturnType<typeof createTestDb>>,
  ctx: TenantContext,
  options?: { skipOverhead?: boolean }
) {
  const tenantId = ctx.tenantId

  // Species & sachet type & seed profile
  const [species] = await dbHandle.asAdmin((admin) =>
    admin
      .insert(treeSpecies)
      .values({
        tenantId,
        category: "conifere",
        nameFr: "Pin d'Alep",
        nameAr: "صنوبر حلبي",
      })
      .returning()
  )
  if (!species) throw new Error("Failed to seed species")

  const [sachetType] = await dbHandle.asAdmin((admin) =>
    admin
      .insert(sachetTypes)
      .values({
        tenantId,
        code: `S-${crypto.randomUUID().slice(0, 6)}`,
        name: "Sachet Standard",
      })
      .returning()
  )
  if (!sachetType) throw new Error("Failed to seed sachet type")

  await dbHandle.asAdmin((admin) =>
    admin.insert(seedProfiles).values({
      tenantId,
      speciesId: species.id,
      seedsPerKg: 15_000,
      seedsPerSachet: 2,
      pretreatment: "soak",
      thinningRule: "keep_one",
      germinationDays: 14,
    })
  )

  // Locations
  const warehouseId = await seedLocation(dbHandle, tenantId, "Warehouse", "warehouse")
  const bedLocationId = await seedLocation(dbHandle, tenantId, "Planche A", "bed")

  // Materials
  const rawSoilId = await seedMaterial(dbHandle, tenantId, "Raw Soil", "soil", "g", false)
  const sievedSoilId = await seedMaterial(dbHandle, tenantId, "Sieved Soil", "soil", "g", false)
  const peatId = await seedMaterial(dbHandle, tenantId, "Peat", "soil", "g", false)
  const mixMId = await seedMaterial(dbHandle, tenantId, "Mix M", "soil", "g", false)
  const bagsId = await seedMaterial(dbHandle, tenantId, "Bags", "bag", "unit", false)
  const seedsId = await seedMaterial(dbHandle, tenantId, "Seeds Pin d'Alep", "seed", "g", true)
  const fertilizerId = await seedMaterial(dbHandle, tenantId, "Fertilizer", "fertilizer", "g", false)

  // Opening stock:
  // raw soil 12 000 kg at 1,00 DA/kg -> 0.1 centime/g = 100 000 micro-centimes
  await postStock(dbHandle.db, ctx, {
    kind: "opening",
    idempotencyKey: `open-raw-${crypto.randomUUID()}`,
    lines: [
      {
        materialId: rawSoilId,
        locationId: warehouseId,
        qty: "12000",
        unit: "kg",
        costMicro: 100_000n,
      },
    ],
  })

  // peat 4 000 kg at 7,75 DA/kg -> 0.775 centime/g = 775 000 micro-centimes
  await postStock(dbHandle.db, ctx, {
    kind: "opening",
    idempotencyKey: `open-peat-${crypto.randomUUID()}`,
    lines: [
      {
        materialId: peatId,
        locationId: warehouseId,
        qty: "4000",
        unit: "kg",
        costMicro: 775_000n,
      },
    ],
  })

  // bags 20 000 at 1,50 DA -> 150 centimes/unit = 150 000 000 micro-centimes
  await postStock(dbHandle.db, ctx, {
    kind: "opening",
    idempotencyKey: `open-bags-${crypto.randomUUID()}`,
    lines: [
      {
        materialId: bagsId,
        locationId: warehouseId,
        qty: "20000",
        unit: "unit",
        costMicro: 150_000_000n,
      },
    ],
  })

  // seeds 2 kg at 15 000,00 DA/kg -> 1500 centimes/g = 1 500 000 000 micro-centimes
  await postStock(dbHandle.db, ctx, {
    kind: "opening",
    idempotencyKey: `open-seeds-${crypto.randomUUID()}`,
    lines: [
      {
        materialId: seedsId,
        locationId: warehouseId,
        qty: "2",
        unit: "kg",
        costMicro: 1_500_000_000n,
        newLot: { lotCode: "PIN-LOT-01" },
      },
    ],
  })

  const [seedLot] = await dbHandle.asAdmin((admin) =>
    admin
      .select({ id: materialLots.id })
      .from(materialLots)
      .where(and(eq(materialLots.tenantId, tenantId), eq(materialLots.materialId, seedsId)))
  )
  if (!seedLot) throw new Error("Failed to find seed lot")

  // fertilizer 50 kg at 300,00 DA/kg -> 30 centimes/g = 30 000 000 micro-centimes
  await postStock(dbHandle.db, ctx, {
    kind: "opening",
    idempotencyKey: `open-fert-${crypto.randomUUID()}`,
    lines: [
      {
        materialId: fertilizerId,
        locationId: warehouseId,
        qty: "50",
        unit: "kg",
        costMicro: 30_000_000n,
      },
    ],
  })

  // Piece workers W1..W3
  const w1 = await createEmployee(dbHandle.db, ctx, {
    name: "Worker 1",
    terms: { payType: "piece", effectiveFrom: "2026-01-01" },
  })
  const w2 = await createEmployee(dbHandle.db, ctx, {
    name: "Worker 2",
    terms: { payType: "piece", effectiveFrom: "2026-01-01" },
  })
  const w3 = await createEmployee(dbHandle.db, ctx, {
    name: "Worker 3",
    terms: { payType: "piece", effectiveFrom: "2026-01-01" },
  })

  // Wage rules:
  // sieving per_ton 400 DA (40 000 centimes)
  await seedRule(dbHandle, tenantId, "sieving", "per_ton", 40_000n, "produced")
  // mixing per_ton 800 DA (80 000 centimes)
  await seedRule(dbHandle, tenantId, "mixing", "per_ton", 80_000n, "produced")
  // filling per_bag 2 DA (200 centimes) pay_on accepted
  await seedRule(dbHandle, tenantId, "filling", "per_bag", 200n, "accepted")
  // sowing per_bag 1 DA (100 centimes)
  await seedRule(dbHandle, tenantId, "sowing", "per_bag", 100n, "produced")
  // treatment per_task 1 250 DA (125 000 centimes)
  await seedRule(dbHandle, tenantId, "treatment", "per_task", 125_000n, "produced")

  // Policy: wages.require_supervisor_approval = false
  await updatePolicy(dbHandle.db, ctx, "wages.require_supervisor_approval", false)

  // Sieving run S: 12 000 kg raw -> 8 000 kg sieved, W1 12 t -> 4 800 DA (480 000 centimes)
  const runS = await createSievingRun(dbHandle.db, ctx, {
    idempotencyKey: `run-sieve-${crypto.randomUUID()}`,
    runDate: "2026-10-01",
    inputs: [
      {
        materialId: rawSoilId,
        locationId: warehouseId,
        qty: "12000",
        unit: "kg",
      },
    ],
    outputMaterialId: sievedSoilId,
    outputLocationId: warehouseId,
    usableQty: "8000",
    usableUnit: "kg",
    wasteQty: "4000",
    wasteUnit: "kg",
    labor: {
      employeeIds: [w1.id],
    },
  })

  const [sRunRow] = await dbHandle.asAdmin((admin) =>
    admin
      .select({ outputLotId: productionRuns.outputLotId })
      .from(productionRuns)
      .where(eq(productionRuns.id, runS.id))
  )
  const sievedSoilLotId = sRunRow?.outputLotId
  if (!sievedSoilLotId) throw new Error("Failed to find sieved soil lot")

  // Soil recipe for mixing run: 60% sieved soil, 40% peat
  const [recipe] = await dbHandle.asAdmin((admin) =>
    admin
      .insert(soilRecipes)
      .values({
        tenantId,
        name: `Mix Recipe-${crypto.randomUUID()}`,
        version: 1,
        status: "approved",
        fertilizerStage: "initial",
        expectedLossPct: 0,
        approvedAt: new Date(),
        approvedBy: "owner",
      })
      .returning()
  )
  if (!recipe) throw new Error("Failed to seed recipe")

  await dbHandle.asAdmin((admin) =>
    admin.insert(soilRecipeItems).values([
      {
        tenantId,
        recipeId: recipe.id,
        materialId: sievedSoilId,
        quantityG: 600,
        position: 1,
      },
      {
        tenantId,
        recipeId: recipe.id,
        materialId: peatId,
        quantityG: 400,
        position: 2,
      },
    ])
  )

  // Mixing run M: 6 000 kg sieved + 4 000 kg peat -> 10 000 kg mix M
  // W2 + W3 team mode on 10 t -> 5 t each x 800 DA = 4 000 DA each = 8 000 DA total
  const runM = await createMixingRun(dbHandle.db, ctx, {
    idempotencyKey: `run-mix-${crypto.randomUUID()}`,
    recipeId: recipe.id,
    runDate: "2026-10-02",
    batchSize: "10000",
    batchSizeUnit: "kg",
    inputs: [
      {
        materialId: sievedSoilId,
        locationId: warehouseId,
        lotId: sievedSoilLotId,
        qty: "6000",
        unit: "kg",
      },
      {
        materialId: peatId,
        locationId: warehouseId,
        qty: "4000",
        unit: "kg",
      },
    ],
    outputMaterialId: mixMId,
    outputLocationId: warehouseId,
    labor: {
      mode: "team",
      employeeIds: [w2.id, w3.id],
    },
  })

  const [mRunRow] = await dbHandle.asAdmin((admin) =>
    admin
      .select({ outputLotId: productionRuns.outputLotId })
      .from(productionRuns)
      .where(eq(productionRuns.id, runM.id))
  )
  const mixMLotId = mRunRow?.outputLotId
  if (!mixMLotId) throw new Error("Failed to find mix M lot")

  // Batch A:
  const batchA = await createBatch(dbHandle.db, ctx, {
    speciesId: species.id,
    sachetTypeId: sachetType.id,
    plannedSachets: 6000,
    locationId: bedLocationId,
  })
  await planBatch(dbHandle.db, ctx, batchA.id)

  // Filling 2026-10-05: 6 000 good, 100 damaged, 6 100 bags, 3 000 kg mix,
  // W1 produced 6 100 / accepted 6 000 -> 12 000 DA
  const fillingOpA = await addFilling(dbHandle.db, ctx, batchA.id, {
    idempotencyKey: `fill-a-${crypto.randomUUID()}`,
    opDate: "2026-10-05",
    bagMaterialId: bagsId,
    bagLocationId: warehouseId,
    substrateMaterialId: mixMId,
    substrateLocationId: warehouseId,
    substrateQty: "3000",
    substrateUnit: "kg",
    goodSachets: 6000,
    damagedSachets: 100,
    labor: {
      perWorker: [
        {
          employeeId: w1.id,
          qtyProduced: "6100",
          qtyAccepted: "6000",
        },
      ],
    },
  })

  // Sowing 2026-10-06: 6 000 sachets x 2 seeds = 12 000 seeds, seed profile 15 000 seeds/kg -> 0.8 kg
  // W1 6 000 -> 6 000 DA
  const sowingOpA = await addSowing(dbHandle.db, ctx, batchA.id, {
    idempotencyKey: `sow-a-${crypto.randomUUID()}`,
    opDate: "2026-10-06",
    sachetsSown: 6000,
    seedsPerSachet: 2,
    seedLotId: seedLot.id,
    seedLocationId: warehouseId,
    labor: {
      perWorker: [
        {
          employeeId: w1.id,
          qtyProduced: "6000",
        },
      ],
    },
  })

  await finishProduction(dbHandle.db, ctx, batchA.id)

  // Batch B: 4 000 sown, same way, no labour
  const batchB = await createBatch(dbHandle.db, ctx, {
    speciesId: species.id,
    sachetTypeId: sachetType.id,
    plannedSachets: 4000,
    locationId: bedLocationId,
  })
  await planBatch(dbHandle.db, ctx, batchB.id)

  await addFilling(dbHandle.db, ctx, batchB.id, {
    idempotencyKey: `fill-b-${crypto.randomUUID()}`,
    opDate: "2026-11-15",
    bagMaterialId: bagsId,
    bagLocationId: warehouseId,
    substrateMaterialId: mixMId,
    substrateLocationId: warehouseId,
    substrateQty: "2000",
    substrateUnit: "kg",
    goodSachets: 4000,
    damagedSachets: 0,
  })

  await addSowing(dbHandle.db, ctx, batchB.id, {
    idempotencyKey: `sow-b-${crypto.randomUUID()}`,
    opDate: "2026-11-16",
    sachetsSown: 4000,
    seedsPerSachet: 2,
    seedLotId: seedLot.id,
    seedLocationId: warehouseId,
  })

  await finishProduction(dbHandle.db, ctx, batchB.id)

  // Care record 2026-10-20 fertilization for A + B:
  // 25 kg fertilizer (7 500,00 DA), W2 + W3 per_worker mode qty 1 task each -> 1 250 DA each (2 500,00 DA)
  const careRecord = await recordCare(dbHandle.db, ctx, {
    idempotencyKey: `care-ab-${crypto.randomUUID()}`,
    recordDate: "2026-10-20",
    type: "fertilization",
    batchIds: [batchA.id, batchB.id],
    materials: [
      {
        materialId: fertilizerId,
        locationId: warehouseId,
        qty: "25",
        unit: "kg",
      },
    ],
    labor: {
      mode: "per_worker",
      perWorker: [
        { employeeId: w2.id, qtyProduced: "1" },
        { employeeId: w3.id, qtyProduced: "1" },
      ],
    },
  })

  // Two approved quality checks on A: 3 200 and 2 000 estimated healthy split to one bed
  const check1 = await createQualityCheck(dbHandle.db, ctx, batchA.id, {
    date: "2026-10-25",
    method: "full",
    inspected: 3200,
    healthy: 3200,
    weak: 0,
    rejected: 0,
  })
  await approveQualityCheck(dbHandle.db, ctx, check1.id, [
    { locationId: bedLocationId, qty: 3200 },
  ])

  const check2 = await createQualityCheck(dbHandle.db, ctx, batchA.id, {
    date: "2026-10-26",
    method: "full",
    inspected: 2000,
    healthy: 2000,
    weak: 0,
    rejected: 0,
  })
  await approveQualityCheck(dbHandle.db, ctx, check2.id, [
    { locationId: bedLocationId, qty: 2000 },
  ])

  let overheadMonthRow: typeof overheadMonths.$inferSelect | null = null

  if (!options?.skipOverhead) {
    // Overhead November: allocated overhead_months row + line for A amount 605 000 DA centimes
    const [insertedMonth] = await dbHandle.asAdmin((admin) =>
      admin
        .insert(overheadMonths)
        .values({
          tenantId,
          month: "2026-11",
          status: "allocated",
          method: "per_sachet",
          pool: 1_210_000n,
          allocatedAt: new Date(),
          allocatedBy: ctx.userId,
        })
        .returning()
    )
    if (!insertedMonth) throw new Error("Failed to insert overhead month")
    overheadMonthRow = insertedMonth

    await dbHandle.asAdmin((admin) =>
      admin.insert(overheadAllocationLines).values([
        {
          tenantId,
          monthId: insertedMonth.id,
          batchId: batchA.id,
          weight: 6000n,
          shareMicro: 500_000n,
          amount: 605_000n,
        },
        {
          tenantId,
          monthId: insertedMonth.id,
          batchId: batchB.id,
          weight: 4000n,
          shareMicro: 333_333n,
          amount: 403_333n,
        },
      ])
    )
  }

  return {
    batchA,
    batchB,
    fillingOpA,
    sowingOpA,
    species,
    sachetType,
    seedLot,
    mixMLotId,
    warehouseId,
    bedLocationId,
    w1,
    w2,
    w3,
    overheadMonthRow,
    careRecord,
    materials: {
      rawSoilId,
      sievedSoilId,
      peatId,
      mixMId,
      bagsId,
      seedsId,
      fertilizerId,
    },
  }
}

export async function seedSownBatch(
  db: Awaited<ReturnType<typeof createTestDb>>,
  ctx: TenantContext,
  params: {
    number: string
    sachets: number
    sowDate: string
    status?: string
    closedAt?: Date | string | null
    speciesId?: string
    sachetTypeId?: string
    locationId?: string
  }
) {
  return db.asAdmin(async (admin) => {
    let speciesId = params.speciesId
    if (!speciesId) {
      const [existing] = await admin
        .select({ id: treeSpecies.id })
        .from(treeSpecies)
        .where(eq(treeSpecies.tenantId, ctx.tenantId))
        .limit(1)
      if (existing) {
        speciesId = existing.id
      } else {
        const [sp] = await admin
          .insert(treeSpecies)
          .values({
            tenantId: ctx.tenantId,
            nameAr: "صنوبر حلبي",
            nameFr: "Pin d'Alep",
            category: "conifer",
          })
          .returning({ id: treeSpecies.id })
        if (!sp) throw new Error("failed to insert species")
        speciesId = sp.id
      }
    }

    let sachetTypeId = params.sachetTypeId
    if (!sachetTypeId) {
      const [existing] = await admin
        .select({ id: sachetTypes.id })
        .from(sachetTypes)
        .where(eq(sachetTypes.tenantId, ctx.tenantId))
        .limit(1)
      if (existing) {
        sachetTypeId = existing.id
      } else {
        const [st] = await admin
          .insert(sachetTypes)
          .values({
            tenantId: ctx.tenantId,
            code: `STD-${crypto.randomUUID().slice(0, 8)}`,
            name: "Standard",
          })
          .returning({ id: sachetTypes.id })
        if (!st) throw new Error("failed to insert sachet type")
        sachetTypeId = st.id
      }
    }

    let locationId = params.locationId
    if (!locationId) {
      const [existing] = await admin
        .select({ id: stockLocations.id })
        .from(stockLocations)
        .where(eq(stockLocations.tenantId, ctx.tenantId))
        .limit(1)
      if (existing) {
        locationId = existing.id
      } else {
        const [loc] = await admin
          .insert(stockLocations)
          .values({
            tenantId: ctx.tenantId,
            name: `Planche-${crypto.randomUUID().slice(0, 8)}`,
            type: "production",
          })
          .returning({ id: stockLocations.id })
        if (!loc) throw new Error("failed to insert location")
        locationId = loc.id
      }
    }

    const [batch] = await admin
      .insert(productionBatches)
      .values({
        tenantId: ctx.tenantId,
        number: params.number,
        speciesId,
        sachetTypeId,
        plannedSachets: params.sachets,
        locationId,
        status: params.status ?? "growing",
        closedAt: params.closedAt ? new Date(params.closedAt) : null,
        createdBy: ctx.userId,
      })
      .returning()
    if (!batch) throw new Error("failed to insert batch")

    // Insert posted filling operation
    await admin.insert(batchOperations).values({
      tenantId: ctx.tenantId,
      batchId: batch.id,
      type: "filling",
      opDate: params.sowDate,
      status: "posted",
      movementGroupId: crypto.randomUUID(),
      goodSachets: params.sachets,
      createdBy: ctx.userId,
    })

    // Insert posted initial sowing operation
    await admin.insert(batchOperations).values({
      tenantId: ctx.tenantId,
      batchId: batch.id,
      type: "sowing",
      opDate: params.sowDate,
      status: "posted",
      resowing: false,
      movementGroupId: crypto.randomUUID(),
      sachetsSown: params.sachets,
      createdBy: ctx.userId,
    })

    return batch
  })
}

export async function seedStandardNovemberExpenses(
  db: Awaited<ReturnType<typeof createTestDb>>,
  ctx: TenantContext
) {
  // water 1 200,00 -> 120 000n
  await createExpense(db.db, ctx, {
    month: "2026-11",
    category: "water",
    amount: "1 200,00",
    label: "Eau",
  })

  // energy 1 800,00 -> 180 000n
  await createExpense(db.db, ctx, {
    month: "2026-11",
    category: "energy",
    amount: "1 800,00",
    label: "Énergie",
  })

  // fuel 500,00 -> reversed
  const fuel1 = await createExpense(db.db, ctx, {
    month: "2026-11",
    category: "fuel",
    amount: "500,00",
    label: "Carburant",
  })
  await reverseExpense(db.db, ctx, {
    expenseId: fuel1.id,
    reason: "montant erroné",
  })

  // fuel 600,00 -> 60 000n
  await createExpense(db.db, ctx, {
    month: "2026-11",
    category: "fuel",
    amount: "600,00",
    label: "Carburant rectifié",
  })

  // staff 8 500,00 -> 850 000n
  await createExpense(db.db, ctx, {
    month: "2026-11",
    category: "permanent_staff",
    amount: "8 500,00",
    label: "Personnel permanent",
  })
}
