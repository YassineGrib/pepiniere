import { useEffect, useMemo, useState  } from "react"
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
import { Switch } from "@workspace/ui/components/switch"
import { Textarea } from "@workspace/ui/components/textarea"
import { todayInAlgeria } from "@workspace/domain"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { callAction } from "@/lib/call-action"
import {
  addSowingFn
  
  
} from "@/server/production"
import type {ProductionFormOptions, ProductionFormSeedLotOption} from "@/server/production";
import { formatStockNumber } from "@/components/stock/quantity-format"
import { LaborSection  } from "@/components/wages/labor-section"
import type {LaborPayload} from "@/components/wages/labor-section";
import { isLaborField, processActionResultError } from "./form-errors"
import { parseIntegerForRender, parseNonNegativeInteger } from "./integer-parser"

export function SowingDialog({
  open,
  onOpenChange,
  batchId,
  speciesId,
  filledGood,
  sown,
  formOptions,
  onSuccess,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  batchId: string
  speciesId: string
  filledGood: number
  sown: number
  formOptions?: ProductionFormOptions
  onSuccess: () => void
}) {
  const { t, locale } = useI18n()
  const today = todayInAlgeria()

  // Seed profile for species
  const profile = useMemo(() => {
    const list = formOptions?.seedProfiles ?? []
    return list.find((p) => p.speciesId === speciesId)
  }, [formOptions?.seedProfiles, speciesId])

  const remainingToSow = Math.max(0, filledGood - sown)

  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID())
  const [opDate, setOpDate] = useState(today)
  const [selectedLotKey, setSelectedLotKey] = useState("") // `${lotId}:${locationId}`
  const [sachetsSown, setSachetsSown] = useState("")
  const [seedsPerSachet, setSeedsPerSachet] = useState("")
  const [resowing, setResowing] = useState(false)
  const [manualSeedGrams, setManualSeedGrams] = useState("")
  const [notes, setNotes] = useState("")
  const [labor, setLabor] = useState<LaborPayload | undefined>()

  const [submitting, setSubmitting] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [errorParams, setErrorParams] = useState<Record<string, string | number> | undefined>()
  const [formError, setFormError] = useState<string | null>(null)

  // Reset dialog state every time it opens or profile loads
  useEffect(() => {
    if (open) {
      setOpDate(todayInAlgeria())
      setSelectedLotKey("")
      setSachetsSown("")
      setSeedsPerSachet(profile?.seedsPerSachet != null ? String(profile.seedsPerSachet) : "")
      setResowing(false)
      setManualSeedGrams("")
      setNotes("")
      setLabor(undefined)
      setFieldErrors({})
      setErrorParams(undefined)
      setFormError(null)
      setIdempotencyKey(crypto.randomUUID())
    }
  }, [open, profile?.seedsPerSachet])

  const seedLots = useMemo(() => formOptions?.seedLots ?? [], [formOptions?.seedLots])

  const selectedLot = useMemo<ProductionFormSeedLotOption | undefined>(() => {
    if (!selectedLotKey) return undefined
    const [lotId, locId] = selectedLotKey.split(":")
    return seedLots.find((l) => l.id === lotId && l.locationId === locId)
  }, [selectedLotKey, seedLots])

  const parsedSachetsForRender = parseIntegerForRender(sachetsSown)
  const parsedSeedsForRender = parseIntegerForRender(seedsPerSachet)

  // Live computed seed grams
  const computedSeedsUsed = useMemo(() => {
    if (!parsedSachetsForRender || !parsedSeedsForRender) return 0
    return Number(parsedSachetsForRender * parsedSeedsForRender)
  }, [parsedSachetsForRender, parsedSeedsForRender])

  const computedSeedGrams = useMemo(() => {
    if (!profile?.seedsPerKg || profile.seedsPerKg <= 0 || computedSeedsUsed <= 0) return null
    return (computedSeedsUsed * 1000) / profile.seedsPerKg
  }, [profile?.seedsPerKg, computedSeedsUsed])

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    setFieldErrors({})
    setErrorParams(undefined)
    setFormError(null)

    const lot = selectedLot
    const errors: Record<string, string> = {}
    if (!lot) {
      errors.seedLotId = "errors.field.required"
    }

    const sachetsRes = parseNonNegativeInteger(sachetsSown, { required: true, min: 1 })
    if (!sachetsRes.ok) {
      errors.sachetsSown = sachetsRes.errorKey
    }

    const seedsRes = parseNonNegativeInteger(seedsPerSachet, { required: true, min: 1, max: 20 })
    if (!seedsRes.ok) {
      errors.seedsPerSachet = seedsRes.errorKey
    }

    if (Object.keys(errors).length > 0 || !lot || !sachetsRes.ok || !seedsRes.ok) {
      setFieldErrors(errors)
      setSubmitting(false)
      return
    }

    const isFieldRendered = (k: string) =>
      [
        "opDate",
        "seedLotId",
        "sachetsSown",
        "seedsPerSachet",
        "seedGrams",
        "notes",
        "resowing",
      ].includes(k) || isLaborField(k)

    const payload: Record<string, unknown> = {
      opDate: opDate.trim() || undefined,
      seedLotId: lot.id,
      seedLocationId: lot.locationId,
      sachetsSown: sachetsRes.value,
      seedsPerSachet: seedsRes.value,
      resowing,
      notes: notes.trim() || undefined,
      idempotencyKey,
    }

    if (labor) {
      payload.labor = labor
    }

    if (manualSeedGrams.trim() !== "") {
      payload.seedGrams = manualSeedGrams.trim()
    }

    const res = await callAction(() =>
      addSowingFn({
        data: {
          batchId,
          input: payload,
          idempotencyKey,
        },
      })
    )

    setSubmitting(false)
    if (res.ok) {
      onOpenChange(false)
      onSuccess()
    } else {
      const state = processActionResultError(res.error, isFieldRendered, t)
      setFieldErrors(state.fieldErrors)
      setErrorParams(state.errorParams)
      setFormError(state.bannerError)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <form onSubmit={handleSubmit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{t("production.batches.sowingDialog.title")}</DialogTitle>
            <DialogDescription>
              {t("production.batches.sowingDialog.description")}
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

          {/* Sowing limit banner */}
          <div className="flex items-center justify-between rounded-lg border bg-muted/40 p-3 text-sm">
            <span className="text-muted-foreground">
              {t("production.batches.sowingDialog.remainingToSow", {
                remaining: formatStockNumber(remainingToSow, locale),
              })}
            </span>
            <div className="flex items-center gap-2">
              <Label htmlFor="resowing-switch" className="text-xs cursor-pointer">
                {t("production.batches.sowings.resowing")}
              </Label>
              <Switch
                id="resowing-switch"
                checked={resowing}
                onCheckedChange={setResowing}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Date */}
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="sowing-date">
                {t("production.batches.sowingDialog.date")}
                <span className="text-destructive"> *</span>
              </Label>
              <Input
                id="sowing-date"
                type="date"
                value={opDate}
                onChange={(e) => setOpDate(e.target.value)}
                aria-invalid={Boolean(fieldErrors.opDate)}
              />
              {fieldErrors.opDate && (
                <p className="text-xs text-destructive">{t(fieldErrors.opDate as MessageKey, errorParams)}</p>
              )}
            </div>

            {/* Seed lot select */}
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="sowing-seed-lot">
                {t("production.batches.sowingDialog.seedLot")}
                <span className="text-destructive"> *</span>
              </Label>
              <Select
                value={selectedLotKey}
                onValueChange={(val) => setSelectedLotKey(val ? String(val) : "")}
                disabled={seedLots.length === 0}
              >
                <SelectTrigger id="sowing-seed-lot" aria-invalid={Boolean(fieldErrors.seedLotId)}>
                  <SelectValue placeholder={t("production.batches.sowingDialog.selectSeedLot")}>
                    {selectedLot
                      ? `${selectedLot.lotCode} — ${selectedLot.materialName} — ${selectedLot.locationName} — ${formatStockNumber(Number(selectedLot.onHand), locale)} g${selectedLot.expiryDate ? ` — ${t("production.batches.sowingDialog.expiry")} ${selectedLot.expiryDate}` : ""}`
                      : t("production.batches.sowingDialog.selectSeedLot")}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {seedLots.map((lot) => {
                    const key = `${lot.id}:${lot.locationId}`
                    const expText = lot.expiryDate ? ` — ${t("production.batches.sowingDialog.expiry")} ${lot.expiryDate}` : ""
                    return (
                      <SelectItem key={key} value={key} className="text-xs">
                        {lot.lotCode} — {lot.materialName} — {lot.locationName} — {formatStockNumber(Number(lot.onHand), locale)} g{expText}
                      </SelectItem>
                    )
                  })}
                </SelectContent>
              </Select>
              {seedLots.length === 0 && (
                <p className="text-xs text-amber-600 dark:text-amber-400">
                  {t("production.batches.sowingDialog.noSeedLotsHint")}
                </p>
              )}
              {fieldErrors.seedLotId && (
                <p className="text-xs text-destructive">{t(fieldErrors.seedLotId as MessageKey, errorParams)}</p>
              )}
            </div>

            {/* Sachets sown */}
            <div className="space-y-1.5">
              <Label htmlFor="sowing-sachets">
                {t("production.batches.sowingDialog.sachetsSown")}
                <span className="text-destructive"> *</span>
              </Label>
              <Input
                id="sowing-sachets"
                type="text"
                inputMode="numeric"
                value={sachetsSown}
                onChange={(e) => {
                  setSachetsSown(e.target.value)
                  if (fieldErrors.sachetsSown) {
                    setFieldErrors((prev) => {
                      const next = { ...prev }
                      delete next.sachetsSown
                      return next
                    })
                  }
                }}
                aria-invalid={Boolean(fieldErrors.sachetsSown)}
              />
              {fieldErrors.sachetsSown && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.sachetsSown as MessageKey, errorParams)}
                </p>
              )}
            </div>

            {/* Seeds per sachet */}
            <div className="space-y-1.5">
              <Label htmlFor="sowing-seeds-per-sachet">
                {t("production.batches.sowingDialog.seedsPerSachet")}
                <span className="text-destructive"> *</span>
              </Label>
              <Input
                id="sowing-seeds-per-sachet"
                type="text"
                inputMode="numeric"
                value={seedsPerSachet}
                onChange={(e) => {
                  setSeedsPerSachet(e.target.value)
                  if (fieldErrors.seedsPerSachet) {
                    setFieldErrors((prev) => {
                      const next = { ...prev }
                      delete next.seedsPerSachet
                      return next
                    })
                  }
                }}
                aria-invalid={Boolean(fieldErrors.seedsPerSachet)}
              />
              {fieldErrors.seedsPerSachet && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.seedsPerSachet as MessageKey, errorParams)}
                </p>
              )}
            </div>

            {/* Total seeds and grams info */}
            <div className="space-y-1.5 sm:col-span-2">
              <div className="flex items-center justify-between text-xs text-muted-foreground pb-1">
                <span>
                  {t("production.batches.sowingDialog.seedsUsed", {
                    count: formatStockNumber(computedSeedsUsed, locale),
                  })}
                </span>
                {computedSeedGrams !== null && (
                  <span className="font-mono">
                    {t("production.batches.sowingDialog.computedGrams", {
                      qty: `${formatStockNumber(computedSeedGrams, locale)} g`,
                    })}
                  </span>
                )}
              </div>

              {/* If no seedsPerKg in profile, allow or require manual grams entry */}
              {(!profile?.seedsPerKg || profile.seedsPerKg <= 0) && (
                <div className="space-y-1.5">
                  <Label htmlFor="sowing-manual-grams">
                    {t("production.batches.sowingDialog.manualGrams")}
                    <span className="text-destructive"> *</span>
                  </Label>
                  <Input
                    id="sowing-manual-grams"
                    placeholder="ex. 150"
                    value={manualSeedGrams}
                    onChange={(e) => setManualSeedGrams(e.target.value)}
                    aria-invalid={Boolean(fieldErrors.seedGrams)}
                  />
                  {fieldErrors.seedGrams && (
                    <p className="text-xs text-destructive">
                      {t(fieldErrors.seedGrams as MessageKey, errorParams)}
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Notes */}
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="sowing-notes">{t("production.batches.fillingDialog.notes")}</Label>
              <Textarea
                id="sowing-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
          </div>

          <LaborSection
            task="sowing"
            defaultQtyHint={
              parsedSachetsForRender && parsedSachetsForRender > 0n
                ? String(parsedSachetsForRender)
                : undefined
            }
            defaultQtyMilli={
              parsedSachetsForRender && parsedSachetsForRender > 0n
                ? parsedSachetsForRender * 1000n
                : undefined
            }
            fieldErrors={fieldErrors}
            onChange={setLabor}
          />

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={() => onOpenChange(false)}
            >
              {t("production.batches.sowingDialog.cancel")}
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? "..." : t("production.batches.sowingDialog.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
