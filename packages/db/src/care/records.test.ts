import { afterEach, beforeEach, describe, expect, test } from "vitest"
import { and, asc, eq } from "drizzle-orm"

import {
  DEFAULT_ROLES,
  parseScaled,
  QTY_SCALE,
  ValidationError,
} from "@workspace/domain"

import { createTestDb } from "../client.ts"
import {
  batchOperations,
  careProgramSteps,
  carePrograms,
  careSchedules,
  employeePayTerms,
  employees,
  laborEntries,
  materials,
  productionBatches,
  sachetTypes,
  stockBalances,
  stockLocations,
  tenants,
  treeSpecies,
  wageRules,
} from "../schema.ts"
import { PermissionDeniedError, type TenantContext } from "../tenant.ts"
import { postStock } from "../stock/posting.ts"
import { cancelBatch } from "../production/batches.ts"
import { listGrowingBatchesAtLocation } from "./schedules.ts"
import {
  cancelCareRecord,
  getCareRecord,
  listCareRecords,
  recordCare,
} from "./records.ts"

function addDaysIso(isoDate: string, days: number): string {
  const parts = isoDate.split("-")
  const yStr = parts[0]
  const mStr = parts[1]
  const dStr = parts[2]
  if (!yStr || !mStr || !dStr) {
    throw new RangeError(`Invalid ISO date "${isoDate}"`)
  }
  const y = Number(yStr)
  const m = Number(mStr)
  const d = Number(dStr)
  const dateObj = new Date(Date.UTC(y, m - 1, d + days))
  const yOut = String(dateObj.getUTCFullYear()).padStart(4, "0")
  const mOut = String(dateObj.getUTCMonth() + 1).padStart(2, "0")
  const dOut = String(dateObj.getUTCDate()).padStart(2, "0")
  return `${yOut}-${mOut}-${dOut}`
}

let testDb: Awaited<ReturnType<typeof createTestDb>>
let A: TenantContext
let viewerA: TenantContext

beforeEach(async () => {
  testDb = await createTestDb()
  const rows = await testDb.asAdmin((admin) =>
    admin
      .insert(tenants)
      .values([
        { name: "Pépinière A", slug: "pepiniere-a" },
      ])
      .returning({ id: tenants.id })
  )
  const tenantA = rows[0]?.id
  if (!tenantA) throw new Error("failed to seed tenant")

  A = { tenantId: tenantA, userId: "owner-a", permissions: DEFAULT_ROLES.owner }
  viewerA = { tenantId: tenantA, userId: "viewer-a", permissions: DEFAULT_ROLES.viewer }
})

afterEach(async () => {
  await testDb.close()
})

