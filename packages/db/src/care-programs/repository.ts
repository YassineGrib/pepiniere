import { and, asc, eq, inArray, ne, sql } from "drizzle-orm"

import {
  ConflictError,
  NotFoundError,
  ValidationError,
  normalizeCareProgram,
  type CareProgramValues,
} from "@workspace/domain"

import type { Db, Tx } from "../client.ts"
import { writeAudit } from "../audit.ts"
import { careProgramSteps, carePrograms, careSchedules, materials, treatmentProtocols, treeSpecies } from "../schema.ts"
import { auditSnapshot, isUniqueViolation } from "../settings/audit-snapshot.ts"
import { runAsTenant, type TenantContext } from "../tenant.ts"

export type CareProgramStepRow = {
  id: string
  position: number
  type: string
  startDay: number
  endDay: number | null
  everyDays: number | null
  method: string | null
  materialId: string | null
  treatmentProtocolId: string | null
  quantity: number | null
  quantityUnit: string | null
  notes: string | null
}

export type CareProgramRow = {
  id: string
  name: string
  speciesId: string | null
  growthStage: string
  weatherDependent: boolean
  notes: string | null
  active: boolean
  createdAt: Date
  steps: CareProgramStepRow[]
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function mapConflicts<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write()
  } catch (error) {
    if (isUniqueViolation(error)) throw new ConflictError("errors.catalog.duplicate")
    throw error
  }
}

async function findVisibleCareProgram(
  tx: Tx,
  id: string,
  opts?: { forUpdate?: boolean }
): Promise<CareProgramRow> {
  if (!UUID.test(id)) throw new NotFoundError("errors.care.notFound")
  const [row] = opts?.forUpdate
    ? await tx.select().from(carePrograms).where(eq(carePrograms.id, id)).for("update")
    : await tx.select().from(carePrograms).where(eq(carePrograms.id, id))
  if (!row) throw new NotFoundError("errors.care.notFound")

  const stepRows = await tx
    .select()
    .from(careProgramSteps)
    .where(eq(careProgramSteps.programId, id))
    .orderBy(asc(careProgramSteps.position))

  const steps: CareProgramStepRow[] = stepRows.map((st) => ({
    id: st.id,
    position: st.position,
    type: st.type,
    startDay: st.startDay,
    endDay: st.endDay,
    everyDays: st.everyDays,
    method: st.method,
    materialId: st.materialId,
    treatmentProtocolId: st.treatmentProtocolId,
    quantity: st.quantity === null || st.quantity === undefined ? null : Number(st.quantity),
    quantityUnit: st.quantityUnit,
    notes: st.notes,
  }))

  return {
    id: row.id,
    name: row.name,
    speciesId: row.speciesId,
    growthStage: row.growthStage,
    weatherDependent: row.weatherDependent,
    notes: row.notes,
    active: row.active,
    createdAt: row.createdAt,
    steps,
  }
}

/**
 * References must be visible under RLS for this tenant.
 * - speciesId: active for new links; keeping existing value on update is allowed even if deactivated.
 * - steps.materialId: active for new links; keeping existing material in steps is allowed even if deactivated.
 * - steps.treatmentProtocolId: active for new links; keeping existing protocol in steps is allowed even if deactivated.
 */
