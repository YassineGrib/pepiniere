import { and, asc, desc, eq, inArray } from "drizzle-orm"

import {
  can,
  COST_SCALE,
  ConflictError,
  formatScaled,
  NotFoundError,
  parseScaled,
  QTY_SCALE,
  sourceDefaultQuantities,
  ValidationError,
  normalizeSievingRun,
  normalizeMixingRun,
  runOutputCostMicro,
  type BaseUnit,
  type RecipeLike,
  type RunStatus,
  type RunType,
  type SievingRunValues,
  type MixingRunValues,
} from "@workspace/domain"

import type { Db, Tx } from "../client.ts"
import { writeAudit } from "../audit.ts"
import {
  laborEntries,
  materialLots,
  materials,
  productionRunInputs,
  productionRuns,
  soilRecipeItems,
  soilRecipes,
  stockLocations,
  stockMovements,
} from "../schema.ts"
import { auditSnapshot, isUniqueViolation } from "../settings/audit-snapshot.ts"
import { readPolicies } from "../settings/policies.ts"
import { nextDocumentNumber } from "../purchasing/numbering.ts"
import { postStock, reverseStock } from "../stock/posting.ts"
import { PermissionDeniedError, runAsTenant, type TenantContext } from "../tenant.ts"
import { cancelLaborForSource, createLaborEntries } from "../wages/labor.ts"

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export class RunNotFoundError extends NotFoundError {
  constructor() {
    super("errors.production.notFound")
  }
}

export class RunInvalidStatusError extends ConflictError {
  readonly fieldErrors: Record<string, string> = {
    status: "errors.production.invalidStatus",
  }
  constructor() {
    super("errors.production.invalidStatus")
  }
}

function isRunNumberUniqueViolation(error: unknown): boolean {
  if (!isUniqueViolation(error)) return false
  const err = error as { constraint?: string; cause?: { constraint?: string }; message?: string }
  const constraint = err.constraint ?? err.cause?.constraint
  if (constraint === "production_runs_tenant_number") return true
  return typeof err.message === "string" && err.message.includes("production_runs_tenant_number")
}

function isConstraintViolation(error: unknown, name: string): boolean {
  if (!isUniqueViolation(error)) return false
  const err = error as { constraint?: string; cause?: { constraint?: string; message?: string }; message?: string }
  const constraint = err.constraint ?? err.cause?.constraint
  if (constraint === name) return true
  const msg = err.cause?.message ?? err.message
  return typeof msg === "string" && msg.includes(name)
}

function validateIdempotencyKey(key: unknown): string {
  if (key === undefined || key === null || (typeof key === "string" && key.trim() === "")) {
    throw new ValidationError({ idempotencyKey: "errors.field.required" })
  }
  if (typeof key !== "string" || key.trim().length > 100) {
    throw new ValidationError({ idempotencyKey: "errors.field.range" })
  }
  return key.trim()
}

export function checkRunReadPermission(ctx: TenantContext): void {
  const allowed =
    can(ctx.permissions, "batch.create") ||
    can(ctx.permissions, "batch.approve") ||
    can(ctx.permissions, "reports.view.production")
  if (!allowed) {
    throw new PermissionDeniedError("reports.view.production")
  }
}

export function canViewCosts(ctx: TenantContext): boolean {
  return can(ctx.permissions, "stock.receive") || can(ctx.permissions, "reports.view.finance")
}

function validateReason(reason: unknown): string {
  if (reason === undefined || reason === null || (typeof reason === "string" && reason.trim() === "")) {
    throw new ValidationError({ reason: "errors.field.required" })
  }
  if (typeof reason !== "string" || reason.trim().length > 200) {
    throw new ValidationError({ reason: "errors.field.range" })
  }
  return reason.trim()
}

function hasLaborInput(labor: unknown): boolean {
  if (labor === undefined || labor === null) return false
  if (Array.isArray(labor)) return labor.length > 0
  if (typeof labor === "object") {
    const obj = labor as Record<string, unknown>
    if (Array.isArray(obj.employeeIds) && obj.employeeIds.length > 0) return true
    if (Array.isArray(obj.perWorker) && obj.perWorker.length > 0) return true
    if (Array.isArray(obj.workers) && obj.workers.length > 0) return true
    if (obj.mode === "team" || obj.mode === "per_worker") return true
  }
  return false
}

function parseRunDate(dateStr: string): Date {
  const parts = dateStr.split("-")
  const y = parts[0] ? Number(parts[0]) : new Date().getFullYear()
  const m = parts[1] ? Number(parts[1]) - 1 : 0
  const d = parts[2] ? Number(parts[2]) : 1
  return new Date(y, m, d)
}

