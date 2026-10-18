import { createServerFn } from "@tanstack/react-start"
import { and, asc, eq, ne, sql } from "drizzle-orm"
import { z } from "zod"

import {
  addFilling,
  addSowing,
  approveRun,
  cancelBatch,
  cancelOperation,
  cancelRun,
  createBatch,
  createMixingRun,
  createSievingRun,
  finishProduction,
  getBatch,
  getRun,
  listBatches,
  listRuns,
  materialLots,
  materials,
  planBatch,
  productionRuns,
  readPolicies,
  rejectRun,
  runAsTenant,
  sachetTypes,
  seedProfiles,
  soilRecipeItems,
  soilRecipes,
  stockBalances,
  stockLocations,
  treeSpecies,
  updateBatch,
  PermissionDeniedError
  
  
  
  
  
  
  
  
  
} from "@workspace/db"
import type {AddFillingResult, AddSowingResult, BatchAvailability, BatchSummaryRow, CancelOperationResult, CreateRunResult, PlanBatchResult, RunActionResult, RunSummaryRow} from "@workspace/db";
import {
  can,
  BATCH_STATUSES,
  RUN_STATUSES,
  RUN_TYPES
  
  
  
  
} from "@workspace/domain"
import type {BaseUnit, BatchStatus, RunStatus, RunType} from "@workspace/domain";

import { action  } from "./action"
import type {ActionResult} from "./action";
import { tenantFn } from "./tenant"

export type { ActionResult, BatchAvailability, PlanBatchResult }

function isBaseUnit(value: unknown): value is BaseUnit {
  return value === "g" || value === "ml" || value === "unit"
}

// -----------------------------------------------------------------------------
// DTOs
// -----------------------------------------------------------------------------

export type RunSummaryRowDto = Omit<RunSummaryRow, "baseUnit"> & {
  baseUnit: BaseUnit
}

export type RunDetailDto = {
  id: string
  number: string
  type: RunType
  runDate: string
  status: RunStatus
  recipeId: string | null
  recipeName: string | null
  outputMaterialId: string
  outputMaterialName: string
  outputLocationId: string
  outputLocationName: string
  outputQty: string
  baseUnit: BaseUnit
  wasteQty: string
  outputLot: { id: string; lotCode: string } | null
  outGroupId: string | null
  inGroupId: string | null
  overConsumption: boolean
  totalValue: string | null
  unitCostMicro: string | null
  approvedBy: string | null
  approvedAt: string | null
  cancelledAt: string | null
  cancelReason: string | null
  notes: string | null
  createdAt: string
  createdBy: string | null
  inputs: {
    id: string
    position: number
    materialId: string
    materialName: string
    baseUnit: BaseUnit
    locationId: string
    locationName: string
    lotId: string | null
    lotCode: string | null
    qty: string
    expectedQty: string | null
  }[]
}

export type BatchSummaryRowDto = BatchSummaryRow

export type ConsumedMaterialDto = {
  materialId: string
  materialName: string
  baseUnit: BaseUnit
  lotId: string
  lotCode: string
  qty: string
  value: string | null
}

export type BatchOperationDetailDto = {
  id: string
  batchId: string
  type: "filling" | "sowing"
  opDate: string
  status: "posted" | "cancelled"
  movementGroupId: string
  reversalGroupId: string | null
  cancelReason: string | null
  cancelledAt: string | null
  goodSachets: number | null
  damagedSachets: number | null
  bagMaterialId: string | null
  substrateMaterialId: string | null
  substrateQty: string | null
  seedLotId: string | null
  sachetsSown: number | null
  seedsPerSachet: number | null
  seedsUsed: number | null
  seedQty: string | null
  resowing: boolean
  notes: string | null
  createdAt: string
  createdBy: string | null
  consumedMaterials: ConsumedMaterialDto[]
}

export type BatchDetailDto = {
  id: string
  number: string
  speciesId: string
  speciesName: string
  sachetTypeId: string
  sachetTypeName: string
  recipeId: string | null
  recipeName: string | null
  locationId: string | null
  locationName: string | null
  plannedSachets: number
  status: BatchStatus
  expectedReadyDate: string | null
  notes: string | null
  cancelledAt: string | null
  cancelReason: string | null
  createdAt: string
  createdBy: string | null
  counts: {
    filledGood: number
    filledDamaged: number
    sown: number
    resown: number
  }
  operations: BatchOperationDetailDto[]
}

