import { DEFAULT_ROLES, ValidationError } from "@workspace/domain"
import { afterEach, beforeEach, describe, expect, test } from "vitest"

import { createTestDb } from "../client.ts"
import {
  materials,
  productionBatches,
  sachetTypes,
  soilRecipeItems,
  soilRecipes,
  stockLocations,
  treeSpecies,
  wageRules,
  tenants,
} from "../schema.ts"
import { updatePolicy } from "../settings/policies.ts"
import { postStock } from "../stock/posting.ts"
import type { TenantContext } from "../tenant.ts"
import { addFilling, cancelOperation } from "../production/operations.ts"
import { cancelRun, createMixingRun, createSievingRun } from "../production/runs.ts"
import { createEmployee } from "./employees.ts"
import {
  approveLaborEntries,
  cancelLaborEntry,
  createManualLabor,
  getLaborEntry,
  listLaborEntries,
  updateLaborEntry,
} from "./labor.ts"
import { getPieceBalance } from "./piece.ts"
import { WagesNoRuleError, WagesNotDraftError } from "./shared.ts"

let testDb: Awaited<ReturnType<typeof createTestDb>>
let A: TenantContext

beforeEach(async () => {
  testDb = await createTestDb()
  const rows = await testDb.asAdmin((admin) =>
    admin
      .insert(tenants)
      .values([{ name: "Tenant A", slug: "tenant-a" }])
      .returning({ id: tenants.id })
  )
  const tenantA = rows[0]?.id
  if (!tenantA) throw new Error("Failed to seed tenant")

  A = { tenantId: tenantA, userId: "owner-a", permissions: DEFAULT_ROLES.owner }
})

afterEach(async () => {
  await testDb.close()
})

async function seedRule(
  task: string,
  basis: string,
  rateCentimes: bigint,
  payOn = "produced",
  minDailyCentimes: bigint | null = null
) {
  return testDb.asAdmin(async (admin) => {
    const [row] = await admin
      .insert(wageRules)
      .values({
        tenantId: A.tenantId,
        task,
        basis,
        rate: rateCentimes,
        payOn,
        minDaily: minDailyCentimes,
      })
      .returning()
    if (!row) throw new Error("Failed to seed wage rule")
    return row
  })
}

async function seedStock(
  materialId: string,
  locationId: string,
  qtyMilli: bigint
) {
  return postStock(testDb.db, A, {
    kind: "opening",
    idempotencyKey: `seed-stock-${crypto.randomUUID()}`,
    lines: [
      {
        materialId,
        locationId,
        qtyMilli,
        costMicro: 1_000_000n,
      },
    ],
  })
}

