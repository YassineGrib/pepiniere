import { createFileRoute, redirect } from "@tanstack/react-router"
import { useCallback, useEffect, useState } from "react"
import { AlertCircle, Loader2, RotateCcw } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { DeliveryNote } from "@/components/print/delivery-note"
import { getDeliveryPrintFn  } from "@/server/commerce"
import type {DeliveryPrintDto} from "@/server/commerce";
import { getViewer } from "@/server/tenant"

export const Route = createFileRoute("/print/delivery/$id")({
  beforeLoad: async () => {
    const viewer = await getViewer()
    if (viewer.status === "anonymous") throw redirect({ to: "/auth/login" })
    if (viewer.status === "needs-nursery")
      throw redirect({ to: "/onboarding/nursery" })
    return { viewer }
  },
  component: PrintDeliveryRoute,
})

function PrintDeliveryRoute() {
  const { id } = Route.useParams()
  const { t } = useI18n()
  const [delivery, setDelivery] = useState<DeliveryPrintDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const loadData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await getDeliveryPrintFn({ data: { id } })
      setDelivery(data)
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

  if (error || !delivery) {
    return (
      <div className="flex h-screen items-center justify-center p-4">
        <Card className="flex flex-col items-center justify-center p-8 text-center space-y-3 max-w-md">
          <AlertCircle className="size-8 text-destructive" />
          <h3 className="text-lg font-semibold">
            {t((error ?? "errors.delivery.notFound") as MessageKey)}
          </h3>
          <Button variant="outline" onClick={loadData}>
            <RotateCcw className="me-2 size-4" />
            {t("stock.actions.retry")}
          </Button>
        </Card>
      </div>
    )
  }

  return <DeliveryNote delivery={delivery} />
}
