import { useMemo, useState  } from "react"
import type {FormEvent} from "react";
import { Link, useNavigate } from "@tanstack/react-router"
import { AlertCircle, ArrowLeft, Plus, Trash2 } from "lucide-react"

import { Button, buttonVariants } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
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
import { entryQtyToMilli, todayInAlgeria  } from "@workspace/domain"
import type {Unit} from "@workspace/domain";
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { callAction } from "@/lib/call-action"
import { formatStockNumber } from "@/components/stock/quantity-format"
import {
  createSievingRunFn
  
} from "@/server/production"
import type {ProductionFormOptions} from "@/server/production";
import { LaborSection  } from "@/components/wages/labor-section"
import type {LaborPayload} from "@/components/wages/labor-section";
import { isLaborField, processActionResultError } from "./form-errors"

type SievingInputLine = {
  id: string
  materialId: string
  locationId: string
  lotId: string
  qty: string
  unit: Unit
}

function createEmptyLine(): SievingInputLine {
  return {
    id: crypto.randomUUID(),
    materialId: "",
    locationId: "",
    lotId: "",
    qty: "",
    unit: "kg",
  }
}

export function SievingForm({
  formOptions,
}: {
  formOptions?: ProductionFormOptions
}) {
  const { t, locale } = useI18n()
  const navigate = useNavigate()
  const today = todayInAlgeria()

  const [idempotencyKey] = useState(() => crypto.randomUUID())
  const [runDate, setRunDate] = useState(today)
  const [lines, setLines] = useState<SievingInputLine[]>([createEmptyLine()])
  const [outputMaterialId, setOutputMaterialId] = useState("")
  const [outputLocationId, setOutputLocationId] = useState("")
  const [usableQty, setUsableQty] = useState("")
  const [usableUnit, setUsableUnit] = useState<Unit>("kg")
  const [notes, setNotes] = useState("")
  const [labor, setLabor] = useState<LaborPayload | undefined>()

  const [submitting, setSubmitting] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [errorParams, setErrorParams] = useState<Record<string, string | number> | undefined>()
  const [formError, setFormError] = useState<string | null>(null)

  // Filter mass materials (baseUnit === "g")
  const massMaterials = useMemo(() => {
    const list = formOptions?.materials ?? []
    return list.filter((m) => m.baseUnit === "g")
  }, [formOptions?.materials])

  const locations = useMemo(() => formOptions?.locations ?? [], [formOptions?.locations])

  // Map of material id -> material info
  const materialMap = useMemo(() => {
    return new Map(massMaterials.map((m) => [m.id, m]))
  }, [massMaterials])

  // Total input in kg (live calculation)
  const totalInputKg = useMemo(() => {
    let sumKg = 0
    for (const l of lines) {
      if (!l.qty) continue
      try {
        const milli = entryQtyToMilli(l.qty, l.unit, "g")
        sumKg += Number(milli) / 1_000_000
      } catch {
        // ignore invalid number during live typing
      }
    }
    return sumKg
  }, [lines])

  // Usable in kg (live calculation)
  const usableKg = useMemo(() => {
    if (!usableQty) return 0
    try {
      const milli = entryQtyToMilli(usableQty, usableUnit, "g")
      return Number(milli) / 1_000_000
    } catch {
      return 0
    }
  }, [usableQty, usableUnit])

  // Waste in kg
  const wasteKg = useMemo(() => {
    if (totalInputKg <= 0) return 0
    return Math.max(0, totalInputKg - usableKg)
  }, [totalInputKg, usableKg])

  const addLine = () => {
    setLines((prev) => [...prev, createEmptyLine()])
  }

  const removeLine = (idx: number) => {
    if (lines.length <= 1) return
    setLines((prev) => prev.filter((_, i) => i !== idx))

    // Re-key field errors for inputs.<i>.<field>
    setFieldErrors((prev) => {
      const next: Record<string, string> = {}
      for (const [key, val] of Object.entries(prev)) {
        const match = /^inputs\.(\d+)\.(.+)$/.exec(key)
        if (match && match[1] && match[2]) {
          const lineIdx = Number(match[1])
          const fieldName = match[2]
          if (lineIdx === idx) {
            continue
          } else if (lineIdx > idx) {
            next[`inputs.${lineIdx - 1}.${fieldName}`] = val
          } else {
            next[key] = val
          }
        } else {
          next[key] = val
        }
      }
      return next
    })
  }

  const updateLine = (idx: number, patch: Partial<SievingInputLine>) => {
    setLines((prev) =>
      prev.map((line, i) => (i === idx ? { ...line, ...patch } : line))
    )

    // Clear specific field errors on edit
    setFieldErrors((prev) => {
      const next = { ...prev }
      if (patch.materialId !== undefined) delete next[`inputs.${idx}.materialId`]
      if (patch.locationId !== undefined) delete next[`inputs.${idx}.locationId`]
      if (patch.lotId !== undefined) delete next[`inputs.${idx}.lotId`]
      if (patch.qty !== undefined || patch.unit !== undefined) delete next[`inputs.${idx}.qty`]
      return next
    })
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    setFieldErrors({})
    setErrorParams(undefined)
    setFormError(null)

    const isFieldRendered = (k: string) => {
      if (["runDate", "outputMaterialId", "outputLocationId", "usableQty", "notes", "inputs"].includes(k)) {
        return true
      }
      if (isLaborField(k)) {
        return true
      }
      const m = /^inputs\.(\d+)\.(materialId|locationId|lotId|qty)$/.exec(k)
      if (m && m[1]) {
        const idx = Number(m[1])
        return idx >= 0 && idx < lines.length
      }
      return false
    }

    const payload = {
      runDate: runDate.trim() || undefined,
      inputs: lines.map((l) => ({
        materialId: l.materialId || undefined,
        locationId: l.locationId || undefined,
        lotId: l.lotId || undefined,
        qty: l.qty || undefined,
        unit: l.unit,
      })),
      outputMaterialId: outputMaterialId || undefined,
      outputLocationId: outputLocationId || undefined,
      usableQty: usableQty.trim() || undefined,
      usableUnit: usableUnit,
      notes: notes.trim() || undefined,
      labor: labor ?? undefined,
      idempotencyKey,
    }

    const res = await callAction(() =>
      createSievingRunFn({
        data: { input: payload, idempotencyKey },
      })
    )

    setSubmitting(false)
    if (res.ok) {
      void navigate({
        to: "/production/runs/$id",
        params: { id: res.data.id },
      })
    } else {
      const state = processActionResultError(res.error, isFieldRendered, t)
      setFieldErrors(state.fieldErrors)
      setErrorParams(state.errorParams)
      setFormError(state.bannerError)
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center gap-4">
        <Link to="/production/runs" className={buttonVariants({ variant: "ghost", size: "icon" })}>
          <ArrowLeft className="size-4" />
        </Link>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            {t("production.runs.sieving.title")}
          </h1>
          <p className="text-sm text-muted-foreground">{t("production.runs.sieving.subtitle")}</p>
        </div>
      </div>

      {formError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
        >
          <AlertCircle className="size-4 shrink-0" />
          <span>{formError}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Run Date & Notes */}
        <Card className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="sieving-date">
                {t("production.runs.sieving.date")}
                <span className="text-destructive"> *</span>
              </Label>
              <Input
                id="sieving-date"
                type="date"
                value={runDate}
                onChange={(e) => setRunDate(e.target.value)}
                aria-invalid={Boolean(fieldErrors.runDate)}
              />
              {fieldErrors.runDate && (
                <p className="text-xs text-destructive">{t(fieldErrors.runDate as MessageKey, errorParams)}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sieving-notes">{t("production.runs.sieving.notes")}</Label>
              <Textarea
                id="sieving-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
          </div>
        </Card>

        {/* Inputs Lines */}
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between border-b pb-3">
            <h2 className="text-base font-semibold">{t("production.runs.sieving.inputs")}</h2>
            <Button type="button" size="sm" variant="outline" onClick={addLine}>
              <Plus className="me-1.5 size-4" />
              {t("production.runs.sieving.addLine")}
            </Button>
          </div>

          {fieldErrors.inputs && (
            <p className="text-xs text-destructive">{t(fieldErrors.inputs as MessageKey, errorParams)}</p>
          )}

          <div className="space-y-3">
            {lines.map((line, idx) => {
              const mat = materialMap.get(line.materialId)
              const tracksLots = mat?.tracksLots ?? false

              return (
                <div
                  key={line.id}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-3 p-3 rounded-lg border bg-muted/20 items-end"
                >
                  {/* Material */}
                  <div className="sm:col-span-4 space-y-1.5">
                    <Label htmlFor={`sieving-mat-${idx}`} className="text-xs">
                      {t("production.runs.sieving.material")}
                      <span className="text-destructive"> *</span>
                    </Label>
                    <Select
                      value={line.materialId}
                      onValueChange={(val) => updateLine(idx, { materialId: val ? String(val) : "" })}
                    >
                      <SelectTrigger
                        id={`sieving-mat-${idx}`}
                        aria-invalid={Boolean(fieldErrors[`inputs.${idx}.materialId`])}
                      >
                        <SelectValue placeholder={t("production.runs.sieving.selectMaterial")}>
                          {mat?.name ?? t("production.runs.sieving.selectMaterial")}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {massMaterials.map((m) => (
                          <SelectItem key={m.id} value={m.id}>
                            {m.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {fieldErrors[`inputs.${idx}.materialId`] && (
                      <p className="text-xs text-destructive">
                        {t(fieldErrors[`inputs.${idx}.materialId`] as MessageKey, errorParams)}
                      </p>
                    )}
                  </div>

                  {/* Location */}
                  <div className="sm:col-span-3 space-y-1.5">
                    <Label htmlFor={`sieving-loc-${idx}`} className="text-xs">
                      {t("production.runs.sieving.location")}
                      <span className="text-destructive"> *</span>
                    </Label>
                    <Select
                      value={line.locationId}
                      onValueChange={(val) => updateLine(idx, { locationId: val ? String(val) : "" })}
                    >
                      <SelectTrigger
                        id={`sieving-loc-${idx}`}
                        aria-invalid={Boolean(fieldErrors[`inputs.${idx}.locationId`])}
                      >
                        <SelectValue placeholder={t("production.runs.sieving.selectLocation")}>
                          {locations.find((l) => l.id === line.locationId)?.name ??
                            t("production.runs.sieving.selectLocation")}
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
                    {fieldErrors[`inputs.${idx}.locationId`] && (
                      <p className="text-xs text-destructive">
                        {t(fieldErrors[`inputs.${idx}.locationId`] as MessageKey, errorParams)}
                      </p>
                    )}
                  </div>

                  {/* Lot (or FIFO) */}
                  <div className="sm:col-span-2 space-y-1.5">
                    <Label htmlFor={`sieving-lot-${idx}`} className="text-xs">
                      {t("production.runs.sieving.lot")}
                    </Label>
                    <Input
                      id={`sieving-lot-${idx}`}
                      placeholder={tracksLots ? t("production.runs.sieving.lotRequired") : t("production.runs.sieving.fifo")}
                      value={line.lotId}
                      onChange={(e) => updateLine(idx, { lotId: e.target.value })}
                      aria-invalid={Boolean(fieldErrors[`inputs.${idx}.lotId`])}
                    />
                    {fieldErrors[`inputs.${idx}.lotId`] && (
                      <p className="text-xs text-destructive">
                        {t(fieldErrors[`inputs.${idx}.lotId`] as MessageKey, errorParams)}
                      </p>
                    )}
                  </div>

                  {/* Quantity & Unit */}
                  <div className="sm:col-span-2 space-y-1.5">
                    <Label htmlFor={`sieving-qty-${idx}`} className="text-xs">
                      {t("production.runs.sieving.quantity")}
                      <span className="text-destructive"> *</span>
                    </Label>
                    <div className="flex gap-1">
                      <Input
                        id={`sieving-qty-${idx}`}
                        placeholder="ex. 1000"
                        value={line.qty}
                        onChange={(e) => updateLine(idx, { qty: e.target.value })}
                        aria-invalid={Boolean(fieldErrors[`inputs.${idx}.qty`])}
                      />
                      <Select
                        value={line.unit}
                        onValueChange={(val) => updateLine(idx, { unit: (val || "kg") })}
                      >
                        <SelectTrigger className="w-16">
                          <SelectValue>{line.unit}</SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="kg">kg</SelectItem>
                          <SelectItem value="t">t</SelectItem>
                          <SelectItem value="g">g</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    {fieldErrors[`inputs.${idx}.qty`] && (
                      <p className="text-xs text-destructive">
                        {t(fieldErrors[`inputs.${idx}.qty`] as MessageKey, errorParams)}
                      </p>
                    )}
                  </div>

                  {/* Remove line button */}
                  <div className="sm:col-span-1 flex justify-end pb-1">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      disabled={lines.length <= 1}
                      className="text-destructive hover:bg-destructive/10 size-8"
                      onClick={() => removeLine(idx)}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                </div>
              )
            })}
          </div>

          {/* Total input summary */}
          <div className="flex justify-end pt-2 text-sm font-semibold">
            <span>
              {t("production.runs.sieving.totalInput", {
                qty: `${formatStockNumber(totalInputKg, locale)} kg`,
              })}
            </span>
          </div>
        </Card>

        {/* Output Section */}
        <Card className="p-5 space-y-4">
          <h2 className="text-base font-semibold border-b pb-3">
            {t("production.runs.sieving.outputSection")}
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
            {/* Output Material */}
            <div className="space-y-1.5">
              <Label htmlFor="sieving-out-mat">
                {t("production.runs.sieving.outputMaterial")}
                <span className="text-destructive"> *</span>
              </Label>
              <Select
                value={outputMaterialId}
                onValueChange={(val) => {
                  setOutputMaterialId(val ? String(val) : "")
                  setFieldErrors((prev) => {
                    const next = { ...prev }
                    delete next.outputMaterialId
                    return next
                  })
                }}
              >
                <SelectTrigger
                  id="sieving-out-mat"
                  aria-invalid={Boolean(fieldErrors.outputMaterialId)}
                >
                  <SelectValue placeholder={t("production.runs.sieving.selectMaterial")}>
                    {massMaterials.find((m) => m.id === outputMaterialId)?.name ??
                      t("production.runs.sieving.selectMaterial")}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {massMaterials.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {fieldErrors.outputMaterialId && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.outputMaterialId as MessageKey, errorParams)}
                </p>
              )}
            </div>

            {/* Output Location */}
            <div className="space-y-1.5">
              <Label htmlFor="sieving-out-loc">
                {t("production.runs.sieving.outputLocation")}
                <span className="text-destructive"> *</span>
              </Label>
              <Select
                value={outputLocationId}
                onValueChange={(val) => {
                  setOutputLocationId(val ? String(val) : "")
                  setFieldErrors((prev) => {
                    const next = { ...prev }
                    delete next.outputLocationId
                    return next
                  })
                }}
              >
                <SelectTrigger
                  id="sieving-out-loc"
                  aria-invalid={Boolean(fieldErrors.outputLocationId)}
                >
                  <SelectValue placeholder={t("production.runs.sieving.selectLocation")}>
                    {locations.find((l) => l.id === outputLocationId)?.name ??
                      t("production.runs.sieving.selectLocation")}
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
              {fieldErrors.outputLocationId && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.outputLocationId as MessageKey, errorParams)}
                </p>
              )}
            </div>

            {/* Usable Quantity & Unit */}
            <div className="space-y-1.5">
              <Label htmlFor="sieving-usable-qty">
                {t("production.runs.sieving.usableQty")}
                <span className="text-destructive"> *</span>
              </Label>
              <div className="flex gap-1">
                <Input
                  id="sieving-usable-qty"
                  placeholder="ex. 850"
                  value={usableQty}
                  onChange={(e) => {
                    setUsableQty(e.target.value)
                    setFieldErrors((prev) => {
                      const next = { ...prev }
                      delete next.usableQty
                      return next
                    })
                  }}
                  aria-invalid={Boolean(fieldErrors.usableQty)}
                />
                <Select
                  value={usableUnit}
                  onValueChange={(val) => setUsableUnit((val || "kg"))}
                >
                  <SelectTrigger className="w-16">
                    <SelectValue>{usableUnit}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="kg">kg</SelectItem>
                    <SelectItem value="t">t</SelectItem>
                    <SelectItem value="g">g</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {fieldErrors.usableQty && (
                <p className="text-xs text-destructive">{t(fieldErrors.usableQty as MessageKey, errorParams)}</p>
              )}
            </div>

            {/* Waste live display */}
            <div className="space-y-1.5">
              <span className="text-xs text-muted-foreground block">
                {t("production.runs.columns.waste")}
              </span>
              <div className="h-9 px-3 flex items-center rounded-md border bg-muted/30 font-mono text-sm">
                {formatStockNumber(wasteKg, locale)} kg
              </div>
            </div>
          </div>
        </Card>

        {/* Labor Section */}
        <LaborSection
          task="sieving"
          defaultQtyHint={totalInputKg > 0 ? `${formatStockNumber(totalInputKg, locale)} kg` : undefined}
          defaultQtyMilli={totalInputKg > 0 ? BigInt(Math.round(totalInputKg * 1000)) : undefined}
          fieldErrors={fieldErrors}
          onChange={setLabor}
        />

        {/* Submit */}
        <div className="flex justify-end gap-3">
          <Link to="/production/runs" className={buttonVariants({ variant: "outline" })}>
            {t("purchasing.actions.cancel")}
          </Link>
          <Button type="submit" disabled={submitting}>
            {submitting ? "..." : t("production.runs.sieving.submit")}
          </Button>
        </div>
      </form>
    </div>
  )
}
