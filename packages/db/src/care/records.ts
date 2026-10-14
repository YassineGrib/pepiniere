import { and, asc, desc, eq, inArray, lte, gte } from "drizzle-orm"

import {
  can,
  ConflictError,
  NotFoundError,
  ValidationError,
  careWageTask,
  formatScaled,
  normalizeCareRecord,
  parseScaled,
  splitShares,
  QTY_SCALE,
  type CareStepType,
  type CareRecordMaterialRef,
  type CareRecordRefs,
  type LaborStatus,
} from "@workspace/domain"

import type { Db, Tx } from "../client.ts"
import { writeAudit } from "../audit.ts"
import {
  batchOperations,
  careRecordBatches,
  careRecords,
  careSchedules,
  employees,
  laborEntries,
  materialLots,
  materials,
  productionBatches,
  stockLocations,
  stockMovements,
  treeSpecies,
} from "../schema.ts"
import { auditSnapshot, isUniqueViolation } from "../settings/audit-snapshot.ts"
import { postStock, reverseStock } from "../stock/posting.ts"
import { PermissionDeniedError, runAsTenant, type TenantContext } from "../tenant.ts"
import { cancelLaborForSource, createLaborEntries, type LaborEntryDetail } from "../wages/labor.ts"
import { canViewWagesMoney } from "../wages/shared.ts"
import { checkCareReadPermission, withTx } from "./schedules.ts"

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function isIdempotencyViolation(error: unknown): boolean {
  if (!isUniqueViolation(error)) return false
  const err = error as { constraint?: string; cause?: { constraint?: string; message?: string }; message?: string }
  const constraint = err.constraint ?? err.cause?.constraint
  if (constraint === "care_records_idempotency") return true
  const msg = err.cause?.message ?? err.message
  return typeof msg === "string" && msg.includes("care_records_idempotency")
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

function canViewFinance(ctx: TenantContext): boolean {
  return (
    can(ctx.permissions, "stock.receive") ||
    can(ctx.permissions, "reports.view.finance")
  )
}

export type CareRecordBatchShare = {
  batchId: string
  batchNumber: string
  speciesId: string
  speciesName: string
  sachets: number
  shareMicro: bigint
}

export type CareRecordTaskDone = {
  id: string
  batchId: string
  batchNumber: string
  dueDate: string
  type: string
  status: string
}

export type CareRecordConsumedMaterial = {
  materialId: string
  materialName: string
  locationId: string
  locationName: string
  lotId: string | null
  lotCode: string | null
  qty: string
  baseUnit: string
  value: string | null
}

export type CareRecordDetail = {
  id: string
  recordDate: string
  type: CareStepType
  waterLitres: string | null
  movementGroupId: string | null
  status: "posted" | "cancelled"
  cancelReason: string | null
  notes: string | null
  idempotencyKey: string | null
  createdAt: Date
  createdBy: string | null
  batches: CareRecordBatchShare[]
  tasks: CareRecordTaskDone[]
  materials: CareRecordConsumedMaterial[]
  labor: LaborEntryDetail[]
}

async function getCareRecordDetail(
  tx: Tx,
  ctx: TenantContext,
  id: string
): Promise<CareRecordDetail> {
  const [record] = await tx
    .select()
    .from(careRecords)
    .where(
      and(
        eq(careRecords.tenantId, ctx.tenantId),
        eq(careRecords.id, id.trim())
      )
    )

  if (!record) {
    throw new NotFoundError("errors.care.notFound")
  }

  const batchRows = await tx
    .select({
      batchId: careRecordBatches.batchId,
      batchNumber: productionBatches.number,
      speciesId: productionBatches.speciesId,
      speciesName: treeSpecies.nameFr,
      sachets: careRecordBatches.sachets,
      shareMicro: careRecordBatches.shareMicro,
    })
    .from(careRecordBatches)
    .innerJoin(productionBatches, eq(careRecordBatches.batchId, productionBatches.id))
    .innerJoin(treeSpecies, eq(productionBatches.speciesId, treeSpecies.id))
    .where(
      and(
        eq(careRecordBatches.tenantId, ctx.tenantId),
        eq(careRecordBatches.careRecordId, record.id)
      )
    )
    .orderBy(asc(productionBatches.number))

  const taskRows = await tx
    .select({
      id: careSchedules.id,
      batchId: careSchedules.batchId,
      batchNumber: productionBatches.number,
      dueDate: careSchedules.dueDate,
      type: careSchedules.type,
      status: careSchedules.status,
    })
    .from(careSchedules)
    .innerJoin(productionBatches, eq(careSchedules.batchId, productionBatches.id))
    .where(
      and(
        eq(careSchedules.tenantId, ctx.tenantId),
        eq(careSchedules.careRecordId, record.id)
      )
    )
    .orderBy(asc(careSchedules.dueDate), asc(careSchedules.id))

  let materialsList: CareRecordConsumedMaterial[] = []
  if (record.movementGroupId) {
    const visibleValues = canViewFinance(ctx)
    const movements = await tx
      .select({
        materialId: stockMovements.materialId,
        materialName: materials.name,
        baseUnit: materials.baseUnit,
        locationId: stockMovements.locationId,
        locationName: stockLocations.name,
        lotId: stockMovements.lotId,
        lotCode: materialLots.lotCode,
        qty: stockMovements.qty,
        value: stockMovements.value,
      })
      .from(stockMovements)
      .innerJoin(materials, eq(stockMovements.materialId, materials.id))
      .innerJoin(stockLocations, eq(stockMovements.locationId, stockLocations.id))
      .leftJoin(materialLots, eq(stockMovements.lotId, materialLots.id))
      .where(
        and(
          eq(stockMovements.tenantId, ctx.tenantId),
          eq(stockMovements.groupId, record.movementGroupId),
          eq(stockMovements.type, "production_out")
        )
      )
      .orderBy(asc(stockMovements.lineIndex), asc(stockMovements.id))

    materialsList = movements.map((m) => {
      const parsedQty = parseScaled(m.qty, QTY_SCALE)
      const absQty = parsedQty < 0n ? -parsedQty : parsedQty
      return {
        materialId: m.materialId,
        materialName: m.materialName,
        locationId: m.locationId,
        locationName: m.locationName,
        lotId: m.lotId,
        lotCode: m.lotCode ?? null,
        baseUnit: m.baseUnit,
        qty: formatScaled(absQty, QTY_SCALE),
        value: visibleValues ? (m.value < 0n ? -m.value : m.value).toString() : null,
      }
    })
  }

  const moneyVisible = canViewWagesMoney(ctx)
  const laborRows = await tx
    .select({
      entry: laborEntries,
      employeeName: employees.name,
    })
    .from(laborEntries)
    .innerJoin(employees, eq(laborEntries.employeeId, employees.id))
    .where(
      and(
        eq(laborEntries.tenantId, ctx.tenantId),
        eq(laborEntries.sourceType, "care"),
        eq(laborEntries.sourceId, record.id)
      )
    )
    .orderBy(asc(laborEntries.createdAt), asc(laborEntries.id))

  const laborList: LaborEntryDetail[] = laborRows.map((r) => ({
    id: r.entry.id,
    employeeId: r.entry.employeeId,
    employeeName: r.employeeName,
    requestId: r.entry.requestId,
    workDate: r.entry.workDate,
    task: r.entry.task,
    sourceType: r.entry.sourceType,
    sourceId: r.entry.sourceId,
    qtyProduced: r.entry.qtyProduced,
    qtyAccepted: r.entry.qtyAccepted,
    basis: r.entry.basis,
    rate: moneyVisible ? r.entry.rate : null,
    payOn: r.entry.payOn,
    dailyTarget: r.entry.dailyTarget,
    minDaily: moneyVisible ? r.entry.minDaily : null,
    amount: moneyVisible ? r.entry.amount : null,
    bonus: moneyVisible ? r.entry.bonus : null,
    paid: r.entry.paid,
    status: r.entry.status as LaborStatus,
    approvedBy: r.entry.approvedBy,
    approvedAt: r.entry.approvedAt,
    cancelReason: r.entry.cancelReason,
    notes: r.entry.notes,
    createdAt: r.entry.createdAt,
    createdBy: r.entry.createdBy,
  }))

  return {
    id: record.id,
    recordDate: record.recordDate,
    type: record.type as CareStepType,
    waterLitres: record.waterLitres,
    movementGroupId: record.movementGroupId,
    status: record.status as "posted" | "cancelled",
    cancelReason: record.cancelReason,
    notes: record.notes,
    idempotencyKey: record.idempotencyKey,
    createdAt: record.createdAt,
    createdBy: record.createdBy,
    batches: batchRows.map((b) => ({
      batchId: b.batchId,
      batchNumber: b.batchNumber,
      speciesId: b.speciesId,
      speciesName: b.speciesName,
      sachets: b.sachets,
      shareMicro: b.shareMicro,
    })),
    tasks: taskRows.map((t) => ({
      id: t.id,
      batchId: t.batchId,
      batchNumber: t.batchNumber,
      dueDate: t.dueDate,
      type: t.type,
      status: t.status,
    })),
    materials: materialsList,
    labor: laborList,
  }
}

/**
 * Gets a care record by id.
 */
export async function getCareRecord(
  db: Db | Tx,
  ctx: TenantContext,
  id: string
): Promise<CareRecordDetail> {
  checkCareReadPermission(ctx)
  if (!UUID_REGEX.test(id.trim())) {
    throw new NotFoundError("errors.care.notFound")
  }

  return withTx(db, ctx, null, async (tx) => {
    return getCareRecordDetail(tx, ctx, id.trim())
  })
}

export type ListCareRecordsFilter = {
  batchId?: string
  type?: CareStepType
  status?: "posted" | "cancelled"
  fromDate?: string
  toDate?: string
}

/**
 * Lists care records matching optional filters.
 */
export async function listCareRecords(
  db: Db | Tx,
  ctx: TenantContext,
  filter: ListCareRecordsFilter = {}
): Promise<CareRecordDetail[]> {
  checkCareReadPermission(ctx)

  return withTx(db, ctx, null, async (tx) => {
    const conditions = [eq(careRecords.tenantId, ctx.tenantId)]

    if (filter.type) {
      conditions.push(eq(careRecords.type, filter.type))
    }
    if (filter.status) {
      conditions.push(eq(careRecords.status, filter.status))
    }
    if (filter.fromDate) {
      conditions.push(gte(careRecords.recordDate, filter.fromDate))
    }
    if (filter.toDate) {
      conditions.push(lte(careRecords.recordDate, filter.toDate))
    }

    if (filter.batchId) {
      const rows = await tx
        .select({ careRecordId: careRecordBatches.careRecordId })
        .from(careRecordBatches)
        .where(
          and(
            eq(careRecordBatches.tenantId, ctx.tenantId),
            eq(careRecordBatches.batchId, filter.batchId)
          )
        )
      const matchingIds = rows.map((r) => r.careRecordId)
      if (matchingIds.length === 0) {
        return []
      }
      conditions.push(inArray(careRecords.id, matchingIds))
    }

    const recordHeaders = await tx
      .select({ id: careRecords.id })
      .from(careRecords)
      .where(and(...conditions))
      .orderBy(desc(careRecords.recordDate), desc(careRecords.createdAt), desc(careRecords.id))

    if (recordHeaders.length === 0) {
      return []
    }

    return Promise.all(recordHeaders.map((h) => getCareRecordDetail(tx, ctx, h.id)))
  })
}

/**
 * Records a care event across one or more batches.
 * - Idempotency replay check.
 * - Lock order: batches FOR UPDATE (sorted ids), then labor (employees), then stock.
 * - Batches must all be "growing" (errors.care.batchNotGrowing).
 * - Tasks must belong to those batches, match type, and be in "due" or "postponed" status.
 * - Materials consumed posted as production_out stock movement group (refType: "care_record").
 * - Batch shares proportional to sown sachets (splitShares).
 * - Optional labor entries recorded (requires wages.record permission).
 * - Affected tasks marked "done".
 */
export async function recordCare(
  db: Db,
  ctx: TenantContext,
  input: unknown
): Promise<CareRecordDetail> {
  const rawObj =
    typeof input === "object" && input !== null && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : {}
  const rawIdempotencyKey =
    typeof rawObj.idempotencyKey === "string" ? rawObj.idempotencyKey.trim() : null

  try {
    return await runAsTenant(db, ctx, "care.record", async (tx) => {
      // 0. Replay check
      if (rawIdempotencyKey) {
        const [existing] = await tx
          .select({ id: careRecords.id })
          .from(careRecords)
          .where(
            and(
              eq(careRecords.tenantId, ctx.tenantId),
              eq(careRecords.idempotencyKey, rawIdempotencyKey)
            )
          )
        if (existing) {
          return getCareRecordDetail(tx, ctx, existing.id)
        }
      }

      // Gather material references for normalization
      const rawMaterials = Array.isArray(rawObj.materials) ? rawObj.materials : []
      const matIdSet = new Set<string>()
      for (const line of rawMaterials) {
        if (typeof line === "object" && line !== null) {
          const l = line as Record<string, unknown>
          if (typeof l.materialId === "string" && UUID_REGEX.test(l.materialId.trim())) {
            matIdSet.add(l.materialId.trim().toLowerCase())
          }
        }
      }

      const matMap = new Map<string, CareRecordMaterialRef>()
      if (matIdSet.size > 0) {
        const matRows = await tx
          .select({
            id: materials.id,
            baseUnit: materials.baseUnit,
            tracksLots: materials.tracksLots,
          })
          .from(materials)
          .where(
            and(
              eq(materials.tenantId, ctx.tenantId),
              inArray(materials.id, Array.from(matIdSet))
            )
          )
        for (const row of matRows) {
          matMap.set(row.id, {
            baseUnit: row.baseUnit as CareRecordMaterialRef["baseUnit"],
            tracksLots: row.tracksLots,
          })
        }
      }

      const refs: CareRecordRefs = { materials: matMap }
      const values = normalizeCareRecord(input, refs)

      // 1. Lock batches FOR UPDATE (sorted order)
      const sortedBatchIds = [...new Set(values.batchIds)].sort()
      const lockedBatches = await tx
        .select()
        .from(productionBatches)
        .where(
          and(
            eq(productionBatches.tenantId, ctx.tenantId),
            inArray(productionBatches.id, sortedBatchIds)
          )
        )
        .orderBy(asc(productionBatches.id))
        .for("update")

      const batchMap = new Map(lockedBatches.map((b) => [b.id, b]))
      const fieldErrors: Record<string, string> = {}

      for (let i = 0; i < values.batchIds.length; i++) {
        const bId = values.batchIds[i]
        if (!bId) continue
        const b = batchMap.get(bId)
        if (!b) {
          fieldErrors[`batchIds.${i}`] = "errors.field.reference"
        } else if (b.status !== "growing") {
          fieldErrors[`batchIds.${i}`] = "errors.care.batchNotGrowing"
        }
      }

      // 2. Lock & validate tasks FOR UPDATE (sorted order)
      let lockedTasks: (typeof careSchedules.$inferSelect)[] = []
      if (values.taskIds.length > 0) {
        const sortedTaskIds = [...new Set(values.taskIds)].sort()
        lockedTasks = await tx
          .select()
          .from(careSchedules)
          .where(
            and(
              eq(careSchedules.tenantId, ctx.tenantId),
              inArray(careSchedules.id, sortedTaskIds)
            )
          )
          .orderBy(asc(careSchedules.id))
          .for("update")

        const taskMap = new Map(lockedTasks.map((t) => [t.id, t]))
        const batchIdSet = new Set(values.batchIds)

        for (let i = 0; i < values.taskIds.length; i++) {
          const tId = values.taskIds[i]
          if (!tId) continue
          const task = taskMap.get(tId)
          if (!task) {
            fieldErrors[`taskIds.${i}`] = "errors.field.reference"
          } else if (!batchIdSet.has(task.batchId)) {
            fieldErrors[`taskIds.${i}`] = "errors.care.taskMismatch"
          } else if (task.type !== values.type) {
            fieldErrors[`taskIds.${i}`] = "errors.care.taskMismatch"
          } else if (task.status !== "due" && task.status !== "postponed") {
            fieldErrors[`taskIds.${i}`] = "errors.care.taskClosed"
          }
        }
      }

      if (Object.keys(fieldErrors).length > 0) {
        throw new ValidationError(fieldErrors)
      }

      // 3. Compute sown sachets and shares for each batch
      const sowingOps = await tx
        .select({
          batchId: batchOperations.batchId,
          sachetsSown: batchOperations.sachetsSown,
        })
        .from(batchOperations)
        .where(
          and(
            eq(batchOperations.tenantId, ctx.tenantId),
            inArray(batchOperations.batchId, sortedBatchIds),
            eq(batchOperations.type, "sowing"),
            eq(batchOperations.status, "posted"),
            eq(batchOperations.resowing, false)
          )
        )

      const sachetsByBatch = new Map<string, number>()
      for (const op of sowingOps) {
        sachetsByBatch.set(
          op.batchId,
          (sachetsByBatch.get(op.batchId) ?? 0) + (op.sachetsSown ?? 0)
        )
      }

      const shares = splitShares(
        values.batchIds.map((bId) => ({
          batchId: bId,
          sachets: sachetsByBatch.get(bId) ?? 0,
        }))
      )

      // 4. Labor validation before stock posting
      const hasLabor = hasLaborInput(values.labor)
      if (hasLabor && !can(ctx.permissions, "wages.record")) {
        throw new PermissionDeniedError("wages.record")
      }

      const careRecordId = crypto.randomUUID()

      // 5. Create labor entries if labor provided (employee lock order before stock)
      if (hasLabor) {
        try {
          await createLaborEntries(tx, ctx, {
            task: careWageTask(values.type),
            workDate: values.recordDate,
            sourceType: "care",
            sourceId: careRecordId,
            labor: values.labor,
          })
        } catch (err) {
          if (err instanceof ValidationError) {
            const rekeyed: Record<string, string> = {}
            for (const [k, v] of Object.entries(err.fieldErrors)) {
              const newKey = k.startsWith("labor.") ? k : `labor.${k}`
              rekeyed[newKey] = v
            }
            throw new ValidationError(rekeyed, err.params)
          }
          throw err
        }
      }

      // 6. Post stock for materials
      let movementGroupId: string | null = null
      if (values.materials.length > 0) {
        const stockLines = values.materials.map((m) => ({
          materialId: m.materialId,
          locationId: m.locationId,
          lotId: m.lotId,
          qtyMilli: m.qtyMilli,
        }))

        const postRes = await postStock(
          db,
          ctx,
          {
            kind: "production_out",
            idempotencyKey: `care:${values.idempotencyKey}`,
            refType: "care_record",
            refId: careRecordId,
            lines: stockLines,
          },
          tx
        )
        movementGroupId = postRes.groupId
      }

      // 7. Insert care_records row
      const [insertedRecord] = await tx
        .insert(careRecords)
        .values({
          id: careRecordId,
          tenantId: ctx.tenantId,
          recordDate: values.recordDate,
          type: values.type,
          waterLitres:
            values.waterLitresMilli !== null
              ? formatScaled(values.waterLitresMilli, 3)
              : null,
          movementGroupId,
          status: "posted",
          notes: values.notes,
          idempotencyKey: values.idempotencyKey,
          createdBy: ctx.userId,
        })
        .returning()

      if (!insertedRecord) {
        throw new Error("Failed to insert care record")
      }

      // 8. Insert care_record_batches rows
      await tx.insert(careRecordBatches).values(
        shares.map((s) => ({
          tenantId: ctx.tenantId,
          careRecordId,
          batchId: s.batchId,
          sachets: sachetsByBatch.get(s.batchId) ?? 0,
          shareMicro: s.shareMicro,
        }))
      )

      // 9. Update tasks to done
      if (values.taskIds.length > 0) {
        await tx
          .update(careSchedules)
          .set({
            status: "done",
            careRecordId,
          })
          .where(
            and(
              eq(careSchedules.tenantId, ctx.tenantId),
              inArray(careSchedules.id, values.taskIds)
            )
          )
      }

      // 10. Audit
      await writeAudit(tx, ctx, {
        action: "care_record.create",
        entityType: "care_records",
        entityId: careRecordId,
        after: auditSnapshot({
          id: careRecordId,
          recordDate: values.recordDate,
          type: values.type,
          batchIds: values.batchIds,
          taskIds: values.taskIds,
          movementGroupId,
          status: "posted",
        }),
      })

      return getCareRecordDetail(tx, ctx, careRecordId)
    })
  } catch (err) {
    if (rawIdempotencyKey && isIdempotencyViolation(err)) {
      return runAsTenant(db, ctx, "care.record", async (tx) => {
        const [existing] = await tx
          .select({ id: careRecords.id })
          .from(careRecords)
          .where(
            and(
              eq(careRecords.tenantId, ctx.tenantId),
              eq(careRecords.idempotencyKey, rawIdempotencyKey)
            )
          )
        if (existing) {
          return getCareRecordDetail(tx, ctx, existing.id)
        }
        throw err
      })
    }
    throw err
  }
}

/**
 * Cancels a care record:
 * - Reverses its stock movement group.
 * - Cancels its labor entries.
 * - Restores its care tasks back to status "due" (care_record_id = null).
 * - Sets status to "cancelled" with a reason.
 * Locks the care record row FOR UPDATE.
 */
export async function cancelCareRecord(
  db: Db,
  ctx: TenantContext,
  id: string,
  reason: string
): Promise<{ id: string; status: "cancelled"; cancelReason: string }> {
  if (
    reason === undefined ||
    reason === null ||
    (typeof reason === "string" && reason.trim() === "")
  ) {
    throw new ValidationError({ reason: "errors.field.required" })
  }
  if (typeof reason !== "string" || reason.trim().length > 500) {
    throw new ValidationError({ reason: "errors.field.range" })
  }
  const cleanReason = reason.trim()

  if (!UUID_REGEX.test(id.trim())) {
    throw new NotFoundError("errors.care.notFound")
  }

  return runAsTenant(db, ctx, "care.record", async (tx) => {
    const [record] = await tx
      .select()
      .from(careRecords)
      .where(
        and(
          eq(careRecords.tenantId, ctx.tenantId),
          eq(careRecords.id, id.trim())
        )
      )
      .for("update")

    if (!record) {
      throw new NotFoundError("errors.care.notFound")
    }

    if (record.status === "cancelled") {
      throw new ConflictError("errors.care.alreadyCancelled")
    }

    // 1. Reverse stock group if present
    if (record.movementGroupId) {
      const [firstMovement] = await tx
        .select({ id: stockMovements.id })
        .from(stockMovements)
        .where(
          and(
            eq(stockMovements.tenantId, ctx.tenantId),
            eq(stockMovements.groupId, record.movementGroupId)
          )
        )
        .limit(1)

      if (firstMovement) {
        await reverseStock(db, ctx, firstMovement.id, cleanReason, tx)
      }
    }

    // 2. Cancel labor entries
    await cancelLaborForSource(tx, ctx, "care", record.id, cleanReason)

    // 3. Reset affected tasks back to "due"
    await tx
      .update(careSchedules)
      .set({
        status: "due",
        careRecordId: null,
      })
      .where(
        and(
          eq(careSchedules.tenantId, ctx.tenantId),
          eq(careSchedules.careRecordId, record.id)
        )
      )

    // 4. Set record to cancelled
    const [updated] = await tx
      .update(careRecords)
      .set({
        status: "cancelled",
        cancelReason: cleanReason,
      })
      .where(eq(careRecords.id, record.id))
      .returning()

    if (!updated) {
      throw new Error("Failed to cancel care record")
    }

    await writeAudit(tx, ctx, {
      action: "care_record.cancel",
      entityType: "care_records",
      entityId: record.id,
      before: auditSnapshot(record),
      after: auditSnapshot(updated),
    })

    return {
      id: record.id,
      status: "cancelled",
      cancelReason: cleanReason,
    }
  })
}
