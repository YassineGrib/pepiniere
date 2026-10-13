import { createFileRoute, useRouteContext } from "@tanstack/react-router"
import { useEffect, useState } from "react"
import { Lock } from "lucide-react"

import { Card } from "@workspace/ui/components/card"
import { useI18n } from "@workspace/i18n/react"

import { CountsTable } from "@/components/stock/counts-table"
import { getStockFormOptions, type StockFormOptions } from "@/server/stock"

export const Route = createFileRoute("/_admin/stock/counts/")({
  staticData: {
    title: "nav.stockCounts",
  },
  component: StockCountsIndexPage,
})

function StockCountsIndexPage() {
  const { t } = useI18n()
  const { viewer } = useRouteContext({ from: "/_admin" })
  const [options, setOptions] = useState<StockFormOptions | null>(null)
  const [optionsError, setOptionsError] = useState<string | null>(null)

  useEffect(() => {
    getStockFormOptions()
      .then((opts) => setOptions(opts))
      .catch((err) => {
        const msg = err instanceof Error ? err.message : String(err)
        setOptionsError(
          msg.includes("errors.permission") ? "errors.permission" : "errors.unexpected"
        )
      })
  }, [])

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

  return (
    <div className="flex flex-1 flex-col gap-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t("stock.counts.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("stock.counts.subtitle")}</p>
      </div>

      <CountsTable
        formOptions={options ?? undefined}
        permissions={viewer.permissions}
      />
    </div>
  )
}