async function checkCareProgramReferences(
  tx: Tx,
  values: CareProgramValues,
  existing?: {
    speciesId: string | null
    steps: CareProgramStepRow[]
  }
) {
  const errors: Record<string, string> = {}

  if (values.speciesId !== null) {
    const [row] = await tx
      .select({ active: treeSpecies.active })
      .from(treeSpecies)
      .where(eq(treeSpecies.id, values.speciesId))
    const keepsExistingLink = existing?.speciesId === values.speciesId
    if (!row || (row.active === false && !keepsExistingLink)) {
      errors.speciesId = "errors.field.reference"
    }
  }

  const existingMaterialIds = new Set(
    existing?.steps.map((st) => st.materialId).filter((id): id is string => id !== null) ?? []
  )
  const existingProtocolIds = new Set(
    existing?.steps.map((st) => st.treatmentProtocolId).filter((id): id is string => id !== null) ?? []
  )

  const materialIds = [
    ...new Set(
      values.steps
        .map((st) => st.materialId)
        .filter((id): id is string => id !== null)
    ),
  ]
  const protocolIds = [
    ...new Set(
      values.steps
        .map((st) => st.treatmentProtocolId)
        .filter((id): id is string => id !== null)
    ),
  ]

  const matMap = new Map<string, { active: boolean }>()
  if (materialIds.length > 0) {
    const matRows = await tx
      .select({ id: materials.id, active: materials.active })
      .from(materials)
      .where(inArray(materials.id, materialIds))
    for (const r of matRows) {
      matMap.set(r.id, r)
    }
  }

  const protoMap = new Map<string, { active: boolean }>()
  if (protocolIds.length > 0) {
    const protoRows = await tx
      .select({ id: treatmentProtocols.id, active: treatmentProtocols.active })
      .from(treatmentProtocols)
      .where(inArray(treatmentProtocols.id, protocolIds))
    for (const r of protoRows) {
      protoMap.set(r.id, r)
    }
  }

  for (const [i, step] of values.steps.entries()) {
    if (step.materialId !== null) {
      const row = matMap.get(step.materialId)
      const keepsExisting = existingMaterialIds.has(step.materialId)
      if (!row || (row.active === false && !keepsExisting)) {
        errors[`steps.${i}.materialId`] = "errors.field.reference"
      }
    }

    if (step.treatmentProtocolId !== null) {
      const row = protoMap.get(step.treatmentProtocolId)
      const keepsExisting = existingProtocolIds.has(step.treatmentProtocolId)
      if (!row || (row.active === false && !keepsExisting)) {
        errors[`steps.${i}.treatmentProtocolId`] = "errors.field.reference"
      }
    }
  }

  if (Object.keys(errors).length > 0) {
    throw new ValidationError(errors)
  }
}

export async function listCarePrograms(
  db: Db,
  ctx: TenantContext,
  opts?: { includeInactive?: boolean }
): Promise<CareProgramRow[]> {
  return runAsTenant(db, ctx, null, async (tx) => {
    const programRows = opts?.includeInactive
      ? await tx
          .select()
          .from(carePrograms)
          .orderBy(asc(sql`lower(${carePrograms.name})`))
      : await tx
          .select()
          .from(carePrograms)
          .where(eq(carePrograms.active, true))
          .orderBy(asc(sql`lower(${carePrograms.name})`))

    if (programRows.length === 0) return []

    const programIds = programRows.map((r) => r.id)
    const stepRows = await tx
      .select()
      .from(careProgramSteps)
      .where(inArray(careProgramSteps.programId, programIds))
      .orderBy(asc(careProgramSteps.position))

    const stepsByProgram = new Map<string, CareProgramStepRow[]>()
    for (const st of stepRows) {
      let list = stepsByProgram.get(st.programId)
      if (!list) {
        list = []
        stepsByProgram.set(st.programId, list)
      }
      list.push({
        id: st.id,
        position: st.position,
        type: st.type,
        startDay: st.startDay,
        endDay: st.endDay,
        everyDays: st.everyDays,
        method: st.method,
        materialId: st.materialId,
        treatmentProtocolId: st.treatmentProtocolId,
        quantity: st.quantity === null || st.quantity === undefined ? null : Number(st.quantity),
        quantityUnit: st.quantityUnit,
        notes: st.notes,
      })
    }

    return programRows.map((row) => ({
      id: row.id,
      name: row.name,
      speciesId: row.speciesId,
      growthStage: row.growthStage,
      weatherDependent: row.weatherDependent,
      notes: row.notes,
      active: row.active,
      createdAt: row.createdAt,
      steps: stepsByProgram.get(row.id) ?? [],
    }))
  })
}

