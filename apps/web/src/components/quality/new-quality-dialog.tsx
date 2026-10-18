import { useEffect, useMemo, useState  } from "react"
import type {FormEvent} from "react";
import { AlertCircle, Calculator, CheckSquare, Plus, Trash2 } from "lucide-react"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { Checkbox } from "@workspace/ui/components/checkbox"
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
import {
  LOSS_CAUSES,
  todayInAlgeria
  
} from "@workspace/domain"
import type {LossCause} from "@workspace/domain";
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { callAction } from "@/lib/call-action"
import { formatStockNumber } from "@/components/stock/quantity-format"
import { parseNonNegativeInteger } from "@/components/production/integer-parser"
import { processActionResultError } from "@/components/production/form-errors"
import {
  createQualityCheckFn
  
} from "@/server/quality"
import type {QualityBatchOptionsDto} from "@/server/quality";

function rekeyArrayErrors(
  fieldErrors: Record<string, string>,
  prefix: string,
  removedIndex: number
): Record<string, string> {
  const next: Record<string, string> = {}
  for (const [k, v] of Object.entries(fieldErrors)) {
    if (k.startsWith(`${prefix}.`)) {
      const parts = k.split(".")
      const idx = Number(parts[1])
      if (idx === removedIndex) {
        continue
      } else if (idx > removedIndex) {
        parts[1] = String(idx - 1)
        next[parts.join(".")] = v
      } else {
        next[k] = v
      }
    } else {
      next[k] = v
    }
  }
  return next
}

type LossRowDraft = {
  id: string
  cause: LossCause | ""
  count: string
}

const RENDERED_FIELDS = new Set([
  "date",
  "method",
  "samplePct",
  "inspected",
  "healthy",
  "weak",
  "rejected",
  "notes",
  "losses",
])

