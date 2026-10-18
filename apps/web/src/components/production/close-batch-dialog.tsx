import { useEffect, useState  } from "react"
import type {FormEvent} from "react";
import { AlertCircle, AlertTriangle, Archive } from "lucide-react"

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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"
import { Textarea } from "@workspace/ui/components/textarea"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { callAction } from "@/lib/call-action"
import { formatStockNumber } from "@/components/stock/quantity-format"
import { processActionResultError } from "./form-errors"
import {
  closeBatchFn,
  getBatchNurseryStockFn
  
} from "@/server/quality"
import type {NurseryStockRowDto} from "@/server/quality";

export function CloseBatchDialog({
  open,
  onOpenChange,
  batchId,
  batchNumber,
  onSuccess,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  batchId: string
  batchNumber: string
  onSuccess: () => void
}) {
  const { t, locale } = useI18n()

  const [balances, setBalances] = useState<NurseryStockRowDto[]>([])
  const [loading, setLoading] = useState(false)
  const [note, setNote] = useState("")

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [errorParams, setErrorParams] = useState<Record<string, string | number> | undefined>()
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (open) {
      setNote("")
      setFieldErrors({})
      setFormError(null)
      setErrorParams(undefined)
      setSubmitting(false)
      setLoading(true)

      void getBatchNurseryStockFn({ data: { batchId } })
        .then((rows) => {
          setBalances(rows.filter((r) => r.onHand > 0))
        })
        .catch((err) => {
          setFormError(err instanceof Error ? err.message : "errors.unexpected")
        })
        .finally(() => {
          setLoading(false)
        })
    }
  }, [open, batchId])

  const totalOnHand = balances.reduce((sum, b) => sum + b.onHand, 0)
  const hasRemainingStock = totalOnHand > 0

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    setFieldErrors({})
    setFormError(null)
    setErrorParams(undefined)

    const res = await callAction(() =>
      closeBatchFn({
        data: {
          batchId,
          options: hasRemainingStock
            ? { force: true, note: note.trim() }
            : {},
        },
      })
    )

    setSubmitting(false)

    if (res.ok) {
      onOpenChange(false)
      onSuccess()
    } else {
      const state = processActionResultError(
        res.error,
        (field) => field === "note" || field === "batch",
        t
      )
      setFieldErrors(state.fieldErrors)
      setFormError(state.bannerError)
      setErrorParams(state.errorParams)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={handleSubmit} className="space-y-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Archive className="size-5 text-muted-foreground" />
              <span>{t("production.batches.closeDialog.title")} — {batchNumber}</span>
            </DialogTitle>
            <DialogDescription>
              {hasRemainingStock
                ? t("production.batches.closeDialog.descriptionWithStock")
                : t("production.batches.closeDialog.descriptionEmpty")}
            </DialogDescription>
          </DialogHeader>

          {formError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
            >
              <AlertCircle className="size-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {loading ? (
            <div className="flex items-center justify-center py-6">
              <span className="text-sm text-muted-foreground animate-pulse">...</span>
            </div>
          ) : hasRemainingStock ? (
            <div className="space-y-3">
              <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50/50 dark:bg-amber-950/20 p-3 text-xs flex items-start gap-2">
                <AlertTriangle className="size-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold block text-amber-900 dark:text-amber-200">
                    {t("production.batches.closeDialog.remainingBalances")}
                  </span>
                  <p className="text-muted-foreground text-[11px] pt-0.5">
                    Total : {formatStockNumber(totalOnHand, locale)} plants
                  </p>
                </div>
              </div>

              {/* Table of balances */}
              <div className="rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow className="h-8">
                      <TableHead className="text-xs py-1">
                        {t("stock.columns.location")}
                      </TableHead>
                      <TableHead className="text-end text-xs py-1">
                        {t("stock.columns.onHand")}
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {balances.map((b) => (
                      <TableRow key={b.id} className="h-8">
                        <TableCell className="text-xs py-1 font-medium">
                          {b.locationName}
                        </TableCell>
                        <TableCell className="text-end text-xs py-1 font-mono">
                          {formatStockNumber(b.onHand, locale)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {/* Reconciliation Note */}
              <div className="space-y-1.5 pt-1">
                <Label htmlFor="close-batch-note">
                  {t("production.batches.closeDialog.reconciliationNote")}
                  <span className="text-destructive"> *</span>
                </Label>
                <Textarea
                  id="close-batch-note"
                  rows={3}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={t("production.batches.closeDialog.reconciliationNotePlaceholder")}
                  aria-invalid={Boolean(fieldErrors.note)}
                />
                {fieldErrors.note && (
                  <p className="text-xs text-destructive">
                    {t(fieldErrors.note as MessageKey, errorParams)}
                  </p>
                )}
              </div>
            </div>
          ) : null}

          <DialogFooter className="gap-2 sm:gap-0 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              {t("production.batches.closeDialog.cancel")}
            </Button>
            <Button
              type="submit"
              variant={hasRemainingStock ? "destructive" : "default"}
              disabled={submitting || (hasRemainingStock && !note.trim())}
            >
              {submitting
                ? t("production.batches.closeDialog.closing")
                : t("production.batches.closeDialog.confirm")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