describe("labor entries repository and production labour", () => {
  test("no wage rule for a piece worker is refused", async () => {
    const pieceWorker = await createEmployee(testDb.db, A, {
      name: "Piece Worker No Rule",
      terms: { payType: "piece", effectiveFrom: "2026-05-01" },
    })

    // "weeding" has no wage rule
    await expect(
      createManualLabor(testDb.db, A, {
        task: "weeding",
        workDate: "2026-05-10",
        perWorker: [{ employeeId: pieceWorker.id, qtyProduced: "1" }],
      })
    ).rejects.toBeInstanceOf(WagesNoRuleError)
  })

  test("non-piece workers are recorded with zero amount", async () => {
    const monthlyWorker = await createEmployee(testDb.db, A, {
      name: "Monthly Worker On Field",
      terms: {
        payType: "monthly",
        monthlySalaryDzd: "30000",
        effectiveFrom: "2026-05-01",
      },
    })
    const contractWorker = await createEmployee(testDb.db, A, {
      name: "Contract Worker On Field",
      terms: {
        payType: "contract",
        effectiveFrom: "2026-05-01",
      },
    })

    // Task "sorting" has no wage rule seeded, yet non-piece workers can be recorded with 0 amount
    const entries = await createManualLabor(testDb.db, A, {
      task: "sorting",
      workDate: "2026-05-10",
      perWorker: [
        { employeeId: monthlyWorker.id, qtyProduced: "50" },
        { employeeId: contractWorker.id, qtyProduced: "50" },
      ],
    })

    expect(entries).toHaveLength(2)
    for (const e of entries) {
      expect(e.paid).toBe(false)
      expect(e.amount).toBe(0n)
      expect(e.bonus).toBe(0n)
      expect(e.rate).toBeNull()
    }
  })

  test("approval policy off creates approved entries", async () => {
    await seedRule("treatment", "per_hour", 20_000n, "produced") // 200 DZD

    const worker = await createEmployee(testDb.db, A, {
      name: "Auto Approved Worker",
      terms: { payType: "piece", effectiveFrom: "2026-05-01" },
    })

    // Set wages.require_supervisor_approval = false
    await updatePolicy(testDb.db, A, "wages.require_supervisor_approval", false)

    const [entry] = await createManualLabor(testDb.db, A, {
      task: "treatment",
      workDate: "2026-05-10",
      perWorker: [{ employeeId: worker.id, qtyProduced: "3" }],
    })
    if (!entry) throw new Error("Missing entry")

    expect(entry.status).toBe("approved")
    expect(entry.approvedBy).toBe(A.userId)
    expect(entry.approvedAt).not.toBeNull()
  })

  test("cancelling the source cancels its labour", async () => {
    // 1. Seed filling wage rule
    await seedRule("filling", "per_bag", 200n, "accepted") // 2 DZD per accepted bag

    const worker = await createEmployee(testDb.db, A, {
      name: "Source Cancel Worker",
      terms: { payType: "piece", effectiveFrom: "2026-05-01" },
    })

    // 2. Set up a batch and materials for filling
    const [species] = await testDb.asAdmin(async (admin) =>
      admin
        .insert(treeSpecies)
        .values({ tenantId: A.tenantId, nameAr: "صنوبر", nameFr: "Pin", category: "conifer" })
        .returning()
    )
    if (!species) throw new Error("Missing species")

    const [st] = await testDb.asAdmin(async (admin) =>
      admin
        .insert(sachetTypes)
        .values({
          tenantId: A.tenantId,
          code: "ST-STD-1",
          name: "Standard Bag",
          fillWeightG: 800,
        })
        .returning()
    )
    if (!st) throw new Error("Missing sachet type")

    const [loc] = await testDb.asAdmin(async (admin) =>
      admin
        .insert(stockLocations)
        .values({ tenantId: A.tenantId, name: "Stock Room", type: "warehouse" })
        .returning()
    )
    if (!loc) throw new Error("Missing location")

    const [bagMat] = await testDb.asAdmin(async (admin) =>
      admin
        .insert(materials)
        .values({
          tenantId: A.tenantId,
          name: "Sachets 1L",
          category: "bag",
          baseUnit: "unit",
        })
        .returning()
    )
    if (!bagMat) throw new Error("Missing bag mat")

    const [subMat] = await testDb.asAdmin(async (admin) =>
      admin
        .insert(materials)
        .values({
          tenantId: A.tenantId,
          name: "Terreau",
          category: "substrate",
          baseUnit: "g",
        })
        .returning()
    )
    if (!subMat) throw new Error("Missing substrate mat")

    // Seed stock
    await seedStock(bagMat.id, loc.id, 5000_000n)
    await seedStock(subMat.id, loc.id, 5000_000_000n)

    const [batch] = await testDb.asAdmin(async (admin) =>
      admin
        .insert(productionBatches)
        .values({
          tenantId: A.tenantId,
          number: "BAT-2026-00001",
          speciesId: species.id,
          sachetTypeId: st.id,
          plannedSachets: 1000,
          status: "in_production",
        })
        .returning()
    )
    if (!batch) throw new Error("Missing batch")

    // 3. Add filling operation with labor
    const fillRes = await addFilling(testDb.db, A, batch.id, {
      opDate: "2026-05-10",
      goodSachets: 1000,
      damagedSachets: 50,
      bagMaterialId: bagMat.id,
      bagLocationId: loc.id,
      substrateMaterialId: subMat.id,
      substrateLocationId: loc.id,
      idempotencyKey: `fill-op-${crypto.randomUUID()}`,
      labor: {
        employeeIds: [worker.id],
      },
    })

    const entries = await listLaborEntries(testDb.db, A, {
      sourceType: "operation",
      sourceId: fillRes.id,
    })
    expect(entries).toHaveLength(1)
    const entryId = entries[0]?.id
    if (!entryId) throw new Error("Missing entry id")

    // Approve the entry so it contributes to piece balance
    await approveLaborEntries(testDb.db, A, [entryId])

    // Piece balance before cancelling: 1 000 accepted bags × 2 DZD = 2 000 DZD (200 000 centimes)
    const balanceBefore = await getPieceBalance(testDb.db, A, worker.id)
    expect(balanceBefore).toBe(200_000n)

    // 4. Cancel the filling operation
    await cancelOperation(testDb.db, A, fillRes.id, "Batch ruined by rain")

    // Labor entry status should now be cancelled
    const entryAfter = await getLaborEntry(testDb.db, A, entryId)
    expect(entryAfter.status).toBe("cancelled")
    expect(entryAfter.cancelReason).toBe("Batch ruined by rain")

    // Piece balance drops to 0 DZD
    const balanceAfter = await getPieceBalance(testDb.db, A, worker.id)
    expect(balanceAfter).toBe(0n)
  })

  test("cancelling a sieving run cancels its labour", async () => {
    await seedRule("sieving", "per_ton", 40_000n, "produced") // 400 DZD/t

    const worker = await createEmployee(testDb.db, A, {
      name: "Sieving Cancel Worker",
      terms: { payType: "piece", effectiveFrom: "2026-05-01" },
    })

    const [loc] = await testDb.asAdmin(async (admin) =>
      admin
        .insert(stockLocations)
        .values({ tenantId: A.tenantId, name: "Soil Yard", type: "warehouse" })
        .returning()
    )
    if (!loc) throw new Error("Missing loc")

    const [rawMat] = await testDb.asAdmin(async (admin) =>
      admin
        .insert(materials)
        .values({ tenantId: A.tenantId, name: "Raw Soil", category: "soil", baseUnit: "kg" })
        .returning()
    )
    if (!rawMat) throw new Error("Missing rawMat")

    const [siftedMat] = await testDb.asAdmin(async (admin) =>
      admin
        .insert(materials)
        .values({ tenantId: A.tenantId, name: "Sifted Soil", category: "soil", baseUnit: "kg" })
        .returning()
    )
    if (!siftedMat) throw new Error("Missing siftedMat")

    await seedStock(rawMat.id, loc.id, 20_000_000_000n)

    const runRes = await createSievingRun(testDb.db, A, {
      runDate: "2026-05-10",
      outputMaterialId: siftedMat.id,
      outputLocationId: loc.id,
      outputQty: "8000",
      wasteQty: "2000",
      inputs: [
        {
          materialId: rawMat.id,
          locationId: loc.id,
          qty: "10000",
        },
      ],
      idempotencyKey: `sieve-run-${crypto.randomUUID()}`,
      labor: {
        employeeIds: [worker.id],
      },
    })

    const entries = await listLaborEntries(testDb.db, A, {
      sourceType: "run",
      sourceId: runRes.id,
    })
    expect(entries).toHaveLength(1)
    const entryId = entries[0]?.id
    if (!entryId) throw new Error("Missing entry id")

    await approveLaborEntries(testDb.db, A, [entryId])
    const balanceBefore = await getPieceBalance(testDb.db, A, worker.id)
    expect(balanceBefore).toBe(400_000n) // 10 t input default = 10 * 40 000 = 400 000 centimes

    await cancelRun(testDb.db, A, runRes.id, "Machine breakdown")

    const entryAfter = await getLaborEntry(testDb.db, A, entryId)
    expect(entryAfter.status).toBe("cancelled")
    expect(entryAfter.cancelReason).toBe("Machine breakdown")

    const balanceAfter = await getPieceBalance(testDb.db, A, worker.id)
    expect(balanceAfter).toBe(0n)
  })

  test("labor on pending mixing run is refused", async () => {
    const worker = await createEmployee(testDb.db, A, {
      name: "Pending Run Worker",
      terms: { payType: "piece", effectiveFrom: "2026-05-01" },
    })

    const [loc] = await testDb.asAdmin(async (admin) =>
      admin
        .insert(stockLocations)
        .values({ tenantId: A.tenantId, name: "Mix Area", type: "warehouse" })
        .returning()
    )
    if (!loc) throw new Error("Missing loc")

    const [soilMat] = await testDb.asAdmin(async (admin) =>
      admin
        .insert(materials)
        .values({ tenantId: A.tenantId, name: "Soil Component", category: "soil", baseUnit: "g" })
        .returning()
    )
    if (!soilMat) throw new Error("Missing soilMat")

    const [outMat] = await testDb.asAdmin(async (admin) =>
      admin
        .insert(materials)
        .values({ tenantId: A.tenantId, name: "Mix Output", category: "substrate", baseUnit: "g" })
        .returning()
    )
    if (!outMat) throw new Error("Missing outMat")

    const [recipe] = await testDb.asAdmin(async (admin) =>
      admin
        .insert(soilRecipes)
        .values({
          tenantId: A.tenantId,
          name: "Pending Mix Recipe",
          version: 1,
          status: "approved",
          fertilizerStage: "base",
          expectedLossPct: 0,
        })
        .returning()
    )
    if (!recipe) throw new Error("Missing recipe")

    await testDb.asAdmin(async (admin) =>
      admin.insert(soilRecipeItems).values({
        tenantId: A.tenantId,
        recipeId: recipe.id,
        materialId: soilMat.id,
        quantityG: 1000,
        position: 1,
      })
    )

    await seedStock(soilMat.id, loc.id, 500_000_000n)

    // Set overconsumption: actual input (120 kg) exceeds recipe expected for 100 kg batch
    // Default policy production.over_consumption is needs_approval, so run becomes pending_approval
    let caughtErr: unknown
    try {
      await createMixingRun(testDb.db, A, {
        runDate: "2026-05-10",
        recipeId: recipe.id,
        batchSize: "100",
        outputMaterialId: outMat.id,
        outputLocationId: loc.id,
        outputQty: "100",
        outputUnit: "kg",
        inputs: [{ materialId: soilMat.id, locationId: loc.id, qty: "120", unit: "kg" }],
        idempotencyKey: `mix-pend-${crypto.randomUUID()}`,
        labor: {
          employeeIds: [worker.id],
        },
      })
    } catch (err) {
      caughtErr = err
    }
    expect(caughtErr).toBeInstanceOf(ValidationError)
    expect((caughtErr as ValidationError).fieldErrors.labor).toBe(
      "errors.production.laborOnPendingRun"
    )
  })

  test("updateLaborEntry recomputes amount and enforces draft status", async () => {
    await seedRule("sorting", "per_bag", 300n, "produced") // 3 DZD per bag

    const worker = await createEmployee(testDb.db, A, {
      name: "Update Labor Worker",
      terms: { payType: "piece", effectiveFrom: "2026-05-01" },
    })

    const [entry] = await createManualLabor(testDb.db, A, {
      task: "sorting",
      workDate: "2026-05-10",
      perWorker: [{ employeeId: worker.id, qtyProduced: "10" }],
    })
    if (!entry) throw new Error("Missing entry")
    expect(entry.amount).toBe(3000n) // 10 * 300 = 3000 centimes (30 DZD)

    // Update quantities and add bonus
    const updated = await updateLaborEntry(testDb.db, A, entry.id, {
      qtyProduced: "20",
      bonusDzd: "50", // 50 DZD bonus = 5000 centimes
      notes: "Hard worker",
    })
    expect(updated.qtyProduced).toBe("20.000")
    expect(updated.bonus).toBe(5000n)
    expect(updated.amount).toBe(11_000n) // 20 * 300 = 6000 + 5000 = 11 000 centimes (110 DZD)
    expect(updated.notes).toBe("Hard worker")

    // Once approved, update is refused with WagesNotDraftError
    await approveLaborEntries(testDb.db, A, [entry.id])
    await expect(
      updateLaborEntry(testDb.db, A, entry.id, { qtyProduced: "30" })
    ).rejects.toBeInstanceOf(WagesNotDraftError)
  })

  test("cancelLaborEntry cancels an entry", async () => {
    await seedRule("weeding", "per_day", 100_000n, "produced")

    const worker = await createEmployee(testDb.db, A, {
      name: "Cancel Labor Worker",
      terms: { payType: "piece", effectiveFrom: "2026-05-01" },
    })

    const [entry] = await createManualLabor(testDb.db, A, {
      task: "weeding",
      workDate: "2026-05-10",
      perWorker: [{ employeeId: worker.id, qtyProduced: "1" }],
    })
    if (!entry) throw new Error("Missing entry")

    const cancelled = await cancelLaborEntry(testDb.db, A, entry.id, "Entered by mistake")
    expect(cancelled.status).toBe("cancelled")
    expect(cancelled.cancelReason).toBe("Entered by mistake")
  })
})
