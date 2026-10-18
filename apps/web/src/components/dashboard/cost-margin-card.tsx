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
import type { DashboardCostMarginDto } from "@/server/dashboard"

export type CostMarginCardProps = {
  data?: DashboardCostMarginDto | null
  loading?: boolean
  error?: string | null
  onRetry?: () => void
}

export function CostMarginCard({
  data,
  loading,
  error,
  onRetry,
}: CostMarginCardProps) {
  const { t, locale } = useI18n()

  if (loading) {
    return (
      <Card className="h-full">
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <Skeleton className="h-5 w-44" />
          <Skeleton className="size-8 rounded-md" />
        </CardHeader>
        <CardContent className="space-y-4 pt-2">
          {Array.from({ length: 2 }).map((_, idx) => (
            <div key={idx} className="space-y-2 border-b last:border-0 pb-3">
              <Skeleton className="h-4 w-32" />
              <div className="flex justify-between">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-4 w-24" />
              </div>
              <Skeleton className="h-2 w-full rounded-full" />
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
            {t("dashboard.kpi.costMargin")}
          </CardTitle>
          <span className="text-xs text-muted-foreground">
            {t("dashboard.kpi.last12Months")}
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
      <CardContent className="flex-1">
        {data.species.length === 0 ? (
          <div className="flex h-40 items-center justify-center text-sm text-muted-foreground">
            {t("dashboard.kpi.noData")}
          </div>
        ) : (
          <div className="divide-y divide-border/60">
            {data.species.map((sp) => {
              const name = locale === "ar" ? sp.speciesNameAr : sp.speciesNameFr
              let marginPct = 0
              try {
                const rev = BigInt(sp.revenue)
                const mrg = BigInt(sp.margin)
                if (rev > 0n) {
                  marginPct = Math.max(0, Math.min(100, Number((mrg * 100n) / rev)))
                }
              } catch {
                marginPct = 0
              }

              return (
                <div key={sp.speciesId} className="py-3 first:pt-0 last:pb-0 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-foreground">
                      {name}
                    </span>
                    <span className="text-xs font-mono tabular-nums text-muted-foreground">
                      {t("dashboard.kpi.perHealthy")}:{" "}
                      <strong className="text-foreground font-semibold">
                        {sp.perHealthy ? formatReportCell("money", sp.perHealthy, locale) : "—"}
                      </strong>
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>
                      {t("dashboard.kpi.revenue")}: {formatReportCell("money", sp.revenue, locale)}
                    </span>
                    <span className="font-medium text-foreground">
                      {t("dashboard.kpi.margin")}: {formatReportCell("money", sp.margin, locale)} ({marginPct}{"\u00A0"}%)
                    </span>
                  </div>

                  <div className="w-full bg-muted rounded-full h-2 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                      style={{ width: `${marginPct}%` }}
                    />
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
