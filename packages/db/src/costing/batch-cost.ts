import { and, asc, eq, inArray } from "drizzle-orm"

import {
  parseScaled,
  QTY_SCALE,
  runLabourPerUnitMicro,
  splitByShares,
  summarizeBatchCost,
  type BatchCostSummary,
  type CostComponent,
  type CostStageInput,
  type RunLabourNode,
  upstreamLabourForMovements,
} from "@workspace/domain"

import type { Db, Tx } from "../client.ts"
import {
  batchOperations,
  careRecordBatches,
  careRecords,
  laborEntries,
  overheadAllocationLines,
  overheadMonths,
  productionBatches,
  productionRuns,
  qualityChecks,
  stockMovements,
  wageContracts,
} from "../schema.ts"
import { PermissionDeniedError, runAsTenant, type TenantContext } from "../tenant.ts"
import { canViewCosts } from "../production/runs.ts"
import { CostsNotFoundError } from "./shared.ts"

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type BatchCost = BatchCostSummary & {
  batchId: string
  batchNumber: string
  status: string
  pendingLabour: { count: number; amount: bigint }
  overheadMonths: Array<{ month: string; amount: bigint }>
  careRecords: Array<{
    id: string
    recordDate: string
    type: string
    shareMicro: bigint
    materials: bigint
    labour: bigint
  }>
  contracts: Array<{ id: string; description: string; amount: bigint }>
  final: boolean
}

/**
 * Computes the full batch cost read model for a given batch.
 * Does not check permissions (called internally by getBatchUnitCost and getBatchCost).
 * Never opens a transaction inside another.
 *
 * @throws CostsNotFoundError when the batch does not exist or belongs to another tenant.
 */
