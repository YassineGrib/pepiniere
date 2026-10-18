import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"

import {
  PermissionDeniedError,
  approveRecipe,
  createRecipe,
  deleteRecipeDraft,
  listCatalog,
  listRecipes,
  newRecipeVersion,
  updateRecipe
  
} from "@workspace/db"
import type {RecipeRow} from "@workspace/db";
import type { FertilizerStage, RecipeStatus } from "@workspace/domain"

import { action  } from "./action"
import type {ActionResult} from "./action";
import type { ReferenceOption } from "./catalogs"
import { tenantFn } from "./tenant"

export type { ActionResult }
export type { ReferenceOption }

export type RecipeItemDto = {
  materialId: string
  quantityKg: number
  position: number
}

export type RecipeDto = {
  id: string
  name: string
  version: number
  status: RecipeStatus
  fertilizerStage: FertilizerStage
  expectedLossPct: number | null
  speciesId: string | null
  notes: string | null
  approvedAt: string | null
  approvedBy?: string | null
  createdAt: string
  items: RecipeItemDto[]
  batchSizeKg: number
}

function toDto(row: RecipeRow): RecipeDto {
  return {
    id: row.id,
    name: row.name,
    version: row.version,
    status: row.status,
    fertilizerStage: row.fertilizerStage,
    expectedLossPct: row.expectedLossPct,
    speciesId: row.speciesId,
    notes: row.notes,
    approvedAt: row.approvedAt ? row.approvedAt.toISOString() : null,
    approvedBy: row.approvedBy,
    createdAt: row.createdAt.toISOString(),
    items: row.items.map((it) => ({
      materialId: it.materialId,
      quantityKg: Number((it.quantityG / 1000).toFixed(6)),
      position: it.position,
    })),
    batchSizeKg: row.batchSizeKg,
  }
}

const getRecipesInput = z.object({ includeArchived: z.boolean().optional() })
const saveInput = z.object({
  id: z.string().max(64).optional(),
  values: z.unknown(),
})
const idInput = z.object({ id: z.string().max(64) })

export const getRecipes = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => getRecipesInput.parse(input))
  .handler(async ({ context, data }) => {
    let rows: RecipeRow[]
    try {
      rows = await listRecipes(context.appDb, context.tenant, { includeArchived: data.includeArchived })
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }

    const [materialRows, speciesRows] = await Promise.all([
      listCatalog(context.appDb, context.tenant, "materials", { includeInactive: true }).catch(() => []),
      listCatalog(context.appDb, context.tenant, "tree_species", { includeInactive: true }).catch(() => []),
    ])

    const materials: ReferenceOption[] = materialRows.map((opt) => ({
      id: opt.id,
      label: String(opt.name ?? ""),
      active: opt.active,
    }))

    const species: ReferenceOption[] = speciesRows.map((opt) => ({
      id: opt.id,
      label: String(opt.nameAr ?? opt.name ?? ""),
      labelFr: typeof opt.nameFr === "string" ? opt.nameFr : undefined,
      active: opt.active,
    }))

    return {
      rows: rows.map(toDto),
      materials,
      species,
    }
  })

export const saveRecipe = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => saveInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<RecipeDto>> =>
      action(async () => {
        const row = data.id
          ? await updateRecipe(context.appDb, context.tenant, data.id, data.values)
          : await createRecipe(context.appDb, context.tenant, data.values)
        return toDto(row)
      })
  )

export const approveRecipeFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => idInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<RecipeDto>> =>
      action(async () => toDto(await approveRecipe(context.appDb, context.tenant, data.id)))
  )

export const newRecipeVersionFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => idInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<RecipeDto>> =>
      action(async () => toDto(await newRecipeVersion(context.appDb, context.tenant, data.id)))
  )

export const deleteRecipeFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => idInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<{ id: string }>> =>
      action(async () => {
        await deleteRecipeDraft(context.appDb, context.tenant, data.id)
        return { id: data.id }
      })
  )
