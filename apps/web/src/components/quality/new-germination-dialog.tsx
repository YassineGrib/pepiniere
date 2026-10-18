import { useEffect, useMemo, useState  } from "react"
import type {FormEvent} from "react";
import { AlertCircle, Calculator } from "lucide-react"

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
import { todayInAlgeria } from "@workspace/domain"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { callAction } from "@/lib/call-action"
import { formatStockNumber } from "@/components/stock/quantity-format"
import { parseNonNegativeInteger } from "@/components/production/integer-parser"
import { processActionResultError } from "@/components/production/form-errors"
import {
  createGerminationCountFn
  
} from "@/server/quality"
import type {QualityBatchOptionsDto} from "@/server/quality";

const RENDERED_FIELDS = new Set([
  "date",
  "method",
  "samplePct",
  "inspected",
  "germinated",
  "notes",
])

export function NewGerminationDialog({
  open,
  onOpenChange,
  batchId,
  sownSachets,
  options,
  onSuccess,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  batchId: string
  sownSachets: number
  options: QualityBatchOptionsDto | null
  onSuccess: () => void
}) {
  const { t, locale } = useI18n()

  const [date, setDate] = useState("")
  const [method, setMethod] = useState<"full" | "sample">("full")
  const [samplePct, setSamplePct] = useState("")
  const [inspected, setInspected] = useState("")
  const [germinated, setGerminated] = useState("")
  const [notes, setNotes] = useState("")

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [errorParams, setErrorParams] = useState<Record<string, string | number> | undefined>()
  const [submitting, setSubmitting] = useState(false)

  // Initialize form when dialog opens
  useEffect(() => {
    if (open) {
      setDate(todayInAlgeria())
      const defaultMethod = options?.policy.method ?? "full"
      setMethod(defaultMethod)
      setSamplePct(options?.policy.samplePct ? String(options.policy.samplePct) : "10")
      setInspected("")
      setGerminated("")
      setNotes("")
      setFieldErrors({})
      setFormError(null)
      setErrorParams(undefined)
      setSubmitting(false)
    }
  }, [open, options])

  // Live calculation of estimated germinated count and germination %
  const parsedInspected = useMemo(() => {
    const res = parseNonNegativeInteger(inspected)
    return res.ok && res.value > 0 ? res.value : 0
  }, [inspected])

  const parsedGerminated = useMemo(() => {
    const res = parseNonNegativeInteger(germinated)
    return res.ok && res.value >= 0 ? res.value : 0
  }, [germinated])

  const liveRatePct = useMemo(() => {
    if (parsedInspected <= 0) return 0
    return Number(((parsedGerminated / parsedInspected) * 100).toFixed(1))
  }, [parsedInspected, parsedGerminated])

  const liveEstimate = useMemo(() => {
    if (parsedInspected <= 0) return 0
    if (method === "full") {
      return parsedGerminated
    }
    const sown = sownSachets > 0 ? sownSachets : (options?.sownSachets ?? 0)
    return Math.round((parsedGerminated * sown) / parsedInspected)
  }, [method, parsedInspected, parsedGerminated, sownSachets, options])

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    setFieldErrors({})
    setFormError(null)
    setErrorParams(undefined)

    const payload = {
      date: date.trim(),
      method,
      samplePct: method === "sample" ? Number(samplePct) || null : null,
      inspected: Number(inspected),
      germinated: Number(germinated),
      notes: notes.trim() || null,
    }

    const res = await callAction(() =>
      createGerminationCountFn({
        data: {
          batchId,
          input: payload,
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
        (field) => RENDERED_FIELDS.has(field),
        t
      )
      setFieldErrors(state.fieldErrors)
      setFormError(state.bannerError)
      setErrorParams(state.errorParams)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={handleSubmit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{t("quality.germination.dialog.title")}</DialogTitle>
            <DialogDescription>
              {t("quality.germination.dialog.description")}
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Date */}
            <div className="space-y-1.5">
              <Label htmlFor="germ-date">
                {t("quality.germination.dialog.date")}
                <span className="text-destructive"> *</span>
              </Label>
              <Input
                id="germ-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                aria-invalid={Boolean(fieldErrors.date)}
              />
              {fieldErrors.date && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.date as MessageKey, errorParams)}
                </p>
              )}
            </div>

            {/* Method */}
            <div className="space-y-1.5">
              <Label htmlFor="germ-method">
                {t("quality.germination.dialog.method")}
                <span className="text-destructive"> *</span>
              </Label>
              <Select
                value={method}
                onValueChange={(val) => setMethod(val as "full" | "sample")}
              >
                <SelectTrigger id="germ-method" aria-invalid={Boolean(fieldErrors.method)}>
                  <SelectValue>
                    {method === "full"
                      ? t("quality.germination.dialog.methodFull")
                      : t("quality.germination.dialog.methodSample")}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="full">
                    {t("quality.germination.dialog.methodFull")}
                  </SelectItem>
                  <SelectItem value="sample">
                    {t("quality.germination.dialog.methodSample")}
                  </SelectItem>
                </SelectContent>
              </Select>
              {fieldErrors.method && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.method as MessageKey, errorParams)}
                </p>
              )}
            </div>

            {/* Sample Percentage (when method is sample) */}
            {method === "sample" && (
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="germ-sample-pct">
                  {t("quality.germination.dialog.samplePct")}
                  <span className="text-destructive"> *</span>
                </Label>
                <Input
                  id="germ-sample-pct"
                  type="text"
                  inputMode="numeric"
                  value={samplePct}
                  onChange={(e) => setSamplePct(e.target.value)}
                  placeholder="10"
                  aria-invalid={Boolean(fieldErrors.samplePct)}
                />
                {fieldErrors.samplePct && (
                  <p className="text-xs text-destructive">
                    {t(fieldErrors.samplePct as MessageKey, errorParams)}
                  </p>
                )}
              </div>
            )}

            {/* Inspected */}
            <div className="space-y-1.5">
              <Label htmlFor="germ-inspected">
                {t("quality.germination.dialog.inspected")}
                <span className="text-destructive"> *</span>
              </Label>
              <Input
                id="germ-inspected"
                type="text"
                inputMode="numeric"
                value={inspected}
                onChange={(e) => setInspected(e.target.value)}
                placeholder={t("quality.germination.dialog.inspectedPlaceholder")}
                aria-invalid={Boolean(fieldErrors.inspected)}
              />
              {fieldErrors.inspected && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.inspected as MessageKey, errorParams)}
                </p>
              )}
            </div>

            {/* Germinated */}
            <div className="space-y-1.5">
              <Label htmlFor="germ-germinated">
                {t("quality.germination.dialog.germinated")}
                <span className="text-destructive"> *</span>
              </Label>
              <Input
                id="germ-germinated"
                type="text"
                inputMode="numeric"
                value={germinated}
                onChange={(e) => setGerminated(e.target.value)}
                placeholder={t("quality.germination.dialog.germinatedPlaceholder")}
                aria-invalid={Boolean(fieldErrors.germinated)}
              />
              {fieldErrors.germinated && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.germinated as MessageKey, errorParams)}
                </p>
              )}
            </div>
          </div>

          {/* Live Estimate Card */}
          {parsedInspected > 0 && (
            <div className="rounded-lg border bg-muted/40 p-3 text-xs space-y-1.5">
              <div className="flex items-center gap-1.5 font-semibold text-primary">
                <Calculator className="size-4" />
                <span>
                  {t("quality.germination.dialog.liveEstimate", {
                    count: formatStockNumber(liveEstimate, locale),
                    rate: formatStockNumber(liveRatePct, locale),
                  })}
                </span>
              </div>
              <p className="text-muted-foreground text-[11px]">
                {method === "sample"
                  ? t("quality.germination.dialog.sampleRatio", {
                      germinated: formatStockNumber(parsedGerminated, locale),
                      inspected: formatStockNumber(parsedInspected, locale),
                      sown: formatStockNumber(sownSachets || (options?.sownSachets ?? 0), locale),
                    })
                  : t("quality.germination.dialog.fullRatio", {
                      germinated: formatStockNumber(parsedGerminated, locale),
                      inspected: formatStockNumber(parsedInspected, locale),
                    })}
              </p>
            </div>
          )}

          {/* Notes */}
          <div className="space-y-1.5">
            <Label htmlFor="germ-notes">{t("quality.germination.dialog.notes")}</Label>
            <Textarea
              id="germ-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t("quality.germination.dialog.notesPlaceholder")}
              aria-invalid={Boolean(fieldErrors.notes)}
            />
            {fieldErrors.notes && (
              <p className="text-xs text-destructive">
                {t(fieldErrors.notes as MessageKey, errorParams)}
              </p>
            )}
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              {t("quality.germination.dialog.cancel")}
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting
                ? t("quality.germination.dialog.saving")
                : t("quality.germination.dialog.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
