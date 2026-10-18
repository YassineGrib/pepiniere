import * as React from "react"
import { AlertCircle, Loader2 } from "lucide-react"
import { Link } from "@tanstack/react-router"

import { Badge } from "@workspace/ui/components/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@workspace/ui/components/card"
import { rateBp, type ReportFilter } from "@workspace/domain"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { formatReportCell } from "@/lib/report-format"
import {
  getProductionReportFn,
  type ProductionBatchRow,
  type ProductionDayRow,
  type ProductionReportDto,
  type ProductionSpeciesRow,
} from "@/server/reports"
import { BarChartCard } from "./bar-chart-card"
import { KpiTile } from "./kpi-tile"
import { ReportTable, type ReportColumn } from "./report-table"

export type ProductionReportProps = {
  filter: ReportFilter
  onError?: (err: unknown) => void
}

export function ProductionReportView({ filter, onError }: ProductionReportProps) {
  const { t, locale } = useI18n()
  const [data, setData] = React.useState<ProductionReportDto | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)

  const loadData = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await getProductionReportFn({
        data: {
          from: filter.from,
          to: filter.to,
          speciesId: filter.speciesId,
          batchId: filter.batchId,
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
  }, [filter.from, filter.to, filter.speciesId, filter.batchId, onError])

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

  const batchRows = data.batches?.rows ?? []
  const dayRows = data.days?.rows ?? []
  const statuses = data.statuses ?? []
  const lossCauses = data.lossCauses ?? []

  // Aggregate totals for KPIs
  const totalSown = batchRows.reduce((acc, b) => acc + (b.sown ?? 0), 0)
  const totalHealthy = batchRows.reduce((acc, b) => acc + (b.healthy ?? 0), 0)
  const totalGerminated = batchRows.reduce(
    (acc, b) => acc + (b.germinated ?? 0),
    0
  )
  const germinationBp = totalSown > 0 ? rateBp(totalGerminated, totalSown) : null
  const yieldBp = totalSown > 0 ? rateBp(totalHealthy, totalSown) : null

  // 1. Batches columns
  const batchColumns: ReportColumn<ProductionBatchRow>[] = [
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
    {
      key: "speciesNameFr",
      header: "reports.columns.species",
      kind: "text",
      render: (row) => (locale === "ar" ? row.speciesNameAr : row.speciesNameFr),
    },
    {
      key: "status",
      header: "reports.columns.status",
      kind: "text",
      render: (row) => (
        <Badge variant="outline">
          {t(`production.batches.statuses.${row.status}` as MessageKey)}
        </Badge>
      ),
    },
    { key: "plannedSachets", header: "reports.columns.planned", kind: "int" },
    { key: "filledGood", header: "reports.columns.filledGood", kind: "int" },
    { key: "filledDamaged", header: "reports.columns.filledDamaged", kind: "int" },
    { key: "sown", header: "reports.columns.sown", kind: "int" },
    { key: "resown", header: "reports.columns.resown", kind: "int" },
    { key: "germinated", header: "reports.columns.germinated", kind: "int" },
    { key: "germinationBp", header: "reports.columns.germinationRate", kind: "rate" },
    { key: "healthy", header: "reports.columns.healthy", kind: "int" },
    { key: "yieldBp", header: "reports.columns.yieldRate", kind: "rate" },
    { key: "readyIn", header: "reports.columns.readyIn", kind: "int" },
    { key: "onHand", header: "reports.columns.onHand", kind: "int" },
  ]

  // 2. Days columns
  const dayColumns: ReportColumn<ProductionDayRow>[] = [
    { key: "date", header: "reports.columns.date", kind: "date" },
    { key: "filledGood", header: "reports.columns.filledGood", kind: "int" },
    { key: "filledDamaged", header: "reports.columns.filledDamaged", kind: "int" },
    { key: "sown", header: "reports.columns.sown", kind: "int" },
  ]

  // 3. Species columns
  const speciesColumns: ReportColumn<ProductionSpeciesRow>[] = [
    {
      key: "speciesNameFr",
      header: "reports.columns.species",
      kind: "text",
      render: (row) => (locale === "ar" ? row.speciesNameAr : row.speciesNameFr),
    },
    { key: "batches", header: "reports.columns.batch", kind: "int" },
    { key: "planned", header: "reports.columns.planned", kind: "int" },
    { key: "sown", header: "reports.columns.sown", kind: "int" },
    { key: "germinated", header: "reports.columns.germinated", kind: "int" },
    { key: "germinationBp", header: "reports.columns.germinationRate", kind: "rate" },
    { key: "healthy", header: "reports.columns.healthy", kind: "int" },
    { key: "yieldBp", header: "reports.columns.yieldRate", kind: "rate" },
    { key: "readyIn", header: "reports.columns.readyIn", kind: "int" },
  ]

  // 4. Late batches columns
  const lateColumns: ReportColumn<ProductionBatchRow>[] = [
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
    {
      key: "speciesNameFr",
      header: "reports.columns.species",
      kind: "text",
      render: (row) => (locale === "ar" ? row.speciesNameAr : row.speciesNameFr),
    },
    {
      key: "status",
      header: "reports.columns.status",
      kind: "text",
      render: (row) => (
        <Badge variant="outline">
          {t(`production.batches.statuses.${row.status}` as MessageKey)}
        </Badge>
      ),
    },
    { key: "expectedReadyDate", header: "reports.columns.expectedDate", kind: "date" },
    {
      key: "lateDays",
      header: "reports.columns.lateDays",
      kind: "int",
      render: (row) =>
        row.lateDays !== null ? (
          <span className="font-semibold text-destructive">{row.lateDays}</span>
        ) : (
          "—"
        ),
    },
  ]

  // 5. Losses columns
  const lossColumns: ReportColumn<(typeof lossCauses)[number]>[] = [
    {
      key: "cause",
      header: "reports.columns.cause",
      kind: "text",
      render: (row) => t(`quality.lossCauses.${row.cause}` as MessageKey),
    },
    {
      key: "source",
      header: "reports.columns.source",
      kind: "text",
      render: (row) => t(`reports.lossSources.${row.source}` as MessageKey),
    },
    { key: "qty", header: "reports.columns.qty", kind: "int" },
  ]

  return (
    <div className="space-y-6">
      {/* KPI Tiles */}
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <KpiTile
          label={t("reports.columns.sown")}
          value={formatReportCell("int", totalSown, locale)}
        />
        <KpiTile
          label={t("reports.columns.healthy")}
          value={formatReportCell("int", totalHealthy, locale)}
          tone="success"
        />
        <KpiTile
          label={t("reports.columns.germinationRate")}
          value={formatReportCell("rate", germinationBp, locale)}
        />
        <KpiTile
          label={t("reports.columns.yieldRate")}
          value={formatReportCell("rate", yieldBp, locale)}
          tone="success"
        />
      </div>

      {/* Chart: sachets per day */}
      <BarChartCard
        title={t("reports.sections.productionDays")}
        data={dayRows}
        xKey="date"
        series={[
          {
            key: "filledGood",
            label: t("reports.columns.filledGood"),
            kind: "int",
            color: "hsl(var(--chart-1))",
          },
          {
            key: "sown",
            label: t("reports.columns.sown"),
            kind: "int",
            color: "hsl(var(--chart-2))",
          },
        ]}
        formatX={(val) => formatReportCell("date", val, locale)}
      />

      {/* Batches Table */}
      <ReportTable
        titleKey="reports.sections.productionBatches"
        columns={batchColumns}
        table={data.batches ?? { rows: [], truncated: false }}
        fileStem={{ group: "production", section: "batches" }}
        filter={data.filter ?? filter}
      />

      {/* Days Table */}
      <ReportTable
        titleKey="reports.sections.productionDays"
        columns={dayColumns}
        table={data.days ?? { rows: [], truncated: false }}
        fileStem={{ group: "production", section: "days" }}
        filter={data.filter ?? filter}
      />

      {/* Species Table */}
      <ReportTable
        titleKey="reports.sections.productionSpecies"
        columns={speciesColumns}
        table={data.species ?? { rows: [], truncated: false }}
        fileStem={{ group: "production", section: "species" }}
        filter={data.filter ?? filter}
      />

      {/* Late Batches Table */}
      <ReportTable
        titleKey="reports.sections.productionLate"
        columns={lateColumns}
        table={data.late ?? { rows: [], truncated: false }}
        fileStem={{ group: "production", section: "late" }}
        filter={data.filter ?? filter}
      />

      {/* Batches by Status */}
      <Card>
        <CardHeader>
          <CardTitle>{t("dashboard.kpi.batchesByStatus")}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-3">
            {statuses.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("reports.empty")}</p>
            ) : null}
            {statuses.map((s) => (
              <Link
                key={s.status}
                to="/production/batches"
                search={{ status: s.status }}
                className="flex items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-xs transition-colors hover:bg-accent"
              >
                <Badge variant="outline">
                  {t(`production.batches.statuses.${s.status}` as MessageKey)}
                </Badge>
                <span className="font-mono font-bold text-foreground">
                  {s.count}
                </span>
              </Link>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Losses Causes Table */}
      <ReportTable
        titleKey="reports.sections.productionLosses"
        columns={lossColumns}
        table={{ rows: lossCauses }}
        fileStem={{ group: "production", section: "losses" }}
        filter={data.filter ?? filter}
      />
    </div>
  )
}
