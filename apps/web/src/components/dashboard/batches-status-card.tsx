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
import type { DashboardBatchesByStatusDto } from "@/server/dashboard"

const STATUS_ITEMS = [
  {
    status: "in_production",
    labelKey: "production.batches.statuses.in_production",
    barColor: "bg-sky-500",
  },
  {
    status: "growing",
    labelKey: "production.batches.statuses.growing",
    barColor: "bg-emerald-500",
  },
  {
    status: "quality_review",
    labelKey: "production.batches.statuses.quality_review",
    barColor: "bg-amber-500",
  },
  {
    status: "ready",
    labelKey: "production.batches.statuses.ready",
    barColor: "bg-indigo-500",
  },
] as const

export type BatchesStatusCardProps = {
  data?: DashboardBatchesByStatusDto | null
  loading?: boolean
  error?: string | null
  onRetry?: () => void
}

export function BatchesStatusCard({
  data,
  loading,
  error,
  onRetry,
}: BatchesStatusCardProps) {
  const { t, locale } = useI18n()

  if (loading) {
    return (
      <Card className="h-full">
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <Skeleton className="h-5 w-36" />
          <Skeleton className="size-8 rounded-md" />
        </CardHeader>
        <CardContent className="space-y-4 pt-2">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div key={idx} className="space-y-2">
              <div className="flex justify-between">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-4 w-8" />
              </div>
              <Skeleton className="h-2.5 w-full rounded-full" />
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

  const total =
    data.in_production + data.growing + data.quality_review + data.ready

  return (
    <Card className="h-full">
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="text-base font-semibold">
          {t("dashboard.kpi.batchesByStatus")}
        </CardTitle>
        <Link
          to="/production/batches"
          className={buttonVariants({ variant: "ghost", size: "sm" })}
        >
          <ArrowRight className="size-4 rtl:rotate-180" />
        </Link>
      </CardHeader>
      <CardContent className="space-y-4 pt-2">
        {STATUS_ITEMS.map((item) => {
          const count = data[item.status as keyof DashboardBatchesByStatusDto] ?? 0
          const pct = total > 0 ? Math.round((count / total) * 100) : 0

          return (
            <div key={item.status} className="space-y-1.5">
              <div className="flex items-center justify-between text-sm">
                <Link
                  to="/production/batches"
                  search={{ status: item.status }}
                  className="font-medium text-foreground hover:underline transition-colors"
                >
                  {t(item.labelKey as MessageKey)}
                </Link>
                <span className="font-semibold tabular-nums text-muted-foreground">
                  {formatReportCell("int", count, locale)} ({pct}\u00A0%)
                </span>
              </div>
              <div className="w-full bg-muted rounded-full h-2.5 overflow-hidden">
                <div
                  className={`h-full rounded-full ${item.barColor} transition-all duration-300`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}
