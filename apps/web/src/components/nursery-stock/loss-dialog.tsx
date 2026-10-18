import { useEffect, useState  } from "react"
import type {FormEvent} from "react";
import { AlertCircle, AlertOctagon } from "lucide-react"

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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import { NURSERY_LOSS_REASONS  } from "@workspace/domain"
import type {NurseryLossReason} from "@workspace/domain";
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { callAction } from "@/lib/call-action"
import { formatStockNumber } from "@/components/stock/quantity-format"
import { parseNonNegativeInteger } from "@/components/production/integer-parser"
import { processActionResultError } from "@/components/production/form-errors"
import { postNurseryStockFn  } from "@/server/quality"
import type {NurseryStockRowDto} from "@/server/quality";

export function LossDialog({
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

  const [reason, setReason] = useState<NurseryLossReason | "">("")
  const [qty, setQty] = useState("")
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID())

  const [submitting, setSubmitting] = useState(false)
  const [bannerError, setBannerError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [errorParams, setErrorParams] = useState<Record<string, string | number> | undefined>()

  useEffect(() => {
    if (open) {
      setReason("")
      setQty("")
      setIdempotencyKey(crypto.randomUUID())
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
    if (!reason) {
      errors.reason = "errors.field.required"
    }

    const parsedQty = parseNonNegativeInteger(qty, { required: true, min: 1 })
    if (!parsedQty.ok) {
      errors.qty = parsedQty.errorKey
      if (parsedQty.errorParams) {
        setErrorParams(parsedQty.errorParams)
      }
    } else if (parsedQty.value > target.available) {
      errors.qty = "errors.nurseryStock.insufficient"
      setErrorParams({ available: formatStockNumber(target.available, locale) })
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
          type: "loss",
          reason,
          qty: parsedQty.ok ? parsedQty.value : 0,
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
              <AlertOctagon className="size-5 text-destructive" />
              <span>{t("nurseryStock.dialogs.loss.title")}</span>
            </DialogTitle>
            <DialogDescription>
              {t("nurseryStock.dialogs.loss.description")} &bull;{" "}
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
            <Label htmlFor="loss-reason">
              {t("nurseryStock.dialogs.loss.reason")}
              <span className="text-destructive"> *</span>
            </Label>
            <Select
              value={reason}
              onValueChange={(val: string | null) => {
                setReason((val ?? "") as NurseryLossReason | "")
                if (fieldErrors.reason) {
                  setFieldErrors((prev) => {
                    const next = { ...prev }
                    delete next.reason
                    return next
                  })
                }
              }}
            >
              <SelectTrigger id="loss-reason" aria-invalid={Boolean(fieldErrors.reason)}>
                <SelectValue placeholder={t("nurseryStock.dialogs.loss.reasonPlaceholder")}>
                  {reason
                    ? t(`quality.lossCauses.${reason}` as MessageKey)
                    : t("nurseryStock.dialogs.loss.reasonPlaceholder")}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {NURSERY_LOSS_REASONS.map((r) => (
                  <SelectItem key={r} value={r}>
                    {t(`quality.lossCauses.${r}` as MessageKey)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {fieldErrors.reason && (
              <p className="text-xs text-destructive">
                {t(fieldErrors.reason as MessageKey, errorParams)}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="loss-qty">
                {t("nurseryStock.dialogs.loss.qty")}
                <span className="text-destructive"> *</span>
              </Label>
              <span className="text-xs text-muted-foreground font-mono">
                {t("nurseryStock.dialogs.loss.available", {
                  qty: formatStockNumber(target.available, locale),
                })}
              </span>
            </div>
            <Input
              id="loss-qty"
              value={qty}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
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

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={() => onOpenChange(false)}
            >
              {t("nurseryStock.dialogs.loss.cancel")}
            </Button>
            <Button type="submit" variant="destructive" disabled={submitting}>
              {submitting ? "..." : t("nurseryStock.dialogs.loss.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