export type ProductionFormSpeciesOption = {
  id: string
  nameFr: string
  nameAr: string
  category: string
}

export type ProductionFormSachetTypeOption = {
  id: string
  name: string
  code: string
  fillWeightG: number | null
}

export type ProductionFormRecipeItemOption = {
  id: string
  materialId: string
  materialName: string
  baseUnit: BaseUnit
  quantityG: number
  position: number
}

export type ProductionFormRecipeOption = {
  id: string
  name: string
  expectedLossPct: number | null
  items: ProductionFormRecipeItemOption[]
}

export type ProductionFormMaterialOption = {
  id: string
  name: string
  baseUnit: BaseUnit
  tracksLots: boolean
  tracksExpiry: boolean
  category: string
}

export type ProductionFormLocationOption = {
  id: string
  name: string
  type: string
}

export type ProductionFormSeedLotOption = {
  id: string
  lotCode: string
  materialId: string
  materialName: string
  locationId: string
  locationName: string
  onHand: string
  expiryDate: string | null
  germinationPct: number | null
}

export type ProductionFormSeedProfileOption = {
  speciesId: string
  seedsPerKg: number | null
  seedsPerSachet: number | null
  germinationDays: number | null
}

export type ProductionFormOptions = {
  species: ProductionFormSpeciesOption[]
  sachetTypes: ProductionFormSachetTypeOption[]
  recipes: ProductionFormRecipeOption[]
  materials: ProductionFormMaterialOption[]
  locations: ProductionFormLocationOption[]
  seedLots: ProductionFormSeedLotOption[]
  seedProfiles: ProductionFormSeedProfileOption[]
  mixingOutputMaterialIds: string[]
  overConsumptionPolicy: "block" | "allow" | "needs_approval"
  weightUnit: "ton" | "kg"
}

// -----------------------------------------------------------------------------
// Options Server Fn
// -----------------------------------------------------------------------------

const getProductionFormOptionsInput = z.object({}).optional()