function extractReferenceIds(raw: Record<string, unknown>) {
  const materialIds = new Set<string>()
  const locationIds = new Set<string>()
  const lotIds = new Set<string>()

  if (typeof raw.outputMaterialId === "string" && UUID_REGEX.test(raw.outputMaterialId.trim())) {
    materialIds.add(raw.outputMaterialId.trim().toLowerCase())
  }
  if (typeof raw.outputLocationId === "string" && UUID_REGEX.test(raw.outputLocationId.trim())) {
    locationIds.add(raw.outputLocationId.trim().toLowerCase())
  }

  if (Array.isArray(raw.inputs)) {
    for (const item of raw.inputs) {
      if (typeof item === "object" && item !== null && !Array.isArray(item)) {
        const line = item as Record<string, unknown>
        if (typeof line.materialId === "string" && UUID_REGEX.test(line.materialId.trim())) {
          materialIds.add(line.materialId.trim().toLowerCase())
        }
        if (typeof line.locationId === "string" && UUID_REGEX.test(line.locationId.trim())) {
          locationIds.add(line.locationId.trim().toLowerCase())
        }
        if (typeof line.lotId === "string" && UUID_REGEX.test(line.lotId.trim())) {
          lotIds.add(line.lotId.trim().toLowerCase())
        }
      }
    }
  }

  return { materialIds, locationIds, lotIds }
}

async function loadReferences(
  tx: Tx,
  materialIds: Set<string>,
  locationIds: Set<string>,
  lotIds: Set<string>
) {
  const matRows =
    materialIds.size > 0
      ? await tx
          .select({
            id: materials.id,
            baseUnit: materials.baseUnit,
            tracksLots: materials.tracksLots,
            active: materials.active,
          })
          .from(materials)
          .where(inArray(materials.id, Array.from(materialIds)))
      : []

  const locRows =
    locationIds.size > 0
      ? await tx
          .select({
            id: stockLocations.id,
            active: stockLocations.active,
          })
          .from(stockLocations)
          .where(inArray(stockLocations.id, Array.from(locationIds)))
      : []

  const lotRows =
    lotIds.size > 0
      ? await tx
          .select({
            id: materialLots.id,
            materialId: materialLots.materialId,
          })
          .from(materialLots)
          .where(inArray(materialLots.id, Array.from(lotIds)))
      : []

  const materialMap = new Map(matRows.map((m) => [m.id, m]))
  const locationMap = new Map(locRows.map((l) => [l.id, l]))
  const lotMap = new Map(lotRows.map((l) => [l.id, l]))

  return { materialMap, locationMap, lotMap }
}

function validateLocationsAndLots(
  raw: Record<string, unknown>,
  locationMap: Map<string, { id: string; active: boolean }>,
  lotMap: Map<string, { id: string; materialId: string }>,
  materialMap: Map<string, { id: string; baseUnit: string; tracksLots: boolean; active: boolean }>,
  fieldErrors: Record<string, string>
) {
  if (typeof raw.outputLocationId === "string" && UUID_REGEX.test(raw.outputLocationId.trim())) {
    const loc = locationMap.get(raw.outputLocationId.trim().toLowerCase())
    if (!loc || !loc.active) {
      fieldErrors.outputLocationId = "errors.field.reference"
    }
  }

  if (Array.isArray(raw.inputs)) {
    for (let i = 0; i < raw.inputs.length; i++) {
      const item = raw.inputs[i]
      if (typeof item === "object" && item !== null && !Array.isArray(item)) {
        const line = item as Record<string, unknown>
        if (typeof line.locationId === "string" && UUID_REGEX.test(line.locationId.trim())) {
          const loc = locationMap.get(line.locationId.trim().toLowerCase())
          if (!loc || !loc.active) {
            fieldErrors[`inputs.${i}.locationId`] = "errors.field.reference"
          }
        }

        const lineMatId =
          typeof line.materialId === "string" && UUID_REGEX.test(line.materialId.trim())
            ? line.materialId.trim().toLowerCase()
            : null
        const mat = lineMatId ? materialMap.get(lineMatId) : null

        if (typeof line.lotId === "string" && UUID_REGEX.test(line.lotId.trim())) {
          const lot = lotMap.get(line.lotId.trim().toLowerCase())
          if (!lot) {
            fieldErrors[`inputs.${i}.lotId`] = "errors.field.reference"
          } else if (mat && lot.materialId !== mat.id) {
            fieldErrors[`inputs.${i}.lotId`] = "errors.stock.lotMismatch"
          }
        } else if (mat?.tracksLots) {
          fieldErrors[`inputs.${i}.lotId`] = "errors.stock.lotRequired"
        }
      }
    }
  }
}