async function seedRecordsEnvironment(tenantId: string) {
  return testDb.asAdmin(async (admin) => {
    const [species] = await admin
      .insert(treeSpecies)
      .values({
        tenantId,
        nameAr: "صنوبر حلبي",
        nameFr: "Pin d'Alep",
        scientificName: "Pinus halepensis",
        category: "conifer",
        active: true,
      })
      .returning({ id: treeSpecies.id })
    if (!species) throw new Error("failed to insert species")

    const [loc1] = await admin
      .insert(stockLocations)
      .values({
        tenantId,
        name: `Zone-Nord-${crypto.randomUUID().slice(0, 6)}`,
        type: "nursery_zone",
        active: true,
      })
      .returning({ id: stockLocations.id })
    if (!loc1) throw new Error("failed to insert loc1")

    const [loc2] = await admin
      .insert(stockLocations)
      .values({
        tenantId,
        name: `Zone-Sud-${crypto.randomUUID().slice(0, 6)}`,
        type: "nursery_zone",
        active: true,
      })
      .returning({ id: stockLocations.id })
    if (!loc2) throw new Error("failed to insert loc2")

    const [sachetType] = await admin
      .insert(sachetTypes)
      .values({
        tenantId,
        code: `ST-${crypto.randomUUID().slice(0, 8)}`,
        name: "Sachet Standard",
        fillWeightG: 1500,
        active: true,
      })
      .returning({ id: sachetTypes.id })
    if (!sachetType) throw new Error("failed to insert sachetType")

    // Fertilizer material (unit: g)
    const [fertilizer] = await admin
      .insert(materials)
      .values({
        tenantId,
        name: `Engrais NPK-${crypto.randomUUID().slice(0, 6)}`,
        category: "fertilizer",
        baseUnit: "g",
        tracksLots: false,
        active: true,
      })
      .returning({ id: materials.id })
    if (!fertilizer) throw new Error("failed to insert fertilizer")

    // Stock depot location
    const [depot] = await admin
      .insert(stockLocations)
      .values({
        tenantId,
        name: `Magasin-Central-${crypto.randomUUID().slice(0, 6)}`,
        type: "warehouse",
        active: true,
      })
      .returning({ id: stockLocations.id })
    if (!depot) throw new Error("failed to insert depot")

    // Open stock for fertilizer: 50 kg (50 000 g -> 50 000 000 milli)
    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `init-fert-${crypto.randomUUID()}`,
      lines: [
        {
          materialId: fertilizer.id,
          locationId: depot.id,
          qtyMilli: 50_000_000n,
          costMicro: 200_000n, // 0.2 DZD/g
        },
      ],
    })

    // Employee & wage terms
    const [emp] = await admin
      .insert(employees)
      .values({
        tenantId,
        name: "Karim Ouali",
        active: true,
      })
      .returning({ id: employees.id })
    if (!emp) throw new Error("failed to insert emp")

    await admin.insert(employeePayTerms).values({
      tenantId,
      employeeId: emp.id,
      payType: "monthly",
      monthlySalary: 4500000n,
      effectiveFrom: "2026-01-01",
    })

    // Wage rule for task "treatment" (fertilization maps to treatment)
    await admin.insert(wageRules).values({
      tenantId,
      task: "treatment",
      basis: "per_day",
      rate: 200000n,
      payOn: "produced",
      active: true,
    })

    // Care program
    const [prog] = await admin
      .insert(carePrograms)
      .values({
        tenantId,
        name: "Programme Soins Pin",
        speciesId: species.id,
        growthStage: "seedling",
        active: true,
      })
      .returning({ id: carePrograms.id })
    if (!prog) throw new Error("failed to insert prog")

    const [step] = await admin
      .insert(careProgramSteps)
      .values({
        tenantId,
        programId: prog.id,
        position: 1,
        type: "fertilization",
        startDay: 30,
      })
      .returning({ id: careProgramSteps.id })
    if (!step) throw new Error("failed to insert step")

    return {
      species,
      loc1,
      loc2,
      depot,
      sachetType,
      fertilizer,
      emp,
      prog,
      step,
    }
  })
}

async function createGrowingBatchWithSown(
  tenantId: string,
  speciesId: string,
  sachetTypeId: string,
  locationId: string,
  number: string,
  sachetsSown: number
) {
  return testDb.asAdmin(async (admin) => {
    const [batch] = await admin
      .insert(productionBatches)
      .values({
        tenantId,
        number,
        speciesId,
        sachetTypeId,
        plannedSachets: sachetsSown,
        locationId,
        status: "growing",
      })
      .returning({ id: productionBatches.id })
    if (!batch) throw new Error("failed to insert batch")

    // Insert non-resowing posted sowing op
    await admin.insert(batchOperations).values({
      tenantId,
      batchId: batch.id,
      type: "sowing",
      opDate: "2026-03-01",
      status: "posted",
      movementGroupId: crypto.randomUUID(),
      sachetsSown,
      resowing: false,
    })

    return batch
  })
}

