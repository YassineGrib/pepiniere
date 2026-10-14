import { DEFAULT_ROLES } from "@workspace/domain"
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
import { runAsTenant, type TenantContext } from "../tenant.ts"
import { addFilling, cancelOperation } from "../production/operations.ts"
import {
  approveRun,
  cancelRun,
  createMixingRun,
  createSievingRun,
  rejectRun,
} from "../production/runs.ts"
import { createEmployee } from "./employees.ts"
import {
  approveLaborEntries,
  cancelLaborEntry,
  createLaborEntries,
  createManualLabor,
  getLaborEntry,
  listActiveWageRules,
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
        requestId: crypto.randomUUID(),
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
      requestId: crypto.randomUUID(),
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
      requestId: crypto.randomUUID(),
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

  test("labour on a pending run is kept as draft and follows the run", async () => {
    await seedRule("mixing", "per_ton", 50_000n, "produced") // 500 DZD/t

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

    // Ensure approval policy is OFF (wages.require_supervisor_approval = false)
    await updatePolicy(testDb.db, A, "wages.require_supervisor_approval", false)

    // Overconsumption triggers status "pending_approval" under default policy
    const pendingRunPayload = {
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
    }

    // 1. Pending run creates labor entries as status "draft" linked to the run even when approval policy is off
    const run1 = await createMixingRun(testDb.db, A, pendingRunPayload)
    expect(run1.status).toBe("pending_approval")

    // Idempotency check: replay returns same run without duplicating labor
    const run1Replay = await createMixingRun(testDb.db, A, pendingRunPayload)
    expect(run1Replay.id).toBe(run1.id)

    const entries1 = await listLaborEntries(testDb.db, A, {
      sourceType: "run",
      sourceId: run1.id,
    })
    expect(entries1).toHaveLength(1)
    const entry1 = entries1[0]
    expect(entry1).toBeDefined()
    expect(entry1?.status).toBe("draft")
    expect(entry1?.approvedBy).toBeNull()
    expect(entry1?.approvedAt).toBeNull()

    // 2. Pending -> Reject -> entries cancelled
    const runReject = await createMixingRun(testDb.db, A, {
      ...pendingRunPayload,
      idempotencyKey: `mix-pend-reject-${crypto.randomUUID()}`,
    })
    expect(runReject.status).toBe("pending_approval")

    await rejectRun(testDb.db, A, runReject.id, "Overconsumption rejected")
    const entriesReject = await listLaborEntries(testDb.db, A, {
      sourceType: "run",
      sourceId: runReject.id,
    })
    expect(entriesReject).toHaveLength(1)
    expect(entriesReject[0]?.status).toBe("cancelled")
    expect(entriesReject[0]?.cancelReason).toBe("Overconsumption rejected")

    // Also verify cancelRun on a pending run cancels labor
    const runCancel = await createMixingRun(testDb.db, A, {
      ...pendingRunPayload,
      idempotencyKey: `mix-pend-cancel-${crypto.randomUUID()}`,
    })
    expect(runCancel.status).toBe("pending_approval")
    await cancelRun(testDb.db, A, runCancel.id, "Cancelled before review")
    const entriesCancel = await listLaborEntries(testDb.db, A, {
      sourceType: "run",
      sourceId: runCancel.id,
    })
    expect(entriesCancel).toHaveLength(1)
    expect(entriesCancel[0]?.status).toBe("cancelled")
    expect(entriesCancel[0]?.cancelReason).toBe("Cancelled before review")

    // 3. Pending -> Approve -> entries approved when policy is off
    await approveRun(testDb.db, A, run1.id)
    const entriesApproved = await listLaborEntries(testDb.db, A, {
      sourceType: "run",
      sourceId: run1.id,
    })
    expect(entriesApproved).toHaveLength(1)
    expect(entriesApproved[0]?.status).toBe("approved")
    expect(entriesApproved[0]?.approvedBy).toBe(A.userId)
    expect(entriesApproved[0]?.approvedAt).not.toBeNull()

    // 4. Pending -> Approve -> entries leave as draft when wages.require_supervisor_approval is true
    await updatePolicy(testDb.db, A, "wages.require_supervisor_approval", true)
    const runWithApprovalOn = await createMixingRun(testDb.db, A, {
      ...pendingRunPayload,
      idempotencyKey: `mix-pend-approval-on-${crypto.randomUUID()}`,
    })
    expect(runWithApprovalOn.status).toBe("pending_approval")

    await approveRun(testDb.db, A, runWithApprovalOn.id)
    const entriesLeaveDraft = await listLaborEntries(testDb.db, A, {
      sourceType: "run",
      sourceId: runWithApprovalOn.id,
    })
    expect(entriesLeaveDraft).toHaveLength(1)
    expect(entriesLeaveDraft[0]?.status).toBe("draft")
  })

  test("updateLaborEntry recomputes amount and enforces draft status", async () => {
    await seedRule("sorting", "per_bag", 300n, "produced") // 3 DZD per bag

    const worker = await createEmployee(testDb.db, A, {
      name: "Update Labor Worker",
      terms: { payType: "piece", effectiveFrom: "2026-05-01" },
    })

    const [entry] = await createManualLabor(testDb.db, A, {
      requestId: crypto.randomUUID(),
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
      requestId: crypto.randomUUID(),
      task: "weeding",
      workDate: "2026-05-10",
      perWorker: [{ employeeId: worker.id, qtyProduced: "1" }],
    })
    if (!entry) throw new Error("Missing entry")

    const cancelled = await cancelLaborEntry(testDb.db, A, entry.id, "Entered by mistake")
    expect(cancelled.status).toBe("cancelled")
    expect(cancelled.cancelReason).toBe("Entered by mistake")
  })

  test("R2: default quantities only when rule basis matches source unit", async () => {
    // 1. sieving with per_day rule and blank teamQty -> refused
    await seedRule("sieving", "per_day", 100_000n, "produced") // 1 000 DZD/day

    const pieceWorker = await createEmployee(testDb.db, A, {
      name: "Sieving Day Worker",
      terms: { payType: "piece", effectiveFrom: "2026-05-01" },
    })

    const loc = await testDb.asAdmin(async (admin) => {
      const [l] = await admin
        .insert(stockLocations)
        .values({ tenantId: A.tenantId, name: "Sieve Yard", type: "warehouse" })
        .returning()
      return l
    })
    if (!loc) throw new Error("Missing loc")

    const rawMat = await testDb.asAdmin(async (admin) => {
      const [m] = await admin
        .insert(materials)
        .values({ tenantId: A.tenantId, name: "Raw Soil 2", category: "soil", baseUnit: "kg" })
        .returning()
      return m
    })
    if (!rawMat) throw new Error("Missing rawMat")

    const siftedMat = await testDb.asAdmin(async (admin) => {
      const [m] = await admin
        .insert(materials)
        .values({ tenantId: A.tenantId, name: "Sifted Soil 2", category: "soil", baseUnit: "kg" })
        .returning()
      return m
    })
    if (!siftedMat) throw new Error("Missing siftedMat")

    await seedStock(rawMat.id, loc.id, 20_000_000_000n)

    // Blank teamQty with per_day rule -> refused with errors.field.required on teamQty
    await expect(
      createSievingRun(testDb.db, A, {
        runDate: "2026-05-10",
        outputMaterialId: siftedMat.id,
        outputLocationId: loc.id,
        outputQty: "8000",
        inputs: [{ materialId: rawMat.id, locationId: loc.id, qty: "10000" }],
        idempotencyKey: `sieve-day-blank-${crypto.randomUUID()}`,
        labor: {
          employeeIds: [pieceWorker.id],
          // blank teamQty
        },
      })
    ).rejects.toMatchObject({
      fieldErrors: { teamQty: "errors.field.required" },
    })

    // With teamQty "2" days -> 2 * rate (2 * 100 000 = 200 000 centimes / 2 000 DZD)
    const runRes = await createSievingRun(testDb.db, A, {
      runDate: "2026-05-10",
      outputMaterialId: siftedMat.id,
      outputLocationId: loc.id,
      outputQty: "8000",
      inputs: [{ materialId: rawMat.id, locationId: loc.id, qty: "10000" }],
      idempotencyKey: `sieve-day-qty2-${crypto.randomUUID()}`,
      labor: {
        employeeIds: [pieceWorker.id],
        teamQty: "2",
      },
    })

    const entries = await listLaborEntries(testDb.db, A, {
      sourceType: "run",
      sourceId: runRes.id,
    })
    expect(entries).toHaveLength(1)
    expect(entries[0]?.amount).toBe(200_000n) // 2 * rate
  })

  test("R3: team mode accepts teamBonus applied as bonus of each worker in the team", async () => {
    await seedRule("misc", "per_hour", 10_000n, "produced") // 100 DZD/h

    const w1 = await createEmployee(testDb.db, A, {
      name: "Team Worker 1",
      terms: { payType: "piece", effectiveFrom: "2026-05-01" },
    })
    const w2 = await createEmployee(testDb.db, A, {
      name: "Team Worker 2",
      terms: { payType: "piece", effectiveFrom: "2026-05-01" },
    })

    const entries = await createManualLabor(testDb.db, A, {
      requestId: crypto.randomUUID(),
      task: "misc",
      workDate: "2026-05-10",
      employeeIds: [w1.id, w2.id],
      teamQty: "6", // 3 h each -> 300 DZD each base
      teamBonus: "50", // 50 DZD bonus for EACH worker
    })

    expect(entries).toHaveLength(2)
    for (const e of entries) {
      expect(e.bonus).toBe(5000n) // 50 DZD bonus
      expect(e.amount).toBe(35_000n) // 30 000 base + 5 000 bonus = 350 DZD
    }
  })

  test("same request id records the manual labour once", async () => {
    await seedRule("irrigation", "per_hour", 15_000n, "produced")

    const worker = await createEmployee(testDb.db, A, {
      name: "Idempotent Labor Worker",
      terms: { payType: "piece", effectiveFrom: "2026-05-01" },
    })

    const reqId = crypto.randomUUID()

    const first = await createManualLabor(testDb.db, A, {
      requestId: reqId,
      task: "irrigation",
      workDate: "2026-05-10",
      perWorker: [{ employeeId: worker.id, qtyProduced: "4" }],
    })
    expect(first).toHaveLength(1)
    expect(first[0]?.requestId).toBe(reqId)

    // Replay with exact same requestId
    const second = await createManualLabor(testDb.db, A, {
      requestId: reqId,
      task: "irrigation",
      workDate: "2026-05-10",
      perWorker: [{ employeeId: worker.id, qtyProduced: "4" }],
    })
    expect(second).toHaveLength(1)
    expect(second[0]?.id).toBe(first[0]?.id)

    // Check DB only has 1 entry
    const list = await listLaborEntries(testDb.db, A, { employeeId: worker.id })
    expect(list).toHaveLength(1)
  })

  test("R5: updateLaborEntry re-checks accepted <= produced after merging changes; explicit null clears accepted/bonus/notes", async () => {
    await seedRule("sorting", "per_bag", 200n, "accepted")

    const worker = await createEmployee(testDb.db, A, {
      name: "Merge Check Worker",
      terms: { payType: "piece", effectiveFrom: "2026-05-01" },
    })

    const [entry] = await createManualLabor(testDb.db, A, {
      requestId: crypto.randomUUID(),
      task: "sorting",
      workDate: "2026-05-10",
      perWorker: [
        {
          employeeId: worker.id,
          qtyProduced: "100",
          qtyAccepted: "80",
          bonusDzd: "20",
        },
      ],
    })
    if (!entry) throw new Error("Missing entry")

    // 1. Lower qtyProduced to 50 without passing qtyAccepted (accepted remains 80 > 50 produced) -> refused
    await expect(
      updateLaborEntry(testDb.db, A, entry.id, {
        qtyProduced: "50",
      })
    ).rejects.toMatchObject({
      fieldErrors: { qtyAccepted: "errors.field.range" },
    })

    // 2. Explicit null clears accepted (-> null), bonus (-> 0), notes (-> null)
    const withNewBonus = await updateLaborEntry(testDb.db, A, entry.id, {
      bonus: 3000n,
    })
    expect(withNewBonus.bonus).toBe(3000n)

    const clearedBonus = await updateLaborEntry(testDb.db, A, entry.id, {
      bonus: null,
    })
    expect(clearedBonus.bonus).toBe(0n)

    const updated = await updateLaborEntry(testDb.db, A, entry.id, {
      qtyAccepted: null,
      bonusDzd: null,
      notes: null,
    })
    expect(updated.qtyAccepted).toBeNull()
    expect(updated.bonus).toBe(0n)
    expect(updated.notes).toBeNull()
    expect(updated.amount).toBe(20_000n) // 100 produced * 200 rate + 0 bonus = 20 000 centimes
  })

  test("R10: listActiveWageRules masks rate and minDaily without wages.view", async () => {
    await seedRule("weeding", "per_day", 120_000n, "produced", 100_000n)

    const ownerList = await listActiveWageRules(testDb.db, A)
    const weedingRule = ownerList.find((r) => r.task === "weeding")
    expect(weedingRule?.rate).toBe(120_000n)
    expect(weedingRule?.minDaily).toBe(100_000n)

    const recordOnlyList = await listActiveWageRules(testDb.db, {
      tenantId: A.tenantId,
      userId: "record-only",
      permissions: ["wages.record"],
    })
    const maskedRule = recordOnlyList.find((r) => r.task === "weeding")
    expect(maskedRule?.rate).toBeNull()
    expect(maskedRule?.minDaily).toBeNull()
  })

  test("F4: listLaborEntries accepts sourceType and sourceId filters", async () => {
    await seedRule("misc", "per_hour", 10_000n, "produced")

    const worker = await createEmployee(testDb.db, A, {
      name: "Filter Labor Worker",
      terms: { payType: "piece", effectiveFrom: "2026-05-01" },
    })

    const runId = crypto.randomUUID()
    const opId = crypto.randomUUID()

    await runAsTenant(testDb.db, A, "wages.record", async (tx) => {
      await createLaborEntries(tx, A, {
        task: "misc",
        workDate: "2026-05-10",
        sourceType: "run",
        sourceId: runId,
        labor: {
          mode: "team",
          employeeIds: [worker.id],
          teamQty: "5",
        },
      })
      await createLaborEntries(tx, A, {
        task: "misc",
        workDate: "2026-05-10",
        sourceType: "operation",
        sourceId: opId,
        labor: {
          mode: "team",
          employeeIds: [worker.id],
          teamQty: "3",
        },
      })
    })

    // Filter by run sourceType and sourceId
    const runEntries = await listLaborEntries(testDb.db, A, {
      sourceType: "run",
      sourceId: runId,
    })
    expect(runEntries).toHaveLength(1)
    expect(runEntries[0]?.sourceType).toBe("run")
    expect(runEntries[0]?.sourceId).toBe(runId)
    expect(runEntries[0]?.qtyProduced).toBe("5.000")

    // Filter by operation sourceType and sourceId
    const opEntries = await listLaborEntries(testDb.db, A, {
      sourceType: "operation",
      sourceId: opId,
    })
    expect(opEntries).toHaveLength(1)
    expect(opEntries[0]?.sourceType).toBe("operation")
    expect(opEntries[0]?.sourceId).toBe(opId)
    expect(opEntries[0]?.qtyProduced).toBe("3.000")

    // Filter only by sourceType: "run"
    const allRunEntries = await listLaborEntries(testDb.db, A, {
      sourceType: "run",
    })
    const workerRuns = allRunEntries.filter((e) => e.employeeId === worker.id)
    expect(workerRuns).toHaveLength(1)
    expect(workerRuns[0]?.sourceId).toBe(runId)

    // Filter only by sourceType: "operation"
    const allOpEntries = await listLaborEntries(testDb.db, A, {
      sourceType: "operation",
    })
    const workerOps = allOpEntries.filter((e) => e.employeeId === worker.id)
    expect(workerOps).toHaveLength(1)
    expect(workerOps[0]?.sourceId).toBe(opId)

    // Filter with non-matching sourceId returns empty
    const nonMatching = await listLaborEntries(testDb.db, A, {
      sourceType: "run",
      sourceId: opId,
    })
    expect(nonMatching).toHaveLength(0)
  })
})