async function executeRunPosting(
  tx: Tx,
  db: Db,
  ctx: TenantContext,
  key: string,
  runId: string,
  inputs: { materialId: string; locationId: string; lotId: string | null; qtyMilli: bigint }[],
  outputMaterialId: string,
  outputLocationId: string,
  outputQtyMilli: bigint,
  approving = false
): Promise<{ outGroupId: string; inGroupId: string; outputLotId: string }> {
  if (
    !can(ctx.permissions, "batch.create") &&
    !(approving && can(ctx.permissions, "batch.approve"))
  ) {
    throw new PermissionDeniedError("batch.create")
  }

  // Step 1: postStock production_out for all inputs
  let outResult: Awaited<ReturnType<typeof postStock>>
  try {
    outResult = await postStock(
      db,
      ctx,
      {
        kind: "production_out",
        idempotencyKey: `run-out:${key}`,
        refType: "production_run",
        refId: runId,
        lines: inputs.map((inp) => ({
          materialId: inp.materialId,
          locationId: inp.locationId,
          lotId: inp.lotId ?? undefined,
          qtyMilli: inp.qtyMilli,
        })),
      },
      tx
    )
  } catch (err) {
    if (err instanceof ValidationError) {
      const rekeyed: Record<string, string> = {}
      for (const [k, v] of Object.entries(err.fieldErrors)) {
        if (k.startsWith("lines.")) {
          rekeyed[k.replace(/^lines\./, "inputs.")] = v
        } else {
          rekeyed[k] = v
        }
      }
      throw new ValidationError(rekeyed, err.params)
    }
    throw err
  }

  // Sum |value| of all out movements
  const outMovements = await tx
    .select({ value: stockMovements.value })
    .from(stockMovements)
    .where(inArray(stockMovements.id, outResult.movementIds))

  const totalValue = outMovements.reduce(
    (sum, m) => sum + (m.value < 0n ? -m.value : m.value),
    0n
  )

  // Step 2: unit cost in micro-centimes per base unit
  const costMicro = runOutputCostMicro(totalValue, outputQtyMilli)

  // Post production_in into output
  let inResult: Awaited<ReturnType<typeof postStock>>
  try {
    inResult = await postStock(
      db,
      ctx,
      {
        kind: "production_in",
        idempotencyKey: `run-in:${key}`,
        refType: "production_run",
        refId: runId,
        lines: [
          {
            materialId: outputMaterialId,
            locationId: outputLocationId,
            qtyMilli: outputQtyMilli,
            costMicro,
          },
        ],
      },
      tx
    )
  } catch (err) {
    if (err instanceof ValidationError) {
      const rekeyed: Record<string, string> = {}
      for (const [k, v] of Object.entries(err.fieldErrors)) {
        if (k.startsWith("lines.")) {
          rekeyed["outputMaterialId"] = v
        } else {
          rekeyed[k] = v
        }
      }
      throw new ValidationError(rekeyed, err.params)
    }
    throw err
  }

  const inMovementId = inResult.movementIds[0]
  if (!inMovementId) {
    throw new Error("Missing movement id from production_in")
  }

  const [inMovement] = await tx
    .select({ lotId: stockMovements.lotId })
    .from(stockMovements)
    .where(eq(stockMovements.id, inMovementId))

  if (!inMovement) {
    throw new Error("Missing movement row for production_in")
  }

  return {
    outGroupId: outResult.groupId,
    inGroupId: inResult.groupId,
    outputLotId: inMovement.lotId,
  }
}

export type CreateRunResult = {
  id: string
  number: string
  status: RunStatus
}

export type RunActionResult = {
  id: string
  status: RunStatus
}

