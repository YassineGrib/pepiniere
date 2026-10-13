import { useEffect, useState, type FormEvent } from "react"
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
import type { BaseUnit } from "@workspace/domain"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { callAction } from "@/lib/call-action"
import { formatQuantity, interpolateStockError } from "@/components/stock/quantity-format"
import {
  reverseReceiptFn,
  type PurchaseDetailItemDto,
  type PurchaseDetailReceiptDto,
} from "@/server/purchasing"

export function ReverseReceiptDialog({
  open,
  receipt,
  items,
  weightUnit = "ton",
  onOpenChange,
  onSuccess,
}: {
  open: boolean
  receipt: PurchaseDetailReceiptDto | null
  items?: PurchaseDetailItemDto[]
  weightUnit?: "ton" | "kg"
  onOpenChange: (open: boolean) => void
  onSuccess: () => void
}) {
  const { t, locale } = useI18n()
  const [reason, setReason] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  useEffect(() => {
    if (open) {
      setReason("")
      setError(null)
      setPending(false)
    }
  }, [open, receipt])

  if (!receipt) {
    return null
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    const trimmed = reason.trim()
    if (!trimmed) {
      setError(t("errors.field.required"))
      return
    }

    setPending(true)
    setError(null)

    const result = await callAction(() =>
      reverseReceiptFn({
        data: {
          receiptId: receipt.id,
          reason: trimmed,
        },
      })
    )

    setPending(false)

    if (result.ok) {
      onOpenChange(false)
      onSuccess()
    } else {
      const fieldErrors = result.error.fieldErrors
      if (fieldErrors) {
        const entries = Object.entries(fieldErrors)
        if (entries.length > 0 && entries[0]) {
          const [, errKey] = entries[0]
          const msg = interpolateStockError(
            errKey,
            result.error.params,
            undefined,
            locale,
            t,
            weightUnit
          )
          setError(msg)
          return
        }
      }
      setError(t(result.error.key as MessageKey))
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>{t("purchasing.reverseDialog.title")}</DialogTitle>
          <DialogDescription>
            {t("purchasing.reverseDialog.description")}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <span className="text-xs font-medium text-muted-foreground">
              {t("purchasing.reverseDialog.linesToReverse")}
            </span>
            <div className="max-h-48 overflow-y-auto rounded-lg border bg-muted/40 p-2 text-xs divide-y divide-border/50">
              {receipt.lines.map((l, idx) => {
                const item = items?.find((it) => it.id === l.itemId)
                const baseUnit = (item?.baseUnit ?? "g") as BaseUnit
                return (
                  <div
                    key={`${l.itemId}-${idx}`}
                    className="py-1.5 first:pt-0 last:pb-0 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-wrap">
                      <span className="font-medium truncate">{l.materialName}</span>
                      <span className="font-mono text-muted-foreground shrink-0">
                        {l.lotCode}
                      </span>
                      <span className="text-muted-foreground shrink-0">
                        • {l.locationName}
                      </span>
                    </div>
                    <span className="font-semibold shrink-0" dir="ltr">
                      {formatQuantity(l.qty, baseUnit, locale, weightUnit)}
                    </span>
                  </div>
                )
              })}
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
            >
              <AlertCircle className="size-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="receipt-reverse-reason">
              {t("purchasing.reverseDialog.reason")}
              <span className="text-destructive"> *</span>
            </Label>
            <Textarea
              id="receipt-reverse-reason"
              value={reason}
              maxLength={200}
              onChange={(e) => {
                setReason(e.target.value)
                if (error) setError(null)
              }}
              placeholder={t("purchasing.reverseDialog.reasonPlaceholder")}
              rows={3}
              aria-invalid={Boolean(error)}
              disabled={pending}
            />
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={pending}
            >
              {t("purchasing.reverseDialog.cancel")}
            </Button>
            <Button
              type="submit"
              variant="destructive"
              disabled={pending || !reason.trim()}
            >
              {pending ? t("purchasing.actions.reversing") : t("purchasing.reverseDialog.confirm")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
