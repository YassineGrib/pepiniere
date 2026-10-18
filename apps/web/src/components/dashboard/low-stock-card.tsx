import { useCallback, useEffect, useState } from "react"
import { AlertCircle, AlertTriangle, ArrowRight, PackageCheck, RotateCcw } from "lucide-react"
import { Link } from "@tanstack/react-router"

import { Card, CardContent, CardHeader, CardTitle } from "@workspace/ui/components/card"
import { Button, buttonVariants } from "@workspace/ui/components/button"
import { Badge } from "@workspace/ui/components/badge"
import { cn } from "@workspace/ui/lib/utils"
import type { Locale, MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { getStockAlerts  } from "@/server/stock"
import type {LowStockAlertDto} from "@/server/stock";
import { rejectionKey } from "@/lib/call-action"
import { formatStockNumber, getLineDisplayUnit, getUnitLabel } from "@/components/stock/quantity-format"

function formatLowStockComparison(
  onHandRaw: string,
  minStockRaw: string,
  baseUnit: string,
  locale: Locale,
  weightUnit: "ton" | "kg" = "ton"
): string {
  const displayUnit = getLineDisplayUnit(baseUnit, minStockRaw, weightUnit)
  const unitLabel = getUnitLabel(displayUnit, locale)

  const numOnHand = Number(String(onHandRaw).trim().replace(/\s/g, "").replace(",", "."))
  const numMin = Number(String(minStockRaw).trim().replace(/\s/g, "").replace(",", "."))

  if (Number.isNaN(numOnHand) || Number.isNaN(numMin)) {
    return `${onHandRaw} / ${minStockRaw}`
  }

  let valOnHand: number
  let valMin: number

  switch (displayUnit) {
    case "t":
      valOnHand = numOnHand / 1_000_000
      valMin = numMin / 1_000_000
      break
    case "kg":
    case "l":
      valOnHand = numOnHand / 1_000
      valMin = numMin / 1_000
      break
    case "unit":
    default:
      valOnHand = numOnHand
      valMin = numMin
      break
  }

  const strOnHand = formatStockNumber(valOnHand, locale)
  const strMin = formatStockNumber(valMin, locale)
  return `${strOnHand} ${unitLabel} / ${strMin} ${unitLabel}`
}

export function LowStockCard({
  items: propItems,
  weightUnit: propWeightUnit,
}: {
  items?: LowStockAlertDto[]
  weightUnit?: "ton" | "kg"
} = {}) {
  const { t, locale } = useI18n()
  const [items, setItems] = useState<LowStockAlertDto[] | null>(propItems ?? null)
  const [weightUnit, setWeightUnit] = useState<"ton" | "kg">(propWeightUnit ?? "ton")
  const [error, setError] = useState<MessageKey | null>(null)
  const [loading, setLoading] = useState<boolean>(propItems === undefined)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await getStockAlerts()
      setItems(res.lowStock)
      if (res.weightUnit) {
        setWeightUnit(res.weightUnit)
      }
    } catch (err) {
      const key = rejectionKey(err) as MessageKey
      setError(key)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (propItems !== undefined) {
      setItems(propItems)
      if (propWeightUnit) {
        setWeightUnit(propWeightUnit)
      }
      setLoading(false)
      return
    }
    void load()
  }, [load, propItems, propWeightUnit])

  if (loading) {
    return (
      <Card className="h-full">
        <CardHeader className="flex flex-row items-center justify-between pb-3">
          <div className="h-5 w-44 animate-pulse rounded bg-muted" />
          <div className="h-4 w-20 animate-pulse rounded bg-muted" />
        </CardHeader>
        <CardContent className="space-y-3 pt-1">
          {[1, 2, 3].map((i) => (
            <div key={i} className="flex items-center justify-between py-2 border-b last:border-0">
              <div className="h-4 w-32 animate-pulse rounded bg-muted" />
              <div className="h-4 w-24 animate-pulse rounded bg-muted" />
            </div>
          ))}
        </CardContent>
      </Card>
    )
  }

  if (error) {
    return (
      <Card className="h-full">
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <CardTitle className="text-base font-semibold">
            {t("dashboard.stockAlerts.lowStockTitle")}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col items-center justify-center py-8 text-center space-y-3">
          <div className="flex size-10 items-center justify-center rounded-full bg-destructive/10 text-destructive">
            <AlertCircle className="size-5" />
          </div>
          <p className="text-sm font-medium text-destructive">{t(error)}</p>
          <Button variant="outline" size="sm" onClick={() => void load()}>
            <RotateCcw className="me-2 size-3.5" />
            {t("dashboard.stockAlerts.retry")}
          </Button>
        </CardContent>
      </Card>
    )
  }

  const list = items ?? []

  if (list.length === 0) {
    return (
      <Card className="h-full">
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <CardTitle className="flex items-center gap-2 text-base font-semibold">
            <AlertTriangle className="size-4 text-amber-500" />
            <span>{t("dashboard.stockAlerts.lowStockTitle")}</span>
          </CardTitle>
          <Link
            to="/stock"
            className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "gap-1 text-xs text-muted-foreground hover:text-foreground")}
          >
            <span>{t("dashboard.stockAlerts.viewBalances")}</span>
            <ArrowRight className="size-3.5 rtl:rotate-180" />
          </Link>
        </CardHeader>
        <CardContent className="flex flex-col items-center justify-center py-8 text-center text-muted-foreground">
          <PackageCheck className="size-8 mb-2 text-muted-foreground/60" />
          <p className="text-sm">{t("dashboard.stockAlerts.emptyLowStock")}</p>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card className="h-full">
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <div className="flex items-center gap-2">
          <AlertTriangle className="size-4 text-destructive" />
          <CardTitle className="text-base font-semibold">
            {t("dashboard.stockAlerts.lowStockTitle")}
          </CardTitle>
          <Badge variant="destructive" className="text-xs px-1.5 py-0">
            {list.length}
          </Badge>
        </div>
        <Link
          to="/stock"
          className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "gap-1 text-xs text-muted-foreground hover:text-foreground")}
        >
          <span>{t("dashboard.stockAlerts.viewBalances")}</span>
          <ArrowRight className="size-3.5 rtl:rotate-180" />
        </Link>
      </CardHeader>
      <CardContent className="pt-2">
        <div className="divide-y divide-border">
          {list.map((item) => {
            const comparison = formatLowStockComparison(
              item.onHand,
              item.minStock,
              item.baseUnit,
              locale,
              weightUnit
            )
            return (
              <div
                key={item.materialId}
                className="flex items-center justify-between py-2.5 first:pt-0 last:pb-0"
              >
                <div className="min-w-0 pr-2">
                  <Link
                    to="/stock"
                    className="truncate text-sm font-medium hover:underline text-foreground block"
                  >
                    {item.materialName}
                  </Link>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="font-mono text-sm font-semibold text-destructive">
                    {comparison}
                  </span>
                </div>
              </div>
            )
          })}
        </div>
      </CardContent>
    </Card>
  )
}
