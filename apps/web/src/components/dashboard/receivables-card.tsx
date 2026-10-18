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
import type { DashboardReceivablesDto } from "@/server/dashboard"

export type ReceivablesCardProps = {
  data?: DashboardReceivablesDto | null
  loading?: boolean
  error?: string | null
  onRetry?: () => void
}

export function ReceivablesCard({
  data,
  loading,
  error,
  onRetry,
}: ReceivablesCardProps) {
  const { t, locale } = useI18n()

  if (loading) {
    return (
      <Card className="h-full">
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <Skeleton className="h-5 w-36" />
          <Skeleton className="size-8 rounded-md" />
        </CardHeader>
        <CardContent className="space-y-4 pt-2">
          <Skeleton className="h-8 w-44" />
          <div className="grid grid-cols-2 gap-4">
            <Skeleton className="h-16 w-full rounded-lg" />
            <Skeleton className="h-16 w-full rounded-lg" />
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
    <Card className="h-full flex flex-col">
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <div>
          <CardTitle className="text-base font-semibold">
            {t("dashboard.kpi.receivables")}
          </CardTitle>
          <span className="text-xs text-muted-foreground">
            {t("dashboard.kpi.balance")}
          </span>
        </div>
        <Link
          to="/reports"
          search={{ tab: "finance" }}
          className={buttonVariants({ variant: "ghost", size: "sm" })}
        >
          <ArrowRight className="size-4 rtl:rotate-180" />
        </Link>
      </CardHeader>
      <CardContent className="flex-1 space-y-4 pt-1">
        <div>
          <p className="text-2xl font-bold tabular-nums text-foreground">
            {formatReportCell("money", data.balance, locale)}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="rounded-lg border p-3 bg-muted/20">
            <span className="text-xs font-medium text-muted-foreground">
              {t("reports.columns.order")}
            </span>
            <p className="text-lg font-semibold tabular-nums mt-1 text-foreground">
              {data.openInvoices}
            </p>
          </div>

          <div className="rounded-lg border p-3 bg-muted/20">
            <span className="text-xs font-medium text-muted-foreground">
              {t("dashboard.kpi.overdueAmount")}
            </span>
            <p className={`text-lg font-semibold tabular-nums mt-1 ${data.overdueCount > 0 ? "text-destructive" : "text-foreground"}`}>
              {formatReportCell("money", data.overdueAmount, locale)}
            </p>
            {data.overdueCount > 0 ? (
              <span className="text-xs text-destructive font-medium block mt-0.5">
                {data.overdueCount} {t("dashboard.kpi.overdueInvoices")}
              </span>
            ) : null}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
