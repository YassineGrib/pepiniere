import { useEffect, useState  } from "react"
import type {FormEvent} from "react";
import { AlertCircle, Sliders } from "lucide-react"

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
import { Textarea } from "@workspace/ui/components/textarea"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { callAction } from "@/lib/call-action"
import { formatStockNumber } from "@/components/stock/quantity-format"
import { processActionResultError } from "@/components/production/form-errors"
import { postNurseryStockFn  } from "@/server/quality"
import type {NurseryStockRowDto} from "@/server/quality";

function parseSignedInteger(val: string): number | null {
  const trimmed = val.trim()
  if (!trimmed) return null
  if (!/^[-+]?\d+$/.test(trimmed)) return null
  const n = Number(trimmed)
  if (!Number.isSafeInteger(n) || n === 0) return null
  return n
}

export function AdjustDialog({
  open,
  onOpenChange,
  target,
  onSuccess,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  target: NurseryStockRowDto | null
  onSuccess?: () => void
}) {
  const { t, locale } = useI18n()

  const [qty, setQty] = useState("")
  const [reason, setReason] = useState("")
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID())

  const [submitting, setSubmitting] = useState(false)
  const [bannerError, setBannerError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [errorParams, setErrorParams] = useState<Record<string, string | number> | undefined>()

  useEffect(() => {
    if (open) {
      setQty("")
      setReason("")
      setIdempotencyKey(crypto.randomUUID())
      setBannerError(null)
      setFieldErrors({})
      setErrorParams(undefined)
      setSubmitting(false)
    }
  }, [open])

  if (!target) return null

  const parsedQty = parseSignedInteger(qty)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setBannerError(null)
    setFieldErrors({})
    setErrorParams(undefined)

    const errors: Record<string, string> = {}
    if (parsedQty === null) {
      errors.qty = "errors.field.number"
    } else if (parsedQty < 0 && Math.abs(parsedQty) > target.onHand) {
      errors.qty = "errors.nurseryStock.insufficient"
      setErrorParams({ available: formatStockNumber(target.onHand, locale) })
    }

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
      postNurseryStockFn({
        data: {
          batchId: target.batchId,
          locationId: target.locationId,
          type: "adjustment",
          reason: reason.trim(),
          qty: parsedQty as number,
          idempotencyKey,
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
        (field) => field === "reason" || field === "qty",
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
              <Sliders className="size-5 text-amber-600" />
              <span>{t("nurseryStock.dialogs.adjustment.title")}</span>
            </DialogTitle>
            <DialogDescription>
              {t("nurseryStock.dialogs.adjustment.description")} &bull;{" "}
              <span className="font-semibold text-foreground font-mono">{target.batchNumber}</span> (
              {target.locationName})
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
            <div className="flex items-center justify-between">
              <Label htmlFor="adjust-qty">
                {t("nurseryStock.dialogs.adjustment.qty")}
                <span className="text-destructive"> *</span>
              </Label>
              <span className="text-xs text-muted-foreground font-mono">
                {t("nurseryStock.dialogs.adjustment.currentStock", {
                  qty: formatStockNumber(target.onHand, locale),
                })}
              </span>
            </div>
            <Input
              id="adjust-qty"
              type="text"
              inputMode="numeric"
              placeholder="+50 ou -20"
              value={qty}
              onChange={(e) => {
                setQty(e.target.value)
                if (fieldErrors.qty) {
                  setFieldErrors((prev) => {
                    const next = { ...prev }
                    delete next.qty
                    return next
                  })
                }
              }}
              aria-invalid={Boolean(fieldErrors.qty)}
            />
            {fieldErrors.qty && (
              <p className="text-xs text-destructive">
                {t(fieldErrors.qty as MessageKey, errorParams)}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="adjust-reason">
              {t("nurseryStock.dialogs.adjustment.reason")}
              <span className="text-destructive"> *</span>
            </Label>
            <Textarea
              id="adjust-reason"
              rows={3}
              required
              maxLength={200}
              placeholder={t("nurseryStock.dialogs.adjustment.reasonPlaceholder")}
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
              {t("nurseryStock.dialogs.adjustment.cancel")}
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? "..." : t("nurseryStock.dialogs.adjustment.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
