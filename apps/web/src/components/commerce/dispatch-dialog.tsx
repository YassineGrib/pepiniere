import { useState  } from "react"
import type {FormEvent} from "react";
import { AlertCircle, AlertTriangle, Loader2 } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import { todayInAlgeria } from "@workspace/domain"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { callAction } from "@/lib/call-action"
import { dispatchDeliveryFn  } from "@/server/commerce"
import type {DeliveryDetailDto} from "@/server/commerce";

export function DispatchDialog({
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
  const [dispatchDate, setDispatchDate] = useState<string>(() => todayInAlgeria())
  const [pending, setPending] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [errorParams, setErrorParams] = useState<Record<string, string | number> | undefined>()
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setFieldErrors({})
    setFormError(null)
    setErrorParams(undefined)
    setPending(true)

    try {
      const res = await callAction(() =>
        dispatchDeliveryFn({
          data: {
            id: deliveryId,
            dispatchDate: dispatchDate.trim() || undefined,
          },
        })
      )

      if (!res.ok) {
        if (res.error.fieldErrors) {
          setFieldErrors(res.error.fieldErrors)
        }
        setFormError(res.error.key)
        setErrorParams(res.error.params)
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
            <DialogTitle>{t("sales.deliveries.dispatch")}</DialogTitle>
            <DialogDescription>
              {deliveryNumber}
            </DialogDescription>
          </DialogHeader>

          {/* Warning banner */}
          <div className="flex gap-2.5 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700/50 dark:bg-amber-950/30 dark:text-amber-200">
            <AlertTriangle className="size-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
            <div className="space-y-1">
              <p className="font-medium">{t("sales.deliveries.dispatch")}</p>
              <p className="text-xs leading-relaxed opacity-90">
                {t("nurseryStock.types.sale")} — {t("sales.deliveries.unitCost")}
              </p>
            </div>
          </div>

          {/* Error Banner */}
          {formError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
            >
              <AlertCircle className="size-4 shrink-0" />
              <span>
                {errorParams
                  ? t(formError as MessageKey, errorParams)
                  : t(formError as MessageKey)}
              </span>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="dispatch-date">
              {t("sales.deliveries.dispatchDate")}
              <span className="text-destructive"> *</span>
            </Label>
            <Input
              id="dispatch-date"
              type="date"
              value={dispatchDate}
              onChange={(e) => {
                setDispatchDate(e.target.value)
                if (fieldErrors.dispatchDate) {
                  setFieldErrors((prev) => {
                    const next = { ...prev }
                    delete next.dispatchDate
                    return next
                  })
                }
              }}
              aria-invalid={Boolean(fieldErrors.dispatchDate)}
            />
            {fieldErrors.dispatchDate && (
              <p className="text-xs text-destructive">
                {t(fieldErrors.dispatchDate as MessageKey)}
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
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="me-2 size-4 animate-spin" />}
              {t("sales.deliveries.dispatch")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
