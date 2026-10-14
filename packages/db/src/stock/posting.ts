import { and, asc, eq, inArray, or, sql } from "drizzle-orm"

import {
  can,
  type Permission,
  ConflictError,
  NotFoundError,
  ValidationError,
  COST_SCALE,
  QTY_SCALE,
  formatScaled,
  parseScaled,
  movementValue,
  addIncoming,
  removeIncoming,
  removeOutgoing,
  type AvgState,
  autoLotCode,
  planFifo,
  type LotBalance,
  checkNegative,
  normalizeStockLine,
  type MaterialStockPolicy,
  type StockMovementKind,
  type StockLineValues,
  type BaseUnit,
} from "@workspace/domain"

import type { Db, Tx } from "../client.ts"
import { writeAudit } from "../audit.ts"
import {
  materialLots,
  materialValuation,
  materials,
  stockBalances,
  stockLocations,
  stockMovements,
  suppliers,
} from "../schema.ts"
import { readPolicies } from "../settings/policies.ts"
import { auditSnapshot, isUniqueViolation } from "../settings/audit-snapshot.ts"
import { PermissionDeniedError, runAsTenant, type TenantContext } from "../tenant.ts"

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function isLotCodeUniqueViolation(error: unknown): boolean {
  if (!isUniqueViolation(error)) return false
  const err = error as { constraint?: string; cause?: { constraint?: string }; message?: string }
  const constraint = err.constraint ?? err.cause?.constraint
  if (constraint === "material_lots_tenant_material_code_ci") return true
  return typeof err.message === "string" && err.message.includes("material_lots_tenant_material_code_ci")
}

export type PostStockRequest = {
  kind: StockMovementKind | "production_out" | "production_in"
  idempotencyKey: string
  lines: unknown[]
  refType?: string | null
  refId?: string | null
}

export type PostStockResult = {
  groupId: string
  movementIds: string[]
  lines: { index: number; movementIds: string[] }[]
  replayed: boolean
}

function buildLinesResult(rows: { id: string; lineIndex: number; postedAt: Date }[]): {
  movementIds: string[]
  lines: { index: number; movementIds: string[] }[]
} {
  const sorted = [...rows].sort((a, b) => {
    const timeA = a.postedAt instanceof Date ? a.postedAt.getTime() : new Date(a.postedAt).getTime()
    const timeB = b.postedAt instanceof Date ? b.postedAt.getTime() : new Date(b.postedAt).getTime()
    if (timeA !== timeB) return timeA - timeB
    return a.id.localeCompare(b.id)
  })

  const movementIds = sorted.map((r) => r.id)

  const linesByIndex = new Map<number, string[]>()
  for (const row of sorted) {
    let list = linesByIndex.get(row.lineIndex)
    if (!list) {
      list = []
      linesByIndex.set(row.lineIndex, list)
    }
    list.push(row.id)
  }

  const lines = Array.from(linesByIndex.entries())
    .map(([index, mIds]) => ({ index, movementIds: mIds }))
    .sort((a, b) => a.index - b.index)

  return { movementIds, lines }
}

type NormalizedLineWithIndex = StockLineValues & {
  index: number
}

type PlannedMovement = {
  lineIndex: number
  type: string
  materialId: string
  lotId: string
  locationId: string
  qtyMilli: bigint
  costMicro: bigint
  value: bigint
  reason: string | null
}

