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
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import { Textarea } from "@workspace/ui/components/textarea"
import { EXPENSE_CATEGORIES  } from "@workspace/domain"
import type {ExpenseCategory} from "@workspace/domain";
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { callAction } from "@/lib/call-action"
import { createExpenseFn } from "@/server/costing"

export function ExpenseDialog({
  open,
  onOpenChange,
  defaultMonth,
  onSuccess,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  defaultMonth: string
  onSuccess?: () => void
}) {
  const { t } = useI18n()

  const [month, setMonth] = useState(defaultMonth)
  const [category, setCategory] = useState<ExpenseCategory | "">("")
  const [label, setLabel] = useState("")
  const [amount, setAmount] = useState("")
  const [notes, setNotes] = useState("")
  const [requestId, setRequestId] = useState("")

  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  useEffect(() => {
    if (open) {
      setMonth(defaultMonth)
      setCategory("")
      setLabel("")
      setAmount("")
      setNotes("")
      setFormError(null)
      setFieldErrors({})
      setRequestId(crypto.randomUUID())
    }
  }, [open, defaultMonth])

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setFormError(null)
    setFieldErrors({})
    setSubmitting(true)

    try {
      const res = await callAction(() =>
        createExpenseFn({
          data: {
            input: {
              month,
              category,
              label: label.trim(),
              amount: amount.trim(),
              notes: notes.trim() !== "" ? notes.trim() : null,
            },
            requestId,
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
            <DialogTitle>{t("costs.expenses.add")}</DialogTitle>
            <DialogDescription>{t("costs.expenses.title")}</DialogDescription>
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

          <div className="space-y-3">
            {/* Month */}
            <div className="space-y-1.5">
              <Label htmlFor="expense-month">
                {t("costs.expenses.month")}
                <span className="text-destructive"> *</span>
              </Label>
              <Input
                id="expense-month"
                type="month"
                value={month}
                onChange={(e) => {
                  setMonth(e.target.value)
                  if (fieldErrors.month) {
                    setFieldErrors((prev) => {
                      const next = { ...prev }
                      delete next.month
                      return next
                    })
                  }
                }}
                aria-invalid={Boolean(fieldErrors.month)}
              />
              {fieldErrors.month && (
                <p className="text-xs text-destructive">{t(fieldErrors.month as MessageKey)}</p>
              )}
            </div>

            {/* Category */}
            <div className="space-y-1.5">
              <Label htmlFor="expense-category">
                {t("costs.expenses.category")}
                <span className="text-destructive"> *</span>
              </Label>
              <Select
                value={category}
                onValueChange={(val) => {
                  setCategory(val as ExpenseCategory)
                  if (fieldErrors.category) {
                    setFieldErrors((prev) => {
                      const next = { ...prev }
                      delete next.category
                      return next
                    })
                  }
                }}
              >
                <SelectTrigger id="expense-category" aria-invalid={Boolean(fieldErrors.category)}>
                  <SelectValue placeholder={t("costs.expenses.category")}>
                    {category
                      ? t(`costs.categories.${category}` as MessageKey)
                      : t("costs.expenses.category")}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {EXPENSE_CATEGORIES.map((cat) => (
                    <SelectItem key={cat} value={cat}>
                      {t(`costs.categories.${cat}` as MessageKey)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {fieldErrors.category && (
                <p className="text-xs text-destructive">{t(fieldErrors.category as MessageKey)}</p>
              )}
            </div>

            {/* Label */}
            <div className="space-y-1.5">
              <Label htmlFor="expense-label">
                {t("costs.expenses.label")}
                <span className="text-destructive"> *</span>
              </Label>
              <Input
                id="expense-label"
                value={label}
                maxLength={120}
                placeholder={t("costs.expenses.labelPlaceholder")}
                onChange={(e) => {
                  setLabel(e.target.value)
                  if (fieldErrors.label) {
                    setFieldErrors((prev) => {
                      const next = { ...prev }
                      delete next.label
                      return next
                    })
                  }
                }}
                aria-invalid={Boolean(fieldErrors.label)}
              />
              {fieldErrors.label && (
                <p className="text-xs text-destructive">{t(fieldErrors.label as MessageKey)}</p>
              )}
            </div>

            {/* Amount */}
            <div className="space-y-1.5">
              <Label htmlFor="expense-amount">
                {t("costs.expenses.amount")} (DA)
                <span className="text-destructive"> *</span>
              </Label>
              <Input
                id="expense-amount"
                value={amount}
                placeholder={t("costs.expenses.amountPlaceholder")}
                onChange={(e) => {
                  setAmount(e.target.value)
                  if (fieldErrors.amount) {
                    setFieldErrors((prev) => {
                      const next = { ...prev }
                      delete next.amount
                      return next
                    })
                  }
                }}
                aria-invalid={Boolean(fieldErrors.amount)}
              />
              {fieldErrors.amount && (
                <p className="text-xs text-destructive">{t(fieldErrors.amount as MessageKey)}</p>
              )}
            </div>

            {/* Notes */}
            <div className="space-y-1.5">
              <Label htmlFor="expense-notes">{t("costs.expenses.notes")}</Label>
              <Textarea
                id="expense-notes"
                value={notes}
                maxLength={500}
                rows={2}
                placeholder={t("costs.expenses.notesPlaceholder")}
                onChange={(e) => {
                  setNotes(e.target.value)
                  if (fieldErrors.notes) {
                    setFieldErrors((prev) => {
                      const next = { ...prev }
                      delete next.notes
                      return next
                    })
                  }
                }}
                aria-invalid={Boolean(fieldErrors.notes)}
              />
              {fieldErrors.notes && (
                <p className="text-xs text-destructive">{t(fieldErrors.notes as MessageKey)}</p>
              )}
            </div>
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
            <Button type="submit" disabled={submitting}>
              {submitting ? "..." : t("costs.expenses.add")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
