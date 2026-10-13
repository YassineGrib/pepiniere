import { and, asc, desc, eq, inArray, sql } from "drizzle-orm"

import {
  ConflictError,
  countAdjustments,
  formatScaled,
  NotFoundError,
  parseScaled,
  QTY_SCALE,
  ValidationError,
  type CountLineInput,
} from "@workspace/domain"

import type { Db } from "../client.ts"
import { writeAudit } from "../audit.ts"
import {
  materialLots,
  materials,
  stockBalances,
  stockCountLines,
  stockCounts,
  stockLocations,
} from "../schema.ts"
import { auditSnapshot, isUniqueViolation } from "../settings/audit-snapshot.ts"
import { runAsTenant, type TenantContext } from "../tenant.ts"
import { postStock } from "./posting.ts"
import { checkStockReadPermission } from "./reads.ts"

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export class CountNotDraftError extends ConflictError {
  readonly fieldErrors: Record<string, string> = {
    status: "errors.stock.countNotDraft",
    count: "errors.stock.countNotDraft",
  }
  constructor() {
    super("errors.stock.countNotDraft")
  }
}

export type StartCountInput = {
  locationId?: string | null
  label?: string | null
}

export type AddCountLineInput = {
  materialId: string
  lotId: string
  locationId: string
}

export type CountSummaryRow = {
  id: string
  label: string | null
  locationId: string | null
  locationName: string | null
  status: string
  startedAt: Date
  postedAt: Date | null
  lineCount: number
  differenceCount: number
}

export type CountDetailLine = {
  id: string
  materialId: string
  materialName: string
  baseUnit: string
  lotId: string
  lotCode: string
  isAuto: boolean
  locationId: string
  locationName: string
  systemQty: string
  countedQty: string | null
  difference: string | null
}

export type CountDetail = {
  id: string
  label: string | null
  locationId: string | null
  locationName: string | null
  status: string
  startedAt: Date
  postedAt: Date | null
  postingGroupId: string | null
  createdAt: Date
  createdBy: string | null
  lineCount: number
  differenceCount: number
  lines: CountDetailLine[]
}

function parseCountedQty(text: string): bigint {
  const trimmed = text.trim().replace(/\s/g, "").replace(",", ".")
  if (!trimmed) {
    throw new ValidationError({ counted: "errors.field.number" })
  }
  const match = /^([+-])?(\d+)(?:\.(\d+))?$/.exec(trimmed)
  if (!match) {
    throw new ValidationError({ counted: "errors.field.number" })
  }
  const frac = match[3] ?? ""
  if (frac.length > 3) {
    throw new ValidationError({ counted: "errors.field.decimals" })
  }
  try {
    const milli = parseScaled(text, QTY_SCALE)
    if (milli < 0n) {
      throw new ValidationError({ counted: "errors.field.range" })
    }
    return milli
  } catch (err) {
    if (err instanceof ValidationError) throw err
    throw new ValidationError({ counted: "errors.field.number" })
  }
}

/**
 * Starts a new stock count in draft status.
 * Takes a snapshot of all active balances in scope where on_hand <> 0.
 */
