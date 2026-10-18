import { createFileRoute, useRouteContext } from "@tanstack/react-router"
import { useCallback, useEffect, useState } from "react"
import { AlertCircle, Lock, RotateCcw } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { PurchaseEditor } from "@/components/purchasing/purchase-editor"
import { rejectionKey } from "@/lib/call-action"
import { getPurchaseFormOptions  } from "@/server/purchasing"
import type {PurchaseFormOptions} from "@/server/purchasing";

export type StockPurchaseDetailSearch = {
  receive?: string | number | boolean
}

export const Route = createFileRoute("/_admin/stock/purchases/$id")({
  validateSearch: (search: Record<string, unknown>): StockPurchaseDetailSearch => {
    return {
      receive: search.receive !== undefined ? (search.receive as string | number | boolean) : undefined,
    }
  },
  staticData: {
    title: "purchasing.editor.title",
  },
  component: StockPurchaseDetailPage,
})

function StockPurchaseDetailPage() {
  const { id } = Route.useParams()
  const search = Route.useSearch()
  const initialReceive =
    search.receive === "1" ||
    search.receive === 1 ||
    search.receive === true ||
    search.receive === "true"
  const { t } = useI18n()
  const { viewer } = useRouteContext({ from: "/_admin" })
  const [options, setOptions] = useState<PurchaseFormOptions | null>(null)
  const [optionsError, setOptionsError] = useState<MessageKey | null>(null)

  const fetchOptions = useCallback(() => {
    setOptionsError(null)
    getPurchaseFormOptions()
      .then((opts) => setOptions(opts))
      .catch((err) => {
        const key = rejectionKey(err) as MessageKey
        setOptionsError(key)
      })
  }, [])

  useEffect(() => {
    fetchOptions()
  }, [fetchOptions])

  if (optionsError === "errors.permission") {
    return (
      <Card className="flex flex-col items-center justify-center p-8 text-center space-y-3">
        <div className="flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <Lock className="size-6" />
        </div>
        <h3 className="text-lg font-semibold">{t("purchasing.noAccess")}</h3>
        <p className="text-sm text-muted-foreground max-w-md">
          {t("purchasing.noAccessDescription")}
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
      <PurchaseEditor
        key={id}
        purchaseId={id}
        initialReceiveNow={initialReceive}
        permissions={viewer.permissions}
        formOptions={options ?? undefined}
        weightUnit={options?.weightUnit ?? "ton"}
        onSaved={fetchOptions}
      />
    </div>
  )
}