export async function getCareProgram(
  db: Db,
  ctx: TenantContext,
  id: string
): Promise<CareProgramRow> {
  return runAsTenant(db, ctx, null, async (tx) => {
    return findVisibleCareProgram(tx, id)
  })
}

export async function createCareProgram(
  db: Db,
  ctx: TenantContext,
  input: unknown
): Promise<CareProgramRow> {
  return mapConflicts(() =>
    runAsTenant(db, ctx, "care.schedule", async (tx) => {
      const values = normalizeCareProgram(input)
      await checkCareProgramReferences(tx, values)

      const [existingProgram] = await tx
        .select({ id: carePrograms.id })
        .from(carePrograms)
        .where(sql`lower(${carePrograms.name}) = lower(${values.name})`)
        .limit(1)
      if (existingProgram) {
        throw new ConflictError("errors.catalog.duplicate")
      }

      const [programRow] = await tx
        .insert(carePrograms)
        .values({
          tenantId: ctx.tenantId,
          name: values.name,
          speciesId: values.speciesId,
          growthStage: values.growthStage,
          weatherDependent: values.weatherDependent,
          notes: values.notes,
        })
        .returning()
      if (!programRow) throw new Error("insert returned no row")

      if (values.steps.length > 0) {
        await tx.insert(careProgramSteps).values(
          values.steps.map((st) => ({
            tenantId: ctx.tenantId,
            programId: programRow.id,
            position: st.position,
            type: st.type,
            startDay: st.startDay,
            endDay: st.endDay,
            everyDays: st.everyDays,
            method: st.method,
            materialId: st.materialId,
            treatmentProtocolId: st.treatmentProtocolId,
            quantity: st.quantity,
            quantityUnit: st.quantityUnit,
            notes: st.notes,
          }))
        )
      }

      const created = await findVisibleCareProgram(tx, programRow.id)
      await writeAudit(tx, ctx, {
        action: "care_program.create",
        entityType: "care_programs",
        entityId: created.id,
        after: auditSnapshot(created),
      })
      return created
    })
  )
}