export async function startCount(
  db: Db,
  ctx: TenantContext,
  input?: StartCountInput | null
): Promise<{ id: string }> {
  return runAsTenant(db, ctx, "stock.adjust", async (tx) => {
    let normalizedLabel: string | null = null
    if (input?.label !== undefined && input?.label !== null) {
      const trimmed = input.label.trim()
      if (trimmed.length > 80) {
        throw new ValidationError({ label: "errors.field.range" })
      }
      normalizedLabel = trimmed.length > 0 ? trimmed : null
    }

    let normalizedLocationId: string | null = null
    if (input?.locationId !== undefined && input?.locationId !== null && input.locationId.trim() !== "") {
      const trimmedLoc = input.locationId.trim().toLowerCase()
      if (!UUID_REGEX.test(trimmedLoc)) {
        throw new ValidationError({ locationId: "errors.field.reference" })
      }
      const [loc] = await tx
        .select({ id: stockLocations.id, active: stockLocations.active })
        .from(stockLocations)
        .where(eq(stockLocations.id, trimmedLoc))
      if (!loc || !loc.active) {
        throw new ValidationError({ locationId: "errors.field.reference" })
      }
      normalizedLocationId = loc.id
    }

    const [countRow] = await tx
      .insert(stockCounts)
      .values({
        tenantId: ctx.tenantId,
        label: normalizedLabel,
        locationId: normalizedLocationId,
        status: "draft",
        createdBy: ctx.userId,
      })
      .returning({ id: stockCounts.id })

    if (!countRow) {
      throw new Error("Failed to insert stock count")
    }

    const balances = await tx
      .select({
        materialId: stockBalances.materialId,
        lotId: stockBalances.lotId,
        locationId: stockBalances.locationId,
        onHand: stockBalances.onHand,
      })
      .from(stockBalances)
      .where(
        normalizedLocationId !== null
          ? and(
              eq(stockBalances.locationId, normalizedLocationId),
              sql`cast(${stockBalances.onHand} as numeric) <> 0`
            )
          : sql`cast(${stockBalances.onHand} as numeric) <> 0`
      )

    if (balances.length > 0) {
      await tx.insert(stockCountLines).values(
        balances.map((b) => ({
          tenantId: ctx.tenantId,
          countId: countRow.id,
          materialId: b.materialId,
          lotId: b.lotId,
          locationId: b.locationId,
          systemQty: b.onHand,
          countedQty: null,
          createdBy: ctx.userId,
        }))
      )
    }

    await writeAudit(tx, ctx, {
      action: "stock_count.start",
      entityType: "stock_counts",
      entityId: countRow.id,
      after: auditSnapshot({
        id: countRow.id,
        label: normalizedLabel,
        locationId: normalizedLocationId,
        status: "draft",
        snapshotLines: balances.length,
      }),
    })

    return { id: countRow.id }
  })
}

/**
 * Adds an extra line to a draft stock count (e.g. stock physically found but not on record).
 * System quantity equals the current on_hand of that balance row or 0.
 */
export async function addCountLine(
  db: Db,
  ctx: TenantContext,
  countId: string,
  input: AddCountLineInput
): Promise<{ lineId: string }> {
  return runAsTenant(db, ctx, "stock.adjust", async (tx) => {
    if (!UUID_REGEX.test(countId.trim())) {
      throw new NotFoundError("errors.stock.countNotFound")
    }

    const [count] = await tx
      .select()
      .from(stockCounts)
      .where(eq(stockCounts.id, countId.trim()))
      .for("update")

    if (!count) {
      throw new NotFoundError("errors.stock.countNotFound")
    }
    if (count.status !== "draft") {
      throw new CountNotDraftError()
    }

    const fieldErrors: Record<string, string> = {}
    const matId =
      typeof input.materialId === "string" && UUID_REGEX.test(input.materialId.trim())
        ? input.materialId.trim().toLowerCase()
        : null
    if (!matId) {
      fieldErrors.materialId = "errors.field.reference"
    }

    const locId =
      typeof input.locationId === "string" && UUID_REGEX.test(input.locationId.trim())
        ? input.locationId.trim().toLowerCase()
        : null
    if (!locId) {
      fieldErrors.locationId = "errors.field.reference"
    }

    const lotId =
      typeof input.lotId === "string" && UUID_REGEX.test(input.lotId.trim())
        ? input.lotId.trim().toLowerCase()
        : null
    if (!lotId) {
      fieldErrors.lotId = "errors.field.reference"
    }

    if (Object.keys(fieldErrors).length > 0 || !matId || !locId || !lotId) {
      throw new ValidationError(fieldErrors)
    }

    if (count.locationId !== null && locId !== count.locationId) {
      throw new ValidationError({ locationId: "errors.field.reference" })
    }

    const [mat] = await tx
      .select({ id: materials.id, active: materials.active })
      .from(materials)
      .where(eq(materials.id, matId))
    if (!mat || !mat.active) {
      fieldErrors.materialId = "errors.field.reference"
    }

    const [loc] = await tx
      .select({ id: stockLocations.id, active: stockLocations.active })
      .from(stockLocations)
      .where(eq(stockLocations.id, locId))
    if (!loc || !loc.active) {
      fieldErrors.locationId = "errors.field.reference"
    }

    const [lot] = await tx
      .select({ id: materialLots.id, materialId: materialLots.materialId })
      .from(materialLots)
      .where(eq(materialLots.id, lotId))
    if (!lot) {
      fieldErrors.lotId = "errors.field.reference"
    } else if (mat && lot.materialId !== mat.id) {
      fieldErrors.lotId = "errors.stock.lotMismatch"
    }

    if (Object.keys(fieldErrors).length > 0) {
      throw new ValidationError(fieldErrors)
    }

    const [existingLine] = await tx
      .select({ id: stockCountLines.id })
      .from(stockCountLines)
      .where(
        and(
          eq(stockCountLines.countId, count.id),
          eq(stockCountLines.materialId, matId),
          eq(stockCountLines.lotId, lotId),
          eq(stockCountLines.locationId, locId)
        )
      )
      .limit(1)

    if (existingLine) {
      throw new ConflictError("errors.catalog.duplicate")
    }

    const [balanceRow] = await tx
      .select({ onHand: stockBalances.onHand })
      .from(stockBalances)
      .where(
        and(
          eq(stockBalances.materialId, matId),
          eq(stockBalances.lotId, lotId),
          eq(stockBalances.locationId, locId)
        )
      )
      .limit(1)

    const systemQty = balanceRow?.onHand ?? formatScaled(0n, QTY_SCALE)

    try {
      const [inserted] = await tx
        .insert(stockCountLines)
        .values({
          tenantId: ctx.tenantId,
          countId: count.id,
          materialId: matId,
          lotId,
          locationId: locId,
          systemQty,
          countedQty: null,
          createdBy: ctx.userId,
        })
        .returning({ id: stockCountLines.id })

      if (!inserted) {
        throw new Error("Failed to insert stock count line")
      }

      return { lineId: inserted.id }
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictError("errors.catalog.duplicate")
      }
      throw err
    }
  })
}

