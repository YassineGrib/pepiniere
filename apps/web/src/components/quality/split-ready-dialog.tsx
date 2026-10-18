import { useEffect, useMemo, useState  } from "react"
import type {FormEvent} from "react";
import { AlertCircle, Plus, Trash2 } from "lucide-react"

import { Badge } from "@workspace/ui/components/badge"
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
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { callAction } from "@/lib/call-action"
import { formatStockNumber } from "@/components/stock/quantity-format"
import { parseNonNegativeInteger } from "@/components/production/integer-parser"
import { processActionResultError } from "@/components/production/form-errors"
import {
  approveQualityCheckFn,
} from "@/server/quality"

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

type SplitRowDraft = {
  id: string
  locationId: string
  qty: string
}

export function SplitReadyDialog({
  open,
  onOpenChange,
  check,
  locations,
  onSuccess,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  check: { id: string; estimatedHealthy: number; batchNumber?: string; speciesName?: string } | null
  locations: { id: string; name: string; type: string }[]
  onSuccess: () => void
}) {
  const { t, locale } = useI18n()

  const estimatedHealthy = check?.estimatedHealthy ?? 0

  const [rows, setRows] = useState<SplitRowDraft[]>([])
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [errorParams, setErrorParams] = useState<Record<string, string | number> | undefined>()
  const [submitting, setSubmitting] = useState(false)

  // Initialize rows when dialog opens
  useEffect(() => {
    if (open && check) {
      if (check.estimatedHealthy > 0) {
        setRows([
          {
            id: crypto.randomUUID(),
            locationId: locations[0]?.id ?? "",
            qty: String(check.estimatedHealthy),
          },
        ])
      } else {
        setRows([])
      }
      setFieldErrors({})
      setFormError(null)
      setErrorParams(undefined)
      setSubmitting(false)
    }
  }, [open, check, locations])

  // Live total and remaining calculation
  const sumQty = useMemo(() => {
    return rows.reduce((sum, r) => {
      const res = parseNonNegativeInteger(r.qty)
      return sum + (res.ok && res.value > 0 ? res.value : 0)
    }, 0)
  }, [rows])

  const remaining = estimatedHealthy - sumQty
  const isMatch = estimatedHealthy === 0 || sumQty === estimatedHealthy

  const handleAddRow = () => {
    if (rows.length >= 10) return
    setRows((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        locationId: "",
        qty: remaining > 0 ? String(remaining) : "",
      },
    ])
  }

  const handleRemoveRow = (index: number) => {
    setRows((prev) => prev.filter((_, i) => i !== index))
    setFieldErrors((prev) => rekeyArrayErrors(prev, "split", index))
  }

  const handleUpdateRow = (index: number, patch: Partial<SplitRowDraft>) => {
    setRows((prev) =>
      prev.map((r, i) => (i === index ? { ...r, ...patch } : r))
    )
    if (fieldErrors[`split.${index}.locationId`] || fieldErrors[`split.${index}.qty`]) {
      setFieldErrors((prev) => {
        const next = { ...prev }
        delete next[`split.${index}.locationId`]
        delete next[`split.${index}.qty`]
        return next
      })
    }
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!check) return
    setSubmitting(true)
    setFieldErrors({})
    setFormError(null)
    setErrorParams(undefined)

    const splitPayload =
      estimatedHealthy === 0
        ? []
        : rows.map((r) => ({
            locationId: r.locationId,
            qty: Number(r.qty),
          }))

    const res = await callAction(() =>
      approveQualityCheckFn({
        data: {
          id: check.id,
          split: splitPayload,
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
        (field) => field.startsWith("split."),
        t
      )
      setFieldErrors(state.fieldErrors)
      setFormError(state.bannerError)
      setErrorParams(state.errorParams)
    }
  }

  if (!check) return null

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <form onSubmit={handleSubmit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>
              {estimatedHealthy === 0
                ? t("quality.checks.approveDialog.approveZeroTitle")
                : t("quality.checks.approveDialog.title")}
            </DialogTitle>
            <DialogDescription>
              {estimatedHealthy === 0
                ? t("quality.checks.approveDialog.approveZeroDescription")
                : t("quality.checks.approveDialog.description", {
                    count: formatStockNumber(estimatedHealthy, locale),
                  })}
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

          {estimatedHealthy > 0 && (
            <>
              {/* Summary / Progress Badge */}
              <div className="flex items-center justify-between rounded-lg border bg-muted/40 p-3 text-xs">
                <div>
                  <span className="font-semibold block">
                    {t("quality.checks.approveDialog.healthyToDistribute", {
                      count: formatStockNumber(estimatedHealthy, locale),
                    })}
                  </span>
                  <span className="text-muted-foreground text-[11px]">
                    {t("quality.checks.approveDialog.distributed", {
                      sum: formatStockNumber(sumQty, locale),
                      total: formatStockNumber(estimatedHealthy, locale),
                      remaining: formatStockNumber(remaining, locale),
                    })}
                  </span>
                </div>
                <Badge
                  variant={isMatch ? "outline" : "destructive"}
                  className={isMatch ? "border-emerald-500 text-emerald-700 dark:text-emerald-400" : ""}
                >
                  {isMatch ? "100 %" : `${remaining > 0 ? `-${remaining}` : `+${Math.abs(remaining)}`}`}
                </Badge>
              </div>

              {/* Location Rows */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold">
                    {t("quality.checks.approveDialog.locationsTitle")}
                  </Label>
                  {rows.length < 10 && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs"
                      onClick={handleAddRow}
                    >
                      <Plus className="me-1 size-3.5" />
                      {t("quality.checks.approveDialog.addLocation")}
                    </Button>
                  )}
                </div>

                {rows.map((row, idx) => (
                  <div key={row.id} className="flex items-center gap-2">
                    <div className="flex-1">
                      <Select
                        value={row.locationId}
                        onValueChange={(val: string | null) => handleUpdateRow(idx, { locationId: val ?? "" })}
                      >
                        <SelectTrigger aria-invalid={Boolean(fieldErrors[`split.${idx}.locationId`])}>
                          <SelectValue
                            placeholder={t("quality.checks.approveDialog.locationPlaceholder")}
                          >
                            {locations.find((loc) => loc.id === row.locationId)?.name ??
                              t("quality.checks.approveDialog.locationPlaceholder")}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          {locations.map((loc) => (
                            <SelectItem key={loc.id} value={loc.id}>
                              {loc.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {fieldErrors[`split.${idx}.locationId`] && (
                        <p className="text-[11px] text-destructive">
                          {t(fieldErrors[`split.${idx}.locationId`] as MessageKey, errorParams)}
                        </p>
                      )}
                    </div>

                    <div className="w-28">
                      <Input
                        type="text"
                        inputMode="numeric"
                        value={row.qty}
                        onChange={(e) => handleUpdateRow(idx, { qty: e.target.value })}
                        placeholder="100"
                        aria-invalid={Boolean(fieldErrors[`split.${idx}.qty`])}
                      />
                      {fieldErrors[`split.${idx}.qty`] && (
                        <p className="text-[11px] text-destructive">
                          {t(fieldErrors[`split.${idx}.qty`] as MessageKey, errorParams)}
                        </p>
                      )}
                    </div>

                    {rows.length > 1 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="text-destructive hover:bg-destructive/10 size-8 shrink-0"
                        onClick={() => handleRemoveRow(idx)}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}

          <DialogFooter className="gap-2 sm:gap-0 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              {t("quality.checks.approveDialog.cancel")}
            </Button>
            <Button
              type="submit"
              disabled={submitting || (estimatedHealthy > 0 && !isMatch)}
            >
              {submitting
                ? t("quality.checks.approveDialog.approving")
                : estimatedHealthy === 0
                  ? t("quality.checks.approveDialog.submitZero")
                  : t("quality.checks.approveDialog.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