export async function updateCareProgram(
  db: Db,
  ctx: TenantContext,
  id: string,
  input: unknown
): Promise<CareProgramRow> {
  return mapConflicts(() =>
    runAsTenant(db, ctx, "care.schedule", async (tx) => {
      const before = await findVisibleCareProgram(tx, id, { forUpdate: true })
      const values = normalizeCareProgram(input)
      await checkCareProgramReferences(tx, values, {
        speciesId: before.speciesId,
        steps: before.steps,
      })

      if (values.name.toLowerCase() !== before.name.toLowerCase()) {
        const [existingTarget] = await tx
          .select({ id: carePrograms.id })
          .from(carePrograms)
          .where(
            and(
              sql`lower(${carePrograms.name}) = lower(${values.name})`,
              ne(carePrograms.id, id)
            )
          )
          .limit(1)
        if (existingTarget) {
          throw new ConflictError("errors.catalog.duplicate")
        }
      }

      const [updatedRow] = await tx
        .update(carePrograms)
        .set({
          name: values.name,
          speciesId: values.speciesId,
          growthStage: values.growthStage,
          weatherDependent: values.weatherDependent,
          notes: values.notes,
        })
        .where(eq(carePrograms.id, id))
        .returning()
      if (!updatedRow) throw new Error("update returned no row")

      const rawInput = (typeof input === "object" && input !== null && !Array.isArray(input))
        ? (input as Record<string, unknown>)
        : {}
      const rawSteps = Array.isArray(rawInput.steps) ? rawInput.steps : []

      const existingStepIds = new Set(before.steps.map((st) => st.id))
      const incomingStepIds = new Set<string>()

      const stepsToUpdate: { id: string; step: (typeof values.steps)[number] }[] = []
      const stepsToInsert: (typeof values.steps)[number][] = []

      for (let i = 0; i < values.steps.length; i++) {
        const step = values.steps[i]
        if (!step) continue
        const rawStep = (typeof rawSteps[i] === "object" && rawSteps[i] !== null && !Array.isArray(rawSteps[i]))
          ? (rawSteps[i] as Record<string, unknown>)
          : {}
        const rawStepId = typeof rawStep.id === "string" && UUID.test(rawStep.id.trim())
          ? rawStep.id.trim().toLowerCase()
          : null

        if (rawStepId && existingStepIds.has(rawStepId)) {
          incomingStepIds.add(rawStepId)
          stepsToUpdate.push({ id: rawStepId, step })
        } else {
          stepsToInsert.push(step)
        }
      }

      const removedStepIds = before.steps
        .map((st) => st.id)
        .filter((stId) => !incomingStepIds.has(stId))

      if (removedStepIds.length > 0) {
        const inUse = await tx
          .select({ id: careSchedules.id })
          .from(careSchedules)
          .where(
            and(
              eq(careSchedules.tenantId, ctx.tenantId),
              inArray(careSchedules.stepId, removedStepIds)
            )
          )
          .limit(1)

        if (inUse.length > 0) {
          throw new ConflictError("errors.carePrograms.stepInUse")
        }

        await tx
          .delete(careProgramSteps)
          .where(
            and(
              eq(careProgramSteps.tenantId, ctx.tenantId),
              inArray(careProgramSteps.id, removedStepIds)
            )
          )
      }

      for (const item of stepsToUpdate) {
        await tx
          .update(careProgramSteps)
          .set({
            position: item.step.position,
            type: item.step.type,
            startDay: item.step.startDay,
            endDay: item.step.endDay,
            everyDays: item.step.everyDays,
            method: item.step.method,
            materialId: item.step.materialId,
            treatmentProtocolId: item.step.treatmentProtocolId,
            quantity: item.step.quantity,
            quantityUnit: item.step.quantityUnit,
            notes: item.step.notes,
          })
          .where(
            and(
              eq(careProgramSteps.tenantId, ctx.tenantId),
              eq(careProgramSteps.id, item.id)
            )
          )
      }

      if (stepsToInsert.length > 0) {
        await tx.insert(careProgramSteps).values(
          stepsToInsert.map((st) => ({
            tenantId: ctx.tenantId,
            programId: id,
            position: st.position,
            type: st.type,
            startDay: st.startDay,
            endDay: st.endDay,
            everyDays: st.everyDays,
            method: st.method,
            materialId: st.materialId,
            treatmentProtocolId: st.treatmentProtocolId,
            quantity: st.quantity,
            quantityUnit: st.quantityUnit,
            notes: st.notes,
          }))
        )
      }

      const after = await findVisibleCareProgram(tx, id)
      await writeAudit(tx, ctx, {
        action: "care_program.update",
        entityType: "care_programs",
        entityId: id,
        before: auditSnapshot(before),
        after: auditSnapshot(after),
      })
      return after
    })
  )
}

export async function setCareProgramActive(
  db: Db,
  ctx: TenantContext,
  id: string,
  active: boolean
): Promise<CareProgramRow> {
  return runAsTenant(db, ctx, "care.schedule", async (tx) => {
    const before = await findVisibleCareProgram(tx, id, { forUpdate: true })
    const [row] = await tx
      .update(carePrograms)
      .set({ active })
      .where(eq(carePrograms.id, id))
      .returning()
    if (!row) throw new Error("update returned no row")

    const after = await findVisibleCareProgram(tx, id)
    await writeAudit(tx, ctx, {
      action: `care_program.${active ? "activate" : "deactivate"}`,
      entityType: "care_programs",
      entityId: id,
      before: auditSnapshot(before),
      after: auditSnapshot(after),
    })
    return after
  })
}
