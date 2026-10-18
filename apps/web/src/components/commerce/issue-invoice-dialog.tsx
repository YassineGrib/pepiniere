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
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import { todayInAlgeria } from "@workspace/domain"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { callAction } from "@/lib/call-action"
import { issueInvoiceFn  } from "@/server/commerce"
import type {InvoiceViewDto} from "@/server/commerce";

export function IssueInvoiceDialog({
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
  onSuccess?: (invoice: InvoiceViewDto) => void
}) {
  const { t } = useI18n()
  const [invoiceDate, setInvoiceDate] = useState<string>(() => todayInAlgeria())
  const [paymentTerms, setPaymentTerms] = useState<"cash" | "credit">("cash")
  const [dueDate, setDueDate] = useState<string>(() => todayInAlgeria())
  const [pending, setPending] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setFieldErrors({})
    setFormError(null)
    setPending(true)

    try {
      const payload = {
        deliveryId,
        invoiceDate: invoiceDate.trim() || undefined,
        paymentTerms,
        dueDate: paymentTerms === "cash" ? invoiceDate : dueDate.trim() || undefined,
      }

      const res = await callAction(() =>
        issueInvoiceFn({
          data: payload,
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
            <DialogTitle>{t("sales.invoices.issue")}</DialogTitle>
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

          {/* Invoice Date */}
          <div className="space-y-1.5">
            <Label htmlFor="issue-invoice-date">
              {t("sales.invoices.invoiceDate")}
              <span className="text-destructive"> *</span>
            </Label>
            <Input
              id="issue-invoice-date"
              type="date"
              value={invoiceDate}
              onChange={(e) => {
                const val = e.target.value
                setInvoiceDate(val)
                if (paymentTerms === "cash") {
                  setDueDate(val)
                }
                if (fieldErrors.invoiceDate) {
                  setFieldErrors((prev) => {
                    const next = { ...prev }
                    delete next.invoiceDate
                    return next
                  })
                }
              }}
              aria-invalid={Boolean(fieldErrors.invoiceDate)}
            />
            {fieldErrors.invoiceDate && (
              <p className="text-xs text-destructive">
                {t(fieldErrors.invoiceDate as MessageKey)}
              </p>
            )}
          </div>

          {/* Payment Terms */}
          <div className="space-y-1.5">
            <Label htmlFor="issue-payment-terms">
              {t("sales.invoices.paymentTerms")}
              <span className="text-destructive"> *</span>
            </Label>
            <Select
              value={paymentTerms}
              onValueChange={(val) => {
                const terms = val as "cash" | "credit"
                setPaymentTerms(terms)
                if (terms === "cash") {
                  setDueDate(invoiceDate)
                }
                if (fieldErrors.paymentTerms) {
                  setFieldErrors((prev) => {
                    const next = { ...prev }
                    delete next.paymentTerms
                    return next
                  })
                }
              }}
            >
              <SelectTrigger id="issue-payment-terms" aria-invalid={Boolean(fieldErrors.paymentTerms)}>
                <SelectValue placeholder={t("catalogs.common.choose")}>
                  {t(`sales.paymentTerms.${paymentTerms}` as MessageKey)}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="cash">
                  {t("sales.paymentTerms.cash")}
                </SelectItem>
                <SelectItem value="credit">
                  {t("sales.paymentTerms.credit")}
                </SelectItem>
              </SelectContent>
            </Select>
            {fieldErrors.paymentTerms && (
              <p className="text-xs text-destructive">
                {t(fieldErrors.paymentTerms as MessageKey)}
              </p>
            )}
          </div>

          {/* Due Date (for credit) */}
          {paymentTerms === "credit" && (
            <div className="space-y-1.5">
              <Label htmlFor="issue-due-date">
                {t("sales.invoices.dueDate")}
                <span className="text-destructive"> *</span>
              </Label>
              <Input
                id="issue-due-date"
                type="date"
                value={dueDate}
                min={invoiceDate}
                onChange={(e) => {
                  setDueDate(e.target.value)
                  if (fieldErrors.dueDate) {
                    setFieldErrors((prev) => {
                      const next = { ...prev }
                      delete next.dueDate
                      return next
                    })
                  }
                }}
                aria-invalid={Boolean(fieldErrors.dueDate)}
              />
              {fieldErrors.dueDate && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.dueDate as MessageKey)}
                </p>
              )}
            </div>
          )}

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
              {t("sales.invoices.issue")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
