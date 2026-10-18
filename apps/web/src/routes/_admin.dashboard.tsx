import { useCallback, useEffect, useState } from "react"
import { createFileRoute } from "@tanstack/react-router"
import { can } from "@workspace/domain"

import { DashboardHeader } from "@/components/dashboard/dashboard-header"
import { KpiRow } from "@/components/dashboard/kpi-row"
import { BatchesStatusCard } from "@/components/dashboard/batches-status-card"
import { ProductionTodayCard } from "@/components/dashboard/production-today-card"
import { OrdersToDeliverCard } from "@/components/dashboard/orders-to-deliver-card"
import { SalesMonthCard } from "@/components/dashboard/sales-month-card"
import { ReceivablesCard } from "@/components/dashboard/receivables-card"
import { CostMarginCard } from "@/components/dashboard/cost-margin-card"
import { LowStockCard } from "@/components/dashboard/low-stock-card"
import { ExpiringLotsCard } from "@/components/dashboard/expiring-lots-card"
import { LateCareCard } from "@/components/dashboard/late-care-card"
import { ReadySeedlingsCard } from "@/components/dashboard/ready-seedlings-card"
import { getDashboardFn  } from "@/server/dashboard"
import type {DashboardDataDto} from "@/server/dashboard";
import { rejectionKey } from "@/lib/call-action"

export const Route = createFileRoute("/_admin/dashboard")({
  component: DashboardPage,
})

function DashboardPage() {
  const { viewer } = Route.useRouteContext()

  const [data, setData] = useState<DashboardDataDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await getDashboardFn()
      setData(res)
    } catch (err) {
      setError(rejectionKey(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const canViewStock =
    can(viewer.permissions, "stock.issue") ||
    can(viewer.permissions, "stock.receive") ||
    can(viewer.permissions, "stock.adjust") ||
    can(viewer.permissions, "reports.view.stock")

  const canViewCare =
    can(viewer.permissions, "care.schedule") ||
    can(viewer.permissions, "care.record") ||
    can(viewer.permissions, "batch.create") ||
    can(viewer.permissions, "reports.view.agronomy")

  const canViewNurseryStock =
    can(viewer.permissions, "quality.approve") ||
    can(viewer.permissions, "care.record") ||
    can(viewer.permissions, "reports.view.agronomy") ||
    can(viewer.permissions, "reports.view.stock") ||
    can(viewer.permissions, "reports.view.production") ||
    can(viewer.permissions, "batch.create") ||
    can(viewer.permissions, "batch.approve") ||
    can(viewer.permissions, "sales.create") ||
    can(viewer.permissions, "reports.view.sales")

  const canViewProduction =
    can(viewer.permissions, "reports.view.production") ||
    can(viewer.permissions, "batch.create")

  const canViewBatches = can(viewer.permissions, "reports.view.production")

  const canViewOrders =
    can(viewer.permissions, "sales.create") ||
    can(viewer.permissions, "reports.view.sales")

  const canViewSales = can(viewer.permissions, "reports.view.sales")

  const canViewFinance = can(viewer.permissions, "reports.view.finance")

  return (
    <div className="flex flex-1 flex-col gap-6">
      <DashboardHeader today={data?.today} permissions={viewer.permissions} />

      <KpiRow data={data} loading={loading} />

      <div className="grid grid-cols-12 gap-4">
        {/* Batches by status */}
        {(loading ? canViewBatches : !!data?.batchesByStatus) && (
          <div className="col-span-12 xl:col-span-6">
            <BatchesStatusCard
              data={data?.batchesByStatus}
              loading={loading}
              error={error}
              onRetry={load}
            />
          </div>
        )}

        {/* Orders to deliver */}
        {(loading ? canViewOrders : !!data?.ordersToDeliver) && (
          <div className="col-span-12 xl:col-span-6">
            <OrdersToDeliverCard
              data={data?.ordersToDeliver}
              loading={loading}
              error={error}
              onRetry={load}
            />
          </div>
        )}

        {/* Sales last 6 months */}
        {(loading ? canViewSales : !!data?.salesMonth) && (
          <div className="col-span-12 xl:col-span-6">
            <SalesMonthCard
              data={data?.salesMonth}
              loading={loading}
              error={error}
              onRetry={load}
            />
          </div>
        )}

        {/* Receivables */}
        {(loading ? canViewFinance : !!data?.receivables) && (
          <div className="col-span-12 xl:col-span-6">
            <ReceivablesCard
              data={data?.receivables}
              loading={loading}
              error={error}
              onRetry={load}
            />
          </div>
        )}

        {/* Cost and margin by species */}
        {(loading ? canViewFinance : !!data?.costMargin) && (
          <div className="col-span-12 xl:col-span-6">
            <CostMarginCard
              data={data?.costMargin}
              loading={loading}
              error={error}
              onRetry={load}
            />
          </div>
        )}

        {/* Production today */}
        {(loading ? canViewProduction : !!data?.productionToday) && (
          <div className="col-span-12 xl:col-span-6">
            <ProductionTodayCard
              data={data?.productionToday}
              loading={loading}
              error={error}
              onRetry={load}
            />
          </div>
        )}

        {/* Alert cards */}
        {canViewStock && (
          <>
            <div className="col-span-12 xl:col-span-6">
              <LowStockCard />
            </div>
            <div className="col-span-12 xl:col-span-6">
              <ExpiringLotsCard />
            </div>
          </>
        )}

        {canViewCare && (
          <div className="col-span-12 xl:col-span-6">
            <LateCareCard />
          </div>
        )}

        {canViewNurseryStock && (
          <div className="col-span-12 xl:col-span-6">
            <ReadySeedlingsCard />
          </div>
        )}
      </div>
    </div>
  )
}