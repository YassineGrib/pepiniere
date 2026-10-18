import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"

import {
  PermissionDeniedError,
  createCareProgram,
  listCarePrograms,
  listCatalog,
  setCareProgramActive,
  updateCareProgram
  
} from "@workspace/db"
import type {CareProgramRow} from "@workspace/db";
import type {
  CareMethod,
  CareQuantityUnit,
  CareStepType,
  GrowthStage,
} from "@workspace/domain"

import { action  } from "./action"
import type {ActionResult} from "./action";
import type { ReferenceOption } from "./catalogs"
import { tenantFn } from "./tenant"

export type { ActionResult, ReferenceOption }

export type CareProgramStepDto = {
  id?: string
  position: number
  type: CareStepType
  startDay: number
  endDay: number | null
  everyDays: number | null
  method: CareMethod | null
  materialId: string | null
  treatmentProtocolId: string | null
  quantity: number | null
  quantityUnit: CareQuantityUnit | null
  notes: string | null
}

export type CareProgramDto = {
  id: string
  name: string
  speciesId: string | null
  growthStage: GrowthStage
  weatherDependent: boolean
  notes: string | null
  active: boolean
  createdAt: string
  steps: CareProgramStepDto[]
}

function toDto(row: CareProgramRow): CareProgramDto {
  return {
    id: row.id,
    name: row.name,
    speciesId: row.speciesId,
    growthStage: row.growthStage as GrowthStage,
    weatherDependent: row.weatherDependent,
    notes: row.notes,
    active: row.active,
    createdAt: row.createdAt.toISOString(),
    steps: row.steps.map((st) => ({
      id: (st as { id?: string }).id,
      position: st.position,
      type: st.type as CareStepType,
      startDay: st.startDay,
      endDay: st.endDay,
      everyDays: st.everyDays,
      method: (st.method as CareMethod | null) ?? null,
      materialId: st.materialId,
      treatmentProtocolId: st.treatmentProtocolId,
      quantity:
        st.quantity === null
          ? null
          : Number(Number(st.quantity).toFixed(3)),
      quantityUnit: (st.quantityUnit as CareQuantityUnit | null) ?? null,
      notes: st.notes,
    })),
  }
}

const getCareProgramsInput = z.object({ includeInactive: z.boolean().optional() })
const saveInput = z.object({
  id: z.string().max(64).optional(),
  values: z.unknown(),
})
const toggleInput = z.object({
  id: z.string().max(64),
  active: z.boolean(),
})

export const getCarePrograms = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => getCareProgramsInput.parse(input))
  .handler(async ({ context, data }) => {
    let rows: CareProgramRow[]
    try {
      rows = await listCarePrograms(context.appDb, context.tenant, {
        includeInactive: data.includeInactive,
      })
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }

    const [speciesRows, materialRows, protocolRows] = await Promise.all([
      listCatalog(context.appDb, context.tenant, "tree_species", { includeInactive: true }),
      listCatalog(context.appDb, context.tenant, "materials", { includeInactive: true }),
      listCatalog(context.appDb, context.tenant, "treatment_protocols", { includeInactive: true }),
    ])

    const species: ReferenceOption[] = speciesRows.map((opt) => ({
      id: opt.id,
      label: String(opt.nameAr ?? opt.name ?? ""),
      labelFr: typeof opt.nameFr === "string" ? opt.nameFr : undefined,
      active: opt.active,
    }))

    const materials: ReferenceOption[] = materialRows.map((opt) => ({
      id: opt.id,
      label: String(opt.name ?? ""),
      active: opt.active,
    }))

    const protocols: ReferenceOption[] = protocolRows.map((opt) => ({
      id: opt.id,
      label: String(opt.name ?? ""),
      active: opt.active,
    }))

    return {
      rows: rows.map(toDto),
      species,
      materials,
      protocols,
    }
  })

export const saveCareProgram = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => saveInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<CareProgramDto>> =>
      action(async () => {
        const row = data.id
          ? await updateCareProgram(context.appDb, context.tenant, data.id, data.values)
          : await createCareProgram(context.appDb, context.tenant, data.values)
        return toDto(row)
      })
  )

export const setCareProgramActiveFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => toggleInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<CareProgramDto>> =>
      action(async () => {
        const row = await setCareProgramActive(context.appDb, context.tenant, data.id, data.active)
        return toDto(row)
      })
  )