/**
 * Sets the counted quantity on a stock count line.
 * Input is in base units (French comma accepted), >= 0, <= 3 decimals. Passing null clears it.
 */
export async function setCountedQty(
  db: Db,
  ctx: TenantContext,
  countId: string,
  lineId: string,
  counted: string | null
): Promise<void> {
  return runAsTenant(db, ctx, "stock.adjust", async (tx) => {
    if (!UUID_REGEX.test(countId.trim()) || !UUID_REGEX.test(lineId.trim())) {
      throw new NotFoundError("errors.stock.countNotFound")
    }

    const [count] = await tx
      .select()
      .from(stockCounts)
      .where(eq(stockCounts.id, countId.trim()))
      .for("update")

    if (!count) {
      throw new NotFoundError("errors.stock.countNotFound")
    }
    if (count.status !== "draft") {
      throw new CountNotDraftError()
    }

    const [line] = await tx
      .select({ id: stockCountLines.id })
      .from(stockCountLines)
      .where(
        and(
          eq(stockCountLines.id, lineId.trim()),
          eq(stockCountLines.countId, count.id)
        )
      )
      .limit(1)

    if (!line) {
      throw new NotFoundError("errors.stock.countNotFound")
    }

    if (counted === null) {
      await tx
        .update(stockCountLines)
        .set({ countedQty: null })
        .where(eq(stockCountLines.id, line.id))
      return
    }

    const milli = parseCountedQty(counted)
    const formatted = formatScaled(milli, QTY_SCALE)

    await tx
      .update(stockCountLines)
      .set({ countedQty: formatted })
      .where(eq(stockCountLines.id, line.id))
  })
}

/**
 * Posts a stock count, adjusting physical differences against the initial snapshot.
 * Status becomes "posted". If differences exist, an adjustment posting is executed.
 */
