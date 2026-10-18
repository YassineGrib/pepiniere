import * as React from "react"
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts"

import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent
  
} from "@workspace/ui/components/chart"
import type {ChartConfig} from "@workspace/ui/components/chart";
import type { SheetColumnKind } from "@workspace/domain"
import { useI18n } from "@workspace/i18n/react"

import { formatReportCell } from "@/lib/report-format"

export type BarChartSeries = {
  key: string
  label: string
  color?: string
  kind?: SheetColumnKind
}

export type BarChartCardProps = {
  title: string | React.ReactNode
  data: Array<Record<string, unknown>> | null | undefined
  xKey: string
  series: BarChartSeries[]
  className?: string
  formatX?: (value: unknown) => string
}

export function BarChartCard({
  title,
  data,
  xKey,
  series,
  className,
  formatX,
}: BarChartCardProps) {
  const { t, locale } = useI18n()
  const isRtl = locale === "ar"

  const chartConfig: ChartConfig = React.useMemo(() => {
    const config: ChartConfig = {}
    series.forEach((s, idx) => {
      config[s.key] = {
        label: s.label,
        color: s.color ?? `hsl(var(--chart-${(idx % 5) + 1}))`,
      }
    })
    return config
  }, [series])

  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        {!data || data.length === 0 ? (
          <div className="flex h-48 items-center justify-center text-sm text-muted-foreground">
            {t("reports.empty")}
          </div>
        ) : (
          <ChartContainer config={chartConfig} className="min-h-[240px] w-full">
            <BarChart data={data}>
              <CartesianGrid vertical={false} />
              <XAxis
                dataKey={xKey}
                tickLine={false}
                tickMargin={10}
                axisLine={false}
                reversed={isRtl}
                tickFormatter={(val: unknown) =>
                  formatX ? formatX(val) : String(val ?? "")
                }
              />
              <YAxis
                tickLine={false}
                axisLine={false}
                tickFormatter={(val: unknown) =>
                  formatReportCell(series[0]?.kind ?? "int", val, locale)
                }
              />
              <ChartTooltip
                content={
                  <ChartTooltipContent
                    formatter={(val, name) => {
                      const s = series.find(
                        (item) => item.key === name || item.label === name,
                      )
                      const formatted = formatReportCell(
                        s?.kind ?? "int",
                        val,
                        locale,
                      )
                      return (
                        <div className="flex min-w-[120px] items-center justify-between gap-2">
                          <span className="text-muted-foreground">
                            {s?.label ?? String(name)}:
                          </span>
                          <span className="font-mono font-medium text-foreground">
                            {formatted}
                          </span>
                        </div>
                      )
                    }}
                  />
                }
              />
              {series.length > 1 ? (
                <ChartLegend content={<ChartLegendContent />} />
              ) : null}
              {series.map((s) => (
                <Bar
                  key={s.key}
                  dataKey={s.key}
                  fill={`var(--color-${s.key})`}
                  radius={4}
                />
              ))}
            </BarChart>
          </ChartContainer>
        )}
      </CardContent>
    </Card>
  )
}
