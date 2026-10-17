import { afterEach, beforeEach, describe, expect, test } from "vitest"

import { DEFAULT_ROLES } from "@workspace/domain"

import { createTestDb } from "../client.ts"
import {
  carePrograms,
  careProgramSteps,
  careRecordBatches,
  careRecords,
  careSchedules,
  employees,
  laborEntries,
  productionBatches,
  sachetTypes,
  tenants,
  treeSpecies,
} from "../schema.ts"
import { runAsTenant, type TenantContext } from "../tenant.ts"

let testDb: Awaited<ReturnType<typeof createTestDb>>
let A: TenantContext
let B: TenantContext

beforeEach(async () => {
  testDb = await createTestDb()
  const rows = await testDb.asAdmin((admin) =>
    admin
      .insert(tenants)
      .values([
        { name: "Pépinière A", slug: "pepiniere-a" },
        { name: "Pépinière B", slug: "pepiniere-b" },
      ])
      .returning({ id: tenants.id })
  )
  const tenantA = rows[0]?.id
  const tenantB = rows[1]?.id
  if (!tenantA || !tenantB) throw new Error("failed to seed tenants")

  A = { tenantId: tenantA, userId: "owner-a", permissions: DEFAULT_ROLES.owner }
  B = { tenantId: tenantB, userId: "owner-b", permissions: DEFAULT_ROLES.owner }
})

afterEach(async () => {
  await testDb.close()
})

function errorMessage(err: unknown): string {
  const e = err as (Error & { cause?: Error }) | null | undefined
  return String(e?.cause?.message ?? e?.message ?? "")
}

async function seedPrerequisites(tenantId: string) {
  return testDb.asAdmin(async (admin) => {
    const [species] = await admin
      .insert(treeSpecies)
      .values({
        tenantId,
        nameAr: `صنوبر-${crypto.randomUUID()}`,
        nameFr: `Pin-${crypto.randomUUID()}`,
        category: "conifer",
      })
      .returning()
    if (!species) throw new Error("failed to seed species")

    const [sachet] = await admin
      .insert(sachetTypes)
      .values({
        tenantId,
        code: `ST-${crypto.randomUUID().slice(0, 8)}`,
        name: "Standard",
      })
      .returning()
    if (!sachet) throw new Error("failed to seed sachet type")

    const [batch] = await admin
      .insert(productionBatches)
      .values({
        tenantId,
        number: `B-${crypto.randomUUID().slice(0, 8)}`,
        speciesId: species.id,
        sachetTypeId: sachet.id,
        plannedSachets: 500,
        status: "growing",
      })
      .returning()
    if (!batch) throw new Error("failed to seed batch")

    const [prog] = await admin
      .insert(carePrograms)
      .values({
        tenantId,
        name: `Prog-${crypto.randomUUID().slice(0, 8)}`,
        growthStage: "germination",
      })
      .returning()
    if (!prog) throw new Error("failed to seed program")

    const [step] = await admin
      .insert(careProgramSteps)
      .values({
        tenantId,
        programId: prog.id,
        position: 1,
        type: "irrigation",
        startDay: 1,
      })
      .returning()
    if (!step) throw new Error("failed to seed step")

    return { species, sachet, batch, program: prog, step }
  })
}

async function seedEmployee(tenantId: string) {
  return testDb.asAdmin(async (admin) => {
    const [emp] = await admin
      .insert(employees)
      .values({
        tenantId,
        name: `Ouvrier-${crypto.randomUUID().slice(0, 8)}`,
        active: true,
      })
      .returning()
    if (!emp) throw new Error("failed to seed employee")
    return emp
  })
}