export async function postCount(
  db: Db,
  ctx: TenantContext,
  countId: string
): Promise<{ groupId: string | null }> {
  return runAsTenant(db, ctx, "stock.adjust", async (tx) => {
    if (!UUID_REGEX.test(countId.trim())) {
      throw new NotFoundError("errors.stock.countNotFound")
    }

    const [count] = await tx
      .select()
      .from(stockCounts)
      .where(eq(stockCounts.id, countId.trim()))
      .for("update")

    if (!count) {
      throw new NotFoundError("errors.stock.countNotFound")
    }
    if (count.status !== "draft") {
      throw new CountNotDraftError()
    }

    const lines = await tx
      .select()
      .from(stockCountLines)
      .where(eq(stockCountLines.countId, count.id))

    const lineInputs: CountLineInput[] = lines.map((l) => ({
      key: l.id,
      systemMilli: parseScaled(l.systemQty, QTY_SCALE),
      countedMilli: l.countedQty !== null ? parseScaled(l.countedQty, QTY_SCALE) : null,
    }))

    const deltas = countAdjustments(lineInputs)

    if (deltas.length === 0) {
      const now = new Date()
      await tx
        .update(stockCounts)
        .set({
          status: "posted",
          postedAt: now,
          postingGroupId: null,
        })
        .where(eq(stockCounts.id, count.id))

      await writeAudit(tx, ctx, {
        action: "stock_count.post",
        entityType: "stock_counts",
        entityId: count.id,
        after: auditSnapshot({
          id: count.id,
          status: "posted",
          postingGroupId: null,
          lineCount: lines.length,
          differenceCount: 0,
        }),
      })

      return { groupId: null }
    }

    const matIds = [...new Set(lines.map((l) => l.materialId))]
    const matRows = await tx
      .select({ id: materials.id, baseUnit: materials.baseUnit })
      .from(materials)
      .where(inArray(materials.id, matIds))
    const matMap = new Map(matRows.map((m) => [m.id, m]))
    const lineMap = new Map(lines.map((l) => [l.id, l]))

    const reason =
      count.label && count.label.trim().length > 0 ? count.label.trim().slice(0, 500) : "count"

    const postLines = deltas.map((d) => {
      const line = lineMap.get(d.key)
      if (!line) {
        throw new Error("Missing line for adjustment delta")
      }
      const mat = matMap.get(line.materialId)
      const baseUnit = mat?.baseUnit ?? "g"
      return {
        materialId: line.materialId,
        locationId: line.locationId,
        lotId: line.lotId,
        qty: formatScaled(d.deltaMilli, QTY_SCALE),
        unit: baseUnit,
        reason,
      }
    })

    const postResult = await postStock(
      db,
      ctx,
      {
        kind: "adjustment",
        idempotencyKey: `count:${count.id}`,
        refType: "count",
        refId: count.id,
        lines: postLines,
      },
      tx
    )

    const now = new Date()
    await tx
      .update(stockCounts)
      .set({
        status: "posted",
        postedAt: now,
        postingGroupId: postResult.groupId,
      })
      .where(eq(stockCounts.id, count.id))

    await writeAudit(tx, ctx, {
      action: "stock_count.post",
      entityType: "stock_counts",
      entityId: count.id,
      after: auditSnapshot({
        id: count.id,
        status: "posted",
        postingGroupId: postResult.groupId,
        lineCount: lines.length,
        differenceCount: deltas.length,
      }),
    })

    return { groupId: postResult.groupId }
  })
}

/**
 * Cancels a draft stock count.
 */
export async function cancelCount(
  db: Db,
  ctx: TenantContext,
  countId: string
): Promise<void> {
  return runAsTenant(db, ctx, "stock.adjust", async (tx) => {
    if (!UUID_REGEX.test(countId.trim())) {
      throw new NotFoundError("errors.stock.countNotFound")
    }

    const [count] = await tx
      .select()
      .from(stockCounts)
      .where(eq(stockCounts.id, countId.trim()))
      .for("update")

    if (!count) {
      throw new NotFoundError("errors.stock.countNotFound")
    }
    if (count.status !== "draft") {
      throw new CountNotDraftError()
    }

    await tx
      .update(stockCounts)
      .set({ status: "cancelled" })
      .where(eq(stockCounts.id, count.id))

    await writeAudit(tx, ctx, {
      action: "stock_count.cancel",
      entityType: "stock_counts",
      entityId: count.id,
      after: auditSnapshot({
        id: count.id,
        status: "cancelled",
      }),
    })
  })
}

/**
 * Lists stock counts for the tenant, newest first.
 */
export async function listCounts(
  db: Db,
  ctx: TenantContext
): Promise<CountSummaryRow[]> {
  return runAsTenant(db, ctx, null, async (tx) => {
    checkStockReadPermission(ctx)

    const rows = await tx
      .select({
        id: stockCounts.id,
        label: stockCounts.label,
        locationId: stockCounts.locationId,
        locationName: stockLocations.name,
        status: stockCounts.status,
        startedAt: stockCounts.startedAt,
        postedAt: stockCounts.postedAt,
        lineCount: sql<number>`count(${stockCountLines.id})::int`,
        differenceCount: sql<number>`count(case when ${stockCountLines.countedQty} is not null and cast(${stockCountLines.countedQty} as numeric) <> cast(${stockCountLines.systemQty} as numeric) then 1 end)::int`,
      })
      .from(stockCounts)
      .leftJoin(stockLocations, eq(stockCounts.locationId, stockLocations.id))
      .leftJoin(stockCountLines, eq(stockCounts.id, stockCountLines.countId))
      .groupBy(
        stockCounts.id,
        stockCounts.label,
        stockCounts.locationId,
        stockLocations.name,
        stockCounts.status,
        stockCounts.startedAt,
        stockCounts.postedAt
      )
      .orderBy(desc(stockCounts.startedAt), desc(stockCounts.id))

    return rows.map((r) => ({
      id: r.id,
      label: r.label,
      locationId: r.locationId,
      locationName: r.locationName,
      status: r.status,
      startedAt: r.startedAt,
      postedAt: r.postedAt,
      lineCount: Number(r.lineCount),
      differenceCount: Number(r.differenceCount),
    }))
  })
}