export async function createSievingRun(
  db: Db,
  ctx: TenantContext,
  input: unknown
): Promise<CreateRunResult> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new ValidationError({ form: "errors.validation" })
  }
  const raw = input as Record<string, unknown>
  const idempotencyKey = validateIdempotencyKey(raw.idempotencyKey)

  try {
    return await runAsTenant(db, ctx, "batch.create", async (tx) => {
      // Replay check
      const [existing] = await tx
        .select({
          id: productionRuns.id,
          number: productionRuns.number,
          status: productionRuns.status,
        })
        .from(productionRuns)
        .where(
          and(
            eq(productionRuns.tenantId, ctx.tenantId),
            eq(productionRuns.idempotencyKey, idempotencyKey)
          )
        )
      if (existing) {
        return {
          id: existing.id,
          number: existing.number,
          status: existing.status as RunStatus,
        }
      }

      const { materialIds, locationIds, lotIds } = extractReferenceIds(raw)
      const { materialMap, locationMap, lotMap } = await loadReferences(
        tx,
        materialIds,
        locationIds,
        lotIds
      )

      const activeMaterialMap = new Map<string, { id: string; baseUnit: BaseUnit }>()
      for (const [id, m] of materialMap.entries()) {
        if (m.active) {
          activeMaterialMap.set(id, { id: m.id, baseUnit: m.baseUnit as BaseUnit })
        }
      }

      let normError: ValidationError | null = null
      let values: SievingRunValues | null = null
      try {
        values = normalizeSievingRun(input, activeMaterialMap)
      } catch (err) {
        if (err instanceof ValidationError) {
          normError = err
        } else {
          throw err
        }
      }

      const fieldErrors: Record<string, string> = { ...(normError?.fieldErrors ?? {}) }
      validateLocationsAndLots(raw, locationMap, lotMap, materialMap, fieldErrors)

      if (Object.keys(fieldErrors).length > 0 || !values) {
        throw new ValidationError(fieldErrors)
      }

      const runId = crypto.randomUUID()
      const runDateObj = parseRunDate(values.runDate)
      const number = await nextDocumentNumber(tx, ctx, "run", "RUN-{YYYY}-{#####}", runDateObj)

      const posting = await executeRunPosting(
        tx,
        db,
        ctx,
        idempotencyKey,
        runId,
        values.inputs,
        values.outputMaterialId,
        values.outputLocationId,
        values.usableQtyMilli
      )

      let createdRun: typeof productionRuns.$inferSelect | undefined
      try {
        const [row] = await tx
          .insert(productionRuns)
          .values({
            id: runId,
            tenantId: ctx.tenantId,
            number,
            type: "sieving",
            runDate: values.runDate,
            status: "posted",
            recipeId: null,
            outputMaterialId: values.outputMaterialId,
            outputLocationId: values.outputLocationId,
            outputQty: formatScaled(values.usableQtyMilli, QTY_SCALE),
            wasteQty: formatScaled(values.wasteQtyMilli, QTY_SCALE),
            outputLotId: posting.outputLotId,
            outGroupId: posting.outGroupId,
            inGroupId: posting.inGroupId,
            overConsumption: false,
            notes: values.notes,
            idempotencyKey,
            createdBy: ctx.userId,
          })
          .returning()
        createdRun = row
      } catch (err) {
        if (isRunNumberUniqueViolation(err)) {
          throw new ConflictError("errors.production.numberTaken")
        }
        throw err
      }

      if (!createdRun) {
        throw new Error("Failed to insert production run")
      }

      const inputInserts = values.inputs.map((inp, idx) => ({
        tenantId: ctx.tenantId,
        runId: createdRun.id,
        position: idx + 1,
        materialId: inp.materialId,
        locationId: inp.locationId,
        lotId: inp.lotId,
        qty: formatScaled(inp.qtyMilli, QTY_SCALE),
        expectedQty: null,
        createdBy: ctx.userId,
      }))

      await tx.insert(productionRunInputs).values(inputInserts)

      if (hasLaborInput(raw.labor)) {
        if (!can(ctx.permissions, "wages.record")) {
          throw new PermissionDeniedError("wages.record")
        }
        const defaults = sourceDefaultQuantities("sieving", { inputs: values.inputs })
        await createLaborEntries(tx, ctx, {
          task: "sieving",
          workDate: values.runDate,
          sourceType: "run",
          sourceId: createdRun.id,
          labor: raw.labor,
          defaultQuantities: defaults,
        })
      }

      await writeAudit(tx, ctx, {
        action: "production_run.create",
        entityType: "production_runs",
        entityId: createdRun.id,
        after: auditSnapshot({
          id: createdRun.id,
          number,
          type: "sieving",
          status: "posted",
          outputMaterialId: values.outputMaterialId,
          outputQty: formatScaled(values.usableQtyMilli, QTY_SCALE),
          wasteQty: formatScaled(values.wasteQtyMilli, QTY_SCALE),
        }),
      })

      return { id: createdRun.id, number, status: "posted" }
    })
  } catch (err) {
    if (isConstraintViolation(err, "production_runs_idempotency")) {
      const [existing] = await runAsTenant(db, ctx, "batch.create", async (tx) => {
        return tx
          .select({
            id: productionRuns.id,
            number: productionRuns.number,
            status: productionRuns.status,
          })
          .from(productionRuns)
          .where(
            and(
              eq(productionRuns.tenantId, ctx.tenantId),
              eq(productionRuns.idempotencyKey, idempotencyKey)
            )
          )
      })
      if (existing) {
        return {
          id: existing.id,
          number: existing.number,
          status: existing.status as RunStatus,
        }
      }
    }
    throw err
  }
}

