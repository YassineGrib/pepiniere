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
import type { DashboardProductionTodayDto } from "@/server/dashboard"

export type ProductionTodayCardProps = {
  data?: DashboardProductionTodayDto | null
  loading?: boolean
  error?: string | null
  onRetry?: () => void
}

export function ProductionTodayCard({
  data,
  loading,
  error,
  onRetry,
}: ProductionTodayCardProps) {
  const { t, locale } = useI18n()

  if (loading) {
    return (
      <Card className="h-full">
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="size-8 rounded-md" />
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 pt-2">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div key={idx} className="rounded-lg border p-3 space-y-2">
                <Skeleton className="h-3 w-16" />
                <Skeleton className="h-7 w-20" />
              </div>
            ))}
          </div>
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
    <Card className="h-full">
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="text-base font-semibold">
          {t("dashboard.kpi.productionToday")}
        </CardTitle>
        <Link
          to="/production/batches"
          className={buttonVariants({ variant: "ghost", size: "sm" })}
        >
          <ArrowRight className="size-4 rtl:rotate-180" />
        </Link>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 pt-1">
          <div className="rounded-lg border p-3 bg-muted/20">
            <span className="text-xs font-medium text-muted-foreground">
              {t("dashboard.kpi.filled")}
            </span>
            <p className="text-xl font-bold tabular-nums mt-1 text-emerald-600 dark:text-emerald-400">
              {formatReportCell("int", data.filledGood, locale)}
            </p>
          </div>

          <div className="rounded-lg border p-3 bg-muted/20">
            <span className="text-xs font-medium text-muted-foreground">
              {t("dashboard.kpi.damaged")}
            </span>
            <p className="text-xl font-bold tabular-nums mt-1 text-amber-600 dark:text-amber-400">
              {formatReportCell("int", data.filledDamaged, locale)}
            </p>
          </div>

          <div className="rounded-lg border p-3 bg-muted/20">
            <span className="text-xs font-medium text-muted-foreground">
              {t("dashboard.kpi.sown")}
            </span>
            <p className="text-xl font-bold tabular-nums mt-1 text-foreground">
              {formatReportCell("int", data.sown, locale)}
            </p>
          </div>

          <div className="rounded-lg border p-3 bg-muted/20">
            <span className="text-xs font-medium text-muted-foreground">
              {t("dashboard.kpi.batches")}
            </span>
            <p className="text-xl font-bold tabular-nums mt-1 text-foreground">
              {formatReportCell("int", data.batches, locale)}
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
