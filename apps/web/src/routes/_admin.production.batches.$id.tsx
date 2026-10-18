import { createFileRoute, Link, useRouteContext } from "@tanstack/react-router"
import { useCallback, useEffect, useState } from "react"
import { AlertCircle, Lock, Printer, RotateCcw } from "lucide-react"

import { Button, buttonVariants } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { BatchEditor } from "@/components/production/batch-editor"
import { rejectionKey } from "@/lib/call-action"
import {
  getProductionFormOptions
  
} from "@/server/production"
import type {ProductionFormOptions} from "@/server/production";

export const Route = createFileRoute("/_admin/production/batches/$id")({
  staticData: {
    title: "nav.productionBatches",
  },
  component: ProductionBatchDetailPage,
})

function ProductionBatchDetailPage() {
  const { id } = Route.useParams()
  const { t } = useI18n()
  const { viewer } = useRouteContext({ from: "/_admin" })
  const [options, setOptions] = useState<ProductionFormOptions | null>(null)
  const [optionsError, setOptionsError] = useState<MessageKey | null>(null)

  const fetchOptions = useCallback(() => {
    setOptionsError(null)
    getProductionFormOptions()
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
      {id !== "new" && (
        <div className="flex items-center justify-end">
          <Link
            to="/print/batch-label/$id"
            params={{ id }}
            search={{ copies: 8 }}
            target="_blank"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <Printer className="me-1.5 size-4" />
            {t("production.batches.printLabel")}
          </Link>
        </div>
      )}
      <BatchEditor
        key={id}
        batchId={id}
        permissions={viewer.permissions}
        formOptions={options ?? undefined}
        refetchOptions={fetchOptions}
      />
    </div>
  )
}
