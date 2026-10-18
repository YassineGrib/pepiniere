import { and, asc, desc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"

import {
  COST_SCALE,
  formatScaled,
  movementValue,
  parseScaled,
  QTY_SCALE,
  REPORT_ROW_LIMIT,
  todayInAlgeria,
  type ReportFilter,
} from "@workspace/domain"

import type { Db } from "../client.ts"
import {
  batchOperations,
  careRecords,
  materialLots,
  materials,
  materialValuation,
  productionRuns,
  purchaseItems,
  purchaseReceipts,
  purchases,
  stockBalances,
  stockLocations,
  stockMovements,
  suppliers,
} from "../schema.ts"
import { readPolicies } from "../settings/policies.ts"
import type { TenantContext } from "../tenant.ts"
import {
  algeriaDate,
  canViewCosts,
  toReportTable,
  withReportTx,
  type ReportTable,
} from "./shared.ts"

export type StockReport = {
  filter: ReportFilter
  valuesVisible: boolean
  balances: ReportTable<{
    materialId: string
    materialName: string
    baseUnit: string
    qty: string
    minStock: string | null
    low: boolean
    value?: bigint
  }>
  totalValue?: bigint
  consumption: ReportTable<{
    materialId: string
    materialName: string
    baseUnit: string
    qtyOut: string
    movements: number
    value?: bigint
  }>
  movements: ReportTable<{
    id: string
    date: string
    materialName: string
    lotCode: string | null
    locationName: string
    type: string
    qty: string
    value?: bigint
    refType: string | null
  }>
  purchases: ReportTable<{
    supplierId: string
    supplierName: string
    purchases: number
    lastOrderedAt: string
    ordered?: bigint
    received?: bigint
  }>
  lowStock: ReportTable<{
    materialId: string
    materialName: string
    qty: string
    minStock: string
  }>
  expiringLots: ReportTable<{
    lotId: string
    lotCode: string
    materialName: string
    expiresOn: string
    daysLeft: number
    qty: string
  }>
}

// Source documents that date a stock movement (business date of the posting).
const refOperation = alias(batchOperations, "report_ref_operation")
const refCare = alias(careRecords, "report_ref_care")
const refRun = alias(productionRuns, "report_ref_run")

const movementDate = sql`coalesce(${refOperation.opDate}, ${refCare.recordDate}, ${refRun.runDate}, ${algeriaDate(stockMovements.postedAt)})`

export async function getStockReport(
  db: Db,
  ctx: TenantContext,
  input: unknown
): Promise<StockReport> {
  return withReportTx(db, ctx, "stock", input, async (tx, filter) => {
    const valuesVisible = canViewCosts(ctx)
    const policies = await readPolicies(tx)
    const isWA = policies["costing.valuation"] === "weighted_average"

    // -------------------------------------------------------------------------
    // 1. Balances & Valuation
    // -------------------------------------------------------------------------
    const materialConditions = [
      eq(materials.tenantId, ctx.tenantId),
      sql`(${materials.active} = true or exists (
        select 1 from ${stockBalances}
        where ${stockBalances.tenantId} = ${ctx.tenantId}
          and ${stockBalances.materialId} = ${materials.id}
          and coalesce(${stockBalances.onHand}::numeric, 0) <> 0
      ))`,
    ]
    if (filter.materialId) {
      materialConditions.push(eq(materials.id, filter.materialId))
    }

    const materialRows = await tx
      .select({
        id: materials.id,
        name: materials.name,
        baseUnit: materials.baseUnit,
        minStock: materials.minStock,
        valuationAvgCost: materialValuation.avgUnitCost,
      })
      .from(materials)
      .leftJoin(
        materialValuation,
        and(
          eq(materials.id, materialValuation.materialId),
          eq(materialValuation.tenantId, ctx.tenantId)
        )
      )
      .where(and(...materialConditions))
      .orderBy(asc(materials.name))
      .limit(REPORT_ROW_LIMIT + 1)

    const matIds = materialRows.map((m) => m.id)
    const rawBalanceRows =
      matIds.length > 0
        ? await tx
            .select({
              materialId: stockBalances.materialId,
              onHand: stockBalances.onHand,
              lotUnitCost: materialLots.unitCost,
            })
            .from(stockBalances)
            .innerJoin(materialLots, eq(stockBalances.lotId, materialLots.id))
            .where(
              and(
                eq(stockBalances.tenantId, ctx.tenantId),
                inArray(stockBalances.materialId, matIds)
              )
            )
        : []

    type MatBalanceAcc = {
      totalOnHandMilli: bigint
      nonWaValue: bigint
    }
    const balanceAccMap = new Map<string, MatBalanceAcc>()
    for (const b of rawBalanceRows) {
      const existing = balanceAccMap.get(b.materialId) ?? {
        totalOnHandMilli: 0n,
        nonWaValue: 0n,
      }
      const onHandMilli = parseScaled(b.onHand, QTY_SCALE)
      existing.totalOnHandMilli += onHandMilli
      const costMicro = parseScaled(b.lotUnitCost ?? "0.000000", COST_SCALE)
      existing.nonWaValue += movementValue(onHandMilli, costMicro)
      balanceAccMap.set(b.materialId, existing)
    }

    let calculatedTotalValue = 0n
    const balanceList: StockReport["balances"]["rows"] = []

    for (const m of materialRows) {
      const acc = balanceAccMap.get(m.id) ?? {
        totalOnHandMilli: 0n,
        nonWaValue: 0n,
      }
      const totalOnHandMilli = acc.totalOnHandMilli

      let matValueCentimes = 0n
      if (isWA) {
        const costMicro = parseScaled(
          m.valuationAvgCost ?? "0.000000",
          COST_SCALE
        )
        matValueCentimes = movementValue(totalOnHandMilli, costMicro)
      } else {
        matValueCentimes = acc.nonWaValue
      }

      let low = false
      let minStockStr: string | null = null
      if (m.minStock !== null) {
        const minStockNum = Number(m.minStock)
        minStockStr = minStockNum.toFixed(QTY_SCALE)
        const minStockMilli = parseScaled(minStockStr, QTY_SCALE)
        low = totalOnHandMilli < minStockMilli
      }

      if (valuesVisible) {
        calculatedTotalValue += matValueCentimes
        balanceList.push({
          materialId: m.id,
          materialName: m.name,
          baseUnit: m.baseUnit,
          qty: formatScaled(totalOnHandMilli, QTY_SCALE),
          minStock: minStockStr,
          low,
          value: matValueCentimes,
        })
      } else {
        balanceList.push({
          materialId: m.id,
          materialName: m.name,
          baseUnit: m.baseUnit,
          qty: formatScaled(totalOnHandMilli, QTY_SCALE),
          minStock: minStockStr,
          low,
        })
      }
    }

    // -------------------------------------------------------------------------
    // 2. Consumption
    // -------------------------------------------------------------------------
    // A movement is dated by its source document (operation, care record,
    // production run), falling back to its Algeria posting date. A reversed
    // movement and its reversal net to zero, so both are left out.
    const notReversed = sql`not exists (
      select 1 from ${stockMovements} as rev
      where rev.tenant_id = ${stockMovements.tenantId} and rev.reverses_id = ${stockMovements.id}
    )`
    const outgoing = sql`(${stockMovements.type} in ('issue', 'production_out', 'scrap') or (${stockMovements.type} = 'adjustment' and ${stockMovements.qty} < 0))`

    const consumptionConditions = [
      eq(stockMovements.tenantId, ctx.tenantId),
      isNull(stockMovements.reversesId),
      outgoing,
      notReversed,
      sql`${movementDate} between ${filter.from}::date and ${filter.to}::date`,
    ]
    if (filter.materialId) {
      consumptionConditions.push(
        eq(stockMovements.materialId, filter.materialId)
      )
    }

    const qtyOutSql = sql`(-sum(${stockMovements.qty}))`
    const valueOutSql = sql`(-sum(${stockMovements.value}))`
    const consumptionRows = await tx
      .select({
        materialId: stockMovements.materialId,
        materialName: materials.name,
        baseUnit: materials.baseUnit,
        qtyOut: sql<string>`${qtyOutSql}::text`,
        movements: sql<number>`count(*)::int`,
        value: sql<string>`${valueOutSql}::text`.mapWith(BigInt),
      })
      .from(stockMovements)
      .innerJoin(materials, eq(stockMovements.materialId, materials.id))
      .leftJoin(
        refOperation,
        and(
          eq(stockMovements.refType, "batch_operation"),
          eq(refOperation.id, stockMovements.refId)
        )
      )
      .leftJoin(
        refCare,
        and(
          eq(stockMovements.refType, "care_record"),
          eq(refCare.id, stockMovements.refId)
        )
      )
      .leftJoin(
        refRun,
        and(
          eq(stockMovements.refType, "production_run"),
          eq(refRun.id, stockMovements.refId)
        )
      )
      .where(and(...consumptionConditions))
      .groupBy(stockMovements.materialId, materials.name, materials.baseUnit)
      .having(sql`sum(${stockMovements.qty}) < 0`)
      .orderBy(
        ...(valuesVisible
          ? [desc(valueOutSql), desc(qtyOutSql)]
          : [desc(qtyOutSql)]),
        asc(materials.name)
      )
      .limit(REPORT_ROW_LIMIT + 1)

    const consumptionList: StockReport["consumption"]["rows"] =
      consumptionRows.map((r) => {
        const row = {
          materialId: r.materialId,
          materialName: r.materialName,
          baseUnit: r.baseUnit,
          qtyOut: formatScaled(parseScaled(r.qtyOut, QTY_SCALE), QTY_SCALE),
          movements: r.movements,
        }
        return valuesVisible ? { ...row, value: r.value } : row
      })

    // -------------------------------------------------------------------------
    // 3. Movements in Period (same dating rule, newest first)
    // -------------------------------------------------------------------------
    const movConditions = [
      eq(stockMovements.tenantId, ctx.tenantId),
      sql`${movementDate} between ${filter.from}::date and ${filter.to}::date`,
    ]
    if (filter.materialId) {
      movConditions.push(eq(stockMovements.materialId, filter.materialId))
    }

    const movementRows = await tx
      .select({
        id: stockMovements.id,
        date: sql<string>`(${movementDate})::text`,
        materialName: materials.name,
        lotCode: materialLots.lotCode,
        locationName: stockLocations.name,
        type: stockMovements.type,
        qty: stockMovements.qty,
        value: stockMovements.value,
        refType: stockMovements.refType,
      })
      .from(stockMovements)
      .innerJoin(materials, eq(stockMovements.materialId, materials.id))
      .innerJoin(
        stockLocations,
        eq(stockMovements.locationId, stockLocations.id)
      )
      .innerJoin(materialLots, eq(stockMovements.lotId, materialLots.id))
      .leftJoin(
        refOperation,
        and(
          eq(stockMovements.refType, "batch_operation"),
          eq(refOperation.id, stockMovements.refId)
        )
      )
      .leftJoin(
        refCare,
        and(
          eq(stockMovements.refType, "care_record"),
          eq(refCare.id, stockMovements.refId)
        )
      )
      .leftJoin(
        refRun,
        and(
          eq(stockMovements.refType, "production_run"),
          eq(refRun.id, stockMovements.refId)
        )
      )
      .where(and(...movConditions))
      .orderBy(
        desc(movementDate),
        desc(stockMovements.postedAt),
        desc(stockMovements.id)
      )
      .limit(REPORT_ROW_LIMIT + 1)

    const movementsList: StockReport["movements"]["rows"] = movementRows.map(
      (r) => {
        const row = {
          id: r.id,
          date: r.date,
          materialName: r.materialName,
          lotCode: r.lotCode,
          locationName: r.locationName,
          type: r.type,
          qty: formatScaled(parseScaled(r.qty, QTY_SCALE), QTY_SCALE),
          refType: r.refType,
        }
        return valuesVisible ? { ...row, value: r.value } : row
      }
    )

    // -------------------------------------------------------------------------
    // 4. Purchases by Supplier (one aggregated query)
    // -------------------------------------------------------------------------
    // ordered = Σ movementValue(qty, unit cost) + transport (the purchase total rule of
    // purchasing/repository.ts); received = Σ value of the non-reversed receipt movements.
    const purchaseConditions = [
      eq(purchases.tenantId, ctx.tenantId),
      gte(purchases.orderedAt, filter.from),
      lte(purchases.orderedAt, filter.to),
      sql`${purchases.status} not in ('draft', 'cancelled')`,
    ]
    if (filter.supplierId) {
      purchaseConditions.push(eq(purchases.supplierId, filter.supplierId))
    }

    const itemsValue = sql`coalesce((
      select sum(round(pi.qty * pi.unit_cost))
      from ${purchaseItems} as pi
      where pi.purchase_id = ${purchases.id}
    ), 0)`
    const receivedValue = sql`coalesce((
      select sum(abs(sm.value))
      from ${stockMovements} as sm
      join ${purchaseReceipts} as pr on pr.id = sm.ref_id
      where sm.ref_type = 'purchase_receipt'
        and pr.purchase_id = ${purchases.id}
        and pr.reversed_at is null
        and sm.reverses_id is null
    ), 0)`

    const supplierRows = await tx
      .select({
        supplierId: purchases.supplierId,
        supplierName: suppliers.name,
        purchases: sql<number>`count(*)::int`,
        lastOrderedAt: sql<string>`max(${purchases.orderedAt})::text`,
        ordered:
          sql<string>`sum(${purchases.transportCost} + ${itemsValue})::text`.mapWith(
            BigInt
          ),
        received: sql<string>`sum(${receivedValue})::text`.mapWith(BigInt),
      })
      .from(purchases)
      .innerJoin(suppliers, eq(purchases.supplierId, suppliers.id))
      .where(and(...purchaseConditions))
      .groupBy(purchases.supplierId, suppliers.name)
      .orderBy(desc(sql`max(${purchases.orderedAt})`), asc(suppliers.name))
      .limit(REPORT_ROW_LIMIT + 1)

    const purchasesList: StockReport["purchases"]["rows"] = supplierRows.map(
      (r) => {
        const row = {
          supplierId: r.supplierId,
          supplierName: r.supplierName,
          purchases: r.purchases,
          lastOrderedAt: r.lastOrderedAt,
        }
        return valuesVisible
          ? { ...row, ordered: r.ordered, received: r.received }
          : row
      }
    )

    // -------------------------------------------------------------------------
    // 5. Low Stock (listLowStock rule)
    // -------------------------------------------------------------------------
    const lowStockConditions = [
      eq(materials.tenantId, ctx.tenantId),
      eq(materials.active, true),
      sql`${materials.minStock} is not null`,
    ]
    if (filter.materialId) {
      lowStockConditions.push(eq(materials.id, filter.materialId))
    }

    const lowStockQuery = await tx
      .select({
        materialId: materials.id,
        materialName: materials.name,
        minStock: materials.minStock,
        totalOnHand: sql<string>`coalesce(sum(${stockBalances.onHand}), 0)::text`,
      })
      .from(materials)
      .leftJoin(
        stockBalances,
        and(
          eq(materials.id, stockBalances.materialId),
          eq(stockBalances.tenantId, ctx.tenantId)
        )
      )
      .where(and(...lowStockConditions))
      .groupBy(materials.id, materials.name, materials.minStock)
      .having(
        sql`coalesce(sum(${stockBalances.onHand}), 0)::numeric < ${materials.minStock}::numeric`
      )
      .orderBy(asc(materials.name))
      .limit(REPORT_ROW_LIMIT + 1)

    const lowStockList: StockReport["lowStock"]["rows"] = lowStockQuery.map(
      (r) => ({
        materialId: r.materialId,
        materialName: r.materialName,
        qty: formatScaled(parseScaled(r.totalOnHand, QTY_SCALE), QTY_SCALE),
        minStock: Number(r.minStock).toFixed(QTY_SCALE),
      })
    )

    // -------------------------------------------------------------------------
    // 6. Expiring Lots (on hand > 0, expiring ≤ 30 days after today, expired included)
    // -------------------------------------------------------------------------
    const today = todayInAlgeria()
    const expConditions = [
      eq(materialLots.tenantId, ctx.tenantId),
      sql`${materialLots.expiryDate} is not null`,
      sql`${materialLots.expiryDate} <= ${today}::date + 30`,
    ]
    if (filter.materialId) {
      expConditions.push(eq(materialLots.materialId, filter.materialId))
    }

    const lotBalances = await tx
      .select({
        lotId: materialLots.id,
        lotCode: materialLots.lotCode,
        materialName: materials.name,
        expiresOn: sql<string>`${materialLots.expiryDate}::text`,
        daysLeft: sql<number>`(${materialLots.expiryDate} - ${today}::date)::int`,
        totalOnHand: sql<string>`coalesce(sum(${stockBalances.onHand}), 0)::text`,
      })
      .from(materialLots)
      .innerJoin(materials, eq(materialLots.materialId, materials.id))
      .leftJoin(
        stockBalances,
        and(
          eq(materialLots.id, stockBalances.lotId),
          eq(stockBalances.tenantId, ctx.tenantId)
        )
      )
      .where(and(...expConditions))
      .groupBy(
        materialLots.id,
        materialLots.lotCode,
        materials.name,
        materialLots.expiryDate
      )
      .having(sql`coalesce(sum(${stockBalances.onHand}), 0)::numeric > 0`)
      .orderBy(asc(materialLots.expiryDate), asc(materialLots.lotCode))
      .limit(REPORT_ROW_LIMIT + 1)

    const expiringLotItems: StockReport["expiringLots"]["rows"] =
      lotBalances.map((r) => ({
        lotId: r.lotId,
        lotCode: r.lotCode,
        materialName: r.materialName,
        expiresOn: r.expiresOn,
        daysLeft: r.daysLeft,
        qty: formatScaled(parseScaled(r.totalOnHand, QTY_SCALE), QTY_SCALE),
      }))

    return {
      valuesVisible,
      balances: toReportTable(balanceList),
      ...(valuesVisible ? { totalValue: calculatedTotalValue } : {}),
      consumption: toReportTable(consumptionList),
      movements: toReportTable(movementsList),
      purchases: toReportTable(purchasesList),
      lowStock: toReportTable(lowStockList),
      expiringLots: toReportTable(expiringLotItems),
    }
  })
}