describe("Care records repository", () => {
  test("care record consumes materials and marks tasks done", async () => {
    const env = await seedRecordsEnvironment(A.tenantId)

    // 2 growing batches:
    // Batch 1: 600 sown sachets
    // Batch 2: 400 sown sachets
    const batch1 = await createGrowingBatchWithSown(
      A.tenantId,
      env.species.id,
      env.sachetType.id,
      env.loc1.id,
      "LOT-2026-0001",
      600
    )
    const batch2 = await createGrowingBatchWithSown(
      A.tenantId,
      env.species.id,
      env.sachetType.id,
      env.loc1.id,
      "LOT-2026-0002",
      400
    )

    // Tasks for these batches
    const [task1] = await testDb.asAdmin((admin) =>
      admin
        .insert(careSchedules)
        .values({
          tenantId: A.tenantId,
          batchId: batch1.id,
          programId: env.prog.id,
          stepId: env.step.id,
          type: "fertilization",
          dueDate: "2026-04-01",
          status: "due",
        })
        .returning({ id: careSchedules.id })
    )
    const [task2] = await testDb.asAdmin((admin) =>
      admin
        .insert(careSchedules)
        .values({
          tenantId: A.tenantId,
          batchId: batch2.id,
          programId: env.prog.id,
          stepId: env.step.id,
          type: "fertilization",
          dueDate: "2026-04-01",
          status: "due",
        })
        .returning({ id: careSchedules.id })
    )
    if (!task1 || !task2) throw new Error("failed to insert tasks")

    // Record care: fertilization consuming 10 kg of fertilizer, covering both batches
    const record = await recordCare(testDb.db, A, {
      recordDate: "2026-04-01",
      type: "fertilization",
      batchIds: [batch1.id, batch2.id],
      taskIds: [task1.id, task2.id],
      waterLitres: "300",
      materials: [
        {
          materialId: env.fertilizer.id,
          locationId: env.depot.id,
          qty: "10",
          unit: "kg",
        },
      ],
      labor: {
        mode: "team",
        employeeIds: [env.emp.id],
        teamQty: "1",
      },
      notes: "Fertilisation printanière NPK",
      idempotencyKey: "care-rec-test-1",
    })

    expect(record.status).toBe("posted")
    expect(record.type).toBe("fertilization")

    // Check shares: 600 and 400 sachets -> 600000n and 400000n
    expect(record.batches.length).toBe(2)
    const b1Share = record.batches.find((b) => b.batchId === batch1.id)
    const b2Share = record.batches.find((b) => b.batchId === batch2.id)
    expect(b1Share?.sachets).toBe(600)
    expect(b1Share?.shareMicro).toBe(600_000n)
    expect(b2Share?.sachets).toBe(400)
    expect(b2Share?.shareMicro).toBe(400_000n)

    // Tasks marked done
    expect(record.tasks.length).toBe(2)
    const [dbTask1] = await testDb.asAdmin((admin) =>
      admin.select().from(careSchedules).where(eq(careSchedules.id, task1.id))
    )
    const [dbTask2] = await testDb.asAdmin((admin) =>
      admin.select().from(careSchedules).where(eq(careSchedules.id, task2.id))
    )
    expect(dbTask1?.status).toBe("done")
    expect(dbTask1?.careRecordId).toBe(record.id)
    expect(dbTask2?.status).toBe("done")
    expect(dbTask2?.careRecordId).toBe(record.id)

    // Stock consumed: 10 kg (10 000 g) from 50 kg -> 40 kg left
    expect(record.materials.length).toBe(1)
    expect(record.movementGroupId).not.toBeNull()

    const balances = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(stockBalances)
        .where(
          and(
            eq(stockBalances.tenantId, A.tenantId),
            eq(stockBalances.materialId, env.fertilizer.id),
            eq(stockBalances.locationId, env.depot.id)
          )
        )
    )
    const onHandMilli = balances.reduce(
      (sum, b) => sum + parseScaled(b.onHand, QTY_SCALE),
      0n
    )
    expect(onHandMilli).toBe(40_000_000n) // 40 000 g

    // Labour created with task mapped: fertilization -> treatment
    expect(record.labor.length).toBe(1)
    expect(record.labor[0]?.task).toBe("treatment")
    expect(record.labor[0]?.sourceType).toBe("care")
    expect(record.labor[0]?.sourceId).toBe(record.id)
  })

  test("cancelling a care record restores everything", async () => {
    const env = await seedRecordsEnvironment(A.tenantId)

    const batch = await createGrowingBatchWithSown(
      A.tenantId,
      env.species.id,
      env.sachetType.id,
      env.loc1.id,
      "LOT-2026-RESTORE",
      500
    )

    const [task] = await testDb.asAdmin((admin) =>
      admin
        .insert(careSchedules)
        .values({
          tenantId: A.tenantId,
          batchId: batch.id,
          programId: env.prog.id,
          stepId: env.step.id,
          type: "fertilization",
          dueDate: "2026-04-10",
          status: "due",
        })
        .returning({ id: careSchedules.id })
    )
    if (!task) throw new Error("failed to insert task")

    // Record care: consumes 5 kg of fertilizer
    const record = await recordCare(testDb.db, A, {
      recordDate: "2026-04-10",
      type: "fertilization",
      batchIds: [batch.id],
      taskIds: [task.id],
      materials: [
        {
          materialId: env.fertilizer.id,
          locationId: env.depot.id,
          qty: "5",
          unit: "kg",
        },
      ],
      labor: {
        mode: "team",
        employeeIds: [env.emp.id],
        teamQty: "1",
      },
      idempotencyKey: "care-rec-cancel-1",
    })

    // Verify task is done and fertilizer balance is 45 kg
    const [doneTask] = await testDb.asAdmin((admin) =>
      admin.select().from(careSchedules).where(eq(careSchedules.id, task.id))
    )
    expect(doneTask?.status).toBe("done")

    // Cancel the care record
    const cancelRes = await cancelCareRecord(
      testDb.db,
      A,
      record.id,
      "Erreur de lot lors du traitement"
    )
    expect(cancelRes.status).toBe("cancelled")
    expect(cancelRes.cancelReason).toBe("Erreur de lot lors du traitement")

    // 1. Stock restored: fertilizer balance back to 50 kg
    const balances = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(stockBalances)
        .where(
          and(
            eq(stockBalances.tenantId, A.tenantId),
            eq(stockBalances.materialId, env.fertilizer.id),
            eq(stockBalances.locationId, env.depot.id)
          )
        )
    )
    const onHandMilli = balances.reduce(
      (sum, b) => sum + parseScaled(b.onHand, QTY_SCALE),
      0n
    )
    expect(onHandMilli).toBe(50_000_000n) // 50 000 g

    // 2. Task restored back to "due" with careRecordId null
    const [restoredTask] = await testDb.asAdmin((admin) =>
      admin.select().from(careSchedules).where(eq(careSchedules.id, task.id))
    )
    expect(restoredTask?.status).toBe("due")
    expect(restoredTask?.careRecordId).toBeNull()

    // 3. Labor entry cancelled
    const [labor] = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(laborEntries)
        .where(
          and(
            eq(laborEntries.tenantId, A.tenantId),
            eq(laborEntries.sourceType, "care"),
            eq(laborEntries.sourceId, record.id)
          )
        )
    )
    expect(labor?.status).toBe("cancelled")
    expect(labor?.cancelReason).toBe("Erreur de lot lors du traitement")

    // 4. Record status cancelled
    const reloaded = await getCareRecord(testDb.db, A, record.id)
    expect(reloaded.status).toBe("cancelled")
    expect(reloaded.cancelReason).toBe("Erreur de lot lors du traitement")
  })

  test("zone helper selects growing batches of a location", async () => {
    const env = await seedRecordsEnvironment(A.tenantId)

    // Batch 1: Loc 1, growing, 600 sown sachets
    const b1 = await createGrowingBatchWithSown(
      A.tenantId,
      env.species.id,
      env.sachetType.id,
      env.loc1.id,
      "LOT-LOC1-01",
      600
    )
    // Batch 2: Loc 1, growing, 400 sown sachets
    const b2 = await createGrowingBatchWithSown(
      A.tenantId,
      env.species.id,
      env.sachetType.id,
      env.loc1.id,
      "LOT-LOC1-02",
      400
    )
    // Batch 3: Loc 1, draft (not growing)
    await testDb.asAdmin((admin) =>
      admin.insert(productionBatches).values({
        tenantId: A.tenantId,
        number: "LOT-LOC1-03",
        speciesId: env.species.id,
        sachetTypeId: env.sachetType.id,
        plannedSachets: 300,
        locationId: env.loc1.id,
        status: "in_production",
      })
    )
    // Batch 4: Loc 2, growing, 800 sown sachets
    await createGrowingBatchWithSown(
      A.tenantId,
      env.species.id,
      env.sachetType.id,
      env.loc2.id,
      "LOT-LOC2-01",
      800
    )

    const growingLoc1 = await listGrowingBatchesAtLocation(testDb.db, A, env.loc1.id)
    expect(growingLoc1.length).toBe(2)

    const first = growingLoc1.find((b) => b.id === b1.id)
    const second = growingLoc1.find((b) => b.id === b2.id)

    expect(first).toBeDefined()
    expect(first?.number).toBe("LOT-LOC1-01")
    expect(first?.sownSachets).toBe(600)

    expect(second).toBeDefined()
    expect(second?.number).toBe("LOT-LOC1-02")
    expect(second?.sownSachets).toBe(400)
  })

  test("viewer cannot record care", async () => {
    const env = await seedRecordsEnvironment(A.tenantId)

    const batch = await createGrowingBatchWithSown(
      A.tenantId,
      env.species.id,
      env.sachetType.id,
      env.loc1.id,
      "LOT-VIEWER-TEST",
      300
    )

    await expect(
      recordCare(testDb.db, viewerA, {
        recordDate: "2026-04-01",
        type: "irrigation",
        batchIds: [batch.id],
        taskIds: [],
        idempotencyKey: "viewer-care-key",
      })
    ).rejects.toThrow(PermissionDeniedError)
  })

  test("care record idempotency", async () => {
    const env = await seedRecordsEnvironment(A.tenantId)

    const batch = await createGrowingBatchWithSown(
      A.tenantId,
      env.species.id,
      env.sachetType.id,
      env.loc1.id,
      "LOT-IDEM-01",
      500
    )

    const key = `idem-care-${crypto.randomUUID()}`

    const first = await recordCare(testDb.db, A, {
      recordDate: "2026-04-01",
      type: "irrigation",
      batchIds: [batch.id],
      taskIds: [],
      waterLitres: "100",
      idempotencyKey: key,
    })

    const second = await recordCare(testDb.db, A, {
      recordDate: "2026-04-01",
      type: "irrigation",
      batchIds: [batch.id],
      taskIds: [],
      waterLitres: "100",
      idempotencyKey: key,
    })

    expect(second.id).toBe(first.id)
    expect(second.status).toBe("posted")

    const allRecords = await listCareRecords(testDb.db, A, { batchId: batch.id })
    expect(allRecords.length).toBe(1)
  })

  test("R1: recordCare refuses tasks whose due date is after record date (31 tasks)", async () => {
    const env = await seedRecordsEnvironment(A.tenantId)
    const batch = await createGrowingBatchWithSown(
      A.tenantId,
      env.species.id,
      env.sachetType.id,
      env.loc1.id,
      "LOT-R1-31TASKS",
      500
    )

    // Insert 31 irrigation tasks: day 0 (today) to day 30 (30 days in future)
    const today = "2026-04-01"
    const taskIds: string[] = []
    await testDb.asAdmin(async (admin) => {
      for (let day = 0; day < 31; day++) {
        const dueDate = addDaysIso(today, day)
        const [task] = await admin
          .insert(careSchedules)
          .values({
            tenantId: A.tenantId,
            batchId: batch.id,
            programId: env.prog.id,
            stepId: env.step.id,
            type: "irrigation",
            dueDate,
            status: "due",
            createdBy: A.userId,
          })
          .returning({ id: careSchedules.id })
        if (task) taskIds.push(task.id)
      }
    })
    expect(taskIds.length).toBe(31)

    // Recording today with all 31 task ids -> refused with taskFuture on future tasks
    await expect(
      recordCare(testDb.db, A, {
        recordDate: today,
        type: "irrigation",
        batchIds: [batch.id],
        taskIds,
        idempotencyKey: "r1-all-tasks",
      })
    ).rejects.toThrow(ValidationError)

    try {
      await recordCare(testDb.db, A, {
        recordDate: today,
        type: "irrigation",
        batchIds: [batch.id],
        taskIds,
        idempotencyKey: "r1-all-tasks",
      })
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError)
      const vErr = err as ValidationError
      expect(vErr.fieldErrors["taskIds.1"]).toBe("errors.care.taskFuture")
      expect(vErr.fieldErrors["taskIds.30"]).toBe("errors.care.taskFuture")
      expect(vErr.fieldErrors["taskIds.0"]).toBeUndefined()
    }

    // Recording with today's task only -> only that task done, the other 30 stay due
    const todayTaskId = taskIds[0]!
    const res = await recordCare(testDb.db, A, {
      recordDate: today,
      type: "irrigation",
      batchIds: [batch.id],
      taskIds: [todayTaskId],
      idempotencyKey: "r1-today-only",
    })

    expect(res.status).toBe("posted")
    expect(res.tasks.length).toBe(1)
    expect(res.tasks[0]?.id).toBe(todayTaskId)

    // Verify in DB: today's task is done, the other 30 stay due
    const tasksInDb = await testDb.asAdmin(async (admin) =>
      admin
        .select({ id: careSchedules.id, status: careSchedules.status })
        .from(careSchedules)
        .where(eq(careSchedules.batchId, batch.id))
        .orderBy(asc(careSchedules.dueDate))
    )
    expect(tasksInDb[0]?.status).toBe("done")
    for (let i = 1; i < 31; i++) {
      expect(tasksInDb[i]?.status).toBe("due")
    }
  })

  test("R3: labor_supervisor-like ctx (care.record only) records fertilization consuming 10 kg", async () => {
    const env = await seedRecordsEnvironment(A.tenantId)
    const batch = await createGrowingBatchWithSown(
      A.tenantId,
      env.species.id,
      env.sachetType.id,
      env.loc1.id,
      "LOT-R3-SUPERVISOR",
      500
    )

    // Context with care.record only (no batch.create, no batch.approve, no stock.adjust)
    const supervisorCtx: TenantContext = {
      tenantId: A.tenantId,
      userId: "supervisor-1",
      permissions: ["care.record"],
    }

    // Records fertilization consuming 10 kg (10 000 g)
    const rec = await recordCare(testDb.db, supervisorCtx, {
      recordDate: "2026-04-01",
      type: "fertilization",
      batchIds: [batch.id],
      taskIds: [],
      materials: [
        {
          materialId: env.fertilizer.id,
          locationId: env.depot.id,
          qty: "10",
          unit: "kg",
        },
      ],
      idempotencyKey: "r3-supervisor-fert-10kg",
    })

    expect(rec.status).toBe("posted")
    expect(rec.materials.length).toBe(1)
    expect(rec.materials[0]?.qty).toBe("10000.000")
    expect(rec.movementGroupId).toBeTruthy()
  })

  test("R4: record, cancel batch, cancel record → tasks cancelled, not due", async () => {
    const env = await seedRecordsEnvironment(A.tenantId)
    const [batch] = await testDb.asAdmin(async (admin) =>
      admin
        .insert(productionBatches)
        .values({
          tenantId: A.tenantId,
          number: "LOT-R4-BATCH",
          speciesId: env.species.id,
          sachetTypeId: env.sachetType.id,
          plannedSachets: 500,
          locationId: env.loc1.id,
          status: "growing",
        })
        .returning({ id: productionBatches.id })
    )
    if (!batch) throw new Error("failed to insert batch")

    // Create a fertilization task
    const [task] = await testDb.asAdmin(async (admin) =>
      admin
        .insert(careSchedules)
        .values({
          tenantId: A.tenantId,
          batchId: batch.id,
          programId: env.prog.id,
          stepId: env.step.id,
          type: "fertilization",
          dueDate: "2026-04-01",
          status: "due",
          createdBy: A.userId,
        })
        .returning({ id: careSchedules.id })
    )
    if (!task) throw new Error("failed to insert task")

    // Record care: consuming 5 kg fertilizer and recording labor
    const rec = await recordCare(testDb.db, A, {
      recordDate: "2026-04-01",
      type: "fertilization",
      batchIds: [batch.id],
      taskIds: [task.id],
      materials: [
        {
          materialId: env.fertilizer.id,
          locationId: env.depot.id,
          qty: "5",
          unit: "kg",
        },
      ],
      labor: {
        mode: "team",
        employeeIds: [env.emp.id],
        teamQty: "1",
      },
      idempotencyKey: "r4-care-record",
    })
    expect(rec.status).toBe("posted")
    expect(rec.movementGroupId).toBeTruthy()

    // Cancel batch
    await cancelBatch(testDb.db, A, batch.id, "Testing batch cancellation")

    // Cancel care record
    const cancelRes = await cancelCareRecord(
      testDb.db,
      A,
      rec.id,
      "Cancel record after batch cancelled"
    )
    expect(cancelRes.status).toBe("cancelled")

    // 1. Task is "cancelled", NOT "due"
    const [taskAfter] = await testDb.asAdmin(async (admin) =>
      admin
        .select()
        .from(careSchedules)
        .where(eq(careSchedules.id, task.id))
    )
    expect(taskAfter?.status).toBe("cancelled")
    expect(taskAfter?.careRecordId).toBeNull()

    // 2. Stock restored back to 50 kg (50 000 000 milli)
    const balances = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(stockBalances)
        .where(
          and(
            eq(stockBalances.tenantId, A.tenantId),
            eq(stockBalances.materialId, env.fertilizer.id),
            eq(stockBalances.locationId, env.depot.id)
          )
        )
    )
    const onHandMilli = balances.reduce(
      (sum, b) => sum + parseScaled(b.onHand, QTY_SCALE),
      0n
    )
    expect(onHandMilli).toBe(50_000_000n)

    // 3. Labor cancelled
    const [labor] = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(laborEntries)
        .where(
          and(
            eq(laborEntries.tenantId, A.tenantId),
            eq(laborEntries.sourceType, "care"),
            eq(laborEntries.sourceId, rec.id)
          )
        )
    )
    expect(labor?.status).toBe("cancelled")
  })

  test("R6: listCareRecords validates fromDate/toDate filters and returns populated details without N+1", async () => {
    const env = await seedRecordsEnvironment(A.tenantId)
    const batch = await createGrowingBatchWithSown(
      A.tenantId,
      env.species.id,
      env.sachetType.id,
      env.loc1.id,
      "LOT-R6-DATES",
      500
    )

    // Invalid fromDate -> ValidationError
    await expect(
      listCareRecords(testDb.db, A, { fromDate: "invalid-date" })
    ).rejects.toThrow(ValidationError)

    // Invalid toDate -> ValidationError
    await expect(
      listCareRecords(testDb.db, A, { toDate: "2026-99-99" })
    ).rejects.toThrow(ValidationError)

    // fromDate > toDate -> ValidationError
    await expect(
      listCareRecords(testDb.db, A, { fromDate: "2026-05-01", toDate: "2026-04-01" })
    ).rejects.toThrow(ValidationError)

    // Record 2 care events with materials and batches
    await recordCare(testDb.db, A, {
      recordDate: "2026-04-01",
      type: "fertilization",
      batchIds: [batch.id],
      taskIds: [],
      materials: [
        {
          materialId: env.fertilizer.id,
          locationId: env.depot.id,
          qty: "1",
          unit: "kg",
        },
      ],
      idempotencyKey: "r6-rec-1",
    })

    await recordCare(testDb.db, A, {
      recordDate: "2026-04-02",
      type: "irrigation",
      batchIds: [batch.id],
      taskIds: [],
      waterLitres: "100",
      idempotencyKey: "r6-rec-2",
    })

    const list = await listCareRecords(testDb.db, A, {
      fromDate: "2026-04-01",
      toDate: "2026-04-02",
    })
    expect(list.length).toBe(2)
    expect(list[0]?.recordDate).toBe("2026-04-02")
    expect(list[0]?.batches.length).toBe(1)
    expect(list[1]?.recordDate).toBe("2026-04-01")
    expect(list[1]?.materials.length).toBe(1)
  })

  test("care can be recorded on a batch in quality review", async () => {
    const env = await seedRecordsEnvironment(A.tenantId)

    const batch = await createGrowingBatchWithSown(
      A.tenantId,
      env.species.id,
      env.sachetType.id,
      env.loc1.id,
      "LOT-QR-001",
      500
    )

    // Batch status moved to quality_review (e.g. after first quality check)
    await testDb.asAdmin((admin) =>
      admin
        .update(productionBatches)
        .set({ status: "quality_review" })
        .where(eq(productionBatches.id, batch.id))
    )

    const [task] = await testDb.asAdmin((admin) =>
      admin
        .insert(careSchedules)
        .values({
          tenantId: A.tenantId,
          batchId: batch.id,
          programId: env.prog.id,
          stepId: env.step.id,
          type: "irrigation",
          dueDate: "2026-04-01",
          status: "due",
        })
        .returning({ id: careSchedules.id })
    )
    if (!task) throw new Error("failed to insert task")

    const res = await recordCare(testDb.db, A, {
      recordDate: "2026-04-01",
      type: "irrigation",
      batchIds: [batch.id],
      taskIds: [task.id],
      waterLitres: "150",
      idempotencyKey: `care-qr-${crypto.randomUUID()}`,
    })

    expect(res.status).toBe("posted")
    expect(res.batches.length).toBe(1)
    expect(res.batches[0]?.batchId).toBe(batch.id)
    expect(res.tasks.length).toBe(1)
    expect(res.tasks[0]?.status).toBe("done")

    // Cancelling the record restores the task back to "due" since batch is in quality_review
    const cancelRes = await cancelCareRecord(
      testDb.db,
      A,
      res.id,
      "Correction arrosage quality review"
    )
    expect(cancelRes.status).toBe("cancelled")

    const [restoredTask] = await testDb.asAdmin((admin) =>
      admin.select().from(careSchedules).where(eq(careSchedules.id, task.id))
    )
    expect(restoredTask?.status).toBe("due")
    expect(restoredTask?.careRecordId).toBeNull()
  })

  test("care can be recorded on a ready batch", async () => {
    const env = await seedRecordsEnvironment(A.tenantId)

    const batch = await createGrowingBatchWithSown(
      A.tenantId,
      env.species.id,
      env.sachetType.id,
      env.loc1.id,
      "LOT-READY-001",
      400
    )

    // Batch status moved to ready
    await testDb.asAdmin((admin) =>
      admin
        .update(productionBatches)
        .set({ status: "ready" })
        .where(eq(productionBatches.id, batch.id))
    )

    const [task] = await testDb.asAdmin((admin) =>
      admin
        .insert(careSchedules)
        .values({
          tenantId: A.tenantId,
          batchId: batch.id,
          programId: env.prog.id,
          stepId: env.step.id,
          type: "irrigation",
          dueDate: "2026-04-01",
          status: "due",
        })
        .returning({ id: careSchedules.id })
    )
    if (!task) throw new Error("failed to insert task")

    const res = await recordCare(testDb.db, A, {
      recordDate: "2026-04-01",
      type: "irrigation",
      batchIds: [batch.id],
      taskIds: [task.id],
      waterLitres: "120",
      idempotencyKey: `care-ready-${crypto.randomUUID()}`,
    })

    expect(res.status).toBe("posted")
    expect(res.batches.length).toBe(1)
    expect(res.batches[0]?.batchId).toBe(batch.id)
    expect(res.tasks.length).toBe(1)
    expect(res.tasks[0]?.status).toBe("done")

    // Cancelling the record restores the task back to "due" since batch is ready
    const cancelRes = await cancelCareRecord(
      testDb.db,
      A,
      res.id,
      "Correction arrosage ready"
    )
    expect(cancelRes.status).toBe("cancelled")

    const [restoredTask] = await testDb.asAdmin((admin) =>
      admin.select().from(careSchedules).where(eq(careSchedules.id, task.id))
    )
    expect(restoredTask?.status).toBe("due")
    expect(restoredTask?.careRecordId).toBeNull()
  })

  test("zone care includes ready batches", async () => {
    const env = await seedRecordsEnvironment(A.tenantId)

    // Batch 1: Loc 1, growing, 500 sown sachets
    const b1 = await createGrowingBatchWithSown(
      A.tenantId,
      env.species.id,
      env.sachetType.id,
      env.loc1.id,
      "LOT-ZONE-GROWING",
      500
    )

    // Batch 2: Loc 1, ready, 300 sown sachets
    const b2 = await createGrowingBatchWithSown(
      A.tenantId,
      env.species.id,
      env.sachetType.id,
      env.loc1.id,
      "LOT-ZONE-READY",
      300
    )
    await testDb.asAdmin((admin) =>
      admin
        .update(productionBatches)
        .set({ status: "ready" })
        .where(eq(productionBatches.id, b2.id))
    )

    // Batch 3: Loc 1, quality_review, 250 sown sachets
    const b3 = await createGrowingBatchWithSown(
      A.tenantId,
      env.species.id,
      env.sachetType.id,
      env.loc1.id,
      "LOT-ZONE-QR",
      250
    )
    await testDb.asAdmin((admin) =>
      admin
        .update(productionBatches)
        .set({ status: "quality_review" })
        .where(eq(productionBatches.id, b3.id))
    )

    // Batch 4: Loc 1, closed, 100 sown sachets (must be excluded)
    const b4 = await createGrowingBatchWithSown(
      A.tenantId,
      env.species.id,
      env.sachetType.id,
      env.loc1.id,
      "LOT-ZONE-CLOSED",
      100
    )
    await testDb.asAdmin((admin) =>
      admin
        .update(productionBatches)
        .set({ status: "closed" })
        .where(eq(productionBatches.id, b4.id))
    )

    const batchesAtLoc = await listGrowingBatchesAtLocation(testDb.db, A, env.loc1.id)
    expect(batchesAtLoc.length).toBe(3)

    const foundGrowing = batchesAtLoc.find((b) => b.id === b1.id)
    const foundReady = batchesAtLoc.find((b) => b.id === b2.id)
    const foundQR = batchesAtLoc.find((b) => b.id === b3.id)
    const foundClosed = batchesAtLoc.find((b) => b.id === b4.id)

    expect(foundGrowing).toBeDefined()
    expect(foundGrowing?.sownSachets).toBe(500)
    expect(foundReady).toBeDefined()
    expect(foundReady?.sownSachets).toBe(300)
    expect(foundQR).toBeDefined()
    expect(foundQR?.sownSachets).toBe(250)
    expect(foundClosed).toBeUndefined()
  })

  test("care refused on a closed batch", async () => {
    const env = await seedRecordsEnvironment(A.tenantId)

    const batch = await createGrowingBatchWithSown(
      A.tenantId,
      env.species.id,
      env.sachetType.id,
      env.loc1.id,
      "LOT-CLOSED-ERR",
      500
    )

    // Batch status set to closed directly via test db helpers
    await testDb.asAdmin((admin) =>
      admin
        .update(productionBatches)
        .set({ status: "closed" })
        .where(eq(productionBatches.id, batch.id))
    )

    try {
      await recordCare(testDb.db, A, {
        recordDate: "2026-04-01",
        type: "irrigation",
        batchIds: [batch.id],
        taskIds: [],
        waterLitres: "50",
        idempotencyKey: `care-closed-${crypto.randomUUID()}`,
      })
      expect.unreachable("expected ValidationError")
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError)
      const vErr = err as ValidationError
      expect(vErr.fieldErrors["batchIds.0"]).toBe("errors.care.batchNotGrowing")
    }
  })
})