export const getProductionFormOptions = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => getProductionFormOptionsInput.parse(input))
  .handler(async ({ context }): Promise<ProductionFormOptions> => {
    const allowed =
      can(context.tenant.permissions, "batch.create") ||
      can(context.tenant.permissions, "batch.approve") ||
      can(context.tenant.permissions, "reports.view.production")

    if (!allowed) {
      throw new Error("errors.permission")
    }

    return runAsTenant(context.appDb, context.tenant, null, async (tx) => {
      const [
        speciesRows,
        sachetTypeRows,
        recipeRows,
        materialRows,
        locationRows,
        profileRows,
        policies,
      ] = await Promise.all([
        tx
          .select({
            id: treeSpecies.id,
            nameFr: treeSpecies.nameFr,
            nameAr: treeSpecies.nameAr,
            category: treeSpecies.category,
          })
          .from(treeSpecies)
          .where(and(eq(treeSpecies.tenantId, context.tenant.tenantId), eq(treeSpecies.active, true)))
          .orderBy(asc(treeSpecies.nameFr)),

        tx
          .select({
            id: sachetTypes.id,
            name: sachetTypes.name,
            code: sachetTypes.code,
            fillWeightG: sachetTypes.fillWeightG,
          })
          .from(sachetTypes)
          .where(and(eq(sachetTypes.tenantId, context.tenant.tenantId), eq(sachetTypes.active, true)))
          .orderBy(asc(sachetTypes.name)),

        tx
          .select({
            id: soilRecipes.id,
            name: soilRecipes.name,
            expectedLossPct: soilRecipes.expectedLossPct,
          })
          .from(soilRecipes)
          .where(and(eq(soilRecipes.tenantId, context.tenant.tenantId), eq(soilRecipes.status, "approved")))
          .orderBy(asc(soilRecipes.name)),

        tx
          .select({
            id: materials.id,
            name: materials.name,
            baseUnit: materials.baseUnit,
            tracksLots: materials.tracksLots,
            tracksExpiry: materials.tracksExpiry,
            category: materials.category,
          })
          .from(materials)
          .where(and(eq(materials.tenantId, context.tenant.tenantId), eq(materials.active, true)))
          .orderBy(asc(materials.name)),

        tx
          .select({
            id: stockLocations.id,
            name: stockLocations.name,
            type: stockLocations.type,
          })
          .from(stockLocations)
          .where(and(eq(stockLocations.tenantId, context.tenant.tenantId), eq(stockLocations.active, true)))
          .orderBy(asc(stockLocations.name)),

        tx
          .select({
            speciesId: seedProfiles.speciesId,
            seedsPerKg: seedProfiles.seedsPerKg,
            seedsPerSachet: seedProfiles.seedsPerSachet,
            germinationDays: seedProfiles.germinationDays,
          })
          .from(seedProfiles)
          .where(eq(seedProfiles.tenantId, context.tenant.tenantId)),

        readPolicies(tx),
      ])

      // Load items for approved recipes
      let recipeOptions: ProductionFormRecipeOption[] = []
      if (recipeRows.length > 0) {
        const recipeIds = recipeRows.map((r) => r.id)
        const itemRows = await tx
          .select({
            id: soilRecipeItems.id,
            recipeId: soilRecipeItems.recipeId,
            materialId: soilRecipeItems.materialId,
            materialName: materials.name,
            baseUnit: materials.baseUnit,
            quantityG: soilRecipeItems.quantityG,
            position: soilRecipeItems.position,
          })
          .from(soilRecipeItems)
          .innerJoin(materials, eq(soilRecipeItems.materialId, materials.id))
          .where(eq(soilRecipeItems.tenantId, context.tenant.tenantId))
          .orderBy(asc(soilRecipeItems.position))

        const itemsByRecipe = new Map<string, ProductionFormRecipeItemOption[]>()
        for (const item of itemRows) {
          if (!recipeIds.includes(item.recipeId)) continue
          let list = itemsByRecipe.get(item.recipeId)
          if (!list) {
            list = []
            itemsByRecipe.set(item.recipeId, list)
          }
          list.push({
            id: item.id,
            materialId: item.materialId,
            materialName: item.materialName,
            baseUnit: isBaseUnit(item.baseUnit) ? item.baseUnit : "g",
            quantityG: item.quantityG,
            position: item.position,
          })
        }

        recipeOptions = recipeRows.map((r) => ({
          id: r.id,
          name: r.name,
          expectedLossPct: r.expectedLossPct,
          items: itemsByRecipe.get(r.id) ?? [],
        }))
      }

      // Query materials produced by mixing runs
      const mixingRuns = await tx
        .select({ outputMaterialId: productionRuns.outputMaterialId })
        .from(productionRuns)
        .where(
          and(
            eq(productionRuns.tenantId, context.tenant.tenantId),
            eq(productionRuns.type, "mixing"),
            ne(productionRuns.status, "cancelled")
          )
        )
      const mixingOutputMaterialIds = Array.from(new Set(mixingRuns.map((r) => r.outputMaterialId)))

      // Query seed lots with on-hand > 0 in balances for category "seed"
      const seedLotRows = await tx
        .select({
          id: materialLots.id,
          lotCode: materialLots.lotCode,
          materialId: materialLots.materialId,
          materialName: materials.name,
          locationId: stockBalances.locationId,
          locationName: stockLocations.name,
          onHand: stockBalances.onHand,
          expiryDate: materialLots.expiryDate,
          germinationPct: materialLots.germinationPct,
        })
        .from(stockBalances)
        .innerJoin(materialLots, eq(stockBalances.lotId, materialLots.id))
        .innerJoin(materials, eq(stockBalances.materialId, materials.id))
        .innerJoin(stockLocations, eq(stockBalances.locationId, stockLocations.id))
        .where(
          and(
            eq(stockBalances.tenantId, context.tenant.tenantId),
            sql`coalesce(${stockBalances.onHand}::numeric, 0) > 0`,
            eq(materials.category, "seed")
          )
        )
        .orderBy(asc(materials.name), asc(materialLots.lotCode), asc(stockLocations.name))

      const overConsumption = policies["production.over_consumption"]
      const overConsumptionPolicy: "block" | "allow" | "needs_approval" =
        overConsumption === "block"
          ? "block"
          : overConsumption === "allow"
            ? "allow"
            : "needs_approval"

      const weightUnit = (policies["display.weight_unit"] === "kg" ? "kg" : "ton")

      return {
        species: speciesRows,
        sachetTypes: sachetTypeRows,
        recipes: recipeOptions,
        materials: materialRows.map((m) => ({
          ...m,
          baseUnit: isBaseUnit(m.baseUnit) ? m.baseUnit : "unit",
        })),
        locations: locationRows,
        seedLots: seedLotRows,
        seedProfiles: profileRows,
        mixingOutputMaterialIds,
        overConsumptionPolicy,
        weightUnit,
      }
    })
  })

