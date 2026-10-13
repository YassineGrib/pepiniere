import { afterEach, beforeEach, describe, expect, test } from "vitest"
import { eq } from "drizzle-orm"

import {
  ConflictError,
  DEFAULT_ROLES,
  NotFoundError,
  ValidationError,
} from "@workspace/domain"

import { createTestDb } from "../client.ts"
import { auditLogs, careProgramSteps, tenants } from "../schema.ts"
import { PermissionDeniedError, runAsTenant, type TenantContext } from "../tenant.ts"
import { createCatalogRecord, setCatalogRecordActive } from "../catalogs/repository.ts"
import {
  createCareProgram,
  getCareProgram,
  listCarePrograms,
  setCareProgramActive,
  updateCareProgram,
} from "./repository.ts"

let testDb: Awaited<ReturnType<typeof createTestDb>>
let A: TenantContext
let B: TenantContext
let viewerA: TenantContext

beforeEach(async () => {
  testDb = await createTestDb()
  const rows = await testDb.asAdmin((admin) =>
    admin
      .insert(tenants)
      .values([
        { name: "A", slug: "a" },
        { name: "B", slug: "b" },
      ])
      .returning({ id: tenants.id })
  )
  const tenantA = rows[0]?.id
  const tenantB = rows[1]?.id
  if (!tenantA || !tenantB) throw new Error("failed to seed tenants")
  A = { tenantId: tenantA, userId: "owner-a", permissions: DEFAULT_ROLES.owner }
  B = { tenantId: tenantB, userId: "owner-b", permissions: DEFAULT_ROLES.owner }
  viewerA = { ...A, userId: "viewer-a", permissions: DEFAULT_ROLES.viewer }
})

afterEach(async () => {
  await testDb.close()
})

const material = {
  name: "Engrais NPK",
  category: "fertilizer",
  baseUnit: "g",
  minStock: "50000",
  tracksLots: false,
  tracksExpiry: false,
}

const materialPesticide = {
  name: "Bouillie Bordelaise",
  category: "fungicide",
  baseUnit: "g",
  minStock: "20000",
  tracksLots: false,
  tracksExpiry: false,
}

const pine = {
  nameAr: "صنوبر حلبي",
  nameFr: "Pin d’Alep",
  scientificName: "Pinus halepensis",
  category: "conifer",
}

const protocolFor = (materialId: string, speciesId = "") => ({
  name: "Traitement Fongicide",
  materialId,
  speciesId,
  growthStage: "seedling",
  dose: "2,5",
  doseUnit: "ml_per_l",
  approvedBy: "Ingénieur Agronome",
})

const errorKeysOf = async (promise: Promise<unknown>) => {
  try {
    await promise
  } catch (error) {
    if (error instanceof ValidationError) return error.fieldErrors
    throw error
  }
  throw new Error("expected ValidationError")
}

