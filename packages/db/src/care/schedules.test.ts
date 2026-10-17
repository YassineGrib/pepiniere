import { afterEach, beforeEach, describe, expect, test } from "vitest"
import { eq } from "drizzle-orm"

import {
  DEFAULT_ROLES,
  ValidationError,
  ConflictError,
  todayInAlgeria,
} from "@workspace/domain"

import { createTestDb } from "../client.ts"
import {
  careProgramSteps,
  carePrograms,
  careSchedules,
  materials,
  productionBatches,
  sachetTypes,
  seedProfiles,
  stockLocations,
  stockMovements,
  tenants,
  treeSpecies,
} from "../schema.ts"
import { PermissionDeniedError, runAsTenant, type TenantContext } from "../tenant.ts"
import { cancelBatch, createBatch, finishProduction } from "../production/batches.ts"
import { addFilling, addSowing } from "../production/operations.ts"
import { postStock } from "../stock/posting.ts"
import {
  countLateCareTasks,
  generateCareSchedules,
  listCareTasks,
  postponeCareTask,
  skipCareTask,
} from "./schedules.ts"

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

function addDaysIso(isoDate: string, days: number): string {
  const parts = isoDate.split("-")
  const y = Number(parts[0])
  const m = Number(parts[1])
  const d = Number(parts[2])
  const dateObj = new Date(Date.UTC(y, m - 1, d + days))
  const yOut = String(dateObj.getUTCFullYear()).padStart(4, "0")
  const mOut = String(dateObj.getUTCMonth() + 1).padStart(2, "0")
  const dOut = String(dateObj.getUTCDate()).padStart(2, "0")
  return `${yOut}-${mOut}-${dOut}`
}

async function seedTestEnvironment(tenantId: string) {
  return testDb.asAdmin(async (admin) => {
    const [speciesPine] = await admin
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
    if (!speciesPine) throw new Error("failed to insert speciesPine")

    const [speciesEucalyptus] = await admin
      .insert(treeSpecies)
      .values({
        tenantId,
        nameAr: "كينا",
        nameFr: "Eucalyptus",
        scientificName: "Eucalyptus globulus",
        category: "broadleaf",
        active: true,
      })
      .returning({ id: treeSpecies.id })
    if (!speciesEucalyptus) throw new Error("failed to insert speciesEucalyptus")

    const [depot] = await admin
      .insert(stockLocations)
      .values({
        tenantId,
        name: `Hangar-${crypto.randomUUID().slice(0, 8)}`,
        type: "warehouse",
        active: true,
      })
      .returning({ id: stockLocations.id })
    if (!depot) throw new Error("failed to insert depot")

    const [sachetType] = await admin
      .insert(sachetTypes)
      .values({
        tenantId,
        code: `ST-${crypto.randomUUID().slice(0, 8)}`,
        name: "Sachet 1.5kg",
        fillWeightG: 1500,
        active: true,
      })
      .returning({ id: sachetTypes.id })
    if (!sachetType) throw new Error("failed to insert sachetType")

    const [seedProfile] = await admin
      .insert(seedProfiles)
      .values({
        tenantId,
        speciesId: speciesPine.id,
        seedsPerKg: 10000,
        seedsPerSachet: 2,
        expectedGerminationPct: 80,
        pretreatment: "soak",
        germinationDays: 14,
        thinningRule: "keep_one",
        active: true,
      })
      .returning({ id: seedProfiles.id })
    if (!seedProfile) throw new Error("failed to insert seedProfile")

    const [bagMat] = await admin
      .insert(materials)
      .values({
        tenantId,
        name: `Sachets-${crypto.randomUUID().slice(0, 8)}`,
        category: "bag",
        baseUnit: "unit",
        tracksLots: false,
        active: true,
      })
      .returning({ id: materials.id })
    if (!bagMat) throw new Error("failed to insert bagMat")

    const [subMat] = await admin
      .insert(materials)
      .values({
        tenantId,
        name: `Substrat-${crypto.randomUUID().slice(0, 8)}`,
        category: "soil",
        baseUnit: "g",
        tracksLots: false,
        active: true,
      })
      .returning({ id: materials.id })
    if (!subMat) throw new Error("failed to insert subMat")

    const [seedMat] = await admin
      .insert(materials)
      .values({
        tenantId,
        name: `Graines-${crypto.randomUUID().slice(0, 8)}`,
        category: "seed",
        baseUnit: "g",
        tracksLots: true,
        active: true,
      })
      .returning({ id: materials.id })
    if (!seedMat) throw new Error("failed to insert seedMat")

    // Open initial stock
    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `init-bags-${crypto.randomUUID()}`,
      lines: [
        {
          materialId: bagMat.id,
          locationId: depot.id,
          qtyMilli: 50_000_000n,
          costMicro: 500_000_000n,
        },
      ],
    })

    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `init-sub-${crypto.randomUUID()}`,
      lines: [
        {
          materialId: subMat.id,
          locationId: depot.id,
          qtyMilli: 100_000_000_000n,
          costMicro: 500_000n,
        },
      ],
    })

    const seedLotRes = await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `init-seed-${crypto.randomUUID()}`,
      lines: [
        {
          materialId: seedMat.id,
          locationId: depot.id,
          lotCode: `LOT-SEED-${crypto.randomUUID().slice(0, 6)}`,
          qtyMilli: 20_000_000n,
          costMicro: 2_000_000_000n,
        },
      ],
    })

    // Retrieve created seed lot id
    const firstSeedMovementId = seedLotRes.lines[0]?.movementIds[0]
    if (!firstSeedMovementId) {
      throw new Error("No movement id returned for seed opening")
    }

    const [seedMovement] = await admin
      .select({ lotId: stockMovements.lotId })
      .from(stockMovements)
      .where(eq(stockMovements.id, firstSeedMovementId))

    if (!seedMovement || !seedMovement.lotId) {
      throw new Error("No seed lot found")
    }

    const seedLotId = seedMovement.lotId

    return {
      speciesPine,
      speciesEucalyptus,
      depot,
      sachetType,
      bagMat,
      subMat,
      seedMat,
      seedLotId,
      movementGroupId: seedLotRes.groupId,
    }
  })
}

