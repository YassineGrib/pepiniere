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
import { Textarea } from "@workspace/ui/components/textarea"
import { todayInAlgeria } from "@workspace/domain"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { callAction } from "@/lib/call-action"
import { addFillingFn  } from "@/server/production"
import type {ProductionFormOptions} from "@/server/production";
import { formatStockNumber } from "@/components/stock/quantity-format"
import { LaborSection  } from "@/components/wages/labor-section"
import type {LaborPayload} from "@/components/wages/labor-section";
import { isLaborField, processActionResultError } from "./form-errors"
import { parseIntegerForRender, parseNonNegativeInteger } from "./integer-parser"

export function FillingDialog({
  open,
  onOpenChange,
  batchId,
  fillWeightG,
  formOptions,
  onSuccess,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  batchId: string
  fillWeightG: number | null
  formOptions?: ProductionFormOptions
  onSuccess: () => void
}) {
  const { t, locale } = useI18n()
  const today = todayInAlgeria()

  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID())
  const [opDate, setOpDate] = useState(today)
  const [goodSachets, setGoodSachets] = useState("")
  const [damagedSachets, setDamagedSachets] = useState("0")
  const [bagMaterialId, setBagMaterialId] = useState("")
  const [bagLocationId, setBagLocationId] = useState("")
  const [substrateMaterialId, setSubstrateMaterialId] = useState("")
  const [substrateLocationId, setSubstrateLocationId] = useState("")
  const [actualSubstrateKg, setActualSubstrateKg] = useState("")
  const [notes, setNotes] = useState("")
  const [labor, setLabor] = useState<LaborPayload | undefined>()

  const [submitting, setSubmitting] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [errorParams, setErrorParams] = useState<Record<string, string | number> | undefined>()
  const [formError, setFormError] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setIdempotencyKey(crypto.randomUUID())
      setOpDate(todayInAlgeria())
      setLabor(undefined)
      setFieldErrors({})
      setErrorParams(undefined)
      setFormError(null)
    }
  }, [open])

  // Options filtering
  const bagMaterials = useMemo(() => {
    const list = formOptions?.materials ?? []
    return list.filter((m) => m.category === "bag")
  }, [formOptions?.materials])

  const substrateMaterials = useMemo(() => {
    const list = formOptions?.materials ?? []
    const mixingIds = new Set(formOptions?.mixingOutputMaterialIds ?? [])
    const candidates = list.filter(
      (m) => m.category === "soil" || m.baseUnit === "g" || mixingIds.has(m.id)
    )
    return candidates.sort((a, b) => {
      const aIsMixing = mixingIds.has(a.id)
      const bIsMixing = mixingIds.has(b.id)
      if (aIsMixing && !bIsMixing) return -1
      if (!aIsMixing && bIsMixing) return 1
      return a.name.localeCompare(b.name)
    })
  }, [formOptions?.materials, formOptions?.mixingOutputMaterialIds])

  const locations = useMemo(() => formOptions?.locations ?? [], [formOptions?.locations])

  const parsedGoodForRender = parseIntegerForRender(goodSachets)
  const parsedDamagedForRender = parseIntegerForRender(damagedSachets)

  // Live computed substrate quantity
  const computedSubstrateKg = useMemo(() => {
    if (!parsedGoodForRender || parsedGoodForRender <= 0n || !fillWeightG || fillWeightG <= 0) return 0
    return (Number(parsedGoodForRender) * fillWeightG) / 1000
  }, [parsedGoodForRender, fillWeightG])

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    setFieldErrors({})
    setErrorParams(undefined)
    setFormError(null)

    const goodRes = parseNonNegativeInteger(goodSachets, { required: true, min: 0 })
    if (!goodRes.ok) {
      setFieldErrors({ goodSachets: goodRes.errorKey })
      setSubmitting(false)
      return
    }

    const damagedRes = parseNonNegativeInteger(damagedSachets, { required: false, min: 0 })
    if (!damagedRes.ok) {
      setFieldErrors({ damagedSachets: damagedRes.errorKey })
      setSubmitting(false)
      return
    }

    const isFieldRendered = (k: string) =>
      [
        "opDate",
        "goodSachets",
        "damagedSachets",
        "bagMaterialId",
        "bagLocationId",
        "substrateMaterialId",
        "substrateLocationId",
        "substrateKg",
        "notes",
      ].includes(k) || isLaborField(k)

    const payload: Record<string, unknown> = {
      opDate: opDate.trim() || undefined,
      goodSachets: goodRes.value,
      damagedSachets: damagedRes.value,
      bagMaterialId: bagMaterialId || undefined,
      bagLocationId: bagLocationId || undefined,
      substrateMaterialId: substrateMaterialId || undefined,
      substrateLocationId: substrateLocationId || undefined,
      notes: notes.trim() || undefined,
      idempotencyKey,
    }

    if (labor) {
      payload.labor = labor
    }

    if (actualSubstrateKg.trim() !== "") {
      payload.substrateKg = actualSubstrateKg.trim()
    }

    const res = await callAction(() =>
      addFillingFn({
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
            <DialogTitle>{t("production.batches.fillingDialog.title")}</DialogTitle>
            <DialogDescription>
              {t("production.batches.fillingDialog.description")}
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Date */}
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="filling-date">
                {t("production.batches.fillingDialog.date")}
                <span className="text-destructive"> *</span>
              </Label>
              <Input
                id="filling-date"
                type="date"
                value={opDate}
                onChange={(e) => setOpDate(e.target.value)}
                aria-invalid={Boolean(fieldErrors.opDate)}
              />
              {fieldErrors.opDate && (
                <p className="text-xs text-destructive">{t(fieldErrors.opDate as MessageKey, errorParams)}</p>
              )}
            </div>

            {/* Good Sachets */}
            <div className="space-y-1.5">
              <Label htmlFor="filling-good">
                {t("production.batches.fillingDialog.goodSachets")}
                <span className="text-destructive"> *</span>
              </Label>
              <Input
                id="filling-good"
                type="text"
                inputMode="numeric"
                value={goodSachets}
                onChange={(e) => {
                  setGoodSachets(e.target.value)
                  if (fieldErrors.goodSachets) {
                    setFieldErrors((prev) => {
                      const next = { ...prev }
                      delete next.goodSachets
                      return next
                    })
                  }
                }}
                aria-invalid={Boolean(fieldErrors.goodSachets)}
              />
              {fieldErrors.goodSachets && (
                <p className="text-xs text-destructive">{t(fieldErrors.goodSachets as MessageKey, errorParams)}</p>
              )}
            </div>

            {/* Damaged Sachets */}
            <div className="space-y-1.5">
              <Label htmlFor="filling-damaged">
                {t("production.batches.fillingDialog.damagedSachets")}
              </Label>
              <Input
                id="filling-damaged"
                type="text"
                inputMode="numeric"
                value={damagedSachets}
                onChange={(e) => {
                  setDamagedSachets(e.target.value)
                  if (fieldErrors.damagedSachets) {
                    setFieldErrors((prev) => {
                      const next = { ...prev }
                      delete next.damagedSachets
                      return next
                    })
                  }
                }}
                aria-invalid={Boolean(fieldErrors.damagedSachets)}
              />
              {fieldErrors.damagedSachets && (
                <p className="text-xs text-destructive">{t(fieldErrors.damagedSachets as MessageKey, errorParams)}</p>
              )}
            </div>

            {/* Bag Material */}
            <div className="space-y-1.5">
              <Label htmlFor="filling-bag-material">
                {t("production.batches.fillingDialog.bagMaterial")}
                <span className="text-destructive"> *</span>
              </Label>
              <Select
                value={bagMaterialId}
                onValueChange={(val) => setBagMaterialId(val ? String(val) : "")}
              >
                <SelectTrigger id="filling-bag-material" aria-invalid={Boolean(fieldErrors.bagMaterialId)}>
                  <SelectValue placeholder={t("production.batches.fillingDialog.selectBagMaterial")}>
                    {bagMaterials.find((m) => m.id === bagMaterialId)?.name ??
                      t("production.batches.fillingDialog.selectBagMaterial")}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {bagMaterials.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {fieldErrors.bagMaterialId && (
                <p className="text-xs text-destructive">{t(fieldErrors.bagMaterialId as MessageKey, errorParams)}</p>
              )}
            </div>

            {/* Bag Location */}
            <div className="space-y-1.5">
              <Label htmlFor="filling-bag-loc">
                {t("production.batches.fillingDialog.bagLocation")}
                <span className="text-destructive"> *</span>
              </Label>
              <Select
                value={bagLocationId}
                onValueChange={(val) => setBagLocationId(val ? String(val) : "")}
              >
                <SelectTrigger id="filling-bag-loc" aria-invalid={Boolean(fieldErrors.bagLocationId)}>
                  <SelectValue placeholder={t("production.batches.fillingDialog.selectBagLocation")}>
                    {locations.find((l) => l.id === bagLocationId)?.name ??
                      t("production.batches.fillingDialog.selectBagLocation")}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {locations.map((l) => (
                    <SelectItem key={l.id} value={l.id}>
                      {l.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {fieldErrors.bagLocationId && (
                <p className="text-xs text-destructive">{t(fieldErrors.bagLocationId as MessageKey, errorParams)}</p>
              )}
            </div>

            {/* Substrate Material */}
            <div className="space-y-1.5">
              <Label htmlFor="filling-substrate-material">
                {t("production.batches.fillingDialog.substrateMaterial")}
                <span className="text-destructive"> *</span>
              </Label>
              <Select
                value={substrateMaterialId}
                onValueChange={(val) => setSubstrateMaterialId(val ? String(val) : "")}
              >
                <SelectTrigger
                  id="filling-substrate-material"
                  aria-invalid={Boolean(fieldErrors.substrateMaterialId)}
                >
                  <SelectValue placeholder={t("production.batches.fillingDialog.selectSubstrateMaterial")}>
                    {substrateMaterials.find((m) => m.id === substrateMaterialId)?.name ??
                      t("production.batches.fillingDialog.selectSubstrateMaterial")}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {substrateMaterials.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {fieldErrors.substrateMaterialId && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.substrateMaterialId as MessageKey, errorParams)}
                </p>
              )}
            </div>

            {/* Substrate Location */}
            <div className="space-y-1.5">
              <Label htmlFor="filling-substrate-loc">
                {t("production.batches.fillingDialog.substrateLocation")}
                <span className="text-destructive"> *</span>
              </Label>
              <Select
                value={substrateLocationId}
                onValueChange={(val) => setSubstrateLocationId(val ? String(val) : "")}
              >
                <SelectTrigger
                  id="filling-substrate-loc"
                  aria-invalid={Boolean(fieldErrors.substrateLocationId)}
                >
                  <SelectValue placeholder={t("production.batches.fillingDialog.selectSubstrateLocation")}>
                    {locations.find((l) => l.id === substrateLocationId)?.name ??
                      t("production.batches.fillingDialog.selectSubstrateLocation")}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {locations.map((l) => (
                    <SelectItem key={l.id} value={l.id}>
                      {l.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {fieldErrors.substrateLocationId && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.substrateLocationId as MessageKey, errorParams)}
                </p>
              )}
            </div>

            {/* Substrate kg (Estimated info & Optional manual entry) */}
            <div className="space-y-1.5 sm:col-span-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="filling-actual-substrate">
                  {t("production.batches.fillingDialog.actualSubstrateKg")}
                </Label>
                {computedSubstrateKg > 0 && (
                  <span className="text-xs text-muted-foreground font-mono">
                    {t("production.batches.fillingDialog.estimatedSubstrate", {
                      qty: `${formatStockNumber(computedSubstrateKg, locale)} kg`,
                    })}
                  </span>
                )}
              </div>
              <Input
                id="filling-actual-substrate"
                placeholder={computedSubstrateKg > 0 ? String(computedSubstrateKg) : "ex. 1500"}
                value={actualSubstrateKg}
                onChange={(e) => setActualSubstrateKg(e.target.value)}
                aria-invalid={Boolean(fieldErrors.substrateKg)}
              />
              {fieldErrors.substrateKg && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.substrateKg as MessageKey, errorParams)}
                </p>
              )}
            </div>

            {/* Notes */}
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="filling-notes">{t("production.batches.fillingDialog.notes")}</Label>
              <Textarea
                id="filling-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
          </div>

          <LaborSection
            task="filling"
            defaultQtyHint={
              parsedGoodForRender !== null
                ? (parsedGoodForRender + (parsedDamagedForRender ?? 0n) > 0n
                    ? String(parsedGoodForRender + (parsedDamagedForRender ?? 0n))
                    : undefined)
                : undefined
            }
            defaultQtyMilli={
              parsedGoodForRender !== null
                ? (parsedGoodForRender + (parsedDamagedForRender ?? 0n) > 0n
                    ? (parsedGoodForRender + (parsedDamagedForRender ?? 0n)) * 1000n
                    : undefined)
                : undefined
            }
            defaultAcceptedHint={
              parsedGoodForRender !== null && parsedGoodForRender > 0n
                ? String(parsedGoodForRender)
                : undefined
            }
            defaultAcceptedMilli={
              parsedGoodForRender !== null && parsedGoodForRender > 0n
                ? parsedGoodForRender * 1000n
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
              {t("production.batches.fillingDialog.cancel")}
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? "..." : t("production.batches.fillingDialog.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
