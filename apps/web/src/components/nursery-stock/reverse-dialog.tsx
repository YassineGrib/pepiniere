import { useEffect, useState  } from "react"
import type {FormEvent} from "react";
import { AlertCircle, Undo2 } from "lucide-react"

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
import { formatStockNumber } from "@/components/stock/quantity-format"
import { processActionResultError } from "@/components/production/form-errors"
import { reverseNurseryMovementFn  } from "@/server/quality"
import type {NurseryMovementRowDto} from "@/server/quality";

export function ReverseDialog({
  open,
  onOpenChange,
  target,
  onSuccess,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  target: NurseryMovementRowDto | null
  onSuccess?: () => void
}) {
  const { t, locale } = useI18n()

  const [reason, setReason] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [bannerError, setBannerError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [errorParams, setErrorParams] = useState<Record<string, string | number> | undefined>()

  useEffect(() => {
    if (open) {
      setReason("")
      setBannerError(null)
      setFieldErrors({})
      setErrorParams(undefined)
      setSubmitting(false)
    }
  }, [open])

  if (!target) return null

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setBannerError(null)
    setFieldErrors({})
    setErrorParams(undefined)

    const errors: Record<string, string> = {}
    if (!reason.trim()) {
      errors.reason = "errors.field.required"
    } else if (reason.trim().length > 200) {
      errors.reason = "errors.field.range"
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors)
      return
    }

    setSubmitting(true)
    const res = await callAction(() =>
      reverseNurseryMovementFn({
        data: {
          movementId: target.id,
          reason: reason.trim(),
        },
      })
    )

    setSubmitting(false)
    if (res.ok) {
      onOpenChange(false)
      onSuccess?.()
    } else {
      const state = processActionResultError(
        res.error,
        (field) => field === "reason",
        t
      )
      setFieldErrors(state.fieldErrors)
      setBannerError(state.bannerError)
      setErrorParams(state.errorParams)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <form onSubmit={handleSubmit} className="space-y-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Undo2 className="size-5 text-amber-600" />
              <span>{t("nurseryStock.dialogs.reverse.title")}</span>
            </DialogTitle>
            <DialogDescription>
              {t("nurseryStock.dialogs.reverse.description")} &bull;{" "}
              <span className="font-semibold text-foreground font-mono">{target.batchNumber}</span> (
              {target.locationName}) &bull;{" "}
              <span className="font-mono">{formatStockNumber(target.qty, locale)}</span>
            </DialogDescription>
          </DialogHeader>

          {bannerError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
            >
              <AlertCircle className="size-4 shrink-0" />
              <span>{bannerError}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="reverse-reason">
              {t("nurseryStock.dialogs.reverse.reason")}
              <span className="text-destructive"> *</span>
            </Label>
            <Textarea
              id="reverse-reason"
              rows={3}
              required
              maxLength={200}
              placeholder={t("nurseryStock.dialogs.reverse.reasonPlaceholder")}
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
              aria-invalid={Boolean(fieldErrors.reason)}
            />
            {fieldErrors.reason && (
              <p className="text-xs text-destructive">
                {t(fieldErrors.reason as MessageKey, errorParams)}
              </p>
            )}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={() => onOpenChange(false)}
            >
              {t("nurseryStock.dialogs.reverse.cancel")}
            </Button>
            <Button type="submit" variant="destructive" disabled={submitting}>
              {submitting ? "..." : t("nurseryStock.dialogs.reverse.confirm")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
