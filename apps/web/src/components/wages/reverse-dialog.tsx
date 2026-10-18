import { useState  } from "react"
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
import { reversePaymentFn  } from "@/server/wages"
import type {WagePaymentDetailDto} from "@/server/wages";
import { processActionResultError  } from "./form-errors"
import type {FormErrorState} from "./form-errors";

export function ReverseDialog({
  open,
  onOpenChange,
  paymentId,
  description,
  onSuccess,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  paymentId: string
  description?: string
  onSuccess: (payment: WagePaymentDetailDto) => void
}) {
  const { t } = useI18n()
  const [reason, setReason] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [errorState, setErrorState] = useState<FormErrorState>({
    fieldErrors: {},
    bannerError: null,
  })

  const reset = () => {
    setReason("")
    setErrorState({ fieldErrors: {}, bannerError: null })
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    setErrorState({ fieldErrors: {}, bannerError: null })

    const result = await callAction(() =>
      reversePaymentFn({
        data: {
          id: paymentId,
          reason: reason.trim(),
        },
      })
    )

    setSubmitting(false)

    if (result.ok) {
      reset()
      onOpenChange(false)
      onSuccess(result.data)
    } else {
      setErrorState(
        processActionResultError(
          result.error,
          (f) => f === "reason",
          (k, p) => t(k, p)
        )
      )
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset()
        onOpenChange(next)
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("wages.payments.reverseDialogTitle")}</DialogTitle>
          <DialogDescription>
            {description ?? t("wages.payments.reverseDialogDescription")}
          </DialogDescription>
        </DialogHeader>

        {errorState.bannerError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
          >
            <AlertCircle className="size-4 shrink-0 mt-0.5" />
            <span>{errorState.bannerError}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="reason">{t("wages.payments.reverseReason")} *</Label>
            <Textarea
              id="reason"
              rows={3}
              maxLength={200}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value)
                setErrorState((prev) => ({
                  ...prev,
                  fieldErrors: { ...prev.fieldErrors, reason: "" },
                }))
              }}
              placeholder={t("wages.payments.reverseReasonPlaceholder")}
              required
            />
            {errorState.fieldErrors.reason && (
              <p className="text-xs text-destructive">
                {t(errorState.fieldErrors.reason as MessageKey)}
              </p>
            )}
          </div>

          <DialogFooter className="gap-2 sm:gap-0 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                reset()
                onOpenChange(false)
              }}
              disabled={submitting}
            >
              {t("wages.payments.cancel")}
            </Button>
            <Button type="submit" variant="destructive" disabled={submitting}>
              {submitting ? t("wages.workerDetail.saving") : t("wages.payments.confirmReverse")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
