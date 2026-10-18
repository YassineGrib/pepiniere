import * as React from "react"
import { AlertCircle, Clock, Loader2 } from "lucide-react"
import { Link } from "@tanstack/react-router"

import { Card } from "@workspace/ui/components/card"
import type { ReportFilter } from "@workspace/domain"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { formatReportCell } from "@/lib/report-format"
import {
  getWorkersReportFn,
  type WorkerLabourRowDto,
  type WorkersReportDto,
} from "@/server/reports"
import { ReportTable, type ReportColumn } from "./report-table"

export type WorkersReportProps = {
  filter: ReportFilter
  onError?: (err: unknown) => void
}

export function WorkersReportView({ filter, onError }: WorkersReportProps) {
  const { t, locale } = useI18n()
  const [data, setData] = React.useState<WorkersReportDto | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)

  const loadData = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await getWorkersReportFn({
        data: {
          from: filter.from,
          to: filter.to,
          employeeId: filter.employeeId,
        },
      })
      setData(res)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setError(msg)
      onError?.(err)
    } finally {
      setLoading(false)
    }
  }, [filter.from, filter.to, filter.employeeId, onError])

  React.useEffect(() => {
    void loadData()
  }, [loadData])

  if (loading) {
    return (
      <div className="flex min-h-[300px] items-center justify-center">
        <Loader2 className="size-8 animate-spin text-muted-foreground" />
      </div>
    )
  }

  if (error || !data) {
    return (
      <Card className="p-8 text-center">
        <AlertCircle className="mx-auto mb-2 size-8 text-destructive" />
        <p className="text-sm text-destructive">{error ?? t("reports.empty")}</p>
      </Card>
    )
  }

  // 1. By Worker columns
  const byWorkerColumns: ReportColumn<WorkersReportDto["byWorker"]["rows"][number]>[] = [
    { key: "employeeName", header: "reports.columns.worker", kind: "text" },
    {
      key: "payType",
      header: "reports.columns.type",
      kind: "text",
      render: (row) => t(`wages.payTypes.${row.payType}` as MessageKey),
    },
    { key: "entries", header: "reports.columns.entries", kind: "int" },
    { key: "amount", header: "reports.columns.amount", kind: "money" },
    { key: "bonus", header: "reports.columns.bonus", kind: "money" },
    { key: "total", header: "reports.columns.total", kind: "money" },
    { key: "topUps", header: "reports.columns.topUps", kind: "money" },
  ]

  // 2. By Task columns
  const byTaskColumns: ReportColumn<WorkersReportDto["byTask"]["rows"][number]>[] = [
    { key: "task", header: "reports.columns.task", kind: "text" },
    { key: "entries", header: "reports.columns.entries", kind: "int" },
    { key: "quantity", header: "reports.columns.quantity", kind: "decimal" },
    { key: "total", header: "reports.columns.total", kind: "money" },
  ]

  // 3. Worker x Task columns
  const byWorkerTaskColumns: ReportColumn<WorkerLabourRowDto>[] = [
    { key: "employeeName", header: "reports.columns.worker", kind: "text" },
    { key: "task", header: "reports.columns.task", kind: "text" },
    { key: "entries", header: "reports.columns.entries", kind: "int" },
    { key: "quantity", header: "reports.columns.quantity", kind: "decimal" },
    { key: "amount", header: "reports.columns.amount", kind: "money" },
    { key: "bonus", header: "reports.columns.bonus", kind: "money" },
    { key: "total", header: "reports.columns.total", kind: "money" },
  ]

  // 4. By Batch columns
  const byBatchColumns: ReportColumn<WorkersReportDto["byBatch"]["rows"][number]>[] = [
    {
      key: "batchNumber",
      header: "reports.columns.batch",
      kind: "text",
      render: (row) => (
        <Link
          to="/production/batches/$id"
          params={{ id: row.batchId }}
          className="font-medium underline hover:text-primary"
        >
          {row.batchNumber}
        </Link>
      ),
    },
    { key: "entries", header: "reports.columns.entries", kind: "int" },
    { key: "total", header: "reports.columns.total", kind: "money" },
  ]

  // 5. Payroll months columns
  const payrollColumns: ReportColumn<WorkersReportDto["payroll"]["rows"][number]>[] = [
    { key: "month", header: "reports.columns.month", kind: "text" },
    { key: "employeeName", header: "reports.columns.worker", kind: "text" },
    { key: "status", header: "reports.columns.status", kind: "text" },
    { key: "gross", header: "reports.columns.gross", kind: "money" },
    { key: "net", header: "reports.columns.net", kind: "money" },
  ]

  // 6. Balances due columns
  const balanceColumns: ReportColumn<WorkersReportDto["balances"]["rows"][number]>[] = [
    { key: "employeeName", header: "reports.columns.worker", kind: "text" },
    { key: "balanceDue", header: "reports.columns.balanceDue", kind: "money" },
  ]

  return (
    <div className="space-y-6">
      {/* Pending approval note */}
      {(data.pendingApproval?.entries ?? 0) > 0 ? (
        <div className="flex items-center justify-between rounded-lg border bg-muted/40 p-4 text-sm">
          <div className="flex items-center gap-2">
            <Clock className="size-4 text-amber-500" />
            <span className="text-muted-foreground">
              {t("reports.pendingLabour", { count: data.pendingApproval.entries })}
            </span>
          </div>
          {data.moneyVisible && data.pendingApproval?.total ? (
            <span className="font-mono font-medium text-foreground">
              {formatReportCell("money", data.pendingApproval.total, locale)}
            </span>
          ) : null}
        </div>
      ) : null}

      {/* Main-d'œuvre par ouvrier */}
      <ReportTable
        titleKey="reports.sections.workersByWorker"
        columns={byWorkerColumns}
        table={data.byWorker}
        fileStem={{ group: "workers", section: "by-worker" }}
        filter={data.filter ?? filter}
      />

      {/* Main-d'œuvre par tâche */}
      <ReportTable
        titleKey="reports.sections.workersByTask"
        columns={byTaskColumns}
        table={data.byTask}
        fileStem={{ group: "workers", section: "by-task" }}
        filter={data.filter ?? filter}
      />

      {/* Main-d'œuvre par ouvrier et tâche */}
      <ReportTable
        titleKey="reports.sections.workersWorkerTask"
        columns={byWorkerTaskColumns}
        table={data.byWorkerTask}
        fileStem={{ group: "workers", section: "worker-task" }}
        filter={data.filter ?? filter}
      />

      {/* Coût de main-d'œuvre par lot */}
      <ReportTable
        titleKey="reports.sections.workersByBatch"
        columns={byBatchColumns}
        table={data.byBatch}
        fileStem={{ group: "workers", section: "by-batch" }}
        filter={data.filter ?? filter}
      />

      {/* Bulletins de paie mensuels */}
      <ReportTable
        titleKey="reports.sections.workersPayroll"
        columns={payrollColumns}
        table={data.payroll}
        fileStem={{ group: "workers", section: "payroll" }}
        filter={data.filter ?? filter}
      />

      {/* Soldes dus aux ouvriers */}
      <ReportTable
        titleKey="reports.sections.workersBalances"
        columns={balanceColumns}
        table={data.balances}
        fileStem={{ group: "workers", section: "balances" }}
        filter={data.filter ?? filter}
      />
    </div>
  )
}