export async function createMixingRun(
  db: Db,
  ctx: TenantContext,
  input: unknown
): Promise<CreateRunResult> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new ValidationError({ form: "errors.validation" })
  }
  const raw = input as Record<string, unknown>
  const idempotencyKey = validateIdempotencyKey(raw.idempotencyKey)

  try {
    return await runAsTenant(db, ctx, "batch.create", async (tx) => {
      // Replay check
      const [existing] = await tx
        .select({
          id: productionRuns.id,
          number: productionRuns.number,
          status: productionRuns.status,
        })
        .from(productionRuns)
        .where(
          and(
            eq(productionRuns.tenantId, ctx.tenantId),
            eq(productionRuns.idempotencyKey, idempotencyKey)
          )
        )
      if (existing) {
        return {
          id: existing.id,
          number: existing.number,
          status: existing.status as RunStatus,
        }
      }

      const { materialIds, locationIds, lotIds } = extractReferenceIds(raw)
      const { materialMap, locationMap, lotMap } = await loadReferences(
        tx,
        materialIds,
        locationIds,
        lotIds
      )

      const activeMaterialMap = new Map<string, { id: string; baseUnit: BaseUnit }>()
      for (const [id, m] of materialMap.entries()) {
        if (m.active) {
          activeMaterialMap.set(id, { id: m.id, baseUnit: m.baseUnit as BaseUnit })
        }
      }

      const rawRecipeId = raw.recipeId
      let recipe: RecipeLike | null = null

      if (typeof rawRecipeId === "string" && UUID_REGEX.test(rawRecipeId.trim())) {
        const [row] = await tx
          .select()
          .from(soilRecipes)
          .where(eq(soilRecipes.id, rawRecipeId.trim().toLowerCase()))
        if (row) {
          const itemRows = await tx
            .select()
            .from(soilRecipeItems)
            .where(eq(soilRecipeItems.recipeId, row.id))
            .orderBy(asc(soilRecipeItems.position))

          recipe = {
            id: row.id,
            status: row.status,
            expectedLossPct: row.expectedLossPct,
            items: itemRows.map((it) => ({
              materialId: it.materialId,
              quantityG: it.quantityG,
            })),
          }
        } else {
          recipe = {
            id: rawRecipeId.trim().toLowerCase(),
            status: "not_found",
            expectedLossPct: null,
            items: [],
          }
        }
      } else if (
        rawRecipeId !== undefined &&
        rawRecipeId !== null &&
        String(rawRecipeId).trim() !== ""
      ) {
        recipe = {
          id: String(rawRecipeId),
          status: "invalid",
          expectedLossPct: null,
          items: [],
        }
      }

      let normError: ValidationError | null = null
      let values: MixingRunValues | null = null
      try {
        values = normalizeMixingRun(input, activeMaterialMap, recipe)
      } catch (err) {
        if (err instanceof ValidationError) {
          normError = err
        } else {
          throw err
        }
      }

      const fieldErrors: Record<string, string> = { ...(normError?.fieldErrors ?? {}) }
      validateLocationsAndLots(raw, locationMap, lotMap, materialMap, fieldErrors)

      if (Object.keys(fieldErrors).length > 0 || !values) {
        throw new ValidationError(fieldErrors)
      }

      const policies = await readPolicies(tx)
      const overConsumptionPolicy = policies["production.over_consumption"]

      if (values.isOverConsumption && overConsumptionPolicy === "block") {
        throw new ValidationError({ inputs: "errors.production.overConsumptionBlocked" })
      }

      const shouldPost = !values.isOverConsumption || overConsumptionPolicy === "allow"
      const status: RunStatus = shouldPost ? "posted" : "pending_approval"

      if (hasLaborInput(raw.labor)) {
        if (!can(ctx.permissions, "wages.record")) {
          throw new PermissionDeniedError("wages.record")
        }
      }

      const runId = crypto.randomUUID()
      const runDateObj = parseRunDate(values.runDate)
      const number = await nextDocumentNumber(tx, ctx, "run", "RUN-{YYYY}-{#####}", runDateObj)

      let outGroupId: string | null = null
      let inGroupId: string | null = null
      let outputLotId: string | null = null

      if (shouldPost) {
        const posting = await executeRunPosting(
          tx,
          db,
          ctx,
          idempotencyKey,
          runId,
          values.inputs,
          values.outputMaterialId,
          values.outputLocationId,
          values.outputQtyMilli
        )
        outGroupId = posting.outGroupId
        inGroupId = posting.inGroupId
        outputLotId = posting.outputLotId
      }

      let createdRun: typeof productionRuns.$inferSelect | undefined
      try {
        const [row] = await tx
          .insert(productionRuns)
          .values({
            id: runId,
            tenantId: ctx.tenantId,
            number,
            type: "mixing",
            runDate: values.runDate,
            status,
            recipeId: values.recipeId,
            outputMaterialId: values.outputMaterialId,
            outputLocationId: values.outputLocationId,
            outputQty: formatScaled(values.outputQtyMilli, QTY_SCALE),
            wasteQty: formatScaled(values.wasteQtyMilli, QTY_SCALE),
            outputLotId,
            outGroupId,
            inGroupId,
            overConsumption: values.isOverConsumption,
            notes: values.notes,
            idempotencyKey,
            createdBy: ctx.userId,
          })
          .returning()
        createdRun = row
      } catch (err) {
        if (isRunNumberUniqueViolation(err)) {
          throw new ConflictError("errors.production.numberTaken")
        }
        throw err
      }

      if (!createdRun) {
        throw new Error("Failed to insert production run")
      }

      const inputInserts = values.inputs.map((inp, idx) => ({
        tenantId: ctx.tenantId,
        runId: createdRun.id,
        position: idx + 1,
        materialId: inp.materialId,
        locationId: inp.locationId,
        lotId: inp.lotId,
        qty: formatScaled(inp.qtyMilli, QTY_SCALE),
        expectedQty:
          inp.expectedMilli !== null ? formatScaled(inp.expectedMilli, QTY_SCALE) : null,
        createdBy: ctx.userId,
      }))

      await tx.insert(productionRunInputs).values(inputInserts)

      if (hasLaborInput(raw.labor)) {
        const defaults = sourceDefaultQuantities("mixing", { outputQtyMilli: values.outputQtyMilli })
        await createLaborEntries(tx, ctx, {
          task: "mixing",
          workDate: values.runDate,
          sourceType: "run",
          sourceId: createdRun.id,
          labor: raw.labor,
          defaultQuantities: defaults,
          forceDraft: status === "pending_approval",
        })
      }

      await writeAudit(tx, ctx, {
        action: "production_run.create",
        entityType: "production_runs",
        entityId: createdRun.id,
        after: auditSnapshot({
          id: createdRun.id,
          number,
          type: "mixing",
          status,
          recipeId: values.recipeId,
          outputMaterialId: values.outputMaterialId,
          outputQty: formatScaled(values.outputQtyMilli, QTY_SCALE),
          wasteQty: formatScaled(values.wasteQtyMilli, QTY_SCALE),
          overConsumption: values.isOverConsumption,
        }),
      })

      return { id: createdRun.id, number, status }
    })
  } catch (err) {
    if (isConstraintViolation(err, "production_runs_idempotency")) {
      const [existing] = await runAsTenant(db, ctx, "batch.create", async (tx) => {
        return tx
          .select({
            id: productionRuns.id,
            number: productionRuns.number,
            status: productionRuns.status,
          })
          .from(productionRuns)
          .where(
            and(
              eq(productionRuns.tenantId, ctx.tenantId),
              eq(productionRuns.idempotencyKey, idempotencyKey)
            )
          )
      })
      if (existing) {
        return {
          id: existing.id,
          number: existing.number,
          status: existing.status as RunStatus,
        }
      }
    }
    throw err
  }
}