export function NewQualityDialog({
  open,
  onOpenChange,
  batchId,
  availableSachets,
  options,
  onSuccess,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  batchId: string
  availableSachets: number
  options: QualityBatchOptionsDto | null
  onSuccess: () => void
}) {
  const { t, locale } = useI18n()

  const [date, setDate] = useState("")
  const [method, setMethod] = useState<"full" | "sample">("full")
  const [samplePct, setSamplePct] = useState("")
  const [inspected, setInspected] = useState("")
  const [healthy, setHealthy] = useState("")
  const [weak, setWeak] = useState("")
  const [rejected, setRejected] = useState("")
  const [losses, setLosses] = useState<LossRowDraft[]>([])
  const [checklist, setChecklist] = useState<Record<string, boolean>>({})
  const [notes, setNotes] = useState("")

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [errorParams, setErrorParams] = useState<Record<string, string | number> | undefined>()
  const [submitting, setSubmitting] = useState(false)

  // Reset & initialize on dialog open
  useEffect(() => {
    if (open) {
      setDate(todayInAlgeria())
      const defaultMethod = options?.policy.method ?? "full"
      setMethod(defaultMethod)
      setSamplePct(options?.policy.samplePct ? String(options.policy.samplePct) : "10")
      setInspected("")
      setHealthy("")
      setWeak("")
      setRejected("")
      setLosses([])
      setChecklist({})
      setNotes("")
      setFieldErrors({})
      setFormError(null)
      setErrorParams(undefined)
      setSubmitting(false)
    }
  }, [open, options])

  // Parse integers for live arithmetic
  const parsedInspected = useMemo(() => {
    const res = parseNonNegativeInteger(inspected)
    return res.ok && res.value > 0 ? res.value : 0
  }, [inspected])

  const parsedHealthy = useMemo(() => {
    const res = parseNonNegativeInteger(healthy)
    return res.ok && res.value >= 0 ? res.value : 0
  }, [healthy])

  const parsedWeak = useMemo(() => {
    const res = parseNonNegativeInteger(weak)
    return res.ok && res.value >= 0 ? res.value : 0
  }, [weak])

  const parsedRejected = useMemo(() => {
    const res = parseNonNegativeInteger(rejected)
    return res.ok && res.value >= 0 ? res.value : 0
  }, [rejected])

  const countSum = parsedHealthy + parsedWeak + parsedRejected
  const countMatches = parsedInspected > 0 && countSum === parsedInspected

  // Losses live sum
  const lossesSum = useMemo(() => {
    return losses.reduce((sum, row) => {
      const res = parseNonNegativeInteger(row.count)
      return sum + (res.ok && res.value >= 0 ? res.value : 0)
    }, 0)
  }, [losses])

  const lossesMatch = lossesSum <= parsedRejected

  // Live healthy estimate
  const liveHealthyEstimate = useMemo(() => {
    if (parsedInspected <= 0) return 0
    if (method === "full") return parsedHealthy
    const avail = availableSachets > 0 ? availableSachets : (options?.availableSachets ?? 0)
    return Math.round((parsedHealthy * avail) / parsedInspected)
  }, [method, parsedInspected, parsedHealthy, availableSachets, options])

  const handleAddLoss = () => {
    setLosses((prev) => [
      ...prev,
      { id: crypto.randomUUID(), cause: "", count: "" },
    ])
  }

  const handleRemoveLoss = (index: number) => {
    setLosses((prev) => prev.filter((_, i) => i !== index))
    setFieldErrors((prev) => rekeyArrayErrors(prev, "losses", index))
  }

  const handleUpdateLoss = (index: number, patch: Partial<LossRowDraft>) => {
    setLosses((prev) =>
      prev.map((row, i) => (i === index ? { ...row, ...patch } : row))
    )
    if (fieldErrors[`losses.${index}.cause`] || fieldErrors[`losses.${index}.count`]) {
      setFieldErrors((prev) => {
        const next = { ...prev }
        delete next[`losses.${index}.cause`]
        delete next[`losses.${index}.count`]
        return next
      })
    }
  }

  const criteriaSnapshot = options?.criteriaSnapshot

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    setFieldErrors({})
    setFormError(null)
    setErrorParams(undefined)

    const payloadLosses = losses
      .filter((l) => l.cause && l.count)
      .map((l) => ({
        cause: l.cause,
        count: Number(l.count),
      }))

    const payload = {
      date: date.trim(),
      method,
      samplePct: method === "sample" ? Number(samplePct) || null : null,
      inspected: Number(inspected),
      healthy: Number(healthy),
      weak: Number(weak),
      rejected: Number(rejected),
      losses: payloadLosses,
      criteriaSnapshot,
      criteriaChecklist: checklist,
      notes: notes.trim() || null,
    }

    const res = await callAction(() =>
      createQualityCheckFn({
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
        (field) => RENDERED_FIELDS.has(field) || field.startsWith("losses."),
        t
      )
      setFieldErrors(state.fieldErrors)
      setFormError(state.bannerError)
      setErrorParams(state.errorParams)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
        <form onSubmit={handleSubmit} className="space-y-5">
          <DialogHeader>
            <DialogTitle>{t("quality.checks.dialog.title")}</DialogTitle>
            <DialogDescription>
              {t("quality.checks.dialog.description")}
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

          {/* Species Quality Criteria Checklist */}
          {criteriaSnapshot && (
            <div className="rounded-lg border bg-muted/30 p-3.5 space-y-2.5">
              <span className="text-xs font-semibold flex items-center gap-1.5 text-primary">
                <CheckSquare className="size-4" />
                <span>{t("quality.checks.dialog.criteriaTitle")}</span>
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                {criteriaSnapshot.minAgeDays != null && (
                  <label className="flex items-center gap-2 cursor-pointer">
                    <Checkbox
                      checked={Boolean(checklist.minAgeDays)}
                      onCheckedChange={(c) =>
                        setChecklist((prev) => ({ ...prev, minAgeDays: Boolean(c) }))
                      }
                    />
                    <span>
                      {t("quality.checks.dialog.minAgeDays", {
                        days: criteriaSnapshot.minAgeDays,
                      })}
                    </span>
                  </label>
                )}
                {criteriaSnapshot.minHeightCm != null && (
                  <label className="flex items-center gap-2 cursor-pointer">
                    <Checkbox
                      checked={Boolean(checklist.minHeightCm)}
                      onCheckedChange={(c) =>
                        setChecklist((prev) => ({ ...prev, minHeightCm: Boolean(c) }))
                      }
                    />
                    <span>
                      {t("quality.checks.dialog.minHeightCm", {
                        height: criteriaSnapshot.minHeightCm,
                      })}
                    </span>
                  </label>
                )}
                {criteriaSnapshot.minStemMm != null && (
                  <label className="flex items-center gap-2 cursor-pointer">
                    <Checkbox
                      checked={Boolean(checklist.minStemMm)}
                      onCheckedChange={(c) =>
                        setChecklist((prev) => ({ ...prev, minStemMm: Boolean(c) }))
                      }
                    />
                    <span>
                      {t("quality.checks.dialog.minStemMm", {
                        stem: criteriaSnapshot.minStemMm,
                      })}
                    </span>
                  </label>
                )}
                {criteriaSnapshot.hardeningDays != null && (
                  <label className="flex items-center gap-2 cursor-pointer">
                    <Checkbox
                      checked={Boolean(checklist.hardeningDays)}
                      onCheckedChange={(c) =>
                        setChecklist((prev) => ({ ...prev, hardeningDays: Boolean(c) }))
                      }
                    />
                    <span>
                      {t("quality.checks.dialog.hardeningDays", {
                        days: criteriaSnapshot.hardeningDays,
                      })}
                    </span>
                  </label>
                )}
                {criteriaSnapshot.rootCriteria && (
                  <label className="flex items-center gap-2 cursor-pointer sm:col-span-2">
                    <Checkbox
                      checked={Boolean(checklist.rootCriteria)}
                      onCheckedChange={(c) =>
                        setChecklist((prev) => ({ ...prev, rootCriteria: Boolean(c) }))
                      }
                    />
                    <span>
                      {t("quality.checks.dialog.rootCriteria", {
                        crit: criteriaSnapshot.rootCriteria,
                      })}
                    </span>
                  </label>
                )}
              </div>
            </div>
          )}

          {/* Date & Method */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="qc-date">
                {t("quality.checks.date")}
                <span className="text-destructive"> *</span>
              </Label>
              <Input
                id="qc-date"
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

            <div className="space-y-1.5">
              <Label htmlFor="qc-method">
                {t("quality.germination.dialog.method")}
                <span className="text-destructive"> *</span>
              </Label>
              <Select
                value={method}
                onValueChange={(val) => setMethod(val as "full" | "sample")}
              >
                <SelectTrigger id="qc-method" aria-invalid={Boolean(fieldErrors.method)}>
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

            {method === "sample" && (
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="qc-sample-pct">
                  {t("quality.germination.dialog.samplePct")}
                  <span className="text-destructive"> *</span>
                </Label>
                <Input
                  id="qc-sample-pct"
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
          </div>

          {/* Counts Section */}
          <div className="space-y-3 border-t pt-3">
            <div className="flex items-center justify-between">
              <Label className="text-sm font-semibold">
                {t("quality.checks.dialog.countsTitle")}
              </Label>
              {parsedInspected > 0 && (
                <Badge
                  variant={countMatches ? "outline" : "destructive"}
                  className={countMatches ? "border-emerald-400 text-emerald-700 dark:text-emerald-400" : ""}
                >
                  {t("quality.checks.dialog.totalInspectedCheck", {
                    sum: formatStockNumber(countSum, locale),
                    inspected: formatStockNumber(parsedInspected, locale),
                  })}
                </Badge>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="space-y-1">
                <Label htmlFor="qc-inspected" className="text-xs">
                  {t("quality.checks.dialog.inspected")}
                  <span className="text-destructive"> *</span>
                </Label>
                <Input
                  id="qc-inspected"
                  type="text"
                  inputMode="numeric"
                  value={inspected}
                  onChange={(e) => setInspected(e.target.value)}
                  placeholder="100"
                  aria-invalid={Boolean(fieldErrors.inspected)}
                />
                {fieldErrors.inspected && (
                  <p className="text-[11px] text-destructive">
                    {t(fieldErrors.inspected as MessageKey, errorParams)}
                  </p>
                )}
              </div>

              <div className="space-y-1">
                <Label htmlFor="qc-healthy" className="text-xs">
                  {t("quality.checks.dialog.healthy")}
                  <span className="text-destructive"> *</span>
                </Label>
                <Input
                  id="qc-healthy"
                  type="text"
                  inputMode="numeric"
                  value={healthy}
                  onChange={(e) => setHealthy(e.target.value)}
                  placeholder="85"
                  aria-invalid={Boolean(fieldErrors.healthy)}
                />
                {fieldErrors.healthy && (
                  <p className="text-[11px] text-destructive">
                    {t(fieldErrors.healthy as MessageKey, errorParams)}
                  </p>
                )}
              </div>

              <div className="space-y-1">
                <Label htmlFor="qc-weak" className="text-xs">
                  {t("quality.checks.dialog.weak")}
                  <span className="text-destructive"> *</span>
                </Label>
                <Input
                  id="qc-weak"
                  type="text"
                  inputMode="numeric"
                  value={weak}
                  onChange={(e) => setWeak(e.target.value)}
                  placeholder="10"
                  aria-invalid={Boolean(fieldErrors.weak)}
                />
                {fieldErrors.weak && (
                  <p className="text-[11px] text-destructive">
                    {t(fieldErrors.weak as MessageKey, errorParams)}
                  </p>
                )}
              </div>

              <div className="space-y-1">
                <Label htmlFor="qc-rejected" className="text-xs">
                  {t("quality.checks.dialog.rejected")}
                  <span className="text-destructive"> *</span>
                </Label>
                <Input
                  id="qc-rejected"
                  type="text"
                  inputMode="numeric"
                  value={rejected}
                  onChange={(e) => setRejected(e.target.value)}
                  placeholder="5"
                  aria-invalid={Boolean(fieldErrors.rejected)}
                />
                {fieldErrors.rejected && (
                  <p className="text-[11px] text-destructive">
                    {t(fieldErrors.rejected as MessageKey, errorParams)}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Live Healthy Estimate Card */}
          {parsedInspected > 0 && (
            <div className="rounded-lg border bg-emerald-50/50 dark:bg-emerald-950/20 p-3 text-xs space-y-1 border-emerald-300 dark:border-emerald-800">
              <div className="flex items-center gap-1.5 font-semibold text-emerald-800 dark:text-emerald-300">
                <Calculator className="size-4" />
                <span>
                  {t("quality.checks.dialog.liveHealthyEstimate", {
                    count: formatStockNumber(liveHealthyEstimate, locale),
                  })}
                </span>
              </div>
              <p className="text-muted-foreground text-[11px]">
                {method === "sample"
                  ? `${parsedHealthy} sains sur ${parsedInspected} inspectés (disponible : ${formatStockNumber(availableSachets || (options?.availableSachets ?? 0), locale)})`
                  : `${parsedHealthy} sains inspectés sur ${parsedInspected}`}
              </p>
            </div>
          )}

          {/* Loss Causes Rows */}
          <div className="space-y-3 border-t pt-3">
            <div className="flex items-center justify-between">
              <div>
                <Label className="text-sm font-semibold">
                  {t("quality.checks.dialog.lossesTitle")}
                </Label>
                {parsedRejected > 0 && (
                  <p className="text-xs text-muted-foreground">
                    {t("quality.checks.dialog.lossesSumCheck", {
                      sum: formatStockNumber(lossesSum, locale),
                      rejected: formatStockNumber(parsedRejected, locale),
                    })}
                  </p>
                )}
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleAddLoss}
              >
                <Plus className="me-1.5 size-3.5" />
                {t("quality.checks.dialog.addLoss")}
              </Button>
            </div>

            {losses.map((loss, idx) => (
              <div key={loss.id} className="flex items-center gap-2">
                <div className="flex-1">
                  <Select
                    value={loss.cause}
                    onValueChange={(val) => handleUpdateLoss(idx, { cause: val as LossCause })}
                  >
                    <SelectTrigger aria-invalid={Boolean(fieldErrors[`losses.${idx}.cause`])}>
                      <SelectValue placeholder={t("quality.checks.dialog.causePlaceholder")}>
                        {loss.cause
                          ? t(`quality.lossCauses.${loss.cause}` as MessageKey)
                          : t("quality.checks.dialog.causePlaceholder")}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {LOSS_CAUSES.map((c) => (
                        <SelectItem key={c} value={c}>
                          {t(`quality.lossCauses.${c}` as MessageKey)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {fieldErrors[`losses.${idx}.cause`] && (
                    <p className="text-[11px] text-destructive">
                      {t(fieldErrors[`losses.${idx}.cause`] as MessageKey, errorParams)}
                    </p>
                  )}
                </div>

                <div className="w-28">
                  <Input
                    type="text"
                    inputMode="numeric"
                    value={loss.count}
                    onChange={(e) => handleUpdateLoss(idx, { count: e.target.value })}
                    placeholder="1"
                    aria-invalid={Boolean(fieldErrors[`losses.${idx}.count`])}
                  />
                  {fieldErrors[`losses.${idx}.count`] && (
                    <p className="text-[11px] text-destructive">
                      {t(fieldErrors[`losses.${idx}.count`] as MessageKey, errorParams)}
                    </p>
                  )}
                </div>

                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="text-destructive hover:bg-destructive/10 size-8 shrink-0"
                  onClick={() => handleRemoveLoss(idx)}
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            ))}
          </div>

          {/* Notes */}
          <div className="space-y-1.5 border-t pt-3">
            <Label htmlFor="qc-notes">{t("quality.checks.dialog.notes")}</Label>
            <Textarea
              id="qc-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t("quality.checks.dialog.notesPlaceholder")}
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
              {t("quality.checks.dialog.cancel")}
            </Button>
            <Button
              type="submit"
              disabled={submitting || (parsedInspected > 0 && !countMatches) || !lossesMatch}
            >
              {submitting
                ? t("quality.checks.dialog.saving")
                : t("quality.checks.dialog.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