describe("care programs repository", () => {
  test("type-dependent fields are required", async () => {
    // 1. Irrigation step without method
    const errIrrigation = await errorKeysOf(
      createCareProgram(testDb.db, A, {
        name: "Prog Irrigation Sans Methode",
        growthStage: "seedling",
        steps: [{ position: 0, type: "irrigation", startDay: 0 }],
      })
    )
    expect(errIrrigation).toHaveProperty("steps.0.method")

    // 2. Fertilization step without material
    const errFert = await errorKeysOf(
      createCareProgram(testDb.db, A, {
        name: "Prog Fertilisation Sans Materiau",
        growthStage: "seedling",
        steps: [{ position: 0, type: "fertilization", startDay: 0 }],
      })
    )
    expect(errFert).toHaveProperty("steps.0.materialId")

    // 3. Treatment step without protocol
    const errTreatment = await errorKeysOf(
      createCareProgram(testDb.db, A, {
        name: "Prog Traitement Sans Protocole",
        growthStage: "seedling",
        steps: [{ position: 0, type: "treatment", startDay: 0 }],
      })
    )
    expect(errTreatment).toHaveProperty("steps.0.treatmentProtocolId")

    // 4. Switching step type in update re-applies the rule
    const prog = await createCareProgram(testDb.db, A, {
      name: "Prog Switching",
      growthStage: "seedling",
      steps: [{ position: 0, type: "irrigation", startDay: 0, method: "sprinkler" }],
    })

    const errSwitch = await errorKeysOf(
      updateCareProgram(testDb.db, A, prog.id, {
        name: "Prog Switching",
        growthStage: "seedling",
        steps: [{ position: 0, type: "treatment", startDay: 0 }],
      })
    )
    expect(errSwitch).toHaveProperty("steps.0.treatmentProtocolId")
  })

  test("invalid update keeps existing steps", async () => {
    const matA = await createCatalogRecord(testDb.db, A, "materials", material)
    const prog = await createCareProgram(testDb.db, A, {
      name: "Programme Initial",
      growthStage: "seedling",
      steps: [
        { position: 0, type: "irrigation", startDay: 0, method: "drip" },
        { position: 1, type: "fertilization", startDay: 10, materialId: matA.id },
      ],
    })

    const matB = await createCatalogRecord(testDb.db, B, "materials", material)
    await expect(
      updateCareProgram(testDb.db, A, prog.id, {
        name: "Programme Initial",
        growthStage: "seedling",
        steps: [
          { position: 0, type: "fertilization", startDay: 5, materialId: matB.id },
        ],
      })
    ).rejects.toBeInstanceOf(ValidationError)

    const fresh = await getCareProgram(testDb.db, A, prog.id)
    expect(fresh.steps).toHaveLength(2)
    expect(fresh.steps).toEqual(prog.steps)
  })

  test("rejects another nursery's protocol in steps", async () => {
    const matB = await createCatalogRecord(testDb.db, B, "materials", materialPesticide)
    const protoB = await createCatalogRecord(
      testDb.db,
      B,
      "treatment_protocols",
      protocolFor(matB.id)
    )

    const errors = await errorKeysOf(
      createCareProgram(testDb.db, A, {
        name: "Prog Cross Nursery",
        growthStage: "seedling",
        steps: [
          { position: 0, type: "treatment", startDay: 5, treatmentProtocolId: protoB.id },
        ],
      })
    )
    expect(errors).toMatchObject({
      "steps.0.treatmentProtocolId": "errors.field.reference",
    })

    const pineB = await createCatalogRecord(testDb.db, B, "tree_species", pine)
    const speciesErrors = await errorKeysOf(
      createCareProgram(testDb.db, A, {
        name: "Prog Cross Species",
        growthStage: "seedling",
        speciesId: pineB.id,
        steps: [{ position: 0, type: "irrigation", startDay: 0, method: "manual" }],
      })
    )
    expect(speciesErrors).toMatchObject({
      speciesId: "errors.field.reference",
    })

    // Cross-nursery material in steps rejected
    const materialErrors = await errorKeysOf(
      createCareProgram(testDb.db, A, {
        name: "Prog Cross Material In Steps",
        growthStage: "seedling",
        steps: [
          {
            position: 0,
            type: "fertilization",
            startDay: 5,
            materialId: matB.id,
            quantity: 1,
            quantityUnit: "g_per_l",
          },
        ],
      })
    )
    expect(materialErrors["steps.0.materialId"]).toBe("errors.field.reference")
  })

  test("rejects another nursery's material in steps", async () => {
    const matA = await createCatalogRecord(testDb.db, A, "materials", material)
    const matB = await createCatalogRecord(testDb.db, B, "materials", materialPesticide)

    const errors = await errorKeysOf(
      createCareProgram(testDb.db, A, {
        name: "Prog Cross Material",
        growthStage: "seedling",
        steps: [
          {
            position: 0,
            type: "fertilization",
            startDay: 0,
            materialId: matA.id,
            quantity: 1,
            quantityUnit: "g_per_l",
          },
          {
            position: 1,
            type: "fertilization",
            startDay: 5,
            materialId: matB.id,
            quantity: 2,
            quantityUnit: "g_per_l",
          },
        ],
      })
    )
    expect(errors["steps.1.materialId"]).toBe("errors.field.reference")
    expect(errors["steps.0.materialId"]).toBeUndefined()
  })

  test("day range rules", async () => {
    // 1. endDay < startDay rejected
    const errEndBeforeStart = await errorKeysOf(
      createCareProgram(testDb.db, A, {
        name: "Prog End Before Start",
        growthStage: "seedling",
        steps: [
          {
            position: 0,
            type: "irrigation",
            startDay: 10,
            endDay: 5,
            method: "sprinkler",
          },
        ],
      })
    )
    expect(errEndBeforeStart).toMatchObject({
      "steps.0.endDay": "errors.care.endBeforeStart",
    })

    // 2. endDay = startDay allowed
    const validSameDay = await createCareProgram(testDb.db, A, {
      name: "Prog Same Day",
      growthStage: "seedling",
      steps: [
        {
          position: 0,
          type: "irrigation",
          startDay: 10,
          endDay: 10,
          method: "sprinkler",
        },
      ],
    })
    expect(validSameDay.steps[0]?.endDay).toBe(10)

    // 3. everyDays 0 rejected (range)
    const errEveryDaysZero = await errorKeysOf(
      createCareProgram(testDb.db, A, {
        name: "Prog Every Days Zero",
        growthStage: "seedling",
        steps: [
          {
            position: 0,
            type: "irrigation",
            startDay: 0,
            everyDays: 0,
            method: "sprinkler",
          },
        ],
      })
    )
    expect(errEveryDaysZero).toMatchObject({
      "steps.0.everyDays": "errors.field.range",
    })
  })

  test("deactivated material can be kept on update", async () => {
    const mat = await createCatalogRecord(testDb.db, A, "materials", material)

    const prog = await createCareProgram(testDb.db, A, {
      name: "Prog Engrais",
      growthStage: "growth",
      steps: [
        {
          position: 0,
          type: "fertilization",
          startDay: 15,
          materialId: mat.id,
          quantity: 2.5,
          quantityUnit: "g_per_l",
        },
      ],
    })

    await setCatalogRecordActive(testDb.db, A, "materials", mat.id, false)

    const updated = await updateCareProgram(testDb.db, A, prog.id, {
      name: "Prog Engrais",
      growthStage: "growth",
      notes: "Mis à jour avec matériau désactivé",
      steps: [
        {
          position: 0,
          type: "fertilization",
          startDay: 15,
          materialId: mat.id,
          quantity: 2.5,
          quantityUnit: "g_per_l",
        },
      ],
    })
    expect(updated.notes).toBe("Mis à jour avec matériau désactivé")

    const errNew = await errorKeysOf(
      createCareProgram(testDb.db, A, {
        name: "Nouveau Prog Engrais Inactif",
        growthStage: "growth",
        steps: [
          {
            position: 0,
            type: "fertilization",
            startDay: 15,
            materialId: mat.id,
            quantity: 2.5,
            quantityUnit: "g_per_l",
          },
        ],
      })
    )
    expect(errNew).toMatchObject({
      "steps.0.materialId": "errors.field.reference",
    })
  })

  test("viewer cannot create care programs", async () => {
    const progInput = {
      name: "Prog Par Viewer",
      growthStage: "germination",
      steps: [{ position: 0, type: "irrigation", startDay: 0, method: "manual" }],
    }

    await expect(createCareProgram(testDb.db, viewerA, progInput)).rejects.toBeInstanceOf(
      PermissionDeniedError
    )

    const created = await createCareProgram(testDb.db, A, progInput)

    await expect(
      updateCareProgram(testDb.db, viewerA, created.id, progInput)
    ).rejects.toBeInstanceOf(PermissionDeniedError)

    await expect(
      setCareProgramActive(testDb.db, viewerA, created.id, false)
    ).rejects.toBeInstanceOf(PermissionDeniedError)

    const visible = await getCareProgram(testDb.db, viewerA, created.id)
    expect(visible.name).toBe("Prog Par Viewer")

    const list = await listCarePrograms(testDb.db, viewerA)
    expect(list.some((p) => p.id === created.id)).toBe(true)
  })

  test("name is unique case-insensitively", async () => {
    await createCareProgram(testDb.db, A, {
      name: "Programme Arrosage",
      growthStage: "seedling",
      steps: [{ position: 0, type: "irrigation", startDay: 0, method: "sprinkler" }],
    })

    await expect(
      createCareProgram(testDb.db, A, {
        name: "programme arrosage",
        growthStage: "seedling",
        steps: [{ position: 0, type: "irrigation", startDay: 0, method: "sprinkler" }],
      })
    ).rejects.toBeInstanceOf(ConflictError)

    await expect(
      createCareProgram(testDb.db, A, {
        name: "PROGRAMME ARROSAGE",
        growthStage: "seedling",
        steps: [{ position: 0, type: "irrigation", startDay: 0, method: "sprinkler" }],
      })
    ).rejects.toBeInstanceOf(ConflictError)

    const other = await createCareProgram(testDb.db, A, {
      name: "Programme Desherbage",
      growthStage: "seedling",
      steps: [{ position: 0, type: "weeding", startDay: 10 }],
    })

    await expect(
      updateCareProgram(testDb.db, A, other.id, {
        name: "programme arrosage",
        growthStage: "seedling",
        steps: [{ position: 0, type: "weeding", startDay: 10 }],
      })
    ).rejects.toBeInstanceOf(ConflictError)

    const updatedCase = await updateCareProgram(testDb.db, A, other.id, {
      name: "programme desherbage",
      growthStage: "seedling",
      steps: [{ position: 0, type: "weeding", startDay: 10 }],
    })
    expect(updatedCase.name).toBe("programme desherbage")
  })

  test("list hides inactive unless asked", async () => {
    const p1 = await createCareProgram(testDb.db, A, {
      name: "Programme Actif",
      growthStage: "seedling",
      steps: [{ position: 0, type: "irrigation", startDay: 0, method: "manual" }],
    })

    const p2 = await createCareProgram(testDb.db, A, {
      name: "Programme Inactif",
      growthStage: "seedling",
      steps: [{ position: 0, type: "irrigation", startDay: 0, method: "drip" }],
    })

    await setCareProgramActive(testDb.db, A, p2.id, false)

    const activeOnly = await listCarePrograms(testDb.db, A)
    expect(activeOnly.map((p) => p.id)).toContain(p1.id)
    expect(activeOnly.map((p) => p.id)).not.toContain(p2.id)

    const all = await listCarePrograms(testDb.db, A, { includeInactive: true })
    expect(all.map((p) => p.id)).toContain(p1.id)
    expect(all.map((p) => p.id)).toContain(p2.id)
  })

  test("audit rows are written", async () => {
    const created = await createCareProgram(testDb.db, A, {
      name: "Programme Audit",
      growthStage: "growth",
      steps: [{ position: 0, type: "irrigation", startDay: 0, method: "manual" }],
    })

    await updateCareProgram(testDb.db, A, created.id, {
      name: "Programme Audit Modifié",
      growthStage: "growth",
      steps: [{ position: 0, type: "irrigation", startDay: 1, method: "sprinkler" }],
    })

    await setCareProgramActive(testDb.db, A, created.id, false)
    await setCareProgramActive(testDb.db, A, created.id, true)

    const auditsA = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(auditLogs)
    )
    const careAudits = auditsA.filter((a) => a.entityType === "care_programs")
    const actions = careAudits.map((a) => a.action)

    expect(actions).toContain("care_program.create")
    expect(actions).toContain("care_program.update")
    expect(actions).toContain("care_program.deactivate")
    expect(actions).toContain("care_program.activate")

    for (const entry of careAudits) {
      expect(entry.userId).toBe(A.userId)
      expect(entry.entityId).toBe(created.id)
    }

    const auditsB = await runAsTenant(testDb.db, B, null, (tx) =>
      tx.select().from(auditLogs)
    )
    expect(auditsB.filter((a) => a.entityType === "care_programs")).toEqual([])
  })

  test("steps keep their order", async () => {
    const prog = await createCareProgram(testDb.db, A, {
      name: "Programme Ordonné",
      growthStage: "seedling",
      steps: [
        { position: 0, type: "irrigation", startDay: 0, method: "manual" },
        { position: 1, type: "weeding", startDay: 14 },
        { position: 2, type: "root_pruning", startDay: 30 },
      ],
    })

    expect(prog.steps).toHaveLength(3)
    expect(prog.steps[0]?.position).toBe(0)
    expect(prog.steps[0]?.type).toBe("irrigation")
    expect(prog.steps[1]?.position).toBe(1)
    expect(prog.steps[1]?.type).toBe("weeding")
    expect(prog.steps[2]?.position).toBe(2)
    expect(prog.steps[2]?.type).toBe("root_pruning")

    const fetched = await getCareProgram(testDb.db, A, prog.id)
    expect(fetched.steps.map((s) => s.position)).toEqual([0, 1, 2])
    expect(fetched.steps.map((s) => s.type)).toEqual(["irrigation", "weeding", "root_pruning"])

    const listed = await listCarePrograms(testDb.db, A)
    const match = listed.find((p) => p.id === prog.id)
    expect(match?.steps.map((s) => s.position)).toEqual([0, 1, 2])
  })

  test("deactivated species can be kept on update but rejected for new links", async () => {
    const sp = await createCatalogRecord(testDb.db, A, "tree_species", pine)
    const prog = await createCareProgram(testDb.db, A, {
      name: "Programme Pin",
      growthStage: "seedling",
      speciesId: sp.id,
      steps: [{ position: 0, type: "irrigation", startDay: 0, method: "manual" }],
    })

    await setCatalogRecordActive(testDb.db, A, "tree_species", sp.id, false)

    await expect(
      updateCareProgram(testDb.db, A, prog.id, {
        name: "Programme Pin Modifié",
        growthStage: "seedling",
        speciesId: sp.id,
        steps: [{ position: 0, type: "irrigation", startDay: 0, method: "manual" }],
      })
    ).resolves.toMatchObject({ name: "Programme Pin Modifié" })

    const errors = await errorKeysOf(
      createCareProgram(testDb.db, A, {
        name: "Nouveau Programme Pin Inactif",
        growthStage: "seedling",
        speciesId: sp.id,
        steps: [{ position: 0, type: "irrigation", startDay: 0, method: "manual" }],
      })
    )
    expect(errors).toMatchObject({ speciesId: "errors.field.reference" })
  })

  test("getCareProgram returns NotFoundError for bad uuid or invisible program", async () => {
    await expect(getCareProgram(testDb.db, A, "not-a-uuid")).rejects.toBeInstanceOf(NotFoundError)
    await expect(
      getCareProgram(testDb.db, A, "00000000-0000-4000-8000-000000000000")
    ).rejects.toBeInstanceOf(NotFoundError)

    const progA = await createCareProgram(testDb.db, A, {
      name: "Programme Tenant A",
      growthStage: "seedling",
      steps: [{ position: 0, type: "irrigation", startDay: 0, method: "manual" }],
    })

    await expect(getCareProgram(testDb.db, B, progA.id)).rejects.toBeInstanceOf(NotFoundError)
  })

  test("successful update replaces steps", async () => {
    const prog = await createCareProgram(testDb.db, A, {
      name: "Programme Remplacement",
      growthStage: "seedling",
      steps: [
        { position: 0, type: "irrigation", startDay: 0, method: "manual" },
        { position: 1, type: "weeding", startDay: 14 },
        { position: 2, type: "root_pruning", startDay: 30 },
      ],
    })
    expect(prog.steps).toHaveLength(3)

    await updateCareProgram(testDb.db, A, prog.id, {
      name: "Programme Remplacement",
      growthStage: "seedling",
      steps: [
        { position: 0, type: "irrigation", startDay: 5, method: "sprinkler" },
      ],
    })

    const fresh = await getCareProgram(testDb.db, A, prog.id)
    expect(fresh.steps).toHaveLength(1)
    expect(fresh.steps[0]).toMatchObject({
      position: 0,
      type: "irrigation",
      startDay: 5,
      method: "sprinkler",
    })

    const stepRows = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(careProgramSteps)
        .where(eq(careProgramSteps.programId, prog.id))
    )
    expect(stepRows).toHaveLength(1)
    expect(stepRows[0]).toMatchObject({
      position: 0,
      type: "irrigation",
      startDay: 5,
      method: "sprinkler",
    })
  })
})
