import { createFileRoute, redirect } from "@tanstack/react-router"
import { useCallback, useEffect, useState } from "react"
import { AlertCircle, Loader2, RotateCcw } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { InvoiceDocument } from "@/components/print/invoice-document"
import { getInvoicePrintFn  } from "@/server/commerce"
import type {InvoicePrintDto} from "@/server/commerce";
import { getViewer } from "@/server/tenant"

export const Route = createFileRoute("/print/invoice/$id")({
  beforeLoad: async () => {
    const viewer = await getViewer()
    if (viewer.status === "anonymous") throw redirect({ to: "/auth/login" })
    if (viewer.status === "needs-nursery")
      throw redirect({ to: "/onboarding/nursery" })
    return { viewer }
  },
  component: PrintInvoiceRoute,
})

function PrintInvoiceRoute() {
  const { id } = Route.useParams()
  const { t } = useI18n()
  const [invoice, setInvoice] = useState<InvoicePrintDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const loadData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await getInvoicePrintFn({ data: { id } })
      setInvoice(data)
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

  if (error || !invoice) {
    return (
      <div className="flex h-screen items-center justify-center p-4">
        <Card className="flex flex-col items-center justify-center p-8 text-center space-y-3 max-w-md">
          <AlertCircle className="size-8 text-destructive" />
          <h3 className="text-lg font-semibold">
            {t((error ?? "errors.payment.invoiceNotFound") as MessageKey)}
          </h3>
          <Button variant="outline" onClick={loadData}>
            <RotateCcw className="me-2 size-4" />
            {t("stock.actions.retry")}
          </Button>
        </Card>
      </div>
    )
  }

  return <InvoiceDocument invoice={invoice} />
}
