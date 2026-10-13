import { createFileRoute, useRouteContext } from "@tanstack/react-router"
import { useCallback, useEffect, useState } from "react"
import { AlertCircle, Lock, RotateCcw } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { MovementsTable } from "@/components/stock/movements-table"
import { rejectionKey } from "@/lib/call-action"
import { getPolicies } from "@/server/settings"
import { getStockFormOptions, type StockFormOptions } from "@/server/stock"

export const Route = createFileRoute("/_admin/stock/movements")({
  staticData: {
    title: "nav.stockMovements",
  },
  component: StockMovementsPage,
})

function StockMovementsPage() {
  const { t } = useI18n()
  const { viewer } = useRouteContext({ from: "/_admin" })
  const [options, setOptions] = useState<StockFormOptions | null>(null)
  const [optionsError, setOptionsError] = useState<MessageKey | null>(null)
  const [weightUnit, setWeightUnit] = useState<"ton" | "kg">("ton")

  const fetchOptions = useCallback(() => {
    setOptionsError(null)
    getStockFormOptions()
      .then((opts) => setOptions(opts))
      .catch((err) => {
        const key = rejectionKey(err) as MessageKey
        setOptionsError(key)
      })
  }, [])

  useEffect(() => {
    fetchOptions()
    getPolicies()
      .then((pols) => {
        if (pols["display.weight_unit"]) {
          setWeightUnit(pols["display.weight_unit"])
        }
      })
      .catch(() => {
        // default "ton"
      })
  }, [fetchOptions])

  if (optionsError === "errors.permission") {
    return (
      <Card className="flex flex-col items-center justify-center p-8 text-center space-y-3">
        <div className="flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <Lock className="size-6" />
        </div>
        <h3 className="text-lg font-semibold">{t("stock.noAccess")}</h3>
        <p className="text-sm text-muted-foreground max-w-md">
          {t("stock.noAccessDescription")}
        </p>
      </Card>
    )
  }

  if (optionsError) {
    return (
      <Card className="flex flex-col items-center justify-center p-8 text-center space-y-3">
        <div className="flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <AlertCircle className="size-6" />
        </div>
        <h3 className="text-lg font-semibold">{t(optionsError)}</h3>
        <Button variant="outline" onClick={fetchOptions}>
          <RotateCcw className="me-2 size-4" />
          {t("stock.actions.retry")}
        </Button>
      </Card>
    )
  }

  return (
    <div className="flex flex-1 flex-col gap-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t("stock.movements.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("stock.movements.subtitle")}</p>
      </div>

      <MovementsTable
        formOptions={options ?? undefined}
        permissions={viewer.permissions}
        weightUnit={weightUnit}
        onRefreshOptions={fetchOptions}
      />
    </div>
  )
}
