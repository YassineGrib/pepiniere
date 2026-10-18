import { useEffect, useMemo, useState  } from "react"
import type {FormEvent} from "react";
import { Link, useNavigate } from "@tanstack/react-router"
import { AlertCircle, AlertTriangle, ArrowLeft, Info, Plus, Trash2 } from "lucide-react"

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
import { entryQtyToMilli, expectedIngredients, roundHalfAwayFromZero, todayInAlgeria  } from "@workspace/domain"
import type {Unit} from "@workspace/domain";
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { callAction } from "@/lib/call-action"
import { formatStockNumber } from "@/components/stock/quantity-format"
import {
  createMixingRunFn
  
  
} from "@/server/production"
import type {ProductionFormOptions, ProductionFormRecipeOption} from "@/server/production";
import { LaborSection  } from "@/components/wages/labor-section"
import type {LaborPayload} from "@/components/wages/labor-section";
import { isLaborField, processActionResultError } from "./form-errors"

type MixingInputLine = {
  id: string
  materialId: string
  locationId: string
  lotId: string
  expectedQtyKg: number | null
  actualQty: string
  unit: Unit
  isExtra: boolean
}

function createEmptyLine(): MixingInputLine {
  return {
    id: crypto.randomUUID(),
    materialId: "",
    locationId: "",
    lotId: "",
    expectedQtyKg: null,
    actualQty: "",
    unit: "kg",
    isExtra: true,
  }
}

const MASS_UNIT_FACTOR: Record<string, bigint> = {
  g: 1n,
  kg: 1_000n,
  t: 1_000_000n,
}

function formatScaledForInput(milli: bigint): string {
  const sign = milli < 0n ? "-" : ""
  const abs = milli < 0n ? -milli : milli
  const whole = abs / 1000n
  const rem = abs % 1000n
  if (rem === 0n) return `${sign}${whole}`
  const fracStr = rem.toString().padStart(3, "0").replace(/0+$/, "")
  return `${sign}${whole},${fracStr}`
}

function computeDefaultOutputQty(
  inputLines: MixingInputLine[],
  lossPct: number,
  unit: Unit
): string | null {
  let totalInputMilli = 0n
  let hasValidInput = false
  for (const l of inputLines) {
    if (!l.actualQty) continue
    try {
      const milli = entryQtyToMilli(l.actualQty, l.unit, "g")
      if (milli > 0n) {
        totalInputMilli += milli
        hasValidInput = true
      }
    } catch {
      // ignore invalid input while typing
    }
  }
  if (!hasValidInput || totalInputMilli <= 0n) return null
  let outputQtyMilli = totalInputMilli
  if (lossPct > 0) {
    const lossBps = BigInt(Math.round(lossPct * 100))
    outputQtyMilli = roundHalfAwayFromZero(
      totalInputMilli * (10_000n - lossBps),
      10_000n
    )
  }
  const factor = MASS_UNIT_FACTOR[unit] ?? 1_000n
  const entryMilli = roundHalfAwayFromZero(outputQtyMilli, factor)
  return formatScaledForInput(entryMilli)
}