// -----------------------------------------------------------------------------
// Runs Server Functions
// -----------------------------------------------------------------------------

const listRunsInput = z
  .object({
    type: z.enum(RUN_TYPES).optional(),
    status: z.enum(RUN_STATUSES).optional(),
  })
  .optional()

export const getRuns = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => listRunsInput.parse(input))
  .handler(async ({ context, data }): Promise<{ rows: RunSummaryRowDto[] }> => {
    try {
      const rows = await listRuns(context.appDb, context.tenant, data)
      return {
        rows: rows.map((r) => ({
          ...r,
          baseUnit: isBaseUnit(r.baseUnit) ? r.baseUnit : "unit",
        })),
      }
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const getRunDetailInput = z.object({
  id: z.string().uuid(),
})

export const getRunDetail = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => getRunDetailInput.parse(input))
  .handler(async ({ context, data }): Promise<{ detail: RunDetailDto }> => {
    try {
      const detail = await getRun(context.appDb, context.tenant, data.id)
      return {
        detail: {
          ...detail,
          baseUnit: isBaseUnit(detail.baseUnit) ? detail.baseUnit : "unit",
          approvedAt: detail.approvedAt ? detail.approvedAt.toISOString() : null,
          cancelledAt: detail.cancelledAt ? detail.cancelledAt.toISOString() : null,
          createdAt: detail.createdAt.toISOString(),
          inputs: detail.inputs.map((inp) => ({
            ...inp,
            baseUnit: isBaseUnit(inp.baseUnit) ? inp.baseUnit : "unit",
          })),
        },
      }
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const createSievingRunInput = z.object({
  input: z.unknown(),
  idempotencyKey: z.string().max(100).optional(),
})

export const createSievingRunFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => createSievingRunInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<CreateRunResult>> =>
      action(async () => {
        const raw =
          typeof data.input === "object" && data.input !== null
            ? {
                ...(data.input as Record<string, unknown>),
                ...(data.idempotencyKey ? { idempotencyKey: data.idempotencyKey } : {}),
              }
            : data.input
        return await createSievingRun(context.appDb, context.tenant, raw)
      })
  )

const createMixingRunInput = z.object({
  input: z.unknown(),
  idempotencyKey: z.string().max(100).optional(),
})

export const createMixingRunFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => createMixingRunInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<CreateRunResult>> =>
      action(async () => {
        const raw =
          typeof data.input === "object" && data.input !== null
            ? {
                ...(data.input as Record<string, unknown>),
                ...(data.idempotencyKey ? { idempotencyKey: data.idempotencyKey } : {}),
              }
            : data.input
        return await createMixingRun(context.appDb, context.tenant, raw)
      })
  )

const approveRunInput = z.object({
  id: z.string().uuid(),
})

export const approveRunFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => approveRunInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<RunActionResult>> =>
      action(async () => {
        return await approveRun(context.appDb, context.tenant, data.id)
      })
  )

const rejectRunInput = z.object({
  id: z.string().uuid(),
  reason: z.string().min(1).max(200),
})

export const rejectRunFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => rejectRunInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<RunActionResult>> =>
      action(async () => {
        return await rejectRun(context.appDb, context.tenant, data.id, data.reason)
      })
  )

const cancelRunInput = z.object({
  id: z.string().uuid(),
  reason: z.string().min(1).max(200),
})

export const cancelRunFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => cancelRunInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<RunActionResult>> =>
      action(async () => {
        return await cancelRun(context.appDb, context.tenant, data.id, data.reason)
      })
  )

// -----------------------------------------------------------------------------
// Batches Server Functions
// -----------------------------------------------------------------------------

const listBatchesInput = z
  .object({
    status: z.enum(BATCH_STATUSES).optional(),
    speciesId: z.string().uuid().optional(),
  })
  .optional()

