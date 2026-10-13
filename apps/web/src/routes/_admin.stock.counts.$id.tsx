import { createFileRoute, useRouteContext } from "@tanstack/react-router"
import { useCallback, useEffect, useState } from "react"
import { AlertCircle, Lock, RotateCcw } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { CountEditor } from "@/components/stock/count-editor"
import { rejectionKey } from "@/lib/call-action"
import { getPolicies } from "@/server/settings"
import { getStockFormOptions, type StockFormOptions } from "@/server/stock"

export const Route = createFileRoute("/_admin/stock/counts/$id")({
  staticData: {
    title: "stock.counts.editorTitle",
  },
  component: StockCountDetailPage,
})

function StockCountDetailPage() {
  const { id } = Route.useParams()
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
      <CountEditor
        countId={id}
        permissions={viewer.permissions}
        formOptions={options ?? undefined}
        weightUnit={weightUnit}
        onSaved={fetchOptions}
      />
    </div>
  )
}