/**
 * Retrieves a stock count and its detailed lines ordered by material name, lot code, location name.
 */
export async function getCount(
  db: Db,
  ctx: TenantContext,
  id: string
): Promise<CountDetail> {
  return runAsTenant(db, ctx, null, async (tx) => {
    checkStockReadPermission(ctx)

    if (!UUID_REGEX.test(id.trim())) {
      throw new NotFoundError("errors.stock.countNotFound")
    }

    const [countRow] = await tx
      .select({
        id: stockCounts.id,
        label: stockCounts.label,
        locationId: stockCounts.locationId,
        locationName: stockLocations.name,
        status: stockCounts.status,
        startedAt: stockCounts.startedAt,
        postedAt: stockCounts.postedAt,
        postingGroupId: stockCounts.postingGroupId,
        createdAt: stockCounts.createdAt,
        createdBy: stockCounts.createdBy,
      })
      .from(stockCounts)
      .leftJoin(stockLocations, eq(stockCounts.locationId, stockLocations.id))
      .where(eq(stockCounts.id, id.trim()))
      .limit(1)

    if (!countRow) {
      throw new NotFoundError("errors.stock.countNotFound")
    }

    const lineRows = await tx
      .select({
        id: stockCountLines.id,
        materialId: stockCountLines.materialId,
        materialName: materials.name,
        baseUnit: materials.baseUnit,
        lotId: stockCountLines.lotId,
        lotCode: materialLots.lotCode,
        isAuto: materialLots.isAuto,
        locationId: stockCountLines.locationId,
        locationName: stockLocations.name,
        systemQty: stockCountLines.systemQty,
        countedQty: stockCountLines.countedQty,
      })
      .from(stockCountLines)
      .innerJoin(materials, eq(stockCountLines.materialId, materials.id))
      .innerJoin(materialLots, eq(stockCountLines.lotId, materialLots.id))
      .innerJoin(stockLocations, eq(stockCountLines.locationId, stockLocations.id))
      .where(eq(stockCountLines.countId, countRow.id))
      .orderBy(
        asc(sql`lower(${materials.name})`),
        asc(sql`lower(${materialLots.lotCode})`),
        asc(sql`lower(${stockLocations.name})`),
        asc(stockCountLines.id)
      )

    const lines: CountDetailLine[] = lineRows.map((r) => {
      let difference: string | null = null
      if (r.countedQty !== null) {
        const sysMilli = parseScaled(r.systemQty, QTY_SCALE)
        const cntMilli = parseScaled(r.countedQty, QTY_SCALE)
        const diffMilli = cntMilli - sysMilli
        difference = formatScaled(diffMilli, QTY_SCALE)
      }
      return {
        id: r.id,
        materialId: r.materialId,
        materialName: r.materialName,
        baseUnit: r.baseUnit,
        lotId: r.lotId,
        lotCode: r.lotCode,
        isAuto: r.isAuto,
        locationId: r.locationId,
        locationName: r.locationName,
        systemQty: r.systemQty,
        countedQty: r.countedQty,
        difference,
      }
    })

    const differenceCount = lines.filter(
      (l) => l.difference !== null && parseScaled(l.difference, QTY_SCALE) !== 0n
    ).length

    return {
      id: countRow.id,
      label: countRow.label,
      locationId: countRow.locationId,
      locationName: countRow.locationName,
      status: countRow.status,
      startedAt: countRow.startedAt,
      postedAt: countRow.postedAt,
      postingGroupId: countRow.postingGroupId,
      createdAt: countRow.createdAt,
      createdBy: countRow.createdBy,
      lineCount: lines.length,
      differenceCount,
      lines,
    }
  })
}
