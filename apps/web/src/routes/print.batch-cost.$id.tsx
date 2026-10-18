import { createFileRoute, redirect } from "@tanstack/react-router"
import { useCallback, useEffect, useState } from "react"
import { AlertCircle, ArrowLeft, Loader2, Lock, RotateCcw } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { BatchCostSheetDocument } from "@/components/print/batch-cost-sheet"
import { getBatchCostFn  } from "@/server/costing"
import type {BatchCostDto} from "@/server/costing";
import { getBatchLabelFn  } from "@/server/print-batch"
import type {BatchLabelDto} from "@/server/print-batch";
import { getViewer } from "@/server/tenant"

export const Route = createFileRoute("/print/batch-cost/$id")({
  beforeLoad: async () => {
    const viewer = await getViewer()
    if (viewer.status === "anonymous") throw redirect({ to: "/auth/login" })
    if (viewer.status === "needs-nursery")
      throw redirect({ to: "/onboarding/nursery" })
    return { viewer }
  },
  component: PrintBatchCostRoute,
})

function PrintBatchCostRoute() {
  const { id } = Route.useParams()
  const { t } = useI18n()

  const [cost, setCost] = useState<BatchCostDto | null>(null)
  const [label, setLabel] = useState<BatchLabelDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const loadData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [costData, labelData] = await Promise.all([
        getBatchCostFn({ data: { batchId: id } }),
        getBatchLabelFn({ data: { id } }),
      ])
      setCost(costData)
      setLabel(labelData)
    } catch (err) {
      setError(err instanceof Error ? err.message : "errors.unexpected")
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    void loadData()
  }, [loadData])

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center">
        <Loader2 className="size-8 animate-spin text-muted-foreground" />
      </div>
    )
  }

  const isPermissionError =
    error === "errors.permission" ||
    (typeof error === "string" && error.includes("permission"))

  if (isPermissionError) {
    return (
      <div className="flex h-screen items-center justify-center p-4">
        <Card className="flex flex-col items-center justify-center p-8 text-center space-y-3 max-w-md">
          <div className="flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
            <Lock className="size-6" />
          </div>
          <h3 className="text-lg font-semibold">{t("stock.noAccess")}</h3>
          <p className="text-sm text-muted-foreground">
            {t("stock.noAccessDescription")}
          </p>
          <Button variant="outline" onClick={() => window.history.back()}>
            <ArrowLeft className="me-2 size-4" />
            Retour
          </Button>
        </Card>
      </div>
    )
  }

  if (error || !cost || !label) {
    return (
      <div className="flex h-screen items-center justify-center p-4">
        <Card className="flex flex-col items-center justify-center p-8 text-center space-y-3 max-w-md">
          <AlertCircle className="size-8 text-destructive" />
          <h3 className="text-lg font-semibold">
            {t((error ?? "errors.production.notFound") as MessageKey)}
          </h3>
          <Button variant="outline" onClick={loadData}>
            <RotateCcw className="me-2 size-4" />
            {t("stock.actions.retry")}
          </Button>
        </Card>
      </div>
    )
  }

  return <BatchCostSheetDocument cost={cost} label={label} />
}
