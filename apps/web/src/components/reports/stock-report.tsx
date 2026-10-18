import * as React from "react"
import { AlertCircle, Loader2 } from "lucide-react"

import { Badge } from "@workspace/ui/components/badge"
import { Card } from "@workspace/ui/components/card"
import type { ReportFilter } from "@workspace/domain"
import { useI18n } from "@workspace/i18n/react"

import { formatReportCell } from "@/lib/report-format"
import {
  getStockReportFn
  
} from "@/server/reports"
import type {StockReportDto} from "@/server/reports";
import { KpiTile } from "./kpi-tile"
import { ReportTable  } from "./report-table"
import type {ReportColumn} from "./report-table";

export type StockReportProps = {
  filter: ReportFilter
  onError?: (err: unknown) => void
}

export function StockReportView({ filter, onError }: StockReportProps) {
  const { t, locale } = useI18n()
  const [data, setData] = React.useState<StockReportDto | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)

  const loadData = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await getStockReportFn({
        data: {
          from: filter.from,
          to: filter.to,
          materialId: filter.materialId,
          supplierId: filter.supplierId,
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
  }, [filter.from, filter.to, filter.materialId, filter.supplierId, onError])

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

  // 1. Balances columns
  const balanceColumns: ReportColumn<StockReportDto["balances"]["rows"][number]>[] = [
    { key: "materialName", header: "reports.columns.material", kind: "text" },
    { key: "qty", header: "reports.columns.onHand", kind: "decimal" },
    { key: "baseUnit", header: "reports.columns.unit", kind: "text" },
    { key: "minStock", header: "reports.columns.minStock", kind: "decimal" },
    {
      key: "low",
      header: "reports.columns.status",
      kind: "text",
      render: (row) =>
        row.low ? (
          <Badge variant="destructive">{t("reports.sections.stockLow")}</Badge>
        ) : null,
    },
    { key: "value", header: "reports.columns.value", kind: "money" },
  ]

  // 2. Consumption columns
  const consumptionColumns: ReportColumn<StockReportDto["consumption"]["rows"][number]>[] = [
    { key: "materialName", header: "reports.columns.material", kind: "text" },
    { key: "qtyOut", header: "reports.columns.qtyOut", kind: "decimal" },
    { key: "baseUnit", header: "reports.columns.unit", kind: "text" },
    { key: "movements", header: "reports.columns.movements", kind: "int" },
    { key: "value", header: "reports.columns.value", kind: "money" },
  ]

  // 3. Movements columns
  const movementColumns: ReportColumn<StockReportDto["movements"]["rows"][number]>[] = [
    { key: "date", header: "reports.columns.date", kind: "date" },
    { key: "materialName", header: "reports.columns.material", kind: "text" },
    { key: "lotCode", header: "reports.columns.lot", kind: "text" },
    { key: "locationName", header: "reports.columns.location", kind: "text" },
    { key: "type", header: "reports.columns.type", kind: "text" },
    { key: "qty", header: "reports.columns.qty", kind: "decimal" },
    { key: "refType", header: "reports.columns.reference", kind: "text" },
    { key: "value", header: "reports.columns.value", kind: "money" },
  ]

  // 4. Purchases by supplier columns
  const purchaseColumns: ReportColumn<StockReportDto["purchases"]["rows"][number]>[] = [
    { key: "supplierName", header: "reports.columns.supplier", kind: "text" },
    { key: "purchases", header: "reports.columns.purchases", kind: "int" },
    { key: "lastOrderedAt", header: "reports.columns.lastOrdered", kind: "date" },
    { key: "ordered", header: "reports.columns.ordered", kind: "money" },
    { key: "received", header: "reports.columns.received", kind: "money" },
  ]

  // 5. Low stock columns
  const lowStockColumns: ReportColumn<StockReportDto["lowStock"]["rows"][number]>[] = [
    { key: "materialName", header: "reports.columns.material", kind: "text" },
    { key: "qty", header: "reports.columns.onHand", kind: "decimal" },
    { key: "minStock", header: "reports.columns.minStock", kind: "decimal" },
  ]

  // 6. Expiring lots columns
  const expiringColumns: ReportColumn<StockReportDto["expiringLots"]["rows"][number]>[] = [
    { key: "lotCode", header: "reports.columns.lot", kind: "text" },
    { key: "materialName", header: "reports.columns.material", kind: "text" },
    { key: "expiresOn", header: "reports.columns.expiresOn", kind: "date" },
    {
      key: "daysLeft",
      header: "reports.columns.daysLeft",
      kind: "int",
      render: (row) =>
        row.daysLeft < 0 ? (
          <Badge variant="destructive">
            {t("dashboard.stockAlerts.expiredDays", {
              days: Math.abs(row.daysLeft),
            })}
          </Badge>
        ) : (
          <Badge variant="outline" className="border-amber-500 text-amber-600">
            {t("dashboard.stockAlerts.inDays", { days: row.daysLeft })}
          </Badge>
        ),
    },
    { key: "qty", header: "reports.columns.onHand", kind: "decimal" },
  ]

  return (
    <div className="space-y-6">
      {/* Total value tile if visible */}
      {data.valuesVisible && data.totalValue !== undefined ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4">
          <KpiTile
            label={t("reports.columns.value")}
            value={formatReportCell("money", data.totalValue, locale)}
            tone="default"
          />
        </div>
      ) : null}

      {/* Soldes et valorisation */}
      <ReportTable
        titleKey="reports.sections.stockBalances"
        columns={balanceColumns}
        table={data.balances}
        fileStem={{ group: "stock", section: "balances" }}
        filter={data.filter}
      />

      {/* Matières les plus consommées */}
      <ReportTable
        titleKey="reports.sections.stockConsumption"
        columns={consumptionColumns}
        table={data.consumption}
        fileStem={{ group: "stock", section: "consumption" }}
        filter={data.filter}
      />

      {/* Mouvements de stock */}
      <ReportTable
        titleKey="reports.sections.stockMovements"
        columns={movementColumns}
        table={data.movements}
        fileStem={{ group: "stock", section: "movements" }}
        filter={data.filter}
      />

      {/* Achats par fournisseur */}
      <ReportTable
        titleKey="reports.sections.stockPurchases"
        columns={purchaseColumns}
        table={data.purchases}
        fileStem={{ group: "stock", section: "purchases" }}
        filter={data.filter}
      />

      {/* Matières sous le stock minimum */}
      <ReportTable
        titleKey="reports.sections.stockLow"
        columns={lowStockColumns}
        table={data.lowStock}
        fileStem={{ group: "stock", section: "low" }}
        filter={data.filter}
      />

      {/* Lots proches de la péremption */}
      <ReportTable
        titleKey="reports.sections.stockExpiring"
        columns={expiringColumns}
        table={data.expiringLots}
        fileStem={{ group: "stock", section: "expiring" }}
        filter={data.filter}
      />
    </div>
  )
}
