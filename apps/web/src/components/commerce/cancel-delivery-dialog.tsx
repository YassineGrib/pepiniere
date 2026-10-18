import { useState  } from "react"
import type {FormEvent} from "react";
import { AlertCircle, Loader2 } from "lucide-react"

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
import { cancelDeliveryFn  } from "@/server/commerce"
import type {DeliveryDetailDto} from "@/server/commerce";

export function CancelDeliveryDialog({
  open,
  onOpenChange,
  deliveryId,
  deliveryNumber,
  onSuccess,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  deliveryId: string
  deliveryNumber: string
  onSuccess?: (delivery: DeliveryDetailDto) => void
}) {
  const { t } = useI18n()
  const [reason, setReason] = useState("")
  const [pending, setPending] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setFieldErrors({})
    setFormError(null)
    setPending(true)

    try {
      const res = await callAction(() =>
        cancelDeliveryFn({
          data: {
            id: deliveryId,
            reason: reason.trim(),
          },
        })
      )

      if (!res.ok) {
        if (res.error.fieldErrors) {
          setFieldErrors(res.error.fieldErrors)
        }
        setFormError(res.error.key)
        return
      }

      onOpenChange(false)
      onSuccess?.(res.data)
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <form onSubmit={handleSubmit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{t("sales.deliveries.cancel")}</DialogTitle>
            <DialogDescription>
              {deliveryNumber}
            </DialogDescription>
          </DialogHeader>

          {/* Error Banner */}
          {formError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
            >
              <AlertCircle className="size-4 shrink-0" />
              <span>{t(formError as MessageKey)}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="cancel-delivery-reason">
              {t("sales.orders.cancelReason")}
              <span className="text-destructive"> *</span>
            </Label>
            <Textarea
              id="cancel-delivery-reason"
              value={reason}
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
              rows={3}
              maxLength={200}
              aria-invalid={Boolean(fieldErrors.reason)}
            />
            {fieldErrors.reason && (
              <p className="text-xs text-destructive">
                {t(fieldErrors.reason as MessageKey)}
              </p>
            )}
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={pending}
            >
              {t("catalogs.common.cancel")}
            </Button>
            <Button type="submit" variant="destructive" disabled={pending}>
              {pending && <Loader2 className="me-2 size-4 animate-spin" />}
              {t("sales.deliveries.cancel")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
