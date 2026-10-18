import { useMemo } from "react"
import { AlertCircle, ArrowRight, RotateCcw } from "lucide-react"
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts"
import { Link } from "@tanstack/react-router"

import { intlLocale  } from "@workspace/i18n"
import type {MessageKey} from "@workspace/i18n";
import { useI18n } from "@workspace/i18n/react"
import { Button, buttonVariants } from "@workspace/ui/components/button"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent
  
} from "@workspace/ui/components/chart"
import type {ChartConfig} from "@workspace/ui/components/chart";
import { Skeleton } from "@workspace/ui/components/skeleton"

import { formatReportCell } from "@/lib/report-format"
import type { DashboardSalesMonthDto } from "@/server/dashboard"

function formatMonthLabel(monthStr: string, locale: "ar" | "fr"): string {
  const parts = monthStr.split("-")
  if (parts.length !== 2) return monthStr
  const y = Number(parts[0])
  const m = Number(parts[1])
  const date = new Date(Date.UTC(y, m - 1, 1))
  return new Intl.DateTimeFormat(intlLocale(locale), {
    month: "short",
  }).format(date)
}

export type SalesMonthCardProps = {
  data?: DashboardSalesMonthDto | null
  loading?: boolean
  error?: string | null
  onRetry?: () => void
}

export function SalesMonthCard({
  data,
  loading,
  error,
  onRetry,
}: SalesMonthCardProps) {
  const { t, locale } = useI18n()
  const isRtl = locale === "ar"

  const chartConfig: ChartConfig = useMemo(
    () => ({
      revenue: {
        label: t("dashboard.kpi.revenue"),
        color: "hsl(var(--chart-1))",
      },
    }),
    [t],
  )

  if (loading) {
    return (
      <Card className="h-full">
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="size-8 rounded-md" />
        </CardHeader>
        <CardContent className="space-y-4 pt-2">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-[200px] w-full" />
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

  const chartData = data.lastSixMonths.map((item) => {
    let da = 0
    try {
      const centimes = BigInt(item.revenue)
      da = Number(centimes) / 100
    } catch {
      da = 0
    }
    return {
      month: item.month,
      revenue: Math.max(0, da),
      rawCentimes: item.revenue,
    }
  })

  return (
    <Card className="h-full flex flex-col">
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <div>
          <CardTitle className="text-base font-semibold">
            {t("dashboard.kpi.salesMonth")}
          </CardTitle>
          <div className="flex flex-wrap items-baseline gap-2 mt-1">
            <span className="text-2xl font-bold tabular-nums text-foreground">
              {formatReportCell("money", data.revenue, locale)}
            </span>
            <span className="text-xs text-muted-foreground">
              ({formatReportCell("int", data.dispatchedQty, locale)} {t("reports.columns.dispatched").toLowerCase()})
            </span>
          </div>
        </div>
        <Link
          to="/reports"
          search={{ tab: "finance" }}
          className={buttonVariants({ variant: "ghost", size: "sm" })}
        >
          <ArrowRight className="size-4 rtl:rotate-180" />
        </Link>
      </CardHeader>
      <CardContent className="flex-1 pt-2">
        <ChartContainer config={chartConfig} className="min-h-[220px] w-full">
          <BarChart data={chartData}>
            <CartesianGrid vertical={false} />
            <XAxis
              dataKey="month"
              tickLine={false}
              tickMargin={10}
              axisLine={false}
              reversed={isRtl}
              tickFormatter={(val: unknown) =>
                formatMonthLabel(String(val ?? ""), locale)
              }
            />
            <YAxis
              tickLine={false}
              axisLine={false}
              tickFormatter={(val: unknown) => {
                const num = Number(val)
                if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}\u00A0M`
                if (num >= 1_000) return `${Math.round(num / 1_000)}\u00A0k`
                return String(num)
              }}
            />
            <ChartTooltip
              content={
                <ChartTooltipContent
                  formatter={(_val, _name, item) => {
                    const raw =
                      (item.payload as { rawCentimes?: string } | undefined)
                        ?.rawCentimes ?? "0"
                    return (
                      <div className="flex min-w-[120px] items-center justify-between gap-2">
                        <span className="text-muted-foreground">
                          {t("dashboard.kpi.revenue")}:
                        </span>
                        <span className="font-mono font-medium text-foreground">
                          {formatReportCell("money", raw, locale)}
                        </span>
                      </div>
                    )
                  }}
                />
              }
            />
            <Bar
              dataKey="revenue"
              fill="var(--color-revenue)"
              radius={4}
            />
          </BarChart>
        </ChartContainer>
      </CardContent>
    </Card>
  )
}