describe("care schema and RLS", () => {
  test("tenant isolation on the three tables", async () => {
    const { batch: batchA, program: progA, step: stepA } = await seedPrerequisites(A.tenantId)

    const [recordA] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .insert(careRecords)
        .values({
          tenantId: A.tenantId,
          recordDate: "2026-05-01",
          type: "irrigation",
          waterLitres: "120.500",
          status: "posted",
          notes: "Arrosage parcelle 1",
        })
        .returning()
    )
    if (!recordA) throw new Error("failed to insert care record A")

    const [scheduleA] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .insert(careSchedules)
        .values({
          tenantId: A.tenantId,
          batchId: batchA.id,
          programId: progA.id,
          stepId: stepA.id,
          type: "irrigation",
          dueDate: "2026-05-01",
          status: "done",
          careRecordId: recordA.id,
        })
        .returning()
    )
    if (!scheduleA) throw new Error("failed to insert care schedule A")

    const [recordBatchA] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .insert(careRecordBatches)
        .values({
          tenantId: A.tenantId,
          careRecordId: recordA.id,
          batchId: batchA.id,
          sachets: 500,
          shareMicro: 1000000n,
        })
        .returning()
    )
    if (!recordBatchA) throw new Error("failed to insert care record batch A")

    // Tenant B must see none of Tenant A's records
    const bRecords = await runAsTenant(testDb.db, B, null, (tx) =>
      tx.select().from(careRecords)
    )
    expect(bRecords).toEqual([])

    const bSchedules = await runAsTenant(testDb.db, B, null, (tx) =>
      tx.select().from(careSchedules)
    )
    expect(bSchedules).toEqual([])

    const bRecordBatches = await runAsTenant(testDb.db, B, null, (tx) =>
      tx.select().from(careRecordBatches)
    )
    expect(bRecordBatches).toEqual([])

    // Tenant A sees its own rows
    const aRecords = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(careRecords)
    )
    expect(aRecords).toHaveLength(1)
    expect(aRecords[0]?.id).toBe(recordA.id)

    const aSchedules = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(careSchedules)
    )
    expect(aSchedules).toHaveLength(1)
    expect(aSchedules[0]?.id).toBe(scheduleA.id)

    const aRecordBatches = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(careRecordBatches)
    )
    expect(aRecordBatches).toHaveLength(1)
    expect(aRecordBatches[0]?.id).toBe(recordBatchA.id)
  })

  test("care task unique per batch, step and day", async () => {
    const { batch, program, step } = await seedPrerequisites(A.tenantId)

    // First task on 2026-05-10 succeeds
    const [task1] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .insert(careSchedules)
        .values({
          tenantId: A.tenantId,
          batchId: batch.id,
          programId: program.id,
          stepId: step.id,
          type: "irrigation",
          dueDate: "2026-05-10",
        })
        .returning()
    )
    expect(task1).toBeDefined()
    expect(task1?.dueDate).toBe("2026-05-10")

    // Duplicate insert for same batch, step and day must fail
    let duplicateError: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx.insert(careSchedules).values({
          tenantId: A.tenantId,
          batchId: batch.id,
          programId: program.id,
          stepId: step.id,
          type: "irrigation",
          dueDate: "2026-05-10",
        })
      )
    } catch (err) {
      duplicateError = err
    }
    expect(duplicateError).not.toBeNull()
    expect(errorMessage(duplicateError)).toMatch(/care_schedules_key|unique/i)

    // Same batch and step with a different day succeeds
    const [taskNextDay] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .insert(careSchedules)
        .values({
          tenantId: A.tenantId,
          batchId: batch.id,
          programId: program.id,
          stepId: step.id,
          type: "irrigation",
          dueDate: "2026-05-12",
        })
        .returning()
    )
    expect(taskNextDay).toBeDefined()
    expect(taskNextDay?.dueDate).toBe("2026-05-12")

    // Different step for same batch and same day succeeds
    const [step2] = await testDb.asAdmin((admin) =>
      admin
        .insert(careProgramSteps)
        .values({
          tenantId: A.tenantId,
          programId: program.id,
          position: 2,
          type: "fertilization",
          startDay: 1,
        })
        .returning()
    )
    if (!step2) throw new Error("failed to seed step 2")

    const [taskStep2] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .insert(careSchedules)
        .values({
          tenantId: A.tenantId,
          batchId: batch.id,
          programId: program.id,
          stepId: step2.id,
          type: "fertilization",
          dueDate: "2026-05-10",
        })
        .returning()
    )
    expect(taskStep2).toBeDefined()
    expect(taskStep2?.stepId).toBe(step2.id)
  })

  test("labour entries accept the care source", async () => {
    const emp = await seedEmployee(A.tenantId)

    // Inserting a labor entry with sourceType 'care' succeeds
    const [entry] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .insert(laborEntries)
        .values({
          tenantId: A.tenantId,
          employeeId: emp.id,
          workDate: "2026-05-10",
          task: "irrigation",
          sourceType: "care",
          sourceId: crypto.randomUUID(),
          qtyProduced: "1.000",
        })
        .returning()
    )
    expect(entry).toBeDefined()
    expect(entry?.sourceType).toBe("care")

    // Invalid source type is rejected by check constraint
    let invalidError: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx.insert(laborEntries).values({
          tenantId: A.tenantId,
          employeeId: emp.id,
          workDate: "2026-05-10",
          task: "irrigation",
          sourceType: "invalid_source",
          qtyProduced: "1.000",
        })
      )
    } catch (err) {
      invalidError = err
    }
    expect(invalidError).not.toBeNull()
    expect(errorMessage(invalidError)).toMatch(/labor_entries_source_type_check|check/i)
  })
})
