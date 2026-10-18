import { and, asc, desc, eq, gte, inArray, lte, sql } from "drizzle-orm"

import {
  monthsInPeriod,
  pieceBalance,
  termsOn,
  type ReportFilter,
} from "@workspace/domain"

import type { Db, Tx } from "../client.ts"
import {
  batchOperations,
  employeePayTerms,
  employees,
  laborEntries,
  payrollMonths,
  productionBatches,
  wagePayments,
} from "../schema.ts"
import type { TenantContext } from "../tenant.ts"
import { getReversedPaymentIds, toTerms } from "../wages/shared.ts"
import {
  canViewWagesMoney,
  toReportTable,
  withReportTx,
  type ReportTable,
} from "./shared.ts"

export type WorkerLabourRow = {
  employeeId: string
  employeeName: string
  task: string
  entries: number
  quantity: string
  amount?: bigint
  bonus?: bigint
  total?: bigint
}

export type WorkersReport = {
  filter: ReportFilter
  moneyVisible: boolean
  byWorker: ReportTable<{
    employeeId: string
    employeeName: string
    payType: string
    entries: number
    amount?: bigint
    bonus?: bigint
    total?: bigint
    topUps?: bigint
  }>
  byTask: ReportTable<{
    task: string
    entries: number
    quantity: string
    total?: bigint
  }>
  byWorkerTask: ReportTable<WorkerLabourRow>
  byBatch: ReportTable<{
    batchId: string
    batchNumber: string
    entries: number
    total?: bigint
  }>
  payroll: ReportTable<{
    month: string
    employeeId: string
    employeeName: string
    status: string
    gross?: bigint
    net?: bigint
  }>
  balances: ReportTable<{
    employeeId: string
    employeeName: string
    balanceDue?: bigint
  }>
  pendingApproval: {
    entries: number
    total?: bigint
  }
}

