import { AlertCircle, ArrowRight, RotateCcw } from "lucide-react"
import { Link } from "@tanstack/react-router"

import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"
import { Button, buttonVariants } from "@workspace/ui/components/button"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import { Skeleton } from "@workspace/ui/components/skeleton"

import { formatReportCell } from "@/lib/report-format"
import type { DashboardOrdersToDeliverDto } from "@/server/dashboard"

export type OrdersToDeliverCardProps = {
  data?: DashboardOrdersToDeliverDto | null
  loading?: boolean
  error?: string | null
  onRetry?: () => void
}

export function OrdersToDeliverCard({
  data,
  loading,
  error,
  onRetry,
}: OrdersToDeliverCardProps) {
  const { t, locale } = useI18n()

  if (loading) {
    return (
      <Card className="h-full">
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="size-8 rounded-md" />
        </CardHeader>
        <CardContent className="space-y-3 pt-2">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div key={idx} className="flex items-center justify-between border-b last:border-0 py-2.5">
              <div className="space-y-1">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-3 w-40" />
              </div>
              <Skeleton className="h-4 w-14" />
            </div>
          ))}
        </CardContent>
      </Card>
    )
  }

  if (error) {
    return (
      <Card className="h-full flex flex-col items-center justify-center p-6 text-center gap-3">
        <AlertCircle className="size-8 text-destructive" />
        <p className="text-sm text-destructive">{t(error as MessageKey)}</p>
        {onRetry ? (
          <Button variant="outline" size="sm" onClick={onRetry} className="gap-2">
            <RotateCcw className="size-4" />
            {t("dashboard.stockAlerts.retry")}
          </Button>
        ) : null}
      </Card>
    )
  }

  if (!data) {
    return null
  }

  return (
    <Card className="h-full flex flex-col">
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <div>
          <CardTitle className="text-base font-semibold">
            {t("dashboard.kpi.ordersToDeliver")}
          </CardTitle>
          <p className="text-xs text-muted-foreground mt-0.5">
            {data.count > 0
              ? `${data.count} • ${formatReportCell("int", data.remainingQty, locale)} ${t("dashboard.kpi.remainingPlants")}`
              : t("dashboard.kpi.noData")}
          </p>
        </div>
        <Link
          to="/sales/orders"
          className={buttonVariants({ variant: "ghost", size: "sm" })}
        >
          <ArrowRight className="size-4 rtl:rotate-180" />
        </Link>
      </CardHeader>
      <CardContent className="flex-1">
        {data.oldest.length === 0 ? (
          <div className="flex h-40 items-center justify-center text-sm text-muted-foreground">
            {t("dashboard.kpi.noData")}
          </div>
        ) : (
          <div className="divide-y divide-border/60">
            {data.oldest.map((order) => (
              <div
                key={order.orderId}
                className="flex items-center justify-between py-2.5 gap-2"
              >
                <div className="min-w-0 flex-1">
                  <Link
                    to="/sales/orders"
                    className="text-sm font-semibold text-foreground hover:underline truncate block"
                  >
                    {order.number}
                  </Link>
                  <p className="text-xs text-muted-foreground truncate">
                    {order.customerName} • {formatReportCell("date", order.orderDate, locale)}
                  </p>
                </div>
                <div className="text-end shrink-0">
                  <span className="text-sm font-bold tabular-nums text-foreground">
                    {formatReportCell("int", order.remaining, locale)}
                  </span>
                  <p className="text-[11px] text-muted-foreground">
                    {t("dashboard.kpi.remainingPlants")}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