function permissionForKind(kind: StockMovementKind | "production_out" | "production_in"): Permission {
  switch (kind as string) {
    case "opening":
    case "adjustment":
    case "scrap":
      return "stock.adjust"
    case "issue":
    case "transfer":
      return "stock.issue"
    case "receipt":
      return "stock.receive"
    case "production_out":
    case "production_in":
      return "batch.create"
    default:
      return "stock.adjust"
  }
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

async function executePosting(
  tx: Tx,
  _db: Db,
  ctx: TenantContext,
  request: PostStockRequest,
  _perm: Permission
): Promise<PostStockResult> {
  const idempotencyKey = validateIdempotencyKey(request.idempotencyKey)

  // 2. Idempotency: check if movement with this key exists for the tenant
  const existingMovement = await tx
    .select({ groupId: stockMovements.groupId })
    .from(stockMovements)
    .where(eq(stockMovements.idempotencyKey, idempotencyKey))
    .limit(1)

  if (existingMovement.length > 0) {
    const existingGroupId = existingMovement[0]?.groupId
    if (existingGroupId) {
      const groupRows = await tx
        .select({
          id: stockMovements.id,
          lineIndex: stockMovements.lineIndex,
          postedAt: stockMovements.postedAt,
        })
        .from(stockMovements)
        .where(eq(stockMovements.groupId, existingGroupId))
        .orderBy(asc(stockMovements.postedAt), asc(stockMovements.id))
      const built = buildLinesResult(groupRows)
      return {
        groupId: existingGroupId,
        movementIds: built.movementIds,
        lines: built.lines,
        replayed: true,
      }
    }
  }

  // 3. Lines length check
  if (!Array.isArray(request.lines) || request.lines.length === 0) {
    throw new ValidationError({ lines: "errors.field.required" })
  }
  if (request.lines.length > 200) {
    throw new ValidationError({ lines: "errors.field.range" })
  }

  // Collect referenced IDs
  const materialIds = new Set<string>()
  const locationIds = new Set<string>()
  const lotIds = new Set<string>()
  const supplierIds = new Set<string>()

  for (const line of request.lines) {
    if (typeof line === "object" && line !== null && !Array.isArray(line)) {
      const l = line as Record<string, unknown>
      if (typeof l.materialId === "string" && UUID_REGEX.test(l.materialId.trim())) {
        materialIds.add(l.materialId.trim().toLowerCase())
      }
      if (typeof l.locationId === "string" && UUID_REGEX.test(l.locationId.trim())) {
        locationIds.add(l.locationId.trim().toLowerCase())
      }
      if (typeof l.toLocationId === "string" && UUID_REGEX.test(l.toLocationId.trim())) {
        locationIds.add(l.toLocationId.trim().toLowerCase())
      }
      if (typeof l.lotId === "string" && UUID_REGEX.test(l.lotId.trim())) {
        lotIds.add(l.lotId.trim().toLowerCase())
      }
      if (request.kind === "receipt") {
        const rawSupp =
          (typeof l.newLot === "object" && l.newLot !== null
            ? (l.newLot as Record<string, unknown>).supplierId
            : undefined) ?? l.supplierId
        if (typeof rawSupp === "string" && UUID_REGEX.test(rawSupp.trim())) {
          supplierIds.add(rawSupp.trim().toLowerCase())
        }
      }
    }
  }

  // Load referenced materials, locations, lots, and suppliers with ONE query per table
  const matRows =
    materialIds.size > 0
      ? await tx
          .select()
          .from(materials)
          .where(inArray(materials.id, Array.from(materialIds)))
      : []
  const materialMap = new Map(matRows.map((m) => [m.id, m]))

  const locRows =
    locationIds.size > 0
      ? await tx
          .select()
          .from(stockLocations)
          .where(inArray(stockLocations.id, Array.from(locationIds)))
      : []
  const locationMap = new Map(locRows.map((l) => [l.id, l]))

  const lotRows =
    lotIds.size > 0
      ? await tx
          .select()
          .from(materialLots)
          .where(inArray(materialLots.id, Array.from(lotIds)))
      : []
  const lotMap = new Map(lotRows.map((l) => [l.id, l]))

  const supplierRows =
    supplierIds.size > 0
      ? await tx
          .select({ id: suppliers.id, active: suppliers.active })
          .from(suppliers)
          .where(inArray(suppliers.id, Array.from(supplierIds)))
      : []
  const supplierMap = new Map(supplierRows.map((s) => [s.id, s]))

  const lineErrors: Record<string, string> = {}
  const normalizedLines: NormalizedLineWithIndex[] = []

  for (const [i, rawLine] of request.lines.entries()) {
    const raw = (typeof rawLine === "object" && rawLine !== null && !Array.isArray(rawLine)
      ? rawLine
      : {}) as Record<string, unknown>

    const matId =
      typeof raw.materialId === "string" && UUID_REGEX.test(raw.materialId.trim())
        ? raw.materialId.trim().toLowerCase()
        : null
    const mat = matId ? materialMap.get(matId) : null

    if (!mat || !mat.active) {
      lineErrors[`lines.${i}.materialId`] = "errors.field.reference"
    }

    const locId =
      typeof raw.locationId === "string" && UUID_REGEX.test(raw.locationId.trim())
        ? raw.locationId.trim().toLowerCase()
        : null
    const loc = locId ? locationMap.get(locId) : null

    if (!loc || !loc.active) {
      lineErrors[`lines.${i}.locationId`] = "errors.field.reference"
    }

    if (request.kind === "transfer") {
      const toLocId =
        typeof raw.toLocationId === "string" && UUID_REGEX.test(raw.toLocationId.trim())
          ? raw.toLocationId.trim().toLowerCase()
          : null
      const toLoc = toLocId ? locationMap.get(toLocId) : null
      if (!toLoc || !toLoc.active) {
        lineErrors[`lines.${i}.toLocationId`] = "errors.field.reference"
      }
    }

    const givenLotId =
      typeof raw.lotId === "string" && UUID_REGEX.test(raw.lotId.trim())
        ? raw.lotId.trim().toLowerCase()
        : null
    if (givenLotId) {
      const lot = lotMap.get(givenLotId)
      if (!lot) {
        lineErrors[`lines.${i}.lotId`] = "errors.field.reference"
      } else if (mat && lot.materialId !== mat.id) {
        lineErrors[`lines.${i}.lotId`] = "errors.stock.lotMismatch"
      }
    }

    if (request.kind === "receipt") {
      const rawSupp =
        (typeof raw.newLot === "object" && raw.newLot !== null
          ? (raw.newLot as Record<string, unknown>).supplierId
          : undefined) ?? raw.supplierId
      const suppId =
        typeof rawSupp === "string" && UUID_REGEX.test(rawSupp.trim())
          ? rawSupp.trim().toLowerCase()
          : null
      if (suppId) {
        const supp = supplierMap.get(suppId)
        if (!supp || !supp.active) {
          lineErrors[`lines.${i}.supplierId`] = "errors.field.reference"
        }
      }
    }

    const matPolicy: MaterialStockPolicy = mat
      ? {
          baseUnit: mat.baseUnit as BaseUnit,
          tracksLots: mat.tracksLots,
          tracksExpiry: mat.tracksExpiry,
        }
      : {
          baseUnit: "g",
          tracksLots: false,
          tracksExpiry: false,
        }

    try {
      const norm = normalizeStockLine(request.kind, rawLine, matPolicy)
      normalizedLines.push({ index: i, ...norm })
    } catch (err) {
      if (err instanceof ValidationError) {
        for (const [k, v] of Object.entries(err.fieldErrors)) {
          const fullKey = `lines.${i}.${k}`
          if (!lineErrors[fullKey]) {
            lineErrors[fullKey] = v
          }
        }
      } else {
        throw err
      }
    }
  }

  if (Object.keys(lineErrors).length > 0) {
    throw new ValidationError(lineErrors)
  }

  // Detect duplicate lot codes within the same request
  const inRequestLotCodeErrors: Record<string, string> = {}
  const seenCodesPerMaterial = new Map<string, Set<string>>()

  for (const norm of normalizedLines) {
    const mat = materialMap.get(norm.materialId)
    if (mat?.tracksLots && norm.newLot?.lotCode) {
      const codeLower = norm.newLot.lotCode.trim().toLowerCase()
      let seen = seenCodesPerMaterial.get(norm.materialId)
      if (!seen) {
        seen = new Set()
        seenCodesPerMaterial.set(norm.materialId, seen)
      }
      if (seen.has(codeLower)) {
        inRequestLotCodeErrors[`lines.${norm.index}.lotCode`] = "errors.stock.lotCodeTaken"
      } else {
        seen.add(codeLower)
      }
    }
  }

  if (Object.keys(inRequestLotCodeErrors).length > 0) {
    throw new ValidationError(inRequestLotCodeErrors)
  }

  // 4. Policies
  const policies = await readPolicies(tx)
  const valuationPolicy = policies["costing.valuation"]
  const allowNegativePolicy = policies["stock.allow_negative"]

  // 5. Locking in fixed order
  const sortedMaterialIds = [...new Set(normalizedLines.map((l) => l.materialId))].sort()

  for (const matId of sortedMaterialIds) {
    await tx
      .insert(materialValuation)
      .values({
        tenantId: ctx.tenantId,
        materialId: matId,
        totalQty: "0.000",
        avgUnitCost: "0.000000",
      })
      .onConflictDoNothing({
        target: [materialValuation.tenantId, materialValuation.materialId],
      })
  }

  const lockedValuations = await tx
    .select()
    .from(materialValuation)
    .where(inArray(materialValuation.materialId, sortedMaterialIds))
    .orderBy(asc(materialValuation.materialId))
    .for("update")

  const valuationMap = new Map<string, AvgState>()
  for (const row of lockedValuations) {
    valuationMap.set(row.materialId, {
      totalQtyMilli: parseScaled(row.totalQty, QTY_SCALE),
      avgCostMicro: parseScaled(row.avgUnitCost, COST_SCALE),
    })
  }

  const lockedBalances = await tx
    .select()
    .from(stockBalances)
    .where(inArray(stockBalances.materialId, sortedMaterialIds))
    .orderBy(asc(stockBalances.materialId), asc(stockBalances.lotId), asc(stockBalances.locationId))
    .for("update")

  // Batched lot code duplicate check across the database executed AFTER valuation locks
  const newLotsToCheck = normalizedLines.filter((l) => {
    const mat = materialMap.get(l.materialId)
    return Boolean(request.kind !== "production_in" && mat?.tracksLots && l.newLot?.lotCode)
  })

  if (newLotsToCheck.length > 0) {
    const codesByMaterial = new Map<string, { lotCode: string; index: number }[]>()
    for (const norm of newLotsToCheck) {
      const code = norm.newLot?.lotCode
      if (!code) continue
      let list = codesByMaterial.get(norm.materialId)
      if (!list) {
        list = []
        codesByMaterial.set(norm.materialId, list)
      }
      list.push({ lotCode: code, index: norm.index })
    }

    const matConditions = []
    for (const [matId, items] of codesByMaterial) {
      const codeExprs = items.map((it) => sql`lower(${it.lotCode})`)
      matConditions.push(
        and(
          eq(materialLots.materialId, matId),
          sql`lower(${materialLots.lotCode}) in (${sql.join(codeExprs, sql`, `)})`
        )
      )
    }

    const whereClause = matConditions.length === 1 ? matConditions[0] : or(...matConditions)
    if (whereClause) {
      const existingLots = await tx
        .select({
          materialId: materialLots.materialId,
          lotCodeLower: sql<string>`lower(${materialLots.lotCode})`,
        })
        .from(materialLots)
        .where(whereClause)

      if (existingLots.length > 0) {
        const dbLotErrors: Record<string, string> = {}
        for (const ex of existingLots) {
          const items = codesByMaterial.get(ex.materialId) ?? []
          for (const item of items) {
            if (item.lotCode.trim().toLowerCase() === ex.lotCodeLower) {
              dbLotErrors[`lines.${item.index}.lotCode`] = "errors.stock.lotCodeTaken"
            }
          }
        }
        if (Object.keys(dbLotErrors).length > 0) {
          throw new ValidationError(dbLotErrors)
        }
      }
    }
  }

  // 6. New lots (opening / receipt)
  const now = new Date()
  const autoLotCounter = new Map<string, number>()

  for (const norm of normalizedLines) {
    if (
      request.kind === "opening" ||
      request.kind === "receipt" ||
      request.kind === "production_in"
    ) {
      const mat = materialMap.get(norm.materialId)
      if (!mat) continue

      let lotCode: string
      let isAuto: boolean

      if (request.kind !== "production_in" && mat.tracksLots && norm.newLot?.lotCode) {
        lotCode = norm.newLot.lotCode
        isAuto = false
      } else {
        isAuto = true
        const year = now.getUTCFullYear()
        const month = String(now.getUTCMonth() + 1).padStart(2, "0")
        const day = String(now.getUTCDate()).padStart(2, "0")
        const prefix = `AUTO-${year}${month}${day}-`
        const counterKey = `${norm.materialId}:${prefix}`

        if (!autoLotCounter.has(counterKey)) {
          const existingAuto = await tx
            .select({ lotCode: materialLots.lotCode })
            .from(materialLots)
            .where(
              and(
                eq(materialLots.materialId, norm.materialId),
                eq(materialLots.isAuto, true),
                sql`${materialLots.lotCode} like ${prefix + "%"}`
              )
            )
          autoLotCounter.set(counterKey, 1 + existingAuto.length)
        }

        const n = autoLotCounter.get(counterKey) ?? 1
        lotCode = autoLotCode(now, n)
        autoLotCounter.set(counterKey, n + 1)
      }

      const costMicro = norm.costMicro ?? 0n
      let createdLot: typeof materialLots.$inferSelect | undefined
      try {
        const [row] = await tx
          .insert(materialLots)
          .values({
            tenantId: ctx.tenantId,
            materialId: norm.materialId,
            lotCode,
            isAuto,
            supplierId: norm.newLot?.supplierId ?? null,
            expiryDate: norm.newLot?.expiryDate ?? null,
            germinationPct: norm.newLot?.germinationPct ?? null,
            unitCost: formatScaled(costMicro, COST_SCALE),
            receivedAt: now,
          })
          .returning()
        createdLot = row
      } catch (err) {
        if (isLotCodeUniqueViolation(err)) {
          throw new ValidationError({ lines: "errors.stock.lotCodeTaken" })
        }
        throw err
      }

      if (!createdLot) {
        throw new Error("Failed to create lot")
      }
      norm.lotId = createdLot.id
      lotMap.set(createdLot.id, createdLot)
    }
  }

  // Load all lots of these materials for FIFO resolution
  const allLotsForMaterials = await tx
    .select()
    .from(materialLots)
    .where(inArray(materialLots.materialId, sortedMaterialIds))
  for (const l of allLotsForMaterials) {
    if (!lotMap.has(l.id)) {
      lotMap.set(l.id, l)
    }
  }

  const balanceKey = (mId: string, lId: string, locId: string) => `${mId}:${lId}:${locId}`
  const plannedBalances = new Map<string, bigint>()
  for (const b of lockedBalances) {
    plannedBalances.set(balanceKey(b.materialId, b.lotId, b.locationId), parseScaled(b.onHand, QTY_SCALE))
  }

  // 7. Lines -> movements planning
  const plannedMovements: PlannedMovement[] = []

  for (const norm of normalizedLines) {
    if (
      request.kind === "opening" ||
      request.kind === "receipt" ||
      request.kind === "production_in"
    ) {
      const lotId = norm.lotId
      if (!lotId) throw new Error("Missing lot id for opening/receipt/production_in")
      const costMicro = norm.costMicro ?? 0n
      const value = movementValue(norm.qtyMilli, costMicro)
      plannedMovements.push({
        lineIndex: norm.index,
        type: request.kind,
        materialId: norm.materialId,
        lotId,
        locationId: norm.locationId,
        qtyMilli: norm.qtyMilli,
        costMicro,
        value,
        reason: norm.reason,
      })
      const k = balanceKey(norm.materialId, lotId, norm.locationId)
      plannedBalances.set(k, (plannedBalances.get(k) ?? 0n) + norm.qtyMilli)
    } else if (
      request.kind === "issue" ||
      request.kind === "scrap" ||
      request.kind === "production_out" ||
      (request.kind === "adjustment" && norm.qtyMilli < 0n)
    ) {
      if (norm.lotId) {
        const lot = lotMap.get(norm.lotId)
        const lotCostMicro = parseScaled(lot?.unitCost ?? "0", COST_SCALE)
        const valState = valuationMap.get(norm.materialId)
        const costMicro =
          valuationPolicy === "weighted_average" ? (valState?.avgCostMicro ?? 0n) : lotCostMicro
        const value = movementValue(norm.qtyMilli, costMicro)
        plannedMovements.push({
          lineIndex: norm.index,
          type: request.kind,
          materialId: norm.materialId,
          lotId: norm.lotId,
          locationId: norm.locationId,
          qtyMilli: norm.qtyMilli,
          costMicro,
          value,
          reason: norm.reason,
        })
        const k = balanceKey(norm.materialId, norm.lotId, norm.locationId)
        plannedBalances.set(k, (plannedBalances.get(k) ?? 0n) + norm.qtyMilli)
      } else {
        // Untracked material without lotId -> FIFO over balance rows at this location
        const candidateLots: LotBalance[] = []
        for (const [id, lot] of lotMap.entries()) {
          if (lot.materialId !== norm.materialId) continue
          const k = balanceKey(norm.materialId, id, norm.locationId)
          const onHand = plannedBalances.get(k) ?? 0n
          candidateLots.push({
            lotId: id,
            receivedAt: lot.receivedAt,
            expiryDate: lot.expiryDate,
            onHandMilli: onHand,
            unitCostMicro: parseScaled(lot.unitCost ?? "0", COST_SCALE),
          })
        }

        const requestedMilli = norm.qtyMilli < 0n ? -norm.qtyMilli : norm.qtyMilli
        const eligibleLots = candidateLots
          .filter((l) => l.onHandMilli > 0n)
          .sort((a, b) => {
            const timeDiff = a.receivedAt.getTime() - b.receivedAt.getTime()
            if (timeDiff !== 0) return timeDiff
            return a.lotId.localeCompare(b.lotId)
          })
        const totalAvailable = eligibleLots.reduce((sum, l) => sum + l.onHandMilli, 0n)

        const canGoNegative = can(ctx.permissions, "stock.negative")
        const allowNegative = allowNegativePolicy === "with_permission" && canGoNegative

        if (totalAvailable < requestedMilli && !allowNegative) {
          throw new ValidationError(
            { [`lines.${norm.index}.qty`]: "errors.stock.insufficient" },
            { available: formatScaled(totalAvailable, QTY_SCALE) }
          )
        }

        let allocations: { lotId: string; qtyMilli: bigint; costMicro: bigint }[] = []
        if (totalAvailable < requestedMilli && allowNegative) {
          const allMatLots = Array.from(lotMap.values()).filter((l) => l.materialId === norm.materialId)
          if (allMatLots.length === 0) {
            throw new ValidationError(
              { [`lines.${norm.index}.qty`]: "errors.stock.insufficient" },
              { available: "0.000" }
            )
          }
          allMatLots.sort((a, b) => {
            const timeDiff = b.receivedAt.getTime() - a.receivedAt.getTime()
            if (timeDiff !== 0) return timeDiff
            return b.id.localeCompare(a.id)
          })
          const mostRecentLot = allMatLots[0]
          if (!mostRecentLot) {
            throw new ValidationError(
              { [`lines.${norm.index}.qty`]: "errors.stock.insufficient" },
              { available: "0.000" }
            )
          }

          let remaining = requestedMilli
          for (const l of eligibleLots) {
            if (remaining <= 0n) break
            const take = remaining < l.onHandMilli ? remaining : l.onHandMilli
            allocations.push({
              lotId: l.lotId,
              qtyMilli: take,
              costMicro: l.unitCostMicro,
            })
            remaining -= take
          }
          if (remaining > 0n) {
            allocations.push({
              lotId: mostRecentLot.id,
              qtyMilli: remaining,
              costMicro: parseScaled(mostRecentLot.unitCost ?? "0", COST_SCALE),
            })
          }
        } else {
          allocations = planFifo(candidateLots, requestedMilli)
        }

        for (const alloc of allocations) {
          const valState = valuationMap.get(norm.materialId)
          const costMicro =
            valuationPolicy === "weighted_average" ? (valState?.avgCostMicro ?? 0n) : alloc.costMicro
          const allocQtyMilli = -alloc.qtyMilli
          const value = movementValue(allocQtyMilli, costMicro)
          plannedMovements.push({
            lineIndex: norm.index,
            type: request.kind,
            materialId: norm.materialId,
            lotId: alloc.lotId,
            locationId: norm.locationId,
            qtyMilli: allocQtyMilli,
            costMicro,
            value,
            reason: norm.reason,
          })
          const k = balanceKey(norm.materialId, alloc.lotId, norm.locationId)
          plannedBalances.set(k, (plannedBalances.get(k) ?? 0n) + allocQtyMilli)
        }
      }
    } else if (request.kind === "transfer") {
      const toLocationId = norm.toLocationId
      if (!toLocationId) throw new Error("Missing toLocationId for transfer")

      let allocations: { lotId: string; qtyMilli: bigint; costMicro: bigint }[] = []
      if (norm.lotId) {
        const lot = lotMap.get(norm.lotId)
        allocations = [
          {
            lotId: norm.lotId,
            qtyMilli: norm.qtyMilli < 0n ? -norm.qtyMilli : norm.qtyMilli,
            costMicro: parseScaled(lot?.unitCost ?? "0", COST_SCALE),
          },
        ]
      } else {
        const candidateLots: LotBalance[] = []
        for (const [id, lot] of lotMap.entries()) {
          if (lot.materialId !== norm.materialId) continue
          const k = balanceKey(norm.materialId, id, norm.locationId)
          const onHand = plannedBalances.get(k) ?? 0n
          candidateLots.push({
            lotId: id,
            receivedAt: lot.receivedAt,
            expiryDate: lot.expiryDate,
            onHandMilli: onHand,
            unitCostMicro: parseScaled(lot.unitCost ?? "0", COST_SCALE),
          })
        }

        const requestedMilli = norm.qtyMilli < 0n ? -norm.qtyMilli : norm.qtyMilli
        const eligibleLots = candidateLots
          .filter((l) => l.onHandMilli > 0n)
          .sort((a, b) => {
            const timeDiff = a.receivedAt.getTime() - b.receivedAt.getTime()
            if (timeDiff !== 0) return timeDiff
            return a.lotId.localeCompare(b.lotId)
          })
        const totalAvailable = eligibleLots.reduce((sum, l) => sum + l.onHandMilli, 0n)

        const canGoNegative = can(ctx.permissions, "stock.negative")
        const allowNegative = allowNegativePolicy === "with_permission" && canGoNegative

        if (totalAvailable < requestedMilli && !allowNegative) {
          throw new ValidationError(
            { [`lines.${norm.index}.qty`]: "errors.stock.insufficient" },
            { available: formatScaled(totalAvailable, QTY_SCALE) }
          )
        }

        if (totalAvailable < requestedMilli && allowNegative) {
          const allMatLots = Array.from(lotMap.values()).filter((l) => l.materialId === norm.materialId)
          if (allMatLots.length === 0) {
            throw new ValidationError(
              { [`lines.${norm.index}.qty`]: "errors.stock.insufficient" },
              { available: "0.000" }
            )
          }
          allMatLots.sort((a, b) => {
            const timeDiff = b.receivedAt.getTime() - a.receivedAt.getTime()
            if (timeDiff !== 0) return timeDiff
            return b.id.localeCompare(a.id)
          })
          const mostRecentLot = allMatLots[0]
          if (!mostRecentLot) {
            throw new ValidationError(
              { [`lines.${norm.index}.qty`]: "errors.stock.insufficient" },
              { available: "0.000" }
            )
          }

          let remaining = requestedMilli
          for (const l of eligibleLots) {
            if (remaining <= 0n) break
            const take = remaining < l.onHandMilli ? remaining : l.onHandMilli
            allocations.push({
              lotId: l.lotId,
              qtyMilli: take,
              costMicro: l.unitCostMicro,
            })
            remaining -= take
          }
          if (remaining > 0n) {
            allocations.push({
              lotId: mostRecentLot.id,
              qtyMilli: remaining,
              costMicro: parseScaled(mostRecentLot.unitCost ?? "0", COST_SCALE),
            })
          }
        } else {
          allocations = planFifo(candidateLots, requestedMilli)
        }
      }

      for (const alloc of allocations) {
        const valState = valuationMap.get(norm.materialId)
        const costMicro =
          valuationPolicy === "weighted_average" ? (valState?.avgCostMicro ?? 0n) : alloc.costMicro

        // Leg 1: transfer_out at source
        plannedMovements.push({
          lineIndex: norm.index,
          type: "transfer_out",
          materialId: norm.materialId,
          lotId: alloc.lotId,
          locationId: norm.locationId,
          qtyMilli: -alloc.qtyMilli,
          costMicro,
          value: movementValue(-alloc.qtyMilli, costMicro),
          reason: norm.reason,
        })
        const kSrc = balanceKey(norm.materialId, alloc.lotId, norm.locationId)
        plannedBalances.set(kSrc, (plannedBalances.get(kSrc) ?? 0n) - alloc.qtyMilli)

        // Leg 2: transfer_in at destination
        plannedMovements.push({
          lineIndex: norm.index,
          type: "transfer_in",
          materialId: norm.materialId,
          lotId: alloc.lotId,
          locationId: toLocationId,
          qtyMilli: alloc.qtyMilli,
          costMicro,
          value: movementValue(alloc.qtyMilli, costMicro),
          reason: norm.reason,
        })
        const kDst = balanceKey(norm.materialId, alloc.lotId, toLocationId)
        plannedBalances.set(kDst, (plannedBalances.get(kDst) ?? 0n) + alloc.qtyMilli)
      }
    } else if (request.kind === "adjustment") {
      const lotId = norm.lotId
      if (!lotId) throw new Error("Missing lot id for adjustment")
      const lot = lotMap.get(lotId)
      const lotCostMicro = parseScaled(lot?.unitCost ?? "0", COST_SCALE)
      const valState = valuationMap.get(norm.materialId)
      const costMicro =
        valuationPolicy === "weighted_average" ? (valState?.avgCostMicro ?? 0n) : lotCostMicro
      const value = movementValue(norm.qtyMilli, costMicro)
      plannedMovements.push({
        lineIndex: norm.index,
        type: "adjustment",
        materialId: norm.materialId,
        lotId,
        locationId: norm.locationId,
        qtyMilli: norm.qtyMilli,
        costMicro,
        value,
        reason: norm.reason,
      })
      const k = balanceKey(norm.materialId, lotId, norm.locationId)
      plannedBalances.set(k, (plannedBalances.get(k) ?? 0n) + norm.qtyMilli)
    }
  }

  // Insert missing balance rows on conflict do nothing
  const existingBalanceKeys = new Set(
    lockedBalances.map((b) => balanceKey(b.materialId, b.lotId, b.locationId))
  )
  for (const m of plannedMovements) {
    const k = balanceKey(m.materialId, m.lotId, m.locationId)
    if (!existingBalanceKeys.has(k)) {
      existingBalanceKeys.add(k)
      await tx
        .insert(stockBalances)
        .values({
          tenantId: ctx.tenantId,
          materialId: m.materialId,
          lotId: m.lotId,
          locationId: m.locationId,
          onHand: "0.000",
        })
        .onConflictDoNothing({
          target: [
            stockBalances.tenantId,
            stockBalances.materialId,
            stockBalances.lotId,
            stockBalances.locationId,
          ],
        })
    }
  }

  // Select ALL balance rows for sorted materials FOR UPDATE
  const allBalances = await tx
    .select()
    .from(stockBalances)
    .where(inArray(stockBalances.materialId, sortedMaterialIds))
    .orderBy(asc(stockBalances.materialId), asc(stockBalances.lotId), asc(stockBalances.locationId))
    .for("update")

  const activeBalanceMap = new Map<string, bigint>()
  for (const b of allBalances) {
    activeBalanceMap.set(balanceKey(b.materialId, b.lotId, b.locationId), parseScaled(b.onHand, QTY_SCALE))
  }

  // 8. Apply to locked state in memory and check negative
  const initialBalanceMap = new Map<string, bigint>()
  for (const m of plannedMovements) {
    const k = balanceKey(m.materialId, m.lotId, m.locationId)
    if (!initialBalanceMap.has(k)) {
      initialBalanceMap.set(k, activeBalanceMap.get(k) ?? 0n)
    }
  }

  for (const m of plannedMovements) {
    const k = balanceKey(m.materialId, m.lotId, m.locationId)
    const onHand = activeBalanceMap.get(k) ?? 0n
    activeBalanceMap.set(k, onHand + m.qtyMilli)

    const currentVal = valuationMap.get(m.materialId)
    if (currentVal) {
      let nextVal = currentVal
      if (
        m.type === "opening" ||
        m.type === "receipt" ||
        m.type === "production_in" ||
        (m.type === "adjustment" && m.qtyMilli > 0n)
      ) {
        nextVal = addIncoming(currentVal, m.qtyMilli, m.costMicro)
      } else if (
        m.type === "issue" ||
        m.type === "scrap" ||
        m.type === "production_out" ||
        (m.type === "adjustment" && m.qtyMilli < 0n)
      ) {
        nextVal = removeOutgoing(currentVal, m.qtyMilli)
      }
      valuationMap.set(m.materialId, nextVal)
    }
  }

  const canGoNegative = can(ctx.permissions, "stock.negative")

  for (const m of plannedMovements) {
    if (m.qtyMilli >= 0n) continue
    const k = balanceKey(m.materialId, m.lotId, m.locationId)
    const onHandBefore = initialBalanceMap.get(k) ?? 0n
    const finalOnHand = activeBalanceMap.get(k) ?? 0n
    if (finalOnHand < onHandBefore) {
      try {
        checkNegative(finalOnHand, allowNegativePolicy, canGoNegative)
      } catch (err) {
        if (err instanceof ValidationError) {
          throw new ValidationError(
            { [`lines.${m.lineIndex}.qty`]: "errors.stock.insufficient" },
            { available: formatScaled(onHandBefore, QTY_SCALE) }
          )
        }
        throw err
      }
    }
  }

  // 9. Insert movements, update balances and valuation rows, writeAudit
  const groupId = crypto.randomUUID()

  type MovementInsert = typeof stockMovements.$inferInsert
  const movementValues: MovementInsert[] = plannedMovements.map((m, idx) => ({
    tenantId: ctx.tenantId,
    groupId,
    lineIndex: m.lineIndex,
    type: m.type,
    materialId: m.materialId,
    lotId: m.lotId,
    locationId: m.locationId,
    qty: formatScaled(m.qtyMilli, QTY_SCALE),
    unitCost: formatScaled(m.costMicro, COST_SCALE),
    value: m.value,
    reason: m.reason,
    refType: request.refType ?? null,
    refId: request.refId ?? null,
    reversesId: null,
    idempotencyKey: idx === 0 ? idempotencyKey : null,
    postedAt: now,
  }))

  const movementRows: { id: string; lineIndex: number; postedAt: Date }[] = []
  for (const mv of movementValues) {
    const [insertedRow] = await tx
      .insert(stockMovements)
      .values(mv)
      .returning({
        id: stockMovements.id,
        lineIndex: stockMovements.lineIndex,
        postedAt: stockMovements.postedAt,
      })
    if (!insertedRow) {
      throw new Error("Failed to insert movement")
    }
    movementRows.push(insertedRow)
  }

  const built = buildLinesResult(movementRows)

  for (const [k, onHandMilli] of activeBalanceMap.entries()) {
    const [matId, lotId, locId] = k.split(":")
    if (!matId || !lotId || !locId) continue
    await tx
      .update(stockBalances)
      .set({ onHand: formatScaled(onHandMilli, QTY_SCALE) })
      .where(
        and(
          eq(stockBalances.tenantId, ctx.tenantId),
          eq(stockBalances.materialId, matId),
          eq(stockBalances.lotId, lotId),
          eq(stockBalances.locationId, locId)
        )
      )
  }

  for (const [matId, valState] of valuationMap.entries()) {
    await tx
      .update(materialValuation)
      .set({
        totalQty: formatScaled(valState.totalQtyMilli, QTY_SCALE),
        avgUnitCost: formatScaled(valState.avgCostMicro, COST_SCALE),
      })
      .where(
        and(
          eq(materialValuation.tenantId, ctx.tenantId),
          eq(materialValuation.materialId, matId)
        )
      )
  }

  await writeAudit(tx, ctx, {
    action: "stock.post",
    entityType: "stock_movements",
    entityId: groupId,
    after: auditSnapshot({
      groupId,
      kind: request.kind,
      lines: normalizedLines.map((l) => ({
        index: l.index,
        materialId: l.materialId,
        locationId: l.locationId,
        toLocationId: l.toLocationId,
        lotId: l.lotId,
        qtyMilli: l.qtyMilli.toString(),
        costMicro: l.costMicro !== null ? l.costMicro.toString() : null,
        reason: l.reason,
      })),
    }),
  })

  return {
    groupId,
    movementIds: built.movementIds,
    lines: built.lines,
    replayed: false,
  }
}

export async function postStock(
  db: Db,
  ctx: TenantContext,
  request: PostStockRequest,
  outerTx?: Tx
): Promise<PostStockResult> {
  const perm = permissionForKind(request.kind)

  if (outerTx) {
    const isCareRecordProductionOut =
      request.kind === "production_out" &&
      request.refType === "care_record" &&
      can(ctx.permissions, "care.record")

    const isBatchApproveProduction =
      (request.kind === "production_out" || request.kind === "production_in") &&
      can(ctx.permissions, "batch.approve")

    if (
      !can(ctx.permissions, perm) &&
      !isBatchApproveProduction &&
      !isCareRecordProductionOut
    ) {
      throw new PermissionDeniedError(perm)
    }
    return executePosting(outerTx, db, ctx, request, perm)
  }

  try {
    return await runAsTenant(db, ctx, perm, async (tx) => {
      return executePosting(tx, db, ctx, request, perm)
    })
  } catch (error) {
    if (isLotCodeUniqueViolation(error)) {
      throw new ValidationError({ lines: "errors.stock.lotCodeTaken" })
    }
    if (isUniqueViolation(error)) {
      const key = request.idempotencyKey ? String(request.idempotencyKey).trim() : ""
      if (key) {
        const [existing] = await runAsTenant(db, ctx, perm, async (tx) =>
          tx
            .select({ groupId: stockMovements.groupId })
            .from(stockMovements)
            .where(eq(stockMovements.idempotencyKey, key))
            .limit(1)
        )
        if (existing?.groupId) {
          const groupMovements = await runAsTenant(db, ctx, perm, async (tx) =>
            tx
              .select({
                id: stockMovements.id,
                lineIndex: stockMovements.lineIndex,
                postedAt: stockMovements.postedAt,
              })
              .from(stockMovements)
              .where(eq(stockMovements.groupId, existing.groupId))
              .orderBy(asc(stockMovements.postedAt), asc(stockMovements.id))
          )
          const built = buildLinesResult(groupMovements)
          return {
            groupId: existing.groupId,
            movementIds: built.movementIds,
            lines: built.lines,
            replayed: true,
          }
        }
      }
    }
    throw error
  }
}

async function executeReverse(
  tx: Tx,
  _db: Db,
  ctx: TenantContext,
  movementId: string,
  cleanReason: string,
  allowSourceDoc = false
): Promise<{ groupId: string }> {
  if (!UUID_REGEX.test(movementId.trim())) {
      throw new NotFoundError("errors.stock.notFound")
    }

    const [target] = await tx
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.id, movementId.trim()))
    if (!target) {
      throw new NotFoundError("errors.stock.notFound")
    }

    const group = await tx
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.groupId, target.groupId))
      .orderBy(asc(stockMovements.postedAt), asc(stockMovements.id))

    if (
      !allowSourceDoc &&
      group.some(
        (m) =>
          m.refType === "purchase_receipt" ||
          m.refType === "count" ||
          m.refType === "production_run" ||
          m.refType === "batch_operation" ||
          m.refType === "care_record"
      )
    ) {
      throw new ConflictError("errors.stock.reverseFromSource")
    }

    if (group.some((m) => m.type === "reversal")) {
      throw new ValidationError({ movementId: "errors.stock.alreadyReversed" })
    }

    const existingReversals = await tx
      .select({ reversesId: stockMovements.reversesId })
      .from(stockMovements)
      .where(inArray(stockMovements.reversesId, group.map((m) => m.id)))
    if (existingReversals.length > 0) {
      throw new ValidationError({ movementId: "errors.stock.alreadyReversed" })
    }

    const sortedMaterialIds = [...new Set(group.map((m) => m.materialId))].sort()

    // Lock material_valuation FOR UPDATE
    const lockedValuations = await tx
      .select()
      .from(materialValuation)
      .where(inArray(materialValuation.materialId, sortedMaterialIds))
      .orderBy(asc(materialValuation.materialId))
      .for("update")

    const valuationMap = new Map<string, AvgState>()
    for (const row of lockedValuations) {
      valuationMap.set(row.materialId, {
        totalQtyMilli: parseScaled(row.totalQty, QTY_SCALE),
        avgCostMicro: parseScaled(row.avgUnitCost, COST_SCALE),
      })
    }

    // Lock stock_balances FOR UPDATE
    const lockedBalances = await tx
      .select()
      .from(stockBalances)
      .where(inArray(stockBalances.materialId, sortedMaterialIds))
      .orderBy(asc(stockBalances.materialId), asc(stockBalances.lotId), asc(stockBalances.locationId))
      .for("update")

    const balanceKey = (mId: string, lId: string, locId: string) => `${mId}:${lId}:${locId}`
    const activeBalanceMap = new Map<string, bigint>()
    for (const b of lockedBalances) {
      activeBalanceMap.set(balanceKey(b.materialId, b.lotId, b.locationId), parseScaled(b.onHand, QTY_SCALE))
    }

    const policies = await readPolicies(tx)
    const allowNegativePolicy = policies["stock.allow_negative"]
    const canGoNegative = can(ctx.permissions, "stock.negative")

    const initialBalanceMap = new Map<string, bigint>()
    for (const orig of group) {
      const k = balanceKey(orig.materialId, orig.lotId, orig.locationId)
      if (!initialBalanceMap.has(k)) {
        initialBalanceMap.set(k, activeBalanceMap.get(k) ?? 0n)
      }
    }

    const reversalGroupId = crypto.randomUUID()
    const now = new Date()

    type MovementInsert = typeof stockMovements.$inferInsert
    const reversalRows: MovementInsert[] = []

    for (const orig of group) {
      const origQtyMilli = parseScaled(orig.qty, QTY_SCALE)
      const reversalQtyMilli = -origQtyMilli
      const costMicro = parseScaled(orig.unitCost, COST_SCALE)
      const value = movementValue(reversalQtyMilli, costMicro)

      const k = balanceKey(orig.materialId, orig.lotId, orig.locationId)
      const onHand = activeBalanceMap.get(k) ?? 0n
      activeBalanceMap.set(k, onHand + reversalQtyMilli)

      const currentVal = valuationMap.get(orig.materialId)
      if (currentVal) {
        let nextVal = currentVal
        if (
          orig.type === "opening" ||
          orig.type === "receipt" ||
          orig.type === "production_in" ||
          (orig.type === "adjustment" && origQtyMilli > 0n)
        ) {
          nextVal = removeIncoming(currentVal, origQtyMilli, costMicro)
        } else if (
          orig.type === "issue" ||
          orig.type === "scrap" ||
          orig.type === "production_out" ||
          (orig.type === "adjustment" && origQtyMilli < 0n)
        ) {
          const returningQty = -origQtyMilli
          nextVal = addIncoming(currentVal, returningQty, costMicro)
        }
        valuationMap.set(orig.materialId, nextVal)
      }

      reversalRows.push({
        tenantId: ctx.tenantId,
        groupId: reversalGroupId,
        lineIndex: orig.lineIndex,
        type: "reversal",
        materialId: orig.materialId,
        lotId: orig.lotId,
        locationId: orig.locationId,
        qty: formatScaled(reversalQtyMilli, QTY_SCALE),
        unitCost: orig.unitCost,
        value,
        reason: cleanReason,
        refType: orig.refType,
        refId: orig.refId,
        reversesId: orig.id,
        idempotencyKey: null,
        postedAt: now,
      })
    }

    for (const orig of group) {
      const k = balanceKey(orig.materialId, orig.lotId, orig.locationId)
      const onHandBefore = initialBalanceMap.get(k) ?? 0n
      const finalOnHand = activeBalanceMap.get(k) ?? 0n
      if (finalOnHand < onHandBefore) {
        try {
          checkNegative(finalOnHand, allowNegativePolicy, canGoNegative)
        } catch (err) {
          if (err instanceof ValidationError) {
            throw new ValidationError(
              { movementId: "errors.stock.insufficient" },
              { available: formatScaled(onHandBefore, QTY_SCALE) }
            )
          }
          throw err
        }
      }
    }

    await tx.insert(stockMovements).values(reversalRows)

    for (const [k, onHandMilli] of activeBalanceMap.entries()) {
      const [matId, lotId, locId] = k.split(":")
      if (!matId || !lotId || !locId) continue
      await tx
        .update(stockBalances)
        .set({ onHand: formatScaled(onHandMilli, QTY_SCALE) })
        .where(
          and(
            eq(stockBalances.tenantId, ctx.tenantId),
            eq(stockBalances.materialId, matId),
            eq(stockBalances.lotId, lotId),
            eq(stockBalances.locationId, locId)
          )
        )
    }

    for (const [matId, valState] of valuationMap.entries()) {
      await tx
        .update(materialValuation)
        .set({
          totalQty: formatScaled(valState.totalQtyMilli, QTY_SCALE),
          avgUnitCost: formatScaled(valState.avgCostMicro, COST_SCALE),
        })
        .where(
          and(
            eq(materialValuation.tenantId, ctx.tenantId),
            eq(materialValuation.materialId, matId)
          )
        )
    }

    await writeAudit(tx, ctx, {
      action: "stock.reverse",
      entityType: "stock_movements",
      entityId: reversalGroupId,
      after: auditSnapshot({
        groupId: reversalGroupId,
        reversedGroupId: target.groupId,
        reason: cleanReason,
      }),
    })

    return { groupId: reversalGroupId }
}

export async function reverseStock(
  db: Db,
  ctx: TenantContext,
  movementId: string,
  reason: string,
  outerTx?: Tx
): Promise<{ groupId: string }> {
  if (reason === undefined || reason === null || (typeof reason === "string" && reason.trim() === "")) {
    throw new ValidationError({ reason: "errors.field.required" })
  }
  if (typeof reason !== "string" || reason.trim().length > 200) {
    throw new ValidationError({ reason: "errors.field.range" })
  }
  const cleanReason = reason.trim()

  const perm: Permission = "stock.adjust"

  if (outerTx) {
    if (
      !can(ctx.permissions, perm) &&
      !can(ctx.permissions, "stock.receive") &&
      !can(ctx.permissions, "batch.create") &&
      !can(ctx.permissions, "batch.approve") &&
      !can(ctx.permissions, "care.record")
    ) {
      throw new PermissionDeniedError(perm)
    }
    return executeReverse(outerTx, db, ctx, movementId, cleanReason, true)
  }

  return runAsTenant(db, ctx, perm, async (tx) => {
    return executeReverse(tx, db, ctx, movementId, cleanReason, false)
  })
}