export function MixingForm({
  formOptions,
}: {
  formOptions?: ProductionFormOptions
}) {
  const { t, locale } = useI18n()
  const navigate = useNavigate()
  const today = todayInAlgeria()

  const [idempotencyKey] = useState(() => crypto.randomUUID())
  const [runDate, setRunDate] = useState(today)
  const [recipeId, setRecipeId] = useState("")
  const [batchSize, setBatchSize] = useState("")
  const [batchUnit, setBatchUnit] = useState<Unit>("kg")
  const [lines, setLines] = useState<MixingInputLine[]>([])
  const [outputMaterialId, setOutputMaterialId] = useState("")
  const [outputLocationId, setOutputLocationId] = useState("")
  const [outputQty, setOutputQty] = useState("")
  const [outputUnit, setOutputUnit] = useState<Unit>("kg")
  const [isOutputQtyOverwritten, setIsOutputQtyOverwritten] = useState(false)
  const [notes, setNotes] = useState("")
  const [labor, setLabor] = useState<LaborPayload | undefined>()

  const [submitting, setSubmitting] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [errorParams, setErrorParams] = useState<Record<string, string | number> | undefined>()
  const [formError, setFormError] = useState<string | null>(null)

  const recipes = useMemo(() => formOptions?.recipes ?? [], [formOptions?.recipes])
  const selectedRecipe = useMemo<ProductionFormRecipeOption | undefined>(() => {
    return recipes.find((r) => r.id === recipeId)
  }, [recipes, recipeId])

  const massMaterials = useMemo(() => {
    const list = formOptions?.materials ?? []
    return list.filter((m) => m.baseUnit === "g")
  }, [formOptions?.materials])

  const locations = useMemo(() => formOptions?.locations ?? [], [formOptions?.locations])

  const materialMap = useMemo(() => {
    return new Map(massMaterials.map((m) => [m.id, m]))
  }, [massMaterials])

  const policy = formOptions?.overConsumptionPolicy ?? "needs_approval"

  // Prefill lines when recipe or batchSize changes
  const handleRecipeOrSizeChange = (newRecipeId: string, newBatchSize: string, newBatchUnit: Unit) => {
    const rec = recipes.find((r) => r.id === newRecipeId)
    if (!rec) {
      setLines([])
      return
    }

    let bMilli = 0n
    if (newBatchSize.trim()) {
      try {
        bMilli = entryQtyToMilli(newBatchSize.trim(), newBatchUnit, "g")
      } catch {
        bMilli = 0n
      }
    }

    const expectedMap = new Map<string, bigint>()
    if (bMilli > 0n && rec.items.length > 0) {
      const scaled = expectedIngredients(rec.items, bMilli)
      for (const item of scaled) {
        expectedMap.set(item.materialId.toLowerCase(), item.expectedMilli)
      }
    }

    const newLines: MixingInputLine[] = rec.items.map((it) => {
      const expMilli = expectedMap.get(it.materialId.toLowerCase()) ?? null
      let actualVal = ""
      let expKg: number | null = null

      if (expMilli !== null && expMilli > 0n) {
        // unit is "kg" (factor 1000n from baseUnit "g")
        const entryMilli = roundHalfAwayFromZero(expMilli, 1000n)
        actualVal = formatScaledForInput(entryMilli)
        expKg = Number(entryMilli) / 1000
      }

      return {
        id: crypto.randomUUID(),
        materialId: it.materialId,
        locationId: "",
        lotId: "",
        expectedQtyKg: expKg,
        actualQty: actualVal,
        unit: "kg",
        isExtra: false,
      }
    })

    setIsOutputQtyOverwritten(false)
    setLines(newLines)
    setOutputUnit("kg")
    const def = computeDefaultOutputQty(newLines, rec.expectedLossPct ?? 0, "kg")
    setOutputQty(def ?? "")
  }

  // Auto-update output quantity from actual ingredient quantities when not overwritten
  useEffect(() => {
    if (isOutputQtyOverwritten) return
    const def = computeDefaultOutputQty(
      lines,
      selectedRecipe?.expectedLossPct ?? 0,
      outputUnit
    )
    setOutputQty(def ?? "")
  }, [lines, selectedRecipe?.expectedLossPct, outputUnit, isOutputQtyOverwritten])

  // Live total input in kg
  const totalInputKg = useMemo(() => {
    let sum = 0
    for (const l of lines) {
      if (!l.actualQty) continue
      try {
        const milli = entryQtyToMilli(l.actualQty, l.unit, "g")
        sum += Number(milli) / 1_000_000
      } catch {
        // ignore invalid number during live typing
      }
    }
    return sum
  }, [lines])

  // Live output in kg
  const outKg = useMemo(() => {
    if (!outputQty) return 0
    try {
      const milli = entryQtyToMilli(outputQty, outputUnit, "g")
      return Number(milli) / 1_000_000
    } catch {
      return 0
    }
  }, [outputQty, outputUnit])

  // Live waste in kg
  const wasteKg = useMemo(() => {
    if (totalInputKg <= 0) return 0
    return Math.max(0, totalInputKg - outKg)
  }, [totalInputKg, outKg])

  // Live sum actual per material across lines
  const actualByMaterial = useMemo(() => {
    const map = new Map<string, bigint>()
    for (const l of lines) {
      if (!l.materialId || !l.actualQty) continue
      try {
        const milli = entryQtyToMilli(l.actualQty, l.unit, "g")
        const matKey = l.materialId.toLowerCase()
        map.set(matKey, (map.get(matKey) ?? 0n) + milli)
      } catch {
        // ignore invalid number during live typing
      }
    }
    return map
  }, [lines])

  // Exact expected by material from selectedRecipe and batchSize
  const expectedByMaterial = useMemo(() => {
    const map = new Map<string, bigint>()
    if (!selectedRecipe || !batchSize.trim()) return map
    try {
      const bMilli = entryQtyToMilli(batchSize.trim(), batchUnit, "g")
      if (bMilli > 0n && selectedRecipe.items.length > 0) {
        const scaled = expectedIngredients(selectedRecipe.items, bMilli)
        for (const it of scaled) {
          map.set(it.materialId.toLowerCase(), it.expectedMilli)
        }
      }
    } catch {
      // ignore
    }
    return map
  }, [selectedRecipe, batchSize, batchUnit])

  // Over-consumed materials (sum actual across lines > expected)
  const overConsumedMaterialIds = useMemo(() => {
    const set = new Set<string>()
    for (const [matId, actualMilli] of actualByMaterial.entries()) {
      const expectedMilli = expectedByMaterial.get(matId)
      if (expectedMilli !== undefined && actualMilli > expectedMilli) {
        set.add(matId)
      }
    }
    return set
  }, [actualByMaterial, expectedByMaterial])

  const isOverConsumption = overConsumedMaterialIds.size > 0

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

  const updateLine = (idx: number, patch: Partial<MixingInputLine>) => {
    setLines((prev) =>
      prev.map((line, i) => (i === idx ? { ...line, ...patch } : line))
    )

    setFieldErrors((prev) => {
      const next = { ...prev }
      if (patch.materialId !== undefined) delete next[`inputs.${idx}.materialId`]
      if (patch.locationId !== undefined) delete next[`inputs.${idx}.locationId`]
      if (patch.lotId !== undefined) delete next[`inputs.${idx}.lotId`]
      if (patch.actualQty !== undefined || patch.unit !== undefined)
        delete next[`inputs.${idx}.qty`]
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
      if (
        [
          "runDate",
          "recipeId",
          "batchSize",
          "notes",
          "outputMaterialId",
          "outputLocationId",
          "outputQty",
          "inputs",
        ].includes(k)
      ) {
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
      recipeId: recipeId || undefined,
      batchSize: batchSize.trim() || undefined,
      batchSizeUnit: batchUnit,
      batchUnit: batchUnit,
      inputs: lines.map((l) => ({
        materialId: l.materialId || undefined,
        locationId: l.locationId || undefined,
        lotId: l.lotId || undefined,
        qty: l.actualQty || undefined,
        unit: l.unit,
      })),
      outputMaterialId: outputMaterialId || undefined,
      outputLocationId: outputLocationId || undefined,
      outputQty: outputQty.trim() || undefined,
      outputUnit: outputUnit,
      notes: notes.trim() || undefined,
      labor: labor ?? undefined,
      idempotencyKey,
    }

    const res = await callAction(() =>
      createMixingRunFn({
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
            {t("production.runs.mixing.title")}
          </h1>
          <p className="text-sm text-muted-foreground">{t("production.runs.mixing.subtitle")}</p>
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

      {/* Over-consumption policy banner */}
      {isOverConsumption && (
        <div
          role="alert"
          className={
            policy === "block"
              ? "flex items-center gap-2.5 rounded-lg border border-destructive/40 bg-destructive/10 p-3.5 text-sm text-destructive"
              : policy === "allow"
                ? "flex items-center gap-2.5 rounded-lg border border-sky-300 bg-sky-50 p-3.5 text-sm text-sky-900 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-200"
                : "flex items-center gap-2.5 rounded-lg border border-amber-300 bg-amber-50 p-3.5 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
          }
        >
          {policy === "block" ? (
            <AlertCircle className="size-5 shrink-0" />
          ) : policy === "allow" ? (
            <Info className="size-5 shrink-0" />
          ) : (
            <AlertTriangle className="size-5 shrink-0" />
          )}
          <span className="font-medium">
            {policy === "block"
              ? t("production.runs.mixing.policyBlocked")
              : policy === "allow"
                ? t("production.runs.mixing.policyAllowed")
                : t("production.runs.mixing.policyNeedsApproval")}
          </span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Run Date & Recipe & Batch Size */}
        <Card className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Run Date */}
            <div className="space-y-1.5">
              <Label htmlFor="mixing-date">
                {t("production.runs.mixing.date")}
                <span className="text-destructive"> *</span>
              </Label>
              <Input
                id="mixing-date"
                type="date"
                value={runDate}
                onChange={(e) => setRunDate(e.target.value)}
                aria-invalid={Boolean(fieldErrors.runDate)}
              />
              {fieldErrors.runDate && (
                <p className="text-xs text-destructive">{t(fieldErrors.runDate as MessageKey, errorParams)}</p>
              )}
            </div>

            {/* Approved Recipe */}
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="mixing-recipe">
                {t("production.runs.mixing.recipe")}
                <span className="text-destructive"> *</span>
              </Label>
              <Select
                value={recipeId}
                onValueChange={(val) => {
                  const id = val ? String(val) : ""
                  setRecipeId(id)
                  handleRecipeOrSizeChange(id, batchSize, batchUnit)
                }}
              >
                <SelectTrigger id="mixing-recipe" aria-invalid={Boolean(fieldErrors.recipeId)}>
                  <SelectValue placeholder={t("production.runs.mixing.selectRecipe")}>
                    {selectedRecipe?.name ?? t("production.runs.mixing.selectRecipe")}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {recipes.map((r) => (
                    <SelectItem key={r.id} value={r.id}>
                      {r.name} ({t("production.runs.mixing.lossPct", { pct: r.expectedLossPct ?? 0 })})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {fieldErrors.recipeId && (
                <p className="text-xs text-destructive">{t(fieldErrors.recipeId as MessageKey, errorParams)}</p>
              )}
            </div>

            {/* Batch Size & Unit */}
            <div className="space-y-1.5">
              <Label htmlFor="mixing-batch-size">
                {t("production.runs.mixing.batchSize")}
                <span className="text-destructive"> *</span>
              </Label>
              <div className="flex gap-1">
                <Input
                  id="mixing-batch-size"
                  placeholder="ex. 1000"
                  value={batchSize}
                  onChange={(e) => {
                    const sz = e.target.value
                    setBatchSize(sz)
                    handleRecipeOrSizeChange(recipeId, sz, batchUnit)
                  }}
                  aria-invalid={Boolean(fieldErrors.batchSize)}
                />
                <Select
                  value={batchUnit}
                  onValueChange={(val) => {
                    const u = (val || "kg")
                    setBatchUnit(u)
                    handleRecipeOrSizeChange(recipeId, batchSize, u)
                  }}
                >
                  <SelectTrigger className="w-16">
                    <SelectValue>{batchUnit}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="kg">kg</SelectItem>
                    <SelectItem value="t">t</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {fieldErrors.batchSize && (
                <p className="text-xs text-destructive">{t(fieldErrors.batchSize as MessageKey, errorParams)}</p>
              )}
            </div>

            {/* Notes */}
            <div className="space-y-1.5 sm:col-span-2 lg:col-span-4">
              <Label htmlFor="mixing-notes">{t("production.runs.sieving.notes")}</Label>
              <Textarea
                id="mixing-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
          </div>
        </Card>

        {/* Ingredients Section */}
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between border-b pb-3">
            <h2 className="text-base font-semibold">{t("production.runs.mixing.ingredients")}</h2>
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

              // Check if this material is in over-consumption
              const isLineOver = line.materialId
                ? overConsumedMaterialIds.has(line.materialId.toLowerCase())
                : false

              return (
                <div
                  key={line.id}
                  className={`grid grid-cols-1 sm:grid-cols-12 gap-3 p-3 rounded-lg border items-end ${
                    isLineOver ? "bg-amber-50/50 border-amber-300 dark:bg-amber-950/20" : "bg-muted/20"
                  }`}
                >
                  {/* Material */}
                  <div className="sm:col-span-4 space-y-1.5">
                    <Label htmlFor={`mixing-mat-${idx}`} className="text-xs">
                      {t("production.runs.sieving.material")}
                      <span className="text-destructive"> *</span>
                    </Label>
                    <Select
                      value={line.materialId}
                      disabled={!line.isExtra}
                      onValueChange={(val) => updateLine(idx, { materialId: val ? String(val) : "" })}
                    >
                      <SelectTrigger
                        id={`mixing-mat-${idx}`}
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
                    <Label htmlFor={`mixing-loc-${idx}`} className="text-xs">
                      {t("production.runs.sieving.location")}
                      <span className="text-destructive"> *</span>
                    </Label>
                    <Select
                      value={line.locationId}
                      onValueChange={(val) => updateLine(idx, { locationId: val ? String(val) : "" })}
                    >
                      <SelectTrigger
                        id={`mixing-loc-${idx}`}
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

                  {/* Lot */}
                  <div className="sm:col-span-2 space-y-1.5">
                    <Label htmlFor={`mixing-lot-${idx}`} className="text-xs">
                      {t("production.runs.sieving.lot")}
                    </Label>
                    <Input
                      id={`mixing-lot-${idx}`}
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

                  {/* Expected & Actual Quantity */}
                  <div className="sm:col-span-2 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                      <span>{t("production.runs.mixing.actual")}</span>
                      {line.expectedQtyKg != null && (
                        <span className="font-mono">
                          ({t("production.runs.mixing.expected")}: {formatStockNumber(line.expectedQtyKg, locale)} kg)
                        </span>
                      )}
                    </div>
                    <div className="flex gap-1">
                      <Input
                        id={`mixing-qty-${idx}`}
                        value={line.actualQty}
                        onChange={(e) => updateLine(idx, { actualQty: e.target.value })}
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
                    {isLineOver && (
                      <p className="text-[10px] text-amber-700 dark:text-amber-400 font-medium">
                        {t("production.runs.mixing.overConsumptionWarning")}
                      </p>
                    )}
                    {fieldErrors[`inputs.${idx}.qty`] && (
                      <p className="text-xs text-destructive">
                        {t(fieldErrors[`inputs.${idx}.qty`] as MessageKey, errorParams)}
                      </p>
                    )}
                  </div>

                  {/* Remove line */}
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
          <div className="flex items-center justify-between border-b pb-3">
            <h2 className="text-base font-semibold">
              {t("production.runs.mixing.outputSection")}
            </h2>
            {selectedRecipe?.expectedLossPct != null && (
              <span className="text-xs text-muted-foreground font-mono">
                {t("production.runs.mixing.lossPct", {
                  pct: selectedRecipe.expectedLossPct,
                })}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
            {/* Output Material */}
            <div className="space-y-1.5">
              <Label htmlFor="mixing-out-mat">
                {t("production.runs.mixing.outputMaterial")}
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
                <SelectTrigger id="mixing-out-mat" aria-invalid={Boolean(fieldErrors.outputMaterialId)}>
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
              <Label htmlFor="mixing-out-loc">
                {t("production.runs.mixing.outputLocation")}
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
                <SelectTrigger id="mixing-out-loc" aria-invalid={Boolean(fieldErrors.outputLocationId)}>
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

            {/* Output Quantity */}
            <div className="space-y-1.5">
              <Label htmlFor="mixing-out-qty">
                {t("production.runs.mixing.outputQty")}
                <span className="text-destructive"> *</span>
              </Label>
              <div className="flex gap-1">
                <Input
                  id="mixing-out-qty"
                  value={outputQty}
                  onChange={(e) => {
                    setIsOutputQtyOverwritten(true)
                    setOutputQty(e.target.value)
                    setFieldErrors((prev) => {
                      const next = { ...prev }
                      delete next.outputQty
                      return next
                    })
                  }}
                  aria-invalid={Boolean(fieldErrors.outputQty)}
                />
                <Select
                  value={outputUnit}
                  onValueChange={(val) => setOutputUnit((val || "kg"))}
                >
                  <SelectTrigger className="w-16">
                    <SelectValue>{outputUnit}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="kg">kg</SelectItem>
                    <SelectItem value="t">t</SelectItem>
                    <SelectItem value="g">g</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {fieldErrors.outputQty && (
                <p className="text-xs text-destructive">{t(fieldErrors.outputQty as MessageKey, errorParams)}</p>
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
        <div className="space-y-2">
          {isOverConsumption && policy === "needs_approval" && (
            <div className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
              <Info className="size-4 shrink-0" />
              <span>{t("production.runs.mixing.laborApprovalHint")}</span>
            </div>
          )}
          <LaborSection
            task="mixing"
            defaultQtyHint={outKg > 0 ? `${formatStockNumber(outKg, locale)} kg` : undefined}
            defaultQtyMilli={outKg > 0 ? BigInt(Math.round(outKg * 1000)) : undefined}
            fieldErrors={fieldErrors}
            onChange={setLabor}
          />
        </div>

        {/* Submit */}
        <div className="flex justify-end gap-3">
          <Link to="/production/runs" className={buttonVariants({ variant: "outline" })}>
            {t("purchasing.actions.cancel")}
          </Link>
          <Button
            type="submit"
            disabled={submitting || (isOverConsumption && policy === "block")}
          >
            {submitting ? "..." : t("production.runs.mixing.submit")}
          </Button>
        </div>
      </form>
    </div>
  )
}