export async function approveRun(
  db: Db,
  ctx: TenantContext,
  id: string
): Promise<RunActionResult> {
  return runAsTenant(db, ctx, "batch.approve", async (tx) => {
    if (!UUID_REGEX.test(id.trim())) {
      throw new RunNotFoundError()
    }

    const [run] = await tx
      .select()
      .from(productionRuns)
      .where(eq(productionRuns.id, id.trim()))
      .for("update")

    if (!run) {
      throw new RunNotFoundError()
    }

    if (run.status !== "pending_approval") {
      throw new RunInvalidStatusError()
    }

    const inputRows = await tx
      .select()
      .from(productionRunInputs)
      .where(eq(productionRunInputs.runId, run.id))
      .orderBy(asc(productionRunInputs.position))

    const inputs = inputRows.map((inp) => ({
      materialId: inp.materialId,
      locationId: inp.locationId,
      lotId: inp.lotId,
      qtyMilli: parseScaled(inp.qty, QTY_SCALE),
    }))

    const outputQtyMilli = parseScaled(run.outputQty, QTY_SCALE)

    const posting = await executeRunPosting(
      tx,
      db,
      ctx,
      run.idempotencyKey ?? run.id,
      run.id,
      inputs,
      run.outputMaterialId,
      run.outputLocationId,
      outputQtyMilli,
      true
    )

    const now = new Date()
    await tx
      .update(productionRuns)
      .set({
        status: "posted",
        outGroupId: posting.outGroupId,
        inGroupId: posting.inGroupId,
        outputLotId: posting.outputLotId,
        approvedBy: ctx.userId,
        approvedAt: now,
      })
      .where(eq(productionRuns.id, run.id))

    const policies = await readPolicies(tx)
    const requireApproval = policies["wages.require_supervisor_approval"]
    if (!requireApproval) {
      const draftEntries = await tx
        .select()
        .from(laborEntries)
        .where(
          and(
            eq(laborEntries.tenantId, ctx.tenantId),
            eq(laborEntries.sourceType, "run"),
            eq(laborEntries.sourceId, run.id),
            eq(laborEntries.status, "draft")
          )
        )
        .for("update")

      if (draftEntries.length > 0) {
        await tx
          .update(laborEntries)
          .set({
            status: "approved",
            approvedBy: ctx.userId,
            approvedAt: now,
          })
          .where(
            and(
              eq(laborEntries.tenantId, ctx.tenantId),
              eq(laborEntries.sourceType, "run"),
              eq(laborEntries.sourceId, run.id),
              eq(laborEntries.status, "draft")
            )
          )

        for (const entry of draftEntries) {
          await writeAudit(tx, ctx, {
            action: "labor_entry.approve",
            entityType: "labor_entries",
            entityId: entry.id,
            before: auditSnapshot(entry),
            after: auditSnapshot({
              ...entry,
              status: "approved",
              approvedBy: ctx.userId,
              approvedAt: now,
            }),
          })
        }
      }
    }

    await writeAudit(tx, ctx, {
      action: "production_run.approve",
      entityType: "production_runs",
      entityId: run.id,
      before: auditSnapshot({ id: run.id, status: "pending_approval" }),
      after: auditSnapshot({
        id: run.id,
        status: "posted",
        approvedBy: ctx.userId,
        outGroupId: posting.outGroupId,
        inGroupId: posting.inGroupId,
        outputLotId: posting.outputLotId,
      }),
    })

    return { id: run.id, status: "posted" }
  })
}

export async function rejectRun(
  db: Db,
  ctx: TenantContext,
  id: string,
  reason: string
): Promise<RunActionResult> {
  const cleanReason = validateReason(reason)

  return runAsTenant(db, ctx, "batch.approve", async (tx) => {
    if (!UUID_REGEX.test(id.trim())) {
      throw new RunNotFoundError()
    }

    const [run] = await tx
      .select()
      .from(productionRuns)
      .where(eq(productionRuns.id, id.trim()))
      .for("update")

    if (!run) {
      throw new RunNotFoundError()
    }

    if (run.status !== "pending_approval") {
      throw new RunInvalidStatusError()
    }

    await cancelLaborForSource(tx, ctx, "run", run.id, cleanReason)

    const now = new Date()
    await tx
      .update(productionRuns)
      .set({
        status: "cancelled",
        cancelledAt: now,
        cancelReason: cleanReason,
      })
      .where(eq(productionRuns.id, run.id))

    await writeAudit(tx, ctx, {
      action: "production_run.reject",
      entityType: "production_runs",
      entityId: run.id,
      before: auditSnapshot({ id: run.id, status: "pending_approval" }),
      after: auditSnapshot({
        id: run.id,
        status: "cancelled",
        cancelledAt: now.toISOString(),
        cancelReason: cleanReason,
      }),
    })

    return { id: run.id, status: "cancelled" }
  })
}

