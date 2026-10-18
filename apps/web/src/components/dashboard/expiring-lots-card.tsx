import { useCallback, useEffect, useState } from "react"
import { AlertCircle, ArrowRight, CalendarCheck, Clock, RotateCcw } from "lucide-react"
import { Link } from "@tanstack/react-router"

import { Card, CardContent, CardHeader, CardTitle } from "@workspace/ui/components/card"
import { Button, buttonVariants } from "@workspace/ui/components/button"
import { Badge } from "@workspace/ui/components/badge"
import { cn } from "@workspace/ui/lib/utils"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { getStockAlerts  } from "@/server/stock"
import type {ExpiringLotAlertDto} from "@/server/stock";
import { rejectionKey } from "@/lib/call-action"
import { formatQuantity } from "@/components/stock/quantity-format"

export function ExpiringLotsCard({
  items: propItems,
  weightUnit: propWeightUnit,
}: {
  items?: ExpiringLotAlertDto[]
  weightUnit?: "ton" | "kg"
} = {}) {
  const { t, locale } = useI18n()
  const [items, setItems] = useState<ExpiringLotAlertDto[] | null>(propItems ?? null)
  const [weightUnit, setWeightUnit] = useState<"ton" | "kg">(propWeightUnit ?? "ton")
  const [error, setError] = useState<MessageKey | null>(null)
  const [loading, setLoading] = useState<boolean>(propItems === undefined)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await getStockAlerts()
      setItems(res.expiring)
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
          <div className="h-5 w-48 animate-pulse rounded bg-muted" />
          <div className="h-4 w-20 animate-pulse rounded bg-muted" />
        </CardHeader>
        <CardContent className="space-y-3 pt-1">
          {[1, 2, 3].map((i) => (
            <div key={i} className="flex items-center justify-between py-2 border-b last:border-0">
              <div className="space-y-1">
                <div className="h-4 w-28 animate-pulse rounded bg-muted" />
                <div className="h-3 w-40 animate-pulse rounded bg-muted" />
              </div>
              <div className="h-5 w-24 animate-pulse rounded bg-muted" />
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
            {t("dashboard.stockAlerts.expiringLotsTitle")}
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
            <Clock className="size-4 text-amber-500" />
            <span>{t("dashboard.stockAlerts.expiringLotsTitle")}</span>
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
          <CalendarCheck className="size-8 mb-2 text-muted-foreground/60" />
          <p className="text-sm">{t("dashboard.stockAlerts.emptyExpiring")}</p>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card className="h-full">
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <div className="flex items-center gap-2">
          <Clock className="size-4 text-amber-500" />
          <CardTitle className="text-base font-semibold">
            {t("dashboard.stockAlerts.expiringLotsTitle")}
          </CardTitle>
          <Badge variant="outline" className="text-xs px-1.5 py-0 border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-400">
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
          {list.map((lot) => {
            const daysAbs = Math.abs(lot.daysLeft)
            const onHandFormatted = formatQuantity(lot.onHand, lot.baseUnit, locale, weightUnit)

            return (
              <div
                key={`${lot.lotId}:${lot.locationName}`}
                className="flex items-center justify-between py-2.5 first:pt-0 last:pb-0"
              >
                <div className="min-w-0 pr-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-xs font-semibold text-foreground">
                      {lot.lotCode}
                    </span>
                    {lot.isAuto && (
                      <Badge variant="secondary" className="text-[10px] py-0 px-1">
                        {t("stock.badges.auto")}
                      </Badge>
                    )}
                    <span className="text-xs text-muted-foreground">•</span>
                    <span className="text-xs font-medium text-foreground truncate">
                      {lot.materialName}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-muted-foreground mt-0.5">
                    <span>{lot.locationName}</span>
                    <span>•</span>
                    <span>{lot.expiryDate}</span>
                    <span>•</span>
                    <span className="font-medium">{onHandFormatted}</span>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {lot.expired ? (
                    <span className="text-xs font-semibold text-destructive">
                      {t("dashboard.stockAlerts.expiredDays", { days: daysAbs })}
                    </span>
                  ) : lot.daysLeft === 0 ? (
                    <span className="text-xs font-semibold text-amber-600 dark:text-amber-400">
                      {t("dashboard.stockAlerts.today")}
                    </span>
                  ) : (
                    <span className="text-xs font-medium text-amber-600 dark:text-amber-400">
                      {t("dashboard.stockAlerts.inDays", { days: lot.daysLeft })}
                    </span>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </CardContent>
    </Card>
  )
}