describe("Care schedules repository", () => {
  test("schedule generation from programs", async () => {
    const env = await seedTestEnvironment(A.tenantId)

    // Program 1: for Pin d'Alep
    // - Irrigation every 2 days from day 0 to day 60 -> 31 tasks (0, 2, ..., 60)
    // - Fertilization day 30 one-off -> 1 task
    const [progPine] = await testDb.asAdmin((admin) =>
      admin
        .insert(carePrograms)
        .values({
          tenantId: A.tenantId,
          name: "Programme Pin d'Alep Standard",
          speciesId: env.speciesPine.id,
          growthStage: "seedling",
          active: true,
        })
        .returning({ id: carePrograms.id })
    )
    if (!progPine) throw new Error("failed to insert progPine")

    await testDb.asAdmin((admin) =>
      admin.insert(careProgramSteps).values([
        {
          tenantId: A.tenantId,
          programId: progPine.id,
          position: 1,
          type: "irrigation",
          startDay: 0,
          endDay: 60,
          everyDays: 2,
        },
        {
          tenantId: A.tenantId,
          programId: progPine.id,
          position: 2,
          type: "fertilization",
          startDay: 30,
          endDay: null,
          everyDays: null,
        },
      ])
    )

    // Program 2: for Eucalyptus (another species)
    const [progEuc] = await testDb.asAdmin((admin) =>
      admin
        .insert(carePrograms)
        .values({
          tenantId: A.tenantId,
          name: "Programme Eucalyptus",
          speciesId: env.speciesEucalyptus.id,
          growthStage: "seedling",
          active: true,
        })
        .returning({ id: carePrograms.id })
    )
    if (!progEuc) throw new Error("failed to insert progEuc")

    await testDb.asAdmin((admin) =>
      admin.insert(careProgramSteps).values([
        {
          tenantId: A.tenantId,
          programId: progEuc.id,
          position: 1,
          type: "treatment",
          startDay: 10,
          endDay: 40,
          everyDays: 5,
        },
      ])
    )

    // Create a batch of Pin d'Alep
    const batch = await createBatch(testDb.db, A, {
      speciesId: env.speciesPine.id,
      sachetTypeId: env.sachetType.id,
      plannedSachets: 1000,
      locationId: env.depot.id,
    })

    const sowingDate = "2026-03-01"

    // Generate care schedules
    await runAsTenant(testDb.db, A, "batch.create", async (tx) => {
      const res = await generateCareSchedules(tx, A, batch.id, { sowingDate, resowing: false })
      expect(res.generatedCount).toBe(32) // 31 irrigation + 1 fertilization
    })

    // Check generated tasks in care_schedules
    const tasks = await listCareTasks(testDb.db, A, { batchId: batch.id })
    expect(tasks.length).toBe(32)

    const irrigationTasks = tasks.filter((t) => t.type === "irrigation")
    expect(irrigationTasks.length).toBe(31)
    expect(irrigationTasks[0]?.dueDate).toBe("2026-03-01")
    expect(irrigationTasks[1]?.dueDate).toBe("2026-03-03")
    expect(irrigationTasks[30]?.dueDate).toBe("2026-04-30")

    const fertTasks = tasks.filter((t) => t.type === "fertilization")
    expect(fertTasks.length).toBe(1)
    expect(fertTasks[0]?.dueDate).toBe("2026-03-31")

    // No Eucalyptus tasks should have been generated
    const treatTasks = tasks.filter((t) => t.type === "treatment")
    expect(treatTasks.length).toBe(0)

    // Regeneration creates no duplicates (idempotent)
    await runAsTenant(testDb.db, A, "batch.create", async (tx) => {
      const res2 = await generateCareSchedules(tx, A, batch.id, { sowingDate, resowing: false })
      expect(res2.generatedCount).toBe(0)
    })

    const tasksAfter = await listCareTasks(testDb.db, A, { batchId: batch.id })
    expect(tasksAfter.length).toBe(32)
  })

  test("late tasks use the Algeria date", async () => {
    const env = await seedTestEnvironment(A.tenantId)
    const today = todayInAlgeria()
    const yesterday = addDaysIso(today, -1)
    const inThreeDays = addDaysIso(today, 3)

    const [prog] = await testDb.asAdmin((admin) =>
      admin
        .insert(carePrograms)
        .values({
          tenantId: A.tenantId,
          name: "Programme Test Late",
          speciesId: env.speciesPine.id,
          growthStage: "seedling",
          active: true,
        })
        .returning({ id: carePrograms.id })
    )
    if (!prog) throw new Error("failed to insert prog")

    const [step] = await testDb.asAdmin((admin) =>
      admin
        .insert(careProgramSteps)
        .values({
          tenantId: A.tenantId,
          programId: prog.id,
          position: 1,
          type: "irrigation",
          startDay: 0,
        })
        .returning({ id: careProgramSteps.id })
    )
    if (!step) throw new Error("failed to insert step")

    const batch = await createBatch(testDb.db, A, {
      speciesId: env.speciesPine.id,
      sachetTypeId: env.sachetType.id,
      plannedSachets: 500,
      locationId: env.depot.id,
    })

    // Insert 3 tasks: yesterday (late), today, and upcoming
    await testDb.asAdmin((admin) =>
      admin.insert(careSchedules).values([
        {
          tenantId: A.tenantId,
          batchId: batch.id,
          programId: prog.id,
          stepId: step.id,
          type: "irrigation",
          dueDate: yesterday,
          status: "due",
        },
        {
          tenantId: A.tenantId,
          batchId: batch.id,
          programId: prog.id,
          stepId: step.id,
          type: "irrigation",
          dueDate: today,
          status: "due",
        },
        {
          tenantId: A.tenantId,
          batchId: batch.id,
          programId: prog.id,
          stepId: step.id,
          type: "irrigation",
          dueDate: inThreeDays,
          status: "due",
        },
      ])
    )

    // countLateCareTasks uses todayInAlgeria()
    const lateCount = await countLateCareTasks(testDb.db, A)
    expect(lateCount).toBe(1)

    // List with view: "late"
    const lateTasks = await listCareTasks(testDb.db, A, { view: "late" })
    expect(lateTasks.length).toBe(1)
    expect(lateTasks[0]?.dueDate).toBe(yesterday)
    expect(lateTasks[0]?.isLate).toBe(true)

    // List with view: "today"
    const todayTasks = await listCareTasks(testDb.db, A, { view: "today" })
    expect(todayTasks.length).toBe(1)
    expect(todayTasks[0]?.dueDate).toBe(today)
    expect(todayTasks[0]?.isLate).toBe(false)

    // List with view: "upcoming"
    const upcomingTasks = await listCareTasks(testDb.db, A, { view: "upcoming" })
    expect(upcomingTasks.length).toBe(1)
    expect(upcomingTasks[0]?.dueDate).toBe(inThreeDays)
    expect(upcomingTasks[0]?.isLate).toBe(false)
  })

  test("cancelled batch cancels its care tasks", async () => {
    const env = await seedTestEnvironment(A.tenantId)

    const [prog] = await testDb.asAdmin((admin) =>
      admin
        .insert(carePrograms)
        .values({
          tenantId: A.tenantId,
          name: "Programme Cancel Batch",
          speciesId: env.speciesPine.id,
          growthStage: "seedling",
          active: true,
        })
        .returning({ id: carePrograms.id })
    )
    if (!prog) throw new Error("failed to insert prog")

    await testDb.asAdmin((admin) =>
      admin.insert(careProgramSteps).values([
        {
          tenantId: A.tenantId,
          programId: prog.id,
          position: 1,
          type: "irrigation",
          startDay: 0,
          endDay: 10,
          everyDays: 5,
        },
      ])
    )

    const batch = await createBatch(testDb.db, A, {
      speciesId: env.speciesPine.id,
      sachetTypeId: env.sachetType.id,
      plannedSachets: 500,
      locationId: env.depot.id,
    })

    // Sowing operation to enable finishProduction
    await addFilling(testDb.db, A, batch.id, {
      opDate: "2026-03-01",
      goodSachets: 500,
      damagedSachets: 0,
      bagMaterialId: env.bagMat.id,
      bagLocationId: env.depot.id,
      substrateMaterialId: env.subMat.id,
      substrateLocationId: env.depot.id,
      idempotencyKey: `fill-${crypto.randomUUID()}`,
    })

    // Sowing operation with resowing false
    await addSowing(testDb.db, A, batch.id, {
      opDate: "2026-03-02",
      sachetsSown: 500,
      seedLotId: env.seedLotId,
      seedLocationId: env.depot.id,
      resowing: false,
      idempotencyKey: `sow-${crypto.randomUUID()}`,
    })

    // Finish production -> batch becomes growing, care schedules generated automatically
    await finishProduction(testDb.db, A, batch.id, { expectedReadyDate: "2026-09-01" })

    const tasksBefore = await listCareTasks(testDb.db, A, { batchId: batch.id })
    expect(tasksBefore.length).toBeGreaterThan(0)
    expect(tasksBefore.every((t) => t.status === "due")).toBe(true)

    // Cancel the batch
    await cancelBatch(testDb.db, A, batch.id, "Annulation lot test")

    const tasksAfter = await testDb.asAdmin(async (admin) =>
      admin
        .select()
        .from(careSchedules)
        .where(eq(careSchedules.batchId, batch.id))
    )
    expect(tasksAfter.length).toBe(tasksBefore.length)
    expect(tasksAfter.every((t) => t.status === "cancelled")).toBe(true)

    const listAfter = await listCareTasks(testDb.db, A, { batchId: batch.id })
    expect(listAfter.length).toBe(0)
  })

  test("skip needs a reason", async () => {
    const env = await seedTestEnvironment(A.tenantId)

    const [prog] = await testDb.asAdmin((admin) =>
      admin
        .insert(carePrograms)
        .values({
          tenantId: A.tenantId,
          name: "Programme Skip Test",
          speciesId: env.speciesPine.id,
          growthStage: "seedling",
          active: true,
        })
        .returning({ id: carePrograms.id })
    )
    if (!prog) throw new Error("failed to insert prog")

    const [step] = await testDb.asAdmin((admin) =>
      admin
        .insert(careProgramSteps)
        .values({
          tenantId: A.tenantId,
          programId: prog.id,
          position: 1,
          type: "weeding",
          startDay: 15,
        })
        .returning({ id: careProgramSteps.id })
    )
    if (!step) throw new Error("failed to insert step")

    const batch = await createBatch(testDb.db, A, {
      speciesId: env.speciesPine.id,
      sachetTypeId: env.sachetType.id,
      plannedSachets: 500,
      locationId: env.depot.id,
    })

    const [task] = await testDb.asAdmin((admin) =>
      admin
        .insert(careSchedules)
        .values({
          tenantId: A.tenantId,
          batchId: batch.id,
          programId: prog.id,
          stepId: step.id,
          type: "weeding",
          dueDate: "2026-04-01",
          status: "due",
        })
        .returning({ id: careSchedules.id })
    )
    if (!task) throw new Error("failed to insert task")

    // Empty reason should fail
    try {
      await skipCareTask(testDb.db, A, task.id, "")
      expect.unreachable("expected ValidationError")
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError)
      const vErr = err as ValidationError
      expect(vErr.fieldErrors.reason).toBe("errors.care.skipReasonRequired")
    }

    // Whitespace reason should fail
    try {
      await skipCareTask(testDb.db, A, task.id, "   ")
      expect.unreachable("expected ValidationError")
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError)
      const vErr = err as ValidationError
      expect(vErr.fieldErrors.reason).toBe("errors.care.skipReasonRequired")
    }

    // Valid reason should succeed
    const res = await skipCareTask(testDb.db, A, task.id, "Pluie battante")
    expect(res.status).toBe("skipped")
    expect(res.skipReason).toBe("Pluie battante")

    const [updated] = await testDb.asAdmin((admin) =>
      admin.select().from(careSchedules).where(eq(careSchedules.id, task.id))
    )
    expect(updated?.status).toBe("skipped")
    expect(updated?.skipReason).toBe("Pluie battante")
  })

  test("postponed task moves its due date", async () => {
    const env = await seedTestEnvironment(A.tenantId)
    const today = todayInAlgeria()
    const targetDate = addDaysIso(today, 5)

    const [prog] = await testDb.asAdmin((admin) =>
      admin
        .insert(carePrograms)
        .values({
          tenantId: A.tenantId,
          name: "Programme Postpone Test",
          speciesId: env.speciesPine.id,
          growthStage: "seedling",
          active: true,
        })
        .returning({ id: carePrograms.id })
    )
    if (!prog) throw new Error("failed to insert prog")

    const [step] = await testDb.asAdmin((admin) =>
      admin
        .insert(careProgramSteps)
        .values({
          tenantId: A.tenantId,
          programId: prog.id,
          position: 1,
          type: "irrigation",
          startDay: 0,
        })
        .returning({ id: careProgramSteps.id })
    )
    if (!step) throw new Error("failed to insert step")

    const batch = await createBatch(testDb.db, A, {
      speciesId: env.speciesPine.id,
      sachetTypeId: env.sachetType.id,
      plannedSachets: 500,
      locationId: env.depot.id,
    })

    const [task] = await testDb.asAdmin((admin) =>
      admin
        .insert(careSchedules)
        .values({
          tenantId: A.tenantId,
          batchId: batch.id,
          programId: prog.id,
          stepId: step.id,
          type: "irrigation",
          dueDate: today,
          status: "due",
        })
        .returning({ id: careSchedules.id })
    )
    if (!task) throw new Error("failed to insert task")

    // Postpone to targetDate
    const res = await postponeCareTask(testDb.db, A, task.id, targetDate)
    expect(res.status).toBe("postponed")
    expect(res.dueDate).toBe(targetDate)
    expect(res.postponedTo).toBe(targetDate)

    const [updated] = await testDb.asAdmin((admin) =>
      admin.select().from(careSchedules).where(eq(careSchedules.id, task.id))
    )
    expect(updated?.status).toBe("postponed")
    expect(updated?.dueDate).toBe(targetDate)
    expect(updated?.postponedTo).toBe(targetDate)

    // Create a second task with date targetDate + 1
    const nextDate = addDaysIso(today, 6)
    const [task2] = await testDb.asAdmin((admin) =>
      admin
        .insert(careSchedules)
        .values({
          tenantId: A.tenantId,
          batchId: batch.id,
          programId: prog.id,
          stepId: step.id,
          type: "irrigation",
          dueDate: nextDate,
          status: "due",
        })
        .returning({ id: careSchedules.id })
    )
    if (!task2) throw new Error("failed to insert task2")

    // Attempting to postpone task2 to targetDate should fail with duplicateDay
    try {
      await postponeCareTask(testDb.db, A, task2.id, targetDate)
      expect.unreachable("expected ValidationError")
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError)
      const vErr = err as ValidationError
      expect(vErr.fieldErrors.dueDate).toBe("errors.care.duplicateDay")
    }

    // Viewer cannot postpone
    await expect(
      postponeCareTask(testDb.db, viewerA, task2.id, nextDate)
    ).rejects.toThrow(PermissionDeniedError)

    // Cannot postpone a cancelled task
    await testDb.asAdmin((admin) =>
      admin.update(careSchedules).set({ status: "cancelled" }).where(eq(careSchedules.id, task2.id))
    )
    await expect(
      postponeCareTask(testDb.db, A, task2.id, nextDate)
    ).rejects.toThrow(ConflictError)
  })

  test("late tasks exclude closed batches", async () => {
    const env = await seedTestEnvironment(A.tenantId)
    const today = todayInAlgeria()
    const yesterday = addDaysIso(today, -1)

    const [prog] = await testDb.asAdmin((admin) =>
      admin
        .insert(carePrograms)
        .values({
          tenantId: A.tenantId,
          name: "Programme Late Closed Test",
          speciesId: env.speciesPine.id,
          growthStage: "seedling",
          active: true,
        })
        .returning({ id: carePrograms.id })
    )
    if (!prog) throw new Error("failed to insert prog")

    const [step] = await testDb.asAdmin((admin) =>
      admin
        .insert(careProgramSteps)
        .values({
          tenantId: A.tenantId,
          programId: prog.id,
          position: 1,
          type: "irrigation",
          startDay: 0,
        })
        .returning({ id: careProgramSteps.id })
    )
    if (!step) throw new Error("failed to insert step")

    const closedBatch = await createBatch(testDb.db, A, {
      speciesId: env.speciesPine.id,
      sachetTypeId: env.sachetType.id,
      plannedSachets: 500,
      locationId: env.depot.id,
    })

    const growingBatch = await createBatch(testDb.db, A, {
      speciesId: env.speciesPine.id,
      sachetTypeId: env.sachetType.id,
      plannedSachets: 300,
      locationId: env.depot.id,
    })

    // Insert late tasks for both batches
    const [closedTask] = await testDb.asAdmin((admin) =>
      admin
        .insert(careSchedules)
        .values({
          tenantId: A.tenantId,
          batchId: closedBatch.id,
          programId: prog.id,
          stepId: step.id,
          type: "irrigation",
          dueDate: yesterday,
          status: "due",
        })
        .returning({ id: careSchedules.id })
    )
    if (!closedTask) throw new Error("failed to insert closedTask")

    const [growingTask] = await testDb.asAdmin((admin) =>
      admin
        .insert(careSchedules)
        .values({
          tenantId: A.tenantId,
          batchId: growingBatch.id,
          programId: prog.id,
          stepId: step.id,
          type: "irrigation",
          dueDate: yesterday,
          status: "due",
        })
        .returning({ id: careSchedules.id })
    )
    if (!growingTask) throw new Error("failed to insert growingTask")

    // Set batch statuses: growingBatch -> growing, closedBatch -> closed
    await testDb.asAdmin((admin) =>
      admin
        .update(productionBatches)
        .set({ status: "growing" })
        .where(eq(productionBatches.id, growingBatch.id))
    )
    await testDb.asAdmin((admin) =>
      admin
        .update(productionBatches)
        .set({ status: "closed" })
        .where(eq(productionBatches.id, closedBatch.id))
    )

    // countLateCareTasks must exclude closed batches (should count only growingBatch)
    const lateCount = await countLateCareTasks(testDb.db, A)
    expect(lateCount).toBe(1)

    // listCareTasks with view: "late" must exclude closed batches
    const lateTasks = await listCareTasks(testDb.db, A, { view: "late" })
    expect(lateTasks.length).toBe(1)
    expect(lateTasks[0]?.id).toBe(growingTask.id)
    expect(lateTasks[0]?.batchId).toBe(growingBatch.id)

    // listCareTasks without view must also exclude closed batches
    const allTasks = await listCareTasks(testDb.db, A)
    expect(allTasks.length).toBe(1)
    expect(allTasks[0]?.id).toBe(growingTask.id)

    // If growingBatch is also closed, countLateCareTasks drops to 0
    await testDb.asAdmin((admin) =>
      admin
        .update(productionBatches)
        .set({ status: "closed" })
        .where(eq(productionBatches.id, growingBatch.id))
    )
    expect(await countLateCareTasks(testDb.db, A)).toBe(0)
    expect((await listCareTasks(testDb.db, A, { view: "late" })).length).toBe(0)
    expect((await listCareTasks(testDb.db, A)).length).toBe(0)
  })
})

