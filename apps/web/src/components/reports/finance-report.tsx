import * as React from "react"
import { AlertCircle, Loader2 } from "lucide-react"
import { Link } from "@tanstack/react-router"

import { Badge } from "@workspace/ui/components/badge"
import { Card } from "@workspace/ui/components/card"
import { can, type ReportFilter } from "@workspace/domain"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { formatReportCell } from "@/lib/report-format"
import {
  getAgronomyReportFn,
  getFinanceReportFn,
  getSalesReportFn,
  type AgronomyReportDto,
  type BatchCostRowDto,
  type FinanceReportDto,
  type SalesReportDto,
} from "@/server/reports"
import { BarChartCard } from "./bar-chart-card"
import { KpiTile } from "./kpi-tile"
import { ReportTable, type ReportColumn } from "./report-table"

export type FinanceReportProps = {
  filter: ReportFilter
  viewerPermissions: readonly string[]
  onError?: (err: unknown) => void
}

export function FinanceReportView({
  filter,
  viewerPermissions,
  onError,
}: FinanceReportProps) {
  const { t, locale } = useI18n()

  const canViewFinance = can(viewerPermissions, "reports.view.finance")
  const canViewSales = can(viewerPermissions, "reports.view.sales") || canViewFinance
  const canViewAgronomy = can(viewerPermissions, "reports.view.agronomy")

  const [financeData, setFinanceData] = React.useState<FinanceReportDto | null>(null)
  const [salesData, setSalesData] = React.useState<SalesReportDto | null>(null)
  const [agronomyData, setAgronomyData] = React.useState<AgronomyReportDto | null>(null)

  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)

  const loadData = React.useCallback(async () => {
    setLoading(true)
    setError(null)

    try {
      const promises: Promise<unknown>[] = []

      if (canViewFinance) {
        promises.push(
          getFinanceReportFn({
            data: {
              from: filter.from,
              to: filter.to,
              speciesId: filter.speciesId,
              batchId: filter.batchId,
              customerId: filter.customerId,
            },
          }).then(setFinanceData)
        )
      }

      if (canViewSales) {
        promises.push(
          getSalesReportFn({
            data: {
              from: filter.from,
              to: filter.to,
              speciesId: filter.speciesId,
              batchId: filter.batchId,
              customerId: filter.customerId,
            },
          }).then(setSalesData)
        )
      }

      if (canViewAgronomy) {
        promises.push(
          getAgronomyReportFn({
            data: {
              from: filter.from,
              to: filter.to,
              speciesId: filter.speciesId,
              batchId: filter.batchId,
            },
          }).then(setAgronomyData)
        )
      }

      await Promise.all(promises)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setError(msg)
      onError?.(err)
    } finally {
      setLoading(false)
    }
  }, [
    canViewFinance,
    canViewSales,
    canViewAgronomy,
    filter.from,
    filter.to,
    filter.speciesId,
    filter.batchId,
    filter.customerId,
    onError,
  ])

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

  if (error) {
    return (
      <Card className="p-8 text-center">
        <AlertCircle className="mx-auto mb-2 size-8 text-destructive" />
        <p className="text-sm text-destructive">{error}</p>
      </Card>
    )
  }

  // ---------------------------------------------------------------------------
  // Columns Definition
  // ---------------------------------------------------------------------------

  // Finance: Batch Costs
  const batchCostColumns: ReportColumn<BatchCostRowDto>[] = [
    {
      key: "batchNumber",
      header: "reports.columns.batch",
      kind: "text",
      render: (row) => (
        <Link
          to="/production/batches/$id"
          params={{ id: row.batchId }}
          search={{ tab: "costs" }}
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
    {
      key: "components.materials",
      header: "costs.components.materials",
      kind: "money",
      render: (row) => formatReportCell("money", row.components.materials, locale),
      exportValue: (row) => row.components.materials,
    },
    {
      key: "components.care_materials",
      header: "costs.components.care_materials",
      kind: "money",
      render: (row) => formatReportCell("money", row.components.care_materials, locale),
      exportValue: (row) => row.components.care_materials,
    },
    {
      key: "components.labour",
      header: "costs.components.labour",
      kind: "money",
      render: (row) => formatReportCell("money", row.components.labour, locale),
      exportValue: (row) => row.components.labour,
    },
    {
      key: "components.care_labour",
      header: "costs.components.care_labour",
      kind: "money",
      render: (row) => formatReportCell("money", row.components.care_labour, locale),
      exportValue: (row) => row.components.care_labour,
    },
    {
      key: "components.upstream_labour",
      header: "costs.components.upstream_labour",
      kind: "money",
      render: (row) => formatReportCell("money", row.components.upstream_labour, locale),
      exportValue: (row) => row.components.upstream_labour,
    },
    {
      key: "components.overhead",
      header: "costs.components.overhead",
      kind: "money",
      render: (row) => formatReportCell("money", row.components.overhead, locale),
      exportValue: (row) => row.components.overhead,
    },
    { key: "total", header: "reports.columns.total", kind: "money" },
    { key: "perSownSachet", header: "reports.columns.perSownSachet", kind: "money" },
    { key: "perHealthy", header: "reports.columns.perHealthy", kind: "money" },
    {
      key: "final",
      header: "reports.columns.final",
      kind: "text",
      render: (row) =>
        row.final ? (
          <Badge variant="secondary">{t("reports.columns.final")}</Badge>
        ) : null,
    },
  ]

  // Finance: Species Costs
  const speciesCostColumns: ReportColumn<
    NonNullable<typeof financeData>["speciesCosts"]["rows"][number]
  >[] = [
    {
      key: "speciesNameFr",
      header: "reports.columns.species",
      kind: "text",
      render: (row) => (locale === "ar" ? row.speciesNameAr : row.speciesNameFr),
    },
    { key: "batches", header: "reports.columns.batch", kind: "int" },
    { key: "batchesWithHealthy", header: "reports.columns.healthy", kind: "int" },
    { key: "total", header: "reports.columns.total", kind: "money" },
    { key: "healthy", header: "reports.columns.healthy", kind: "int" },
    { key: "perHealthy", header: "reports.columns.perHealthy", kind: "money" },
  ]

  // Finance: Overhead by category
  const overheadCatColumns: ReportColumn<
    NonNullable<typeof financeData>["overheadByCategory"]["rows"][number]
  >[] = [
    { key: "month", header: "reports.columns.month", kind: "text" },
    {
      key: "category",
      header: "reports.columns.category",
      kind: "text",
      render: (row) => t(`costs.categories.${row.category}` as MessageKey),
    },
    { key: "net", header: "reports.columns.net", kind: "money" },
  ]

  // Finance: Overhead months
  const overheadMonthColumns: ReportColumn<
    NonNullable<typeof financeData>["overheadMonths"]["rows"][number]
  >[] = [
    { key: "month", header: "reports.columns.month", kind: "text" },
    {
      key: "status",
      header: "reports.columns.status",
      kind: "text",
      render: (row) => (
        <Badge variant="outline">
          {t(`reports.overheadStatus.${row.status}` as MessageKey)}
        </Badge>
      ),
    },
    { key: "pool", header: "reports.columns.pool", kind: "money" },
    { key: "allocated", header: "reports.columns.allocated", kind: "money" },
    { key: "unallocated", header: "reports.columns.unallocated", kind: "money" },
  ]

  // Finance: Receivables
  const receivablesColumns: ReportColumn<
    NonNullable<typeof financeData>["receivables"]["rows"][number]
  >[] = [
    { key: "customerName", header: "reports.columns.customer", kind: "text" },
    { key: "d0_30", header: "reports.ageing.d0_30", kind: "money" },
    { key: "d31_60", header: "reports.ageing.d31_60", kind: "money" },
    { key: "d61_90", header: "reports.ageing.d61_90", kind: "money" },
    { key: "d90_plus", header: "reports.ageing.d90_plus", kind: "money" },
    { key: "credits", header: "reports.columns.credits", kind: "money" },
    { key: "balance", header: "reports.columns.balance", kind: "money" },
    { key: "overdueCount", header: "reports.columns.overdueCount", kind: "int" },
  ]

  // Sales: Customers
  const salesCustomerColumns: ReportColumn<
    NonNullable<typeof salesData>["byCustomer"]["rows"][number]
  >[] = [
    { key: "customerName", header: "reports.columns.customer", kind: "text" },
    {
      key: "segment",
      header: "reports.columns.segment",
      kind: "text",
      render: (row) => t(`sales.segments.${row.segment}` as MessageKey),
    },
    { key: "ordered", header: "reports.columns.ordered", kind: "int" },
    { key: "dispatched", header: "reports.columns.dispatched", kind: "int" },
    { key: "returned", header: "reports.columns.returned", kind: "int" },
    { key: "netQty", header: "reports.columns.netQty", kind: "int" },
    { key: "revenue", header: "reports.columns.revenue", kind: "money" },
    { key: "costOfSales", header: "reports.columns.costOfSales", kind: "money" },
    { key: "margin", header: "reports.columns.margin", kind: "money" },
    { key: "marginBp", header: "reports.columns.marginRate", kind: "rate" },
  ]

  // Sales: Species
  const salesSpeciesColumns: ReportColumn<
    NonNullable<typeof salesData>["bySpecies"]["rows"][number]
  >[] = [
    {
      key: "speciesNameFr",
      header: "reports.columns.species",
      kind: "text",
      render: (row) => (locale === "ar" ? row.speciesNameAr : row.speciesNameFr),
    },
    { key: "ordered", header: "reports.columns.ordered", kind: "int" },
    { key: "dispatched", header: "reports.columns.dispatched", kind: "int" },
    { key: "returned", header: "reports.columns.returned", kind: "int" },
    { key: "netQty", header: "reports.columns.netQty", kind: "int" },
    { key: "revenue", header: "reports.columns.revenue", kind: "money" },
    { key: "costOfSales", header: "reports.columns.costOfSales", kind: "money" },
    { key: "margin", header: "reports.columns.margin", kind: "money" },
    { key: "marginBp", header: "reports.columns.marginRate", kind: "rate" },
  ]

  // Sales: Batches
  const salesBatchColumns: ReportColumn<
    NonNullable<typeof salesData>["byBatch"]["rows"][number]
  >[] = [
    { key: "batchNumber", header: "reports.columns.batch", kind: "text" },
    {
      key: "speciesNameFr",
      header: "reports.columns.species",
      kind: "text",
      render: (row) => (locale === "ar" ? row.speciesNameAr : row.speciesNameFr),
    },
    { key: "ordered", header: "reports.columns.ordered", kind: "int" },
    { key: "dispatched", header: "reports.columns.dispatched", kind: "int" },
    { key: "returned", header: "reports.columns.returned", kind: "int" },
    { key: "netQty", header: "reports.columns.netQty", kind: "int" },
    { key: "revenue", header: "reports.columns.revenue", kind: "money" },
    { key: "costOfSales", header: "reports.columns.costOfSales", kind: "money" },
    { key: "margin", header: "reports.columns.margin", kind: "money" },
    { key: "marginBp", header: "reports.columns.marginRate", kind: "rate" },
  ]

  // Sales: Orders
  const salesOrderColumns: ReportColumn<
    NonNullable<typeof salesData>["orders"]["rows"][number]
  >[] = [
    { key: "number", header: "reports.columns.order", kind: "text" },
    { key: "customerName", header: "reports.columns.customer", kind: "text" },
    { key: "orderDate", header: "reports.columns.orderDate", kind: "date" },
    {
      key: "status",
      header: "reports.columns.status",
      kind: "text",
      render: (row) => (
        <Badge variant="outline">
          {t(`sales.orderStatuses.${row.status}` as MessageKey)}
        </Badge>
      ),
    },
    { key: "qty", header: "reports.columns.quantity", kind: "int" },
    { key: "dispatched", header: "reports.columns.dispatched", kind: "int" },
    { key: "remaining", header: "reports.columns.remaining", kind: "int" },
    { key: "total", header: "reports.columns.total", kind: "money" },
  ]

  // Agronomy: Germination
  const agronomyGerminationColumns: ReportColumn<
    NonNullable<typeof agronomyData>["germination"]["rows"][number]
  >[] = [
    { key: "batchNumber", header: "reports.columns.batch", kind: "text" },
    {
      key: "speciesNameFr",
      header: "reports.columns.species",
      kind: "text",
      render: (row) => (locale === "ar" ? row.speciesNameAr : row.speciesNameFr),
    },
    { key: "sown", header: "reports.columns.sown", kind: "int" },
    { key: "germinated", header: "reports.columns.germinated", kind: "int" },
    { key: "germinationBp", header: "reports.columns.germinationRate", kind: "rate" },
    { key: "healthy", header: "reports.columns.healthy", kind: "int" },
    { key: "yieldBp", header: "reports.columns.yieldRate", kind: "rate" },
    { key: "lossBp", header: "reports.columns.lossRate", kind: "rate" },
  ]

  // Agronomy: Care
  const agronomyCareColumns: ReportColumn<
    NonNullable<typeof agronomyData>["care"]["rows"][number]
  >[] = [
    {
      key: "type",
      header: "reports.columns.type",
      kind: "text",
      render: (row) => t(`care.types.${row.type}` as MessageKey),
    },
    { key: "done", header: "reports.columns.done", kind: "int" },
    { key: "skipped", header: "reports.columns.skipped", kind: "int" },
    { key: "late", header: "reports.columns.late", kind: "int" },
    { key: "upcoming", header: "reports.columns.upcoming", kind: "int" },
    { key: "completionBp", header: "reports.columns.completionRate", kind: "rate" },
  ]

  // Agronomy: Losses
  const agronomyLossColumns: ReportColumn<
    NonNullable<typeof agronomyData>["losses"][number]
  >[] = [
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

  // Agronomy: Ready and Expected
  const agronomyReadyColumns: ReportColumn<
    NonNullable<typeof agronomyData>["readyAndExpected"]["rows"][number]
  >[] = [
    {
      key: "speciesNameFr",
      header: "reports.columns.species",
      kind: "text",
      render: (row) => (locale === "ar" ? row.speciesNameAr : row.speciesNameFr),
    },
    { key: "onHand", header: "reports.columns.onHand", kind: "int" },
    { key: "reserved", header: "reports.columns.reserved", kind: "int" },
    { key: "available", header: "reports.columns.available", kind: "int" },
    { key: "expected", header: "reports.columns.expected", kind: "int" },
    { key: "expectedBatches", header: "reports.columns.batch", kind: "int" },
  ]

  const hasAnySection =
    (canViewFinance && !!financeData) ||
    (canViewSales && !!salesData) ||
    (canViewAgronomy && !!agronomyData)

  if (!hasAnySection) {
    return (
      <Card className="p-8 text-center">
        <p className="text-sm text-muted-foreground">{t("reports.empty")}</p>
      </Card>
    )
  }

  return (
    <div className="space-y-10">
      {/* =================================================================== */}
      {/* 1. FINANCE SECTION                                                  */}
      {/* =================================================================== */}
      {canViewFinance && financeData ? (
        <section className="space-y-6">
          <div className="border-b pb-2">
            <h2 className="text-xl font-bold tracking-tight text-foreground">
              {t("reports.tabs.finance")}
            </h2>
          </div>

          {/* Coûts de revient par lot */}
          <ReportTable
            titleKey="reports.sections.financeBatchCosts"
            columns={batchCostColumns}
            table={financeData.batchCosts}
            fileStem={{ group: "finance", section: "batch-costs" }}
            filter={financeData.filter ?? filter}
          />

          {/* Coût par plant sain par espèce + Bar Chart */}
          <div className="space-y-4">
            <ReportTable
              titleKey="reports.sections.financeSpeciesCosts"
              columns={speciesCostColumns}
              table={financeData.speciesCosts}
              fileStem={{ group: "finance", section: "species-costs" }}
              filter={financeData.filter ?? filter}
            />

            <BarChartCard
              title={t("reports.sections.financeSpeciesCosts")}
              data={(financeData.speciesCosts?.rows ?? []).map((r) => ({
                ...r,
                name: locale === "ar" ? r.speciesNameAr : r.speciesNameFr,
                costNum: r.perHealthy ? Number(r.perHealthy) : 0,
              }))}
              xKey="name"
              series={[
                {
                  key: "costNum",
                  label: t("reports.columns.perHealthy"),
                  kind: "money",
                  color: "hsl(var(--chart-1))",
                },
              ]}
            />
          </div>

          {/* Frais généraux par catégorie */}
          <ReportTable
            titleKey="reports.sections.financeOverhead"
            columns={overheadCatColumns}
            table={financeData.overheadByCategory}
            fileStem={{ group: "finance", section: "overhead" }}
            filter={financeData.filter ?? filter}
          />

          {/* Répartition mensuelle des frais généraux */}
          <ReportTable
            titleKey="reports.sections.financeOverheadMonths"
            columns={overheadMonthColumns}
            table={financeData.overheadMonths}
            fileStem={{ group: "finance", section: "overhead-months" }}
            filter={financeData.filter ?? filter}
          />

          {/* Balance âgée des créances clients */}
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <KpiTile
                label={t("reports.columns.remaining")}
                value={formatReportCell("money", financeData.receivablesTotal?.open, locale)}
              />
              <KpiTile
                label={t("reports.columns.credits")}
                value={formatReportCell("money", financeData.receivablesTotal?.credits, locale)}
              />
              <KpiTile
                label={t("reports.columns.balance")}
                value={formatReportCell("money", financeData.receivablesTotal?.balance, locale)}
                tone="warning"
              />
            </div>

            <ReportTable
              titleKey="reports.sections.financeReceivables"
              columns={receivablesColumns}
              table={financeData.receivables}
              fileStem={{ group: "finance", section: "receivables" }}
              filter={financeData.filter ?? filter}
            />
          </div>
        </section>
      ) : null}

      {/* =================================================================== */}
      {/* 2. SALES SECTION                                                    */}
      {/* =================================================================== */}
      {canViewSales && salesData ? (
        <section className="space-y-6">
          <div className="border-b pb-2">
            <h2 className="text-xl font-bold tracking-tight text-foreground">
              {t("nav.groups.commerce")}
            </h2>
          </div>

          {/* Ventes par client */}
          <ReportTable
            titleKey="reports.sections.salesCustomers"
            columns={salesCustomerColumns}
            table={salesData.byCustomer}
            fileStem={{ group: "sales", section: "customers" }}
            filter={salesData.filter ?? filter}
          />

          {/* Ventes par espèce */}
          <ReportTable
            titleKey="reports.sections.salesSpecies"
            columns={salesSpeciesColumns}
            table={salesData.bySpecies}
            fileStem={{ group: "sales", section: "species" }}
            filter={salesData.filter ?? filter}
          />

          {/* Ventes par lot */}
          <ReportTable
            titleKey="reports.sections.salesBatches"
            columns={salesBatchColumns}
            table={salesData.byBatch}
            fileStem={{ group: "sales", section: "batches" }}
            filter={salesData.filter ?? filter}
          />

          {/* Commandes */}
          <ReportTable
            titleKey="reports.sections.salesOrders"
            columns={salesOrderColumns}
            table={salesData.orders}
            fileStem={{ group: "sales", section: "orders" }}
            filter={salesData.filter ?? filter}
          />
        </section>
      ) : null}

      {/* =================================================================== */}
      {/* 3. AGRONOMY SECTION                                                 */}
      {/* =================================================================== */}
      {canViewAgronomy && agronomyData ? (
        <section className="space-y-6">
          <div className="border-b pb-2">
            <h2 className="text-xl font-bold tracking-tight text-foreground">
              {t("nav.quality")}
            </h2>
          </div>

          {/* Taux de germination et perte */}
          <ReportTable
            titleKey="reports.sections.agronomyGermination"
            columns={agronomyGerminationColumns}
            table={agronomyData.germination}
            fileStem={{ group: "agronomy", section: "germination" }}
            filter={agronomyData.filter ?? filter}
          />

          {/* Entretien réalisé et retards */}
          <ReportTable
            titleKey="reports.sections.agronomyCare"
            columns={agronomyCareColumns}
            table={agronomyData.care}
            fileStem={{ group: "agronomy", section: "care" }}
            filter={agronomyData.filter ?? filter}
          />

          {/* Pertes par cause */}
          <ReportTable
            titleKey="reports.sections.agronomyLosses"
            columns={agronomyLossColumns}
            table={{ rows: agronomyData.losses ?? [] }}
            fileStem={{ group: "agronomy", section: "losses" }}
            filter={agronomyData.filter ?? filter}
          />

          {/* Plants prêts et prévisionnels */}
          <ReportTable
            titleKey="reports.sections.agronomyReady"
            columns={agronomyReadyColumns}
            table={agronomyData.readyAndExpected}
            fileStem={{ group: "agronomy", section: "ready" }}
            filter={agronomyData.filter ?? filter}
          />
        </section>
      ) : null}
    </div>
  )
}