export async function cancelRun(
  db: Db,
  ctx: TenantContext,
  id: string,
  reason: string
): Promise<RunActionResult> {
  const cleanReason = validateReason(reason)

  return runAsTenant(db, ctx, "batch.create", async (tx) => {
    if (!UUID_REGEX.test(id.trim())) {
      throw new RunNotFoundError()
    }

    const [run] = await tx
      .select()
      .from(productionRuns)
      .where(eq(productionRuns.id, id.trim()))
      .for("update")

    if (!run) {
      throw new RunNotFoundError()
    }

    if (run.status === "cancelled") {
      throw new RunInvalidStatusError()
    }

    if (run.status === "posted") {
      if (!run.inGroupId || !run.outGroupId) {
        throw new Error("Corrupted run: missing movement groups")
      }

      // Reverse out-group first
      const [outMovement] = await tx
        .select({ id: stockMovements.id })
        .from(stockMovements)
        .where(eq(stockMovements.groupId, run.outGroupId))
        .limit(1)

      if (!outMovement) {
        throw new Error("Corrupted run: no movement found for outGroupId")
      }

      await reverseStock(db, ctx, outMovement.id, cleanReason, tx)

      // Reverse in-group next (fails if output was consumed)
      const [inMovement] = await tx
        .select({ id: stockMovements.id })
        .from(stockMovements)
        .where(eq(stockMovements.groupId, run.inGroupId))
        .limit(1)

      if (!inMovement) {
        throw new Error("Corrupted run: no movement found for inGroupId")
      }

      await reverseStock(db, ctx, inMovement.id, cleanReason, tx)
    }

    const now = new Date()
    await cancelLaborForSource(tx, ctx, "run", run.id, cleanReason)

    await tx
      .update(productionRuns)
      .set({
        status: "cancelled",
        cancelledAt: now,
        cancelReason: cleanReason,
      })
      .where(eq(productionRuns.id, run.id))

    await writeAudit(tx, ctx, {
      action: "production_run.cancel",
      entityType: "production_runs",
      entityId: run.id,
      before: auditSnapshot({ id: run.id, status: run.status }),
      after: auditSnapshot({
        id: run.id,
        status: "cancelled",
        cancelledAt: now.toISOString(),
        cancelReason: cleanReason,
      }),
    })

    return { id: run.id, status: "cancelled" }
  })
}

export type ListRunsFilter = {
  type?: RunType
  status?: RunStatus
}

export type RunSummaryRow = {
  id: string
  number: string
  type: RunType
  runDate: string
  status: RunStatus
  overConsumption: boolean
  outputMaterialName: string
  outputQty: string
  baseUnit: string
  wasteQty: string
}

export async function listRuns(
  db: Db,
  ctx: TenantContext,
  filter?: ListRunsFilter
): Promise<RunSummaryRow[]> {
  return runAsTenant(db, ctx, null, async (tx) => {
    checkRunReadPermission(ctx)

    const conditions = []
    if (filter?.type) {
      conditions.push(eq(productionRuns.type, filter.type))
    }
    if (filter?.status) {
      conditions.push(eq(productionRuns.status, filter.status))
    }

    const rows = await tx
      .select({
        id: productionRuns.id,
        number: productionRuns.number,
        type: productionRuns.type,
        runDate: productionRuns.runDate,
        status: productionRuns.status,
        overConsumption: productionRuns.overConsumption,
        outputMaterialName: materials.name,
        outputQty: productionRuns.outputQty,
        baseUnit: materials.baseUnit,
        wasteQty: productionRuns.wasteQty,
      })
      .from(productionRuns)
      .innerJoin(materials, eq(productionRuns.outputMaterialId, materials.id))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(productionRuns.runDate), desc(productionRuns.createdAt))

    return rows.map((r) => ({
      id: r.id,
      number: r.number,
      type: r.type as RunType,
      runDate: r.runDate,
      status: r.status as RunStatus,
      overConsumption: r.overConsumption,
      outputMaterialName: r.outputMaterialName,
      outputQty: r.outputQty,
      baseUnit: r.baseUnit,
      wasteQty: r.wasteQty,
    }))
  })
}

export type RunDetailInput = {
  id: string
  position: number
  materialId: string
  materialName: string
  baseUnit: string
  locationId: string
  locationName: string
  lotId: string | null
  lotCode: string | null
  qty: string
  expectedQty: string | null
}

export type RunDetail = {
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
  baseUnit: string
  wasteQty: string
  outputLot: { id: string; lotCode: string } | null
  outGroupId: string | null
  inGroupId: string | null
  overConsumption: boolean
  totalValue: string | null
  unitCostMicro: string | null
  approvedBy: string | null
  approvedAt: Date | null
  cancelledAt: Date | null
  cancelReason: string | null
  notes: string | null
  createdAt: Date
  createdBy: string | null
  inputs: RunDetailInput[]
}