export async function getWorkersReport(
  db: Db,
  ctx: TenantContext,
  input: unknown
): Promise<WorkersReport> {
  return withReportTx(
    db,
    ctx,
    "workers",
    input,
    async (tx: Tx, filter: ReportFilter) => {
      const moneyVisible = canViewWagesMoney(ctx)

      // Base filter for approved labor entries in the period
      const approvedConditions = [
        eq(laborEntries.tenantId, ctx.tenantId),
        eq(laborEntries.status, "approved"),
        gte(laborEntries.workDate, filter.from),
        lte(laborEntries.workDate, filter.to),
      ]
      if (filter.employeeId) {
        approvedConditions.push(eq(laborEntries.employeeId, filter.employeeId))
      }

      // 1. byWorker: aggregated by employee
      const workerAggRows = await tx
        .select({
          employeeId: laborEntries.employeeId,
          employeeName: employees.name,
          entries: sql<number>`count(*)::int`,
          amount:
            sql<bigint>`coalesce(sum(${laborEntries.amount}), 0)::bigint`.mapWith(
              BigInt
            ),
          bonus:
            sql<bigint>`coalesce(sum(${laborEntries.bonus}), 0)::bigint`.mapWith(
              BigInt
            ),
          total:
            sql<bigint>`coalesce(sum(${laborEntries.amount} + ${laborEntries.bonus}), 0)::bigint`.mapWith(
              BigInt
            ),
        })
        .from(laborEntries)
        .innerJoin(employees, eq(laborEntries.employeeId, employees.id))
        .where(and(...approvedConditions))
        .groupBy(laborEntries.employeeId, employees.name)
        .orderBy(asc(employees.name))
        .limit(2001)

      const empIds = workerAggRows.map((r) => r.employeeId)

      // Load pay terms and daily entries for top-ups for these workers
      const termsMap = new Map<string, string>()
      const topUpsMap = new Map<string, bigint>()

      if (empIds.length > 0) {
        const termsRows = await tx
          .select()
          .from(employeePayTerms)
          .where(
            and(
              eq(employeePayTerms.tenantId, ctx.tenantId),
              inArray(employeePayTerms.employeeId, empIds)
            )
          )

        const termsByEmp = new Map<string, typeof termsRows>()
        for (const t of termsRows) {
          const list = termsByEmp.get(t.employeeId) ?? []
          list.push(t)
          termsByEmp.set(t.employeeId, list)
        }

        for (const empId of empIds) {
          const tList = termsByEmp.get(empId) ?? []
          const activeTerm = termsOn(tList.map(toTerms), filter.to)
          termsMap.set(empId, activeTerm?.payType ?? "piece")
        }

        // Grouped query for top-ups: sum max(0, minDaily - sum(amount)) per day in period
        const dailyAgg = await tx
          .select({
            employeeId: laborEntries.employeeId,
            workDate: laborEntries.workDate,
            earned:
              sql<bigint>`coalesce(sum(${laborEntries.amount}), 0)::bigint`.mapWith(
                BigInt
              ),
            minDaily: sql<
              bigint | null
            >`max(${laborEntries.minDaily})::bigint`.mapWith(BigInt),
          })
          .from(laborEntries)
          .where(
            and(...approvedConditions, inArray(laborEntries.employeeId, empIds))
          )
          .groupBy(laborEntries.employeeId, laborEntries.workDate)

        for (const row of dailyAgg) {
          if (row.minDaily !== null && row.minDaily > row.earned) {
            const diff = row.minDaily - row.earned
            const current = topUpsMap.get(row.employeeId) ?? 0n
            topUpsMap.set(row.employeeId, current + diff)
          }
        }
      }

      const byWorkerItems = workerAggRows.map((r) => {
        const payType = termsMap.get(r.employeeId) ?? "piece"
        const topUps = topUpsMap.get(r.employeeId) ?? 0n

        if (moneyVisible) {
          return {
            employeeId: r.employeeId,
            employeeName: r.employeeName,
            payType,
            entries: r.entries,
            amount: r.amount,
            bonus: r.bonus,
            total: r.total,
            topUps,
          }
        }

        return {
          employeeId: r.employeeId,
          employeeName: r.employeeName,
          payType,
          entries: r.entries,
        }
      })

      const byWorkerTable = toReportTable(byWorkerItems)

      // 2. byTask: aggregated by task
      const byTaskRows = await tx
        .select({
          task: laborEntries.task,
          entries: sql<number>`count(*)::int`,
          quantity: sql<string>`coalesce(sum(${laborEntries.qtyProduced}), 0)::text`,
          total:
            sql<bigint>`coalesce(sum(${laborEntries.amount} + ${laborEntries.bonus}), 0)::bigint`.mapWith(
              BigInt
            ),
        })
        .from(laborEntries)
        .where(and(...approvedConditions))
        .groupBy(laborEntries.task)
        .orderBy(asc(laborEntries.task))
        .limit(2001)

      const byTaskItems = byTaskRows.map((r) => {
        if (moneyVisible) {
          return {
            task: r.task,
            entries: r.entries,
            quantity: r.quantity,
            total: r.total,
          }
        }
        return {
          task: r.task,
          entries: r.entries,
          quantity: r.quantity,
        }
      })

      const byTaskTable = toReportTable(byTaskItems)

      // 3. byWorkerTask: aggregated by employee and task
      const byWorkerTaskRows = await tx
        .select({
          employeeId: laborEntries.employeeId,
          employeeName: employees.name,
          task: laborEntries.task,
          entries: sql<number>`count(*)::int`,
          quantity: sql<string>`coalesce(sum(${laborEntries.qtyProduced}), 0)::text`,
          amount:
            sql<bigint>`coalesce(sum(${laborEntries.amount}), 0)::bigint`.mapWith(
              BigInt
            ),
          bonus:
            sql<bigint>`coalesce(sum(${laborEntries.bonus}), 0)::bigint`.mapWith(
              BigInt
            ),
          total:
            sql<bigint>`coalesce(sum(${laborEntries.amount} + ${laborEntries.bonus}), 0)::bigint`.mapWith(
              BigInt
            ),
        })
        .from(laborEntries)
        .innerJoin(employees, eq(laborEntries.employeeId, employees.id))
        .where(and(...approvedConditions))
        .groupBy(laborEntries.employeeId, employees.name, laborEntries.task)
        .orderBy(asc(employees.name), asc(laborEntries.task))
        .limit(2001)

      const byWorkerTaskItems: WorkerLabourRow[] = byWorkerTaskRows.map((r) => {
        if (moneyVisible) {
          return {
            employeeId: r.employeeId,
            employeeName: r.employeeName,
            task: r.task,
            entries: r.entries,
            quantity: r.quantity,
            amount: r.amount,
            bonus: r.bonus,
            total: r.total,
          }
        }
        return {
          employeeId: r.employeeId,
          employeeName: r.employeeName,
          task: r.task,
          entries: r.entries,
          quantity: r.quantity,
        }
      })

      const byWorkerTaskTable = toReportTable(byWorkerTaskItems)

      // 4. byBatch: entries with source_type = 'operation' mapped to their batch
      const byBatchConditions = [
        eq(laborEntries.tenantId, ctx.tenantId),
        eq(laborEntries.status, "approved"),
        eq(laborEntries.sourceType, "operation"),
        gte(laborEntries.workDate, filter.from),
        lte(laborEntries.workDate, filter.to),
      ]
      if (filter.employeeId) {
        byBatchConditions.push(eq(laborEntries.employeeId, filter.employeeId))
      }
      if (filter.batchId) {
        byBatchConditions.push(eq(productionBatches.id, filter.batchId))
      }
      if (filter.speciesId) {
        byBatchConditions.push(
          eq(productionBatches.speciesId, filter.speciesId)
        )
      }

      const byBatchRows = await tx
        .select({
          batchId: productionBatches.id,
          batchNumber: productionBatches.number,
          entries: sql<number>`count(*)::int`,
          total:
            sql<bigint>`coalesce(sum(${laborEntries.amount} + ${laborEntries.bonus}), 0)::bigint`.mapWith(
              BigInt
            ),
        })
        .from(laborEntries)
        .innerJoin(
          batchOperations,
          eq(laborEntries.sourceId, batchOperations.id)
        )
        .innerJoin(
          productionBatches,
          eq(batchOperations.batchId, productionBatches.id)
        )
        .where(and(...byBatchConditions))
        .groupBy(productionBatches.id, productionBatches.number)
        .orderBy(asc(productionBatches.number))
        .limit(2001)

      const byBatchItems = byBatchRows.map((r) => {
        if (moneyVisible) {
          return {
            batchId: r.batchId,
            batchNumber: r.batchNumber,
            entries: r.entries,
            total: r.total,
          }
        }
        return {
          batchId: r.batchId,
          batchNumber: r.batchNumber,
          entries: r.entries,
        }
      })

      const byBatchTable = toReportTable(byBatchItems)

      // 5. payroll: payroll_months with month in monthsInPeriod
      const months = monthsInPeriod(filter.from, filter.to)
      let payrollTable: ReportTable<{
        month: string
        employeeId: string
        employeeName: string
        status: string
        gross?: bigint
        net?: bigint
      }>

      if (months.length === 0) {
        payrollTable = toReportTable([])
      } else {
        const payrollConditions = [
          eq(payrollMonths.tenantId, ctx.tenantId),
          inArray(payrollMonths.month, months),
        ]
        if (filter.employeeId) {
          payrollConditions.push(
            eq(payrollMonths.employeeId, filter.employeeId)
          )
        }

        const payrollRows = await tx
          .select({
            month: payrollMonths.month,
            employeeId: payrollMonths.employeeId,
            employeeName: employees.name,
            status: payrollMonths.status,
            gross: payrollMonths.gross,
            net: payrollMonths.net,
          })
          .from(payrollMonths)
          .innerJoin(employees, eq(payrollMonths.employeeId, employees.id))
          .where(and(...payrollConditions))
          .orderBy(desc(payrollMonths.month), asc(employees.name))
          .limit(2001)

        const payrollItems = payrollRows.map((r) => {
          if (moneyVisible) {
            return {
              month: r.month,
              employeeId: r.employeeId,
              employeeName: r.employeeName,
              status: r.status,
              gross: r.gross,
              net: r.net,
            }
          }
          return {
            month: r.month,
            employeeId: r.employeeId,
            employeeName: r.employeeName,
            status: r.status,
          }
        })

        payrollTable = toReportTable(payrollItems)
      }

      // 6. balances: calculatePieceBalance(tx, ctx, employeeId) for active employees (<= 500, else truncated)
      const empConditions = [
        eq(employees.tenantId, ctx.tenantId),
        eq(employees.active, true),
      ]
      if (filter.employeeId) {
        empConditions.push(eq(employees.id, filter.employeeId))
      }

      const activeEmployees = await tx
        .select({
          id: employees.id,
          name: employees.name,
        })
        .from(employees)
        .where(and(...empConditions))
        .orderBy(asc(employees.name))
        .limit(501)

      const truncatedBalances = activeEmployees.length > 500
      const employeesToCalculate = activeEmployees.slice(0, 500)

      const balanceItems: Array<{
        employeeId: string
        employeeName: string
        balanceDue?: bigint
      }> = []

      // Same rule as calculatePieceBalance (wages/piece.ts), batched: one query for the
      // approved entries aggregated by employee in SQL and one for the piece payments of piece employees.
      if (moneyVisible && employeesToCalculate.length > 0) {
        const balanceEmpIds = employeesToCalculate.map((e) => e.id)

        // Load pay terms to identify piece-paid employees
        const termsRows = await tx
          .select({
            employeeId: employeePayTerms.employeeId,
            payType: employeePayTerms.payType,
            monthlySalary: employeePayTerms.monthlySalary,
            effectiveFrom: employeePayTerms.effectiveFrom,
          })
          .from(employeePayTerms)
          .where(
            and(
              eq(employeePayTerms.tenantId, ctx.tenantId),
              inArray(employeePayTerms.employeeId, balanceEmpIds)
            )
          )

        const termsByEmp = new Map<string, Array<(typeof termsRows)[number]>>()
        for (const t of termsRows) {
          const list = termsByEmp.get(t.employeeId) ?? []
          list.push(t)
          termsByEmp.set(t.employeeId, list)
        }

        const pieceEmpIds: string[] = []
        for (const emp of employeesToCalculate) {
          const tList = termsByEmp.get(emp.id) ?? []
          const activeTerm = termsOn(tList.map(toTerms), filter.to)
          const payType = activeTerm?.payType ?? "piece"
          if (payType === "piece") {
            pieceEmpIds.push(emp.id)
          }
        }

        const earningsByEmp = new Map<string, bigint>()
        const topUpsByEmp = new Map<string, bigint>()

        if (pieceEmpIds.length > 0) {
          // Aggregate all-time approved entries in SQL (group by employee)
          const balanceAgg = await tx
            .select({
              employeeId: laborEntries.employeeId,
              earnings: sql<bigint>`coalesce(sum(${laborEntries.amount}), 0)::bigint`.mapWith(BigInt),
            })
            .from(laborEntries)
            .where(
              and(
                eq(laborEntries.tenantId, ctx.tenantId),
                eq(laborEntries.status, "approved"),
                inArray(laborEntries.employeeId, pieceEmpIds)
              )
            )
            .groupBy(laborEntries.employeeId)

          for (const row of balanceAgg) {
            earningsByEmp.set(row.employeeId, row.earnings)
          }

          // Top-ups: grouped by employee and workDate for entries with minDaily
          const dailyAgg = await tx
            .select({
              employeeId: laborEntries.employeeId,
              workDate: laborEntries.workDate,
              earned: sql<bigint>`coalesce(sum(${laborEntries.amount}), 0)::bigint`.mapWith(BigInt),
              minDaily: sql<bigint | null>`max(${laborEntries.minDaily})::bigint`.mapWith(BigInt),
            })
            .from(laborEntries)
            .where(
              and(
                eq(laborEntries.tenantId, ctx.tenantId),
                eq(laborEntries.status, "approved"),
                inArray(laborEntries.employeeId, pieceEmpIds),
                sql`${laborEntries.minDaily} is not null`
              )
            )
            .groupBy(laborEntries.employeeId, laborEntries.workDate)

          for (const row of dailyAgg) {
            if (row.minDaily !== null && row.minDaily > row.earned) {
              const diff = row.minDaily - row.earned
              const current = topUpsByEmp.get(row.employeeId) ?? 0n
              topUpsByEmp.set(row.employeeId, current + diff)
            }
          }
        }

        const reversedIds = await getReversedPaymentIds(tx)
        const piecePayments = pieceEmpIds.length > 0
          ? await tx
              .select({
                id: wagePayments.id,
                employeeId: wagePayments.employeeId,
                kind: wagePayments.kind,
                amount: wagePayments.amount,
                reversesId: wagePayments.reversesId,
              })
              .from(wagePayments)
              .where(
                and(
                  eq(wagePayments.tenantId, ctx.tenantId),
                  eq(wagePayments.targetType, "piece"),
                  inArray(wagePayments.employeeId, pieceEmpIds)
                )
              )
          : []

        const paidByEmp = new Map<
          string,
          { advances: bigint; payments: bigint }
        >()
        for (const p of piecePayments) {
          if (p.reversesId !== null || reversedIds.has(p.id)) continue
          const cur = paidByEmp.get(p.employeeId) ?? {
            advances: 0n,
            payments: 0n,
          }
          if (p.kind === "advance") cur.advances += p.amount
          else if (p.kind === "payment") cur.payments += p.amount
          paidByEmp.set(p.employeeId, cur)
        }

        const pieceEmpIdSet = new Set(pieceEmpIds)
        for (const emp of employeesToCalculate) {
          if (!pieceEmpIdSet.has(emp.id)) {
            balanceItems.push({
              employeeId: emp.id,
              employeeName: emp.name,
            })
            continue
          }
          const earnings = earningsByEmp.get(emp.id) ?? 0n
          const topUps = topUpsByEmp.get(emp.id) ?? 0n
          const paid = paidByEmp.get(emp.id) ?? { advances: 0n, payments: 0n }
          balanceItems.push({
            employeeId: emp.id,
            employeeName: emp.name,
            balanceDue: pieceBalance({
              earnings,
              topUps,
              advances: paid.advances,
              payments: paid.payments,
            }),
          })
        }
      } else {
        for (const emp of employeesToCalculate) {
          balanceItems.push({ employeeId: emp.id, employeeName: emp.name })
        }
      }

      const balancesTable: ReportTable<{
        employeeId: string
        employeeName: string
        balanceDue?: bigint
      }> = {
        rows: balanceItems,
        truncated: truncatedBalances,
      }

      // 7. pendingApproval: draft entries counted in pendingApproval only
      const draftConditions = [
        eq(laborEntries.tenantId, ctx.tenantId),
        eq(laborEntries.status, "draft"),
        gte(laborEntries.workDate, filter.from),
        lte(laborEntries.workDate, filter.to),
      ]
      if (filter.employeeId) {
        draftConditions.push(eq(laborEntries.employeeId, filter.employeeId))
      }

      const [draftAgg] = await tx
        .select({
          entries: sql<number>`count(*)::int`,
          total:
            sql<bigint>`coalesce(sum(${laborEntries.amount} + ${laborEntries.bonus}), 0)::bigint`.mapWith(
              BigInt
            ),
        })
        .from(laborEntries)
        .where(and(...draftConditions))

      const pendingApproval: { entries: number; total?: bigint } = {
        entries: draftAgg?.entries ?? 0,
        ...(moneyVisible ? { total: draftAgg?.total ?? 0n } : {}),
      }

      return {
        moneyVisible,
        byWorker: byWorkerTable,
        byTask: byTaskTable,
        byWorkerTask: byWorkerTaskTable,
        byBatch: byBatchTable,
        payroll: payrollTable,
        balances: balancesTable,
        pendingApproval,
      }
    }
  )
}