export async function computeBatchCost(
  tx: Tx,
  ctx: TenantContext,
  batchId: string
): Promise<BatchCost> {
  if (!UUID_REGEX.test(batchId.trim())) {
    throw new CostsNotFoundError()
  }

  const cleanBatchId = batchId.trim()

  // 1. Batch header
  const [batch] = await tx
    .select({
      id: productionBatches.id,
      number: productionBatches.number,
      status: productionBatches.status,
    })
    .from(productionBatches)
    .where(
      and(
        eq(productionBatches.tenantId, ctx.tenantId),
        eq(productionBatches.id, cleanBatchId)
      )
    )

  if (!batch) {
    throw new CostsNotFoundError()
  }

  // 2. Batch operations
  const ops = await tx
    .select({
      id: batchOperations.id,
      type: batchOperations.type,
      status: batchOperations.status,
      sachetsSown: batchOperations.sachetsSown,
      resowing: batchOperations.resowing,
    })
    .from(batchOperations)
    .where(
      and(
        eq(batchOperations.tenantId, ctx.tenantId),
        eq(batchOperations.batchId, batch.id)
      )
    )
    .orderBy(asc(batchOperations.opDate), asc(batchOperations.createdAt), asc(batchOperations.id))

  const opIds = ops.map((o) => o.id)
  const opTypeById = new Map(ops.map((o) => [o.id, o.type]))
  const hasPostedSowing = ops.some((o) => o.type === "sowing" && o.status === "posted")

  // Initial sown sachets: posted initial sowings (resowing = false)
  let sownSachets = 0
  for (const op of ops) {
    if (op.type === "sowing" && op.status === "posted" && !op.resowing) {
      sownSachets += op.sachetsSown ?? 0
    }
  }

  // 3. Batch operation movements (filling, sowing, reversals)
  let fillingMovementsValue = 0n
  let sowingMovementsValue = 0n
  const batchOperationMovements: Array<{ lotId: string; qtyMilli: bigint }> = []
  const movementLotIds = new Set<string>()

  if (opIds.length > 0) {
    const opMovements = await tx
      .select({
        refId: stockMovements.refId,
        lotId: stockMovements.lotId,
        qty: stockMovements.qty,
        value: stockMovements.value,
      })
      .from(stockMovements)
      .where(
        and(
          eq(stockMovements.tenantId, ctx.tenantId),
          eq(stockMovements.refType, "batch_operation"),
          inArray(stockMovements.refId, opIds)
        )
      )

    for (const m of opMovements) {
      // Outgoing movements have negative value; -m.value is positive cost
      // Reversal movements have positive value; -m.value is negative, netting to 0
      const val = -m.value
      const opType = m.refId ? opTypeById.get(m.refId) : null
      if (opType === "filling") {
        fillingMovementsValue += val
      } else if (opType === "sowing") {
        sowingMovementsValue += val
      }

      if (m.lotId) {
        movementLotIds.add(m.lotId)
        batchOperationMovements.push({
          lotId: m.lotId,
          qtyMilli: parseScaled(m.qty, QTY_SCALE),
        })
      }
    }
  }

  // 4. Batch operation labour (approved vs draft)
  let fillingLabour = 0n
  let sowingLabour = 0n
  const pendingLabour = { count: 0, amount: 0n }

  if (opIds.length > 0) {
    const laborRows = await tx
      .select({
        sourceId: laborEntries.sourceId,
        status: laborEntries.status,
        amount: laborEntries.amount,
        bonus: laborEntries.bonus,
      })
      .from(laborEntries)
      .where(
        and(
          eq(laborEntries.tenantId, ctx.tenantId),
          eq(laborEntries.sourceType, "operation"),
          inArray(laborEntries.sourceId, opIds)
        )
      )

    for (const row of laborRows) {
      const entryTotal = row.amount + row.bonus
      if (row.status === "approved") {
        const opType = row.sourceId ? opTypeById.get(row.sourceId) : null
        if (opType === "filling") {
          fillingLabour += entryTotal
        } else if (opType === "sowing") {
          sowingLabour += entryTotal
        }
      } else if (row.status === "draft") {
        pendingLabour.count += 1
        pendingLabour.amount += entryTotal
      }
    }
  }

  // 5. Wage contracts linked directly to the batch (completed or settled)
  const contractRows = await tx
    .select({
      id: wageContracts.id,
      description: wageContracts.description,
      agreedAmount: wageContracts.agreedAmount,
      status: wageContracts.status,
    })
    .from(wageContracts)
    .where(
      and(
        eq(wageContracts.tenantId, ctx.tenantId),
        eq(wageContracts.batchId, batch.id),
        inArray(wageContracts.status, ["completed", "settled"])
      )
    )
    .orderBy(asc(wageContracts.createdAt), asc(wageContracts.id))

  let contractsAmount = 0n
  for (const c of contractRows) {
    contractsAmount += c.agreedAmount
  }

  // 6. Care records covering this batch
  const batchCareLinks = await tx
    .select({
      careRecordId: careRecordBatches.careRecordId,
      shareMicro: careRecordBatches.shareMicro,
      recordDate: careRecords.recordDate,
      type: careRecords.type,
      status: careRecords.status,
    })
    .from(careRecordBatches)
    .innerJoin(careRecords, eq(careRecordBatches.careRecordId, careRecords.id))
    .where(
      and(
        eq(careRecordBatches.tenantId, ctx.tenantId),
        eq(careRecordBatches.batchId, batch.id),
        eq(careRecords.status, "posted")
      )
    )
    .orderBy(asc(careRecords.recordDate), asc(careRecords.id))

  const careRecordIds = batchCareLinks.map((l) => l.careRecordId)
  let careMaterialsTotal = 0n
  let careLabourTotal = 0n
  const careRecordsOutput: Array<{
    id: string
    recordDate: string
    type: string
    shareMicro: bigint
    materials: bigint
    labour: bigint
  }> = []

  if (careRecordIds.length > 0) {
    // All batches for these care records, ordered by batchNumber for deterministic largest remainder split
    const allBatchesForCareRecords = await tx
      .select({
        id: careRecordBatches.id,
        careRecordId: careRecordBatches.careRecordId,
        batchId: careRecordBatches.batchId,
        shareMicro: careRecordBatches.shareMicro,
        batchNumber: productionBatches.number,
      })
      .from(careRecordBatches)
      .innerJoin(productionBatches, eq(careRecordBatches.batchId, productionBatches.id))
      .where(
        and(
          eq(careRecordBatches.tenantId, ctx.tenantId),
          inArray(careRecordBatches.careRecordId, careRecordIds)
        )
      )
      .orderBy(asc(productionBatches.number), asc(careRecordBatches.id))

    const batchesByCareRecord = new Map<
      string,
      Array<{ batchId: string; shareMicro: bigint }>
    >()
    for (const b of allBatchesForCareRecords) {
      let list = batchesByCareRecord.get(b.careRecordId)
      if (!list) {
        list = []
        batchesByCareRecord.set(b.careRecordId, list)
      }
      list.push({ batchId: b.batchId, shareMicro: b.shareMicro })
    }

    // Care materials: -Σ value of stock_movements with ref_type='care_record'
    const careMovements = await tx
      .select({
        refId: stockMovements.refId,
        value: stockMovements.value,
      })
      .from(stockMovements)
      .where(
        and(
          eq(stockMovements.tenantId, ctx.tenantId),
          eq(stockMovements.refType, "care_record"),
          inArray(stockMovements.refId, careRecordIds)
        )
      )

    const materialsByCareRecord = new Map<string, bigint>()
    for (const m of careMovements) {
      if (!m.refId) continue
      const current = materialsByCareRecord.get(m.refId) ?? 0n
      materialsByCareRecord.set(m.refId, current - m.value)
    }

    // Care labour: approved labor entries with source_type='care'
    const careLabor = await tx
      .select({
        sourceId: laborEntries.sourceId,
        amount: laborEntries.amount,
        bonus: laborEntries.bonus,
      })
      .from(laborEntries)
      .where(
        and(
          eq(laborEntries.tenantId, ctx.tenantId),
          eq(laborEntries.sourceType, "care"),
          inArray(laborEntries.sourceId, careRecordIds),
          eq(laborEntries.status, "approved")
        )
      )

    const labourByCareRecord = new Map<string, bigint>()
    for (const l of careLabor) {
      if (!l.sourceId) continue
      const current = labourByCareRecord.get(l.sourceId) ?? 0n
      labourByCareRecord.set(l.sourceId, current + l.amount + l.bonus)
    }

    // Split per care record over all member batches by shareMicro with largestRemainder
    for (const link of batchCareLinks) {
      const recordBatches = batchesByCareRecord.get(link.careRecordId) ?? []
      const totalMat = materialsByCareRecord.get(link.careRecordId) ?? 0n
      const totalLab = labourByCareRecord.get(link.careRecordId) ?? 0n

      const sharesMicro = recordBatches.map((b) => b.shareMicro)
      const totalSharesMicro = sharesMicro.reduce((acc, s) => acc + s, 0n)
      const myIndex = recordBatches.findIndex((b) => b.batchId === batch.id)

      let myMat = 0n
      if (totalMat > 0n && totalSharesMicro > 0n && sharesMicro.length > 0 && myIndex !== -1) {
        const splitMat = splitByShares(totalMat, sharesMicro)
        myMat = splitMat[myIndex] ?? 0n
      }

      let myLab = 0n
      if (totalLab > 0n && totalSharesMicro > 0n && sharesMicro.length > 0 && myIndex !== -1) {
        const splitLab = splitByShares(totalLab, sharesMicro)
        myLab = splitLab[myIndex] ?? 0n
      }

      careMaterialsTotal += myMat
      careLabourTotal += myLab

      careRecordsOutput.push({
        id: link.careRecordId,
        recordDate: link.recordDate,
        type: link.type,
        shareMicro: link.shareMicro,
        materials: myMat,
        labour: myLab,
      })
    }
  }

  // 7. Upstream labour (runs graph up to 3 levels: sieving -> mixing -> batch)
  let upstreamLabourTotal = 0n

  if (movementLotIds.size > 0) {
    const visitedRunIds = new Set<string>()
    const discoveredRuns: Array<{
      id: string
      outputLotId: string | null
      outputQty: string
    }> = []
    const inputMovementsByRun = new Map<string, Array<{ lotId: string; qtyMilli: bigint }>>()

    let currentLotIds = Array.from(movementLotIds)

    // The upstream walk stops after 3 levels by design (spec).
    for (let level = 0; level < 3 && currentLotIds.length > 0; level++) {
      const runsAtLevel = await tx
        .select({
          id: productionRuns.id,
          outputLotId: productionRuns.outputLotId,
          outputQty: productionRuns.outputQty,
        })
        .from(productionRuns)
        .where(
          and(
            eq(productionRuns.tenantId, ctx.tenantId),
            eq(productionRuns.status, "posted"),
            inArray(productionRuns.outputLotId, currentLotIds)
          )
        )

      const newRuns = runsAtLevel.filter((r) => !visitedRunIds.has(r.id))
      if (newRuns.length === 0) break

      for (const r of newRuns) {
        visitedRunIds.add(r.id)
        discoveredRuns.push(r)
      }

      const newRunIds = newRuns.map((r) => r.id)
      const inputMovements = await tx
        .select({
          refId: stockMovements.refId,
          lotId: stockMovements.lotId,
          qty: stockMovements.qty,
        })
        .from(stockMovements)
        .where(
          and(
            eq(stockMovements.tenantId, ctx.tenantId),
            eq(stockMovements.refType, "production_run"),
            inArray(stockMovements.refId, newRunIds),
            eq(stockMovements.type, "production_out")
          )
        )

      const nextLotIds = new Set<string>()
      for (const inp of inputMovements) {
        if (!inp.refId) continue
        let list = inputMovementsByRun.get(inp.refId)
        if (!list) {
          list = []
          inputMovementsByRun.set(inp.refId, list)
        }
        const qtyMilli = -parseScaled(inp.qty, QTY_SCALE)
        if (inp.lotId) {
          list.push({ lotId: inp.lotId, qtyMilli })
          nextLotIds.add(inp.lotId)
        }
      }

      currentLotIds = Array.from(nextLotIds)
    }

    if (discoveredRuns.length > 0) {
      const allDiscoveredRunIds = discoveredRuns.map((r) => r.id)

      // Approved run labour entries
      const runLaborRows = await tx
        .select({
          sourceId: laborEntries.sourceId,
          amount: laborEntries.amount,
          bonus: laborEntries.bonus,
        })
        .from(laborEntries)
        .where(
          and(
            eq(laborEntries.tenantId, ctx.tenantId),
            eq(laborEntries.sourceType, "run"),
            inArray(laborEntries.sourceId, allDiscoveredRunIds),
            eq(laborEntries.status, "approved")
          )
        )

      const runLaborMap = new Map<string, bigint>()
      for (const l of runLaborRows) {
        if (!l.sourceId) continue
        const current = runLaborMap.get(l.sourceId) ?? 0n
        runLaborMap.set(l.sourceId, current + l.amount + l.bonus)
      }

      // Completed / settled run contracts
      const runContractRows = await tx
        .select({
          runId: wageContracts.runId,
          agreedAmount: wageContracts.agreedAmount,
        })
        .from(wageContracts)
        .where(
          and(
            eq(wageContracts.tenantId, ctx.tenantId),
            inArray(wageContracts.runId, allDiscoveredRunIds),
            inArray(wageContracts.status, ["completed", "settled"])
          )
        )

      const runContractMap = new Map<string, bigint>()
      for (const c of runContractRows) {
        if (!c.runId) continue
        const current = runContractMap.get(c.runId) ?? 0n
        runContractMap.set(c.runId, current + c.agreedAmount)
      }

      // Build RunLabourNode[]
      const runNodes: RunLabourNode[] = discoveredRuns.map((r) => {
        const ownLabour = (runLaborMap.get(r.id) ?? 0n) + (runContractMap.get(r.id) ?? 0n)
        const outputMilli = parseScaled(r.outputQty, QTY_SCALE)
        const inputs = inputMovementsByRun.get(r.id) ?? []
        return {
          runId: r.id,
          outputLotId: r.outputLotId,
          outputMilli,
          ownLabour,
          inputs,
        }
      })

      const runLabourPerUnit = runLabourPerUnitMicro(runNodes)
      const perUnitByLot = new Map<string, bigint>()
      for (const node of runNodes) {
        if (node.outputLotId) {
          perUnitByLot.set(node.outputLotId, runLabourPerUnit.get(node.runId) ?? 0n)
        }
      }

      upstreamLabourTotal = upstreamLabourForMovements(perUnitByLot, batchOperationMovements)
    }
  }

  // 8. Overhead allocated to the batch from months with status='allocated'
  const overheadRows = await tx
    .select({
      month: overheadMonths.month,
      amount: overheadAllocationLines.amount,
    })
    .from(overheadAllocationLines)
    .innerJoin(overheadMonths, eq(overheadAllocationLines.monthId, overheadMonths.id))
    .where(
      and(
        eq(overheadAllocationLines.tenantId, ctx.tenantId),
        eq(overheadAllocationLines.batchId, batch.id),
        eq(overheadMonths.status, "allocated")
      )
    )
    .orderBy(asc(overheadMonths.month))

  let overheadTotal = 0n
  for (const o of overheadRows) {
    overheadTotal += o.amount
  }

  // 9. Approved quality checks: Σ coalesce(estimated_healthy, healthy)
  const checkRows = await tx
    .select({
      healthy: qualityChecks.healthy,
      estimatedHealthy: qualityChecks.estimatedHealthy,
    })
    .from(qualityChecks)
    .where(
      and(
        eq(qualityChecks.tenantId, ctx.tenantId),
        eq(qualityChecks.batchId, batch.id),
        eq(qualityChecks.status, "approved")
      )
    )

  let healthyTotal = 0
  for (const c of checkRows) {
    healthyTotal += c.estimatedHealthy ?? c.healthy ?? 0
  }

  // 10. Components and stages mapping
  const materialsComponent = fillingMovementsValue + sowingMovementsValue
  const directLabour = fillingLabour + sowingLabour
  const labourComponent = directLabour + contractsAmount

  // Contracts go to sowing if the batch has a posted sowing else filling
  const fillingContracts = hasPostedSowing ? 0n : contractsAmount
  const sowingContracts = hasPostedSowing ? contractsAmount : 0n

  const stages: CostStageInput = {
    substrate: upstreamLabourTotal,
    filling: fillingMovementsValue + fillingLabour + fillingContracts,
    sowing: sowingMovementsValue + sowingLabour + sowingContracts,
    care: careMaterialsTotal + careLabourTotal,
    overhead: overheadTotal,
  }

  const components: Record<CostComponent, bigint> = {
    materials: materialsComponent,
    care_materials: careMaterialsTotal,
    labour: labourComponent,
    care_labour: careLabourTotal,
    upstream_labour: upstreamLabourTotal,
    overhead: overheadTotal,
  }

  const summary = summarizeBatchCost({
    components,
    stages,
    sownSachets,
    healthy: healthyTotal,
  })

  return {
    ...summary,
    batchId: batch.id,
    batchNumber: batch.number,
    status: batch.status,
    pendingLabour,
    overheadMonths: overheadRows.map((r) => ({ month: r.month, amount: r.amount })),
    careRecords: careRecordsOutput,
    contracts: contractRows.map((c) => ({
      id: c.id,
      description: c.description,
      amount: c.agreedAmount,
    })),
    final: batch.status === "closed",
  }
}

/**
 * Returns the batch cost summary and breakdown with permission check.
 * Permissions: stock.receive or reports.view.finance (canViewCosts).
 */
export async function getBatchCost(
  db: Db,
  ctx: TenantContext,
  batchId: string
): Promise<BatchCost> {
  if (!canViewCosts(ctx)) {
    throw new PermissionDeniedError("reports.view.finance")
  }

  return runAsTenant(db, ctx, null, async (tx) => {
    return computeBatchCost(tx, ctx, batchId)
  })
}

/**
 * Returns the batch unit cost per healthy seedling in centimes, or null if no healthy seedlings.
 * Takes a transaction and does no permission check (internal snapshot helper for 5b dispatch).
 */
export async function getBatchUnitCost(
  tx: Tx,
  ctx: TenantContext,
  batchId: string
): Promise<bigint | null> {
  const cost = await computeBatchCost(tx, ctx, batchId)
  return cost.perHealthy
}
