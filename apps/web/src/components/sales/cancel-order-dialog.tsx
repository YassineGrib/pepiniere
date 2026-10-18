import { useEffect, useState  } from "react"
import type {FormEvent} from "react";
import { AlertCircle } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import { Label } from "@workspace/ui/components/label"
import { Textarea } from "@workspace/ui/components/textarea"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { callAction } from "@/lib/call-action"
import { cancelOrderFn  } from "@/server/sales"
import type {OrderDetailDto} from "@/server/sales";

export function CancelOrderDialog({
  open,
  onOpenChange,
  orderId,
  orderNumber,
  onSuccess,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  orderId: string
  orderNumber: string
  onSuccess: (order: OrderDetailDto) => void
}) {
  const { t } = useI18n()

  const [reason, setReason] = useState("")
  const [cancelling, setCancelling] = useState(false)
  const [errorBanner, setErrorBanner] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  useEffect(() => {
    if (open) {
      setReason("")
      setErrorBanner(null)
      setFieldErrors({})
    }
  }, [open])

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setErrorBanner(null)
    setFieldErrors({})

    const trimmed = reason.trim()
    if (!trimmed) {
      setFieldErrors({ reason: "errors.field.required" })
      return
    }

    setCancelling(true)
    try {
      const res = await callAction(() =>
        cancelOrderFn({
          data: {
            id: orderId,
            reason: trimmed,
          },
        })
      )

      if (res.ok) {
        onSuccess(res.data)
        onOpenChange(false)
      } else {
        if (res.error.fieldErrors) {
          setFieldErrors(res.error.fieldErrors)
        }
        setErrorBanner(res.error.key)
      }
    } finally {
      setCancelling(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <form onSubmit={handleSubmit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{t("sales.orders.cancel")}</DialogTitle>
            <DialogDescription>
              {orderNumber}
            </DialogDescription>
          </DialogHeader>

          {/* Error Banner */}
          {errorBanner && (
            <div className="flex items-center gap-2 p-3 text-sm text-destructive bg-destructive/10 border border-destructive/20 rounded-md">
              <AlertCircle className="size-4 shrink-0" />
              <span>{t(errorBanner as MessageKey) || errorBanner}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="cancel-reason">
              {t("sales.orders.cancelReason")}
              <span className="text-destructive"> *</span>
            </Label>
            <Textarea
              id="cancel-reason"
              value={reason}
              maxLength={200}
              rows={3}
              placeholder={t("sales.orders.cancelReason")}
              onChange={(e) => {
                setReason(e.target.value)
                if (fieldErrors.reason) {
                  setFieldErrors((prev) => {
                    const next = { ...prev }
                    delete next.reason
                    return next
                  })
                }
              }}
              aria-invalid={Boolean(fieldErrors.reason)}
            />
            {fieldErrors.reason && (
              <p className="text-xs text-destructive">
                {t(fieldErrors.reason as MessageKey) || fieldErrors.reason}
              </p>
            )}
          </div>

          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={cancelling}
              onClick={() => onOpenChange(false)}
            >
              {t("settings.sachetTypes.cancel")}
            </Button>
            <Button type="submit" variant="destructive" disabled={cancelling}>
              {cancelling ? t("settings.saving") : t("sales.orders.cancel")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