export const getBatches = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => listBatchesInput.parse(input))
  .handler(async ({ context, data }): Promise<{ rows: BatchSummaryRowDto[] }> => {
    try {
      const rows = await listBatches(context.appDb, context.tenant, data)
      return { rows }
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const getBatchDetailInput = z.object({
  id: z.string().uuid(),
})

export const getBatchDetail = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => getBatchDetailInput.parse(input))
  .handler(async ({ context, data }): Promise<{ detail: BatchDetailDto }> => {
    try {
      const detail = await getBatch(context.appDb, context.tenant, data.id)
      return {
        detail: {
          ...detail,
          cancelledAt: detail.cancelledAt ? detail.cancelledAt.toISOString() : null,
          createdAt: detail.createdAt.toISOString(),
          operations: detail.operations.map((op) => ({
            ...op,
            cancelledAt: op.cancelledAt ? op.cancelledAt.toISOString() : null,
            createdAt: op.createdAt.toISOString(),
            consumedMaterials: op.consumedMaterials.map((cm) => ({
              ...cm,
              baseUnit: isBaseUnit(cm.baseUnit) ? cm.baseUnit : "unit",
            })),
          })),
        },
      }
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const createBatchInput = z.object({
  input: z.unknown(),
})

export const createBatchFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => createBatchInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<{ id: string; number: string }>> =>
      action(async () => {
        return await createBatch(context.appDb, context.tenant, data.input)
      })
  )

const updateBatchInput = z.object({
  id: z.string().uuid(),
  input: z.unknown(),
})

export const updateBatchFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => updateBatchInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<{ id: string; number: string }>> =>
      action(async () => {
        return await updateBatch(context.appDb, context.tenant, data.id, data.input)
      })
  )

const planBatchInput = z.object({
  id: z.string().uuid(),
})

export const planBatchFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => planBatchInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<PlanBatchResult>> =>
      action(async () => {
        return await planBatch(context.appDb, context.tenant, data.id)
      })
  )

const finishProductionInput = z.object({
  id: z.string().uuid(),
  input: z
    .object({
      expectedReadyDate: z.string().optional(),
    })
    .optional(),
})

export const finishProductionFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => finishProductionInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<{ id: string; status: "growing"; expectedReadyDate: string | null }>> =>
      action(async () => {
        return await finishProduction(context.appDb, context.tenant, data.id, data.input)
      })
  )

const cancelBatchInput = z.object({
  id: z.string().uuid(),
  reason: z.string().min(1).max(200),
})

export const cancelBatchFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => cancelBatchInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<{ id: string; status: "cancelled" }>> =>
      action(async () => {
        return await cancelBatch(context.appDb, context.tenant, data.id, data.reason)
      })
  )

// -----------------------------------------------------------------------------
// Operations Server Functions
// -----------------------------------------------------------------------------

const addFillingInput = z.object({
  batchId: z.string().uuid(),
  input: z.unknown(),
  idempotencyKey: z.string().max(100).optional(),
})

export const addFillingFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => addFillingInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<AddFillingResult>> =>
      action(async () => {
        const raw =
          typeof data.input === "object" && data.input !== null
            ? {
                ...(data.input as Record<string, unknown>),
                ...(data.idempotencyKey ? { idempotencyKey: data.idempotencyKey } : {}),
              }
            : data.input
        return await addFilling(context.appDb, context.tenant, data.batchId, raw)
      })
  )

const addSowingInput = z.object({
  batchId: z.string().uuid(),
  input: z.unknown(),
  idempotencyKey: z.string().max(100).optional(),
})

export const addSowingFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => addSowingInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<AddSowingResult>> =>
      action(async () => {
        const raw =
          typeof data.input === "object" && data.input !== null
            ? {
                ...(data.input as Record<string, unknown>),
                ...(data.idempotencyKey ? { idempotencyKey: data.idempotencyKey } : {}),
              }
            : data.input
        return await addSowing(context.appDb, context.tenant, data.batchId, raw)
      })
  )

const cancelOperationInput = z.object({
  operationId: z.string().uuid(),
  reason: z.string().min(1).max(200),
})

export const cancelOperationFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => cancelOperationInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<CancelOperationResult>> =>
      action(async () => {
        return await cancelOperation(context.appDb, context.tenant, data.operationId, data.reason)
      })
  )

export { getLaborForSource, type LaborEntryDetailDto } from "./wages"
