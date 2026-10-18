import { useCallback, useEffect, useState } from "react"
import { AlertCircle, ArrowRight, RotateCcw, Trees } from "lucide-react"
import { Link } from "@tanstack/react-router"

import { Card, CardContent, CardHeader, CardTitle } from "@workspace/ui/components/card"
import { Button, buttonVariants } from "@workspace/ui/components/button"
import { Badge } from "@workspace/ui/components/badge"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import {
  getReadyStockSummaryFn
  
  
} from "@/server/quality"
import type {ReadyStockSpeciesSummaryDto, ReadyStockSummaryResultDto} from "@/server/quality";
import { rejectionKey } from "@/lib/call-action"
import { formatStockNumber } from "@/components/stock/quantity-format"

export function ReadySeedlingsCard() {
  const { t, locale } = useI18n()
  const [data, setData] = useState<ReadyStockSummaryResultDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<MessageKey | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await getReadyStockSummaryFn()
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

  return (
    <Card className="flex flex-col">
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <div className="flex items-center gap-2">
          <div className="flex size-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
            <Trees className="size-4" />
          </div>
          <div>
            <CardTitle className="text-base font-semibold">
              {t("dashboard.readySeedlings.title")}
            </CardTitle>
            <p className="text-xs text-muted-foreground">
              {t("dashboard.readySeedlings.subtitle")}
            </p>
          </div>
        </div>

        {data && (
          <Badge
            variant="outline"
            className="border-emerald-500/40 bg-emerald-500/10 font-mono text-emerald-700 dark:text-emerald-400"
          >
            {formatStockNumber(data.grandTotalAvailable, locale)}
          </Badge>
        )}
      </CardHeader>

      <CardContent className="flex-1 pt-2">
        {loading && (
          <div className="flex items-center justify-center py-8">
            <span className="size-4 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-foreground" />
          </div>
        )}

        {!loading && error && (
          <div className="flex flex-col items-center justify-center py-6 text-center space-y-2">
            <AlertCircle className="size-5 text-destructive" />
            <p className="text-xs text-destructive">{t(error)}</p>
            <Button size="sm" variant="outline" onClick={() => void load()}>
              <RotateCcw className="me-1.5 size-3.5" />
              {t("care.tasks.actions.refresh")}
            </Button>
          </div>
        )}

        {!loading && !error && (!data || data.items.length === 0) && (
          <div className="flex flex-col items-center justify-center py-8 text-center text-muted-foreground space-y-2">
            <Trees className="size-8 stroke-1 text-muted-foreground/50" />
            <p className="text-xs">{t("dashboard.readySeedlings.empty")}</p>
          </div>
        )}

        {!loading && !error && data && data.items.length > 0 && (
          <div className="space-y-3">
            <div className="divide-y divide-border rounded-md border text-xs">
              {data.items.slice(0, 5).map((sp: ReadyStockSpeciesSummaryDto) => {
                const name = locale === "ar" ? sp.speciesNameAr : sp.speciesNameFr
                return (
                  <div
                    key={sp.speciesId}
                    className="flex items-center justify-between p-2.5 hover:bg-muted/40 transition-colors"
                  >
                    <div className="font-medium text-foreground">{name}</div>
                    <div className="flex items-center gap-3 font-mono">
                      <span className="text-emerald-600 font-semibold">
                        {formatStockNumber(sp.totalAvailable, locale)}{" "}
                        <span className="text-[10px] text-muted-foreground font-normal">
                          {t("dashboard.readySeedlings.available")}
                        </span>
                      </span>
                      {sp.totalReserved > 0 && (
                        <span className="text-amber-600">
                          {formatStockNumber(sp.totalReserved, locale)}{" "}
                          <span className="text-[10px] text-muted-foreground font-normal">
                            {t("dashboard.readySeedlings.reserved")}
                          </span>
                        </span>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>

            <div className="flex justify-end pt-1">
              <Link
                to="/nursery-stock"
                className={buttonVariants({ variant: "ghost", size: "sm" })}
              >
                <span>{t("dashboard.readySeedlings.viewAll")}</span>
                <ArrowRight className="ms-1.5 size-3.5" />
              </Link>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
