import { useI18n } from "@workspace/i18n/react"
import { Card } from "@workspace/ui/components/card"
import { Skeleton } from "@workspace/ui/components/skeleton"

import { KpiTile } from "@/components/reports/kpi-tile"
import { formatReportCell } from "@/lib/report-format"
import type { DashboardDataDto } from "@/server/dashboard"

export type KpiRowProps = {
  data?: DashboardDataDto | null
  loading?: boolean
}

export function KpiRow({ data, loading }: KpiRowProps) {
  const { t, locale } = useI18n()

  if (loading) {
    return (
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, idx) => (
          <Card key={idx} className="p-4 flex flex-col gap-2">
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="h-8 w-32" />
            <Skeleton className="h-3.5 w-40" />
          </Card>
        ))}
      </div>
    )
  }

  if (!data) {
    return null
  }

  const tiles = []

  // 1. Production today (reports.view.production or batch.create)
  if (data.productionToday) {
    tiles.push(
      <KpiTile
        key="production-today"
        label={t("dashboard.kpi.productionToday")}
        value={`${formatReportCell("int", data.productionToday.filledGood, locale)} / ${formatReportCell("int", data.productionToday.sown, locale)}`}
        hint={`${t("dashboard.kpi.filled")} / ${t("dashboard.kpi.sown")}`}
      />,
    )
  }

  // 2. Batches growing + ready (reports.view.production)
  if (data.batchesByStatus) {
    const totalGrowingAndReady =
      data.batchesByStatus.growing + data.batchesByStatus.ready
    tiles.push(
      <KpiTile
        key="batches-status"
        label={t("dashboard.kpi.batchesByStatus")}
        value={formatReportCell("int", totalGrowingAndReady, locale)}
        hint={`${data.batchesByStatus.growing} ${t("production.batches.statuses.growing").toLowerCase()}, ${data.batchesByStatus.ready} ${t("production.batches.statuses.ready").toLowerCase()}`}
      />,
    )
  }

  // 3. Orders to deliver (sales.create or reports.view.sales)
  if (data.ordersToDeliver) {
    tiles.push(
      <KpiTile
        key="orders-to-deliver"
        label={t("dashboard.kpi.ordersToDeliver")}
        value={formatReportCell("int", data.ordersToDeliver.count, locale)}
        hint={`${formatReportCell("int", data.ordersToDeliver.remainingQty, locale)} ${t("dashboard.kpi.remainingPlants")}`}
      />,
    )
  }

  // 4. Sales month (reports.view.sales)
  if (data.salesMonth) {
    let vsPrev = ""
    try {
      const prev = BigInt(data.salesMonth.previousRevenue)
      const curr = BigInt(data.salesMonth.revenue)
      if (prev > 0n) {
        const pct = Number(((curr - prev) * 10000n) / prev) / 100
        const sign = pct >= 0 ? "+" : ""
        vsPrev = `${sign}${pct.toFixed(1).replace(".", ",")}\u00A0% ${t("dashboard.kpi.vsPreviousMonth")}`
      } else if (curr > 0n) {
        vsPrev = `+100\u00A0% ${t("dashboard.kpi.vsPreviousMonth")}`
      } else {
        vsPrev = `0\u00A0% ${t("dashboard.kpi.vsPreviousMonth")}`
      }
    } catch {
      vsPrev = t("dashboard.kpi.vsPreviousMonth")
    }

    tiles.push(
      <KpiTile
        key="sales-month"
        label={t("dashboard.kpi.salesMonth")}
        value={formatReportCell("money", data.salesMonth.revenue, locale)}
        hint={vsPrev}
      />,
    )
  }

  // 5. Receivables (reports.view.finance)
  if (data.receivables) {
    const overdueHint =
      data.receivables.overdueCount > 0 ? (
        <span className="text-destructive font-semibold">
          {data.receivables.overdueCount} {t("dashboard.kpi.overdueInvoices")}
        </span>
      ) : (
        <span>
          0 {t("dashboard.kpi.overdueInvoices")}
        </span>
      )

    tiles.push(
      <KpiTile
        key="receivables"
        label={t("dashboard.kpi.receivables")}
        value={formatReportCell("money", data.receivables.balance, locale)}
        hint={overdueHint}
      />,
    )
  }

  if (tiles.length === 0) {
    return null
  }

  return (
    <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
      {tiles}
    </div>
  )
}
