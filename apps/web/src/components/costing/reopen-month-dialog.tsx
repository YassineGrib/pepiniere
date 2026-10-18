import { useEffect, useState  } from "react"
import type {FormEvent} from "react";
import { AlertCircle, RotateCcw } from "lucide-react"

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
import { reopenOverheadFn } from "@/server/costing"

export function ReopenMonthDialog({
  open,
  onOpenChange,
  month,
  onSuccess,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  month: string
  onSuccess?: () => void
}) {
  const { t } = useI18n()

  const [reason, setReason] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  useEffect(() => {
    if (open) {
      setReason("")
      setFormError(null)
      setFieldErrors({})
    }
  }, [open])

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setFormError(null)
    setFieldErrors({})
    setSubmitting(true)

    try {
      const res = await callAction(() =>
        reopenOverheadFn({
          data: {
            month,
            reason: reason.trim(),
            requestId: crypto.randomUUID(),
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
      onSuccess?.()
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <form onSubmit={handleSubmit} className="space-y-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <RotateCcw className="size-5 text-amber-600" />
              <span>{t("costs.overhead.reopen")}</span>
            </DialogTitle>
            <DialogDescription>
              {t("costs.overhead.reopenReason")} — {month}
            </DialogDescription>
          </DialogHeader>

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
            <Label htmlFor="reopen-reason">
              {t("costs.overhead.reopenReason")}
              <span className="text-destructive"> *</span>
            </Label>
            <Textarea
              id="reopen-reason"
              rows={3}
              value={reason}
              maxLength={200}
              required
              placeholder={t("costs.overhead.reopenReasonPlaceholder")}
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
              <p className="text-xs text-destructive">{t(fieldErrors.reason as MessageKey)}</p>
            )}
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={() => onOpenChange(false)}
            >
              {t("stock.actions.cancel")}
            </Button>
            <Button type="submit" variant="destructive" disabled={submitting}>
              {submitting ? "..." : t("costs.overhead.reopen")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