export async function getRun(
  db: Db,
  ctx: TenantContext,
  id: string
): Promise<RunDetail> {
  return runAsTenant(db, ctx, null, async (tx) => {
    checkRunReadPermission(ctx)
    const costsVisible = canViewCosts(ctx)

    if (!UUID_REGEX.test(id.trim())) {
      throw new RunNotFoundError()
    }

    const [run] = await tx
      .select({
        id: productionRuns.id,
        number: productionRuns.number,
        type: productionRuns.type,
        runDate: productionRuns.runDate,
        status: productionRuns.status,
        recipeId: productionRuns.recipeId,
        recipeName: soilRecipes.name,
        outputMaterialId: productionRuns.outputMaterialId,
        outputMaterialName: materials.name,
        baseUnit: materials.baseUnit,
        outputLocationId: productionRuns.outputLocationId,
        outputLocationName: stockLocations.name,
        outputQty: productionRuns.outputQty,
        wasteQty: productionRuns.wasteQty,
        outputLotId: productionRuns.outputLotId,
        outGroupId: productionRuns.outGroupId,
        inGroupId: productionRuns.inGroupId,
        overConsumption: productionRuns.overConsumption,
        approvedBy: productionRuns.approvedBy,
        approvedAt: productionRuns.approvedAt,
        cancelledAt: productionRuns.cancelledAt,
        cancelReason: productionRuns.cancelReason,
        notes: productionRuns.notes,
        createdAt: productionRuns.createdAt,
        createdBy: productionRuns.createdBy,
      })
      .from(productionRuns)
      .innerJoin(materials, eq(productionRuns.outputMaterialId, materials.id))
      .innerJoin(stockLocations, eq(productionRuns.outputLocationId, stockLocations.id))
      .leftJoin(soilRecipes, eq(productionRuns.recipeId, soilRecipes.id))
      .where(eq(productionRuns.id, id.trim()))

    if (!run) {
      throw new RunNotFoundError()
    }

    const inputRows = await tx
      .select({
        id: productionRunInputs.id,
        position: productionRunInputs.position,
        materialId: productionRunInputs.materialId,
        materialName: materials.name,
        baseUnit: materials.baseUnit,
        locationId: productionRunInputs.locationId,
        locationName: stockLocations.name,
        lotId: productionRunInputs.lotId,
        lotCode: materialLots.lotCode,
        qty: productionRunInputs.qty,
        expectedQty: productionRunInputs.expectedQty,
      })
      .from(productionRunInputs)
      .innerJoin(materials, eq(productionRunInputs.materialId, materials.id))
      .innerJoin(stockLocations, eq(productionRunInputs.locationId, stockLocations.id))
      .leftJoin(materialLots, eq(productionRunInputs.lotId, materialLots.id))
      .where(eq(productionRunInputs.runId, run.id))
      .orderBy(asc(productionRunInputs.position))

    let outputLot: { id: string; lotCode: string } | null = null
    if (run.outputLotId) {
      const [lotRow] = await tx
        .select({
          id: materialLots.id,
          lotCode: materialLots.lotCode,
        })
        .from(materialLots)
        .where(eq(materialLots.id, run.outputLotId))
      if (lotRow) {
        outputLot = { id: lotRow.id, lotCode: lotRow.lotCode }
      }
    }

    let totalValue: string | null = null
    let unitCostMicro: string | null = null

    if (costsVisible && run.outGroupId && run.inGroupId) {
      const outMovements = await tx
        .select({ value: stockMovements.value })
        .from(stockMovements)
        .where(
          and(
            eq(stockMovements.groupId, run.outGroupId),
            eq(stockMovements.type, "production_out")
          )
        )
      const totalVal = outMovements.reduce(
        (sum, m) => sum + (m.value < 0n ? -m.value : m.value),
        0n
      )
      totalValue = totalVal.toString()

      const [inMv] = await tx
        .select({ unitCost: stockMovements.unitCost })
        .from(stockMovements)
        .where(
          and(
            eq(stockMovements.groupId, run.inGroupId),
            eq(stockMovements.type, "production_in")
          )
        )
        .limit(1)

      if (inMv) {
        unitCostMicro = parseScaled(inMv.unitCost, COST_SCALE).toString()
      }
    }

    return {
      id: run.id,
      number: run.number,
      type: run.type as RunType,
      runDate: run.runDate,
      status: run.status as RunStatus,
      recipeId: run.recipeId,
      recipeName: run.recipeName,
      outputMaterialId: run.outputMaterialId,
      outputMaterialName: run.outputMaterialName,
      outputLocationId: run.outputLocationId,
      outputLocationName: run.outputLocationName,
      outputQty: run.outputQty,
      baseUnit: run.baseUnit,
      wasteQty: run.wasteQty,
      outputLot,
      outGroupId: run.outGroupId,
      inGroupId: run.inGroupId,
      overConsumption: run.overConsumption,
      totalValue,
      unitCostMicro,
      approvedBy: run.approvedBy,
      approvedAt: run.approvedAt,
      cancelledAt: run.cancelledAt,
      cancelReason: run.cancelReason,
      notes: run.notes,
      createdAt: run.createdAt,
      createdBy: run.createdBy,
      inputs: inputRows.map((inp) => ({
        id: inp.id,
        position: inp.position,
        materialId: inp.materialId,
        materialName: inp.materialName,
        baseUnit: inp.baseUnit,
        locationId: inp.locationId,
        locationName: inp.locationName,
        lotId: inp.lotId,
        lotCode: inp.lotCode,
        qty: inp.qty,
        expectedQty: inp.expectedQty,
      })),
    }
  })
}
