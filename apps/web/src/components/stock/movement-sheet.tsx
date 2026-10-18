import { useEffect, useMemo, useState  } from "react"
import type {FormEvent} from "react";
import { AlertCircle, Plus, Trash2 } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@workspace/ui/components/sheet"
import { Textarea } from "@workspace/ui/components/textarea"
import {
  parseScaled,
  QTY_SCALE,
  SCRAP_REASONS
  
  
  
} from "@workspace/domain"
import type {ScrapReason, StockMovementKind, Unit} from "@workspace/domain";
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { callAction } from "@/lib/call-action"
import {
  postStockFn
  
  
} from "@/server/stock"
import type {StockFormOptions, StockMaterialOption} from "@/server/stock";
import {
  formatQuantity,
  getUnitLabel,
  interpolateStockError,
} from "./quantity-format"

export type LineDraft = {
  id: string
  materialId: string
  locationId: string
  toLocationId: string
  lotId: string // lot UUID or "__fifo__"
  qty: string
  unit: Unit | ""
  unitPrice: string
  lotCode: string
  expiryDate: string
  germinationPct: string
  reason: string
}

function createEmptyLine(): LineDraft {
  return {
    id: crypto.randomUUID(),
    materialId: "",
    locationId: "",
    toLocationId: "",
    lotId: "",
    qty: "",
    unit: "",
    unitPrice: "",
    lotCode: "",
    expiryDate: "",
    germinationPct: "",
    reason: "",
  }
}

function getDefaultUnit(baseUnit: string): Unit {
  if (baseUnit === "g") return "kg"
  if (baseUnit === "ml") return "l"
  return "unit"
}

function getAllowedUnits(baseUnit: string): Unit[] {
  if (baseUnit === "g") return ["g", "kg", "t"]
  if (baseUnit === "ml") return ["ml", "l"]
  return ["unit"]
}

export function MovementSheet({
  open,
  kind,
  options,
  weightUnit = "ton",
  onOpenChange,
  onSaved,
}: {
  open: boolean
  kind: StockMovementKind
  options: StockFormOptions
  weightUnit?: "ton" | "kg"
  onOpenChange: (open: boolean) => void
  onSaved: () => void
}) {
  const { t, locale } = useI18n()
  const [lines, setLines] = useState<LineDraft[]>([createEmptyLine()])
  const [idempotencyKey, setIdempotencyKey] = useState("")
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [errorParams, setErrorParams] = useState<Record<string, string | number>>({})
  const [formError, setFormError] = useState<MessageKey | null>(null)
  const [pending, setPending] = useState(false)

  useEffect(() => {
    if (open) {
      setIdempotencyKey(crypto.randomUUID())
      setLines([createEmptyLine()])
      setFieldErrors({})
      setErrorParams({})
      setFormError(null)
    }
  }, [open, kind])

  const materialMap = useMemo(() => {
    return new Map<string, StockMaterialOption>(
      options.materials.map((m) => [m.id, m])
    )
  }, [options.materials])

  const materialItems = useMemo(() => {
    return options.materials.map((m) => ({
      value: m.id,
      label: m.name,
    }))
  }, [options.materials])

  const locationItems = useMemo(() => {
    return options.locations.map((l) => ({
      value: l.id,
      label: l.name,
    }))
  }, [options.locations])

  const scrapReasonItems = useMemo(() => {
    return SCRAP_REASONS.map((r: ScrapReason) => ({
      value: r,
      label: t(`stock.scrapReasons.${r}` as MessageKey),
    }))
  }, [t])

  const handleMaterialChange = (index: number, matId: string) => {
    const mat = materialMap.get(matId)
    const defaultUnit = mat ? getDefaultUnit(mat.baseUnit) : ""

    setLines((prev) =>
      prev.map((line, i) =>
        i === index
          ? {
              ...line,
              materialId: matId,
              unit: defaultUnit,
              lotId: "",
              unitPrice: "",
              lotCode: "",
              expiryDate: "",
              germinationPct: "",
            }
          : line
      )
    )

    setFieldErrors((prev) => {
      const next = { ...prev }
      delete next[`lines.${index}.materialId`]
      delete next[`lines.${index}.lotId`]
      delete next[`lines.${index}.unitPrice`]
      delete next[`lines.${index}.lotCode`]
      delete next[`lines.${index}.expiryDate`]
      delete next[`lines.${index}.germinationPct`]
      return next
    })
  }

  const handleLocationChange = (index: number, locId: string) => {
    setLines((prev) =>
      prev.map((line, i) =>
        i === index ? { ...line, locationId: locId, lotId: "" } : line
      )
    )
    setFieldErrors((prev) => {
      const next = { ...prev }
      delete next[`lines.${index}.locationId`]
      delete next[`lines.${index}.lotId`]
      return next
    })
  }

  const addLine = () => {
    setLines((prev) => [...prev, createEmptyLine()])
  }

  const removeLine = (idx: number) => {
    if (lines.length <= 1) return
    setLines((prev) => prev.filter((_, i) => i !== idx))
    setFieldErrors((prev) => {
      const next: Record<string, string> = {}
      for (const [key, val] of Object.entries(prev)) {
        const match = /^lines\.(\d+)\.(.+)$/.exec(key)
        if (match && match[1] && match[2]) {
          const lineIdx = Number(match[1])
          const fieldName = match[2]
          if (lineIdx === idx) {
            continue
          } else if (lineIdx > idx) {
            next[`lines.${lineIdx - 1}.${fieldName}`] = val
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

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setPending(true)
    setFormError(null)

    const payloadLines = lines.map((line) => {
      const lineObj: Record<string, unknown> = {
        materialId: line.materialId || undefined,
        locationId: line.locationId || undefined,
        qty: line.qty || undefined,
        unit: line.unit || undefined,
        reason: line.reason ? line.reason.trim() : undefined,
      }

      if (kind === "transfer") {
        lineObj.toLocationId = line.toLocationId || undefined
      }

      if (kind !== "opening") {
        if (line.lotId && line.lotId !== "__fifo__") {
          lineObj.lotId = line.lotId
        } else {
          lineObj.lotId = null
        }
      }

      if (kind === "opening") {
        lineObj.unitPrice = line.unitPrice || undefined
        const selectedMat = materialMap.get(line.materialId)
        const tracksLots = selectedMat?.tracksLots ?? false
        const tracksExpiry = selectedMat?.tracksExpiry ?? false
        lineObj.newLot = {
          lotCode: tracksLots && line.lotCode ? line.lotCode.trim() : null,
          expiryDate: tracksExpiry && line.expiryDate ? line.expiryDate.trim() : null,
          germinationPct: line.germinationPct ? Number(line.germinationPct) : null,
        }
      }

      return lineObj
    })

    const result = await callAction(() =>
      postStockFn({
        data: {
          kind,
          idempotencyKey,
          lines: payloadLines,
        },
      })
    )

    setPending(false)

    if (result.ok) {
      onOpenChange(false)
      onSaved()
      return
    }

    const errors = result.error.fieldErrors ?? {}
    setFieldErrors(errors)
    setErrorParams(result.error.params ?? {})

    if (Object.keys(errors).length === 0) {
      setFormError(result.error.key as MessageKey)
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex !w-full flex-col sm:!w-[720px] sm:!max-w-[720px]">
        <SheetHeader>
          <SheetTitle>{t(`stock.sheet.title.${kind}` as MessageKey)}</SheetTitle>
          <SheetDescription>{t("stock.sheet.description")}</SheetDescription>
        </SheetHeader>

        <form
          id="movement-form"
          onSubmit={handleSubmit}
          className="flex-1 space-y-6 overflow-y-auto px-4 pb-4"
        >
          {formError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
            >
              <AlertCircle className="size-4 shrink-0" />
              <span>{t(formError)}</span>
            </div>
          )}

          <div className="space-y-4">
            {lines.map((line, idx) => {
              const selectedMat = materialMap.get(line.materialId)
              const allowedUnits = selectedMat ? getAllowedUnits(selectedMat.baseUnit) : []
              const unitItems = allowedUnits.map((u) => ({
                value: u,
                label: t(`stock.units.${u}` as MessageKey),
              }))

              const availableLots = options.lots
                .filter(
                  (l) => l.materialId === line.materialId && l.locationId === line.locationId
                )
                .filter((l) => {
                  if (kind === "adjustment") return true
                  try {
                    return parseScaled(l.onHand, QTY_SCALE) > 0n
                  } catch {
                    return Number(l.onHand) > 0
                  }
                })

              const canFifo =
                selectedMat &&
                !selectedMat.tracksLots &&
                (kind === "issue" || kind === "transfer" || kind === "scrap")

              const lotItems = [
                ...(canFifo
                  ? [{ value: "__fifo__", label: t("stock.sheet.fifoOption") }]
                  : []),
                ...availableLots.map((l) => ({
                  value: l.id,
                  label: `${l.lotCode} (${formatQuantity(l.onHand, selectedMat?.baseUnit ?? "g", locale, weightUnit)}${l.expiryDate ? ` - ${l.expiryDate}` : ""})`,
                })),
              ]

              const matError = fieldErrors[`lines.${idx}.materialId`]
              const locError = fieldErrors[`lines.${idx}.locationId`]
              const toLocError = fieldErrors[`lines.${idx}.toLocationId`]
              const lotError = fieldErrors[`lines.${idx}.lotId`]
              const qtyError = fieldErrors[`lines.${idx}.qty`]
              const unitError = fieldErrors[`lines.${idx}.unit`]
              const priceError = fieldErrors[`lines.${idx}.unitPrice`]
              const lotCodeError = fieldErrors[`lines.${idx}.lotCode`]
              const expiryError = fieldErrors[`lines.${idx}.expiryDate`]
              const germError = fieldErrors[`lines.${idx}.germinationPct`]
              const reasonError = fieldErrors[`lines.${idx}.reason`]

              return (
                <div
                  key={line.id}
                  className="rounded-lg border bg-card p-4 space-y-4 shadow-xs"
                >
                  <div className="flex items-center justify-between border-b pb-2">
                    <span className="text-sm font-semibold text-muted-foreground">
                      {t("stock.sheet.lineHeader", { index: idx + 1 })}
                    </span>
                    {lines.length > 1 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="size-8 p-0 text-destructive hover:bg-destructive/10"
                        onClick={() => removeLine(idx)}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    )}
                  </div>

                  {/* Material & Location row */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor={`line-${idx}-material`}>
                        {t("stock.columns.material")}
                        <span className="text-destructive"> *</span>
                      </Label>
                      <Select
                        items={materialItems}
                        value={line.materialId}
                        onValueChange={(val) =>
                          handleMaterialChange(idx, val ? String(val) : "")
                        }
                      >
                        <SelectTrigger
                          id={`line-${idx}-material`}
                          className="w-full"
                          aria-invalid={Boolean(matError)}
                        >
                          <SelectValue placeholder={t("stock.sheet.selectMaterial")}>
                            {materialItems.find((o) => o.value === line.materialId)?.label ??
                              t("stock.sheet.selectMaterial")}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          {materialItems.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value}>
                              {opt.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {matError && (
                        <p className="text-xs text-destructive">{t(matError as MessageKey)}</p>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor={`line-${idx}-location`}>
                        {t("stock.columns.location")}
                        <span className="text-destructive"> *</span>
                      </Label>
                      <Select
                        items={locationItems}
                        value={line.locationId}
                        onValueChange={(val) =>
                          handleLocationChange(idx, val ? String(val) : "")
                        }
                      >
                        <SelectTrigger
                          id={`line-${idx}-location`}
                          className="w-full"
                          aria-invalid={Boolean(locError)}
                        >
                          <SelectValue placeholder={t("stock.sheet.selectLocation")}>
                            {locationItems.find((o) => o.value === line.locationId)?.label ??
                              t("stock.sheet.selectLocation")}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          {locationItems.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value}>
                              {opt.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {locError && (
                        <p className="text-xs text-destructive">{t(locError as MessageKey)}</p>
                      )}
                    </div>
                  </div>

                  {/* To Location (for transfer) */}
                  {kind === "transfer" && (
                    <div className="space-y-1.5">
                      <Label htmlFor={`line-${idx}-to-location`}>
                        {t("stock.columns.toLocation")}
                        <span className="text-destructive"> *</span>
                      </Label>
                      <Select
                        items={locationItems}
                        value={line.toLocationId}
                        onValueChange={(val) =>
                          setLines((prev) =>
                            prev.map((l, i) =>
                              i === idx ? { ...l, toLocationId: val ? String(val) : "" } : l
                            )
                          )
                        }
                      >
                        <SelectTrigger
                          id={`line-${idx}-to-location`}
                          className="w-full"
                          aria-invalid={Boolean(toLocError)}
                        >
                          <SelectValue placeholder={t("stock.sheet.selectToLocation")}>
                            {locationItems.find((o) => o.value === line.toLocationId)?.label ??
                              t("stock.sheet.selectToLocation")}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          {locationItems.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value}>
                              {opt.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {toLocError && (
                        <p className="text-xs text-destructive">{t(toLocError as MessageKey)}</p>
                      )}
                    </div>
                  )}

                  {/* Lot selection (for issue/transfer/scrap/adjust) */}
                  {kind !== "opening" && (
                    <div className="space-y-1.5">
                      <Label htmlFor={`line-${idx}-lot`}>
                        {t("stock.columns.lot")}
                        {selectedMat?.tracksLots && <span className="text-destructive"> *</span>}
                      </Label>
                      <Select
                        items={lotItems}
                        value={line.lotId}
                        onValueChange={(val) =>
                          setLines((prev) =>
                            prev.map((l, i) =>
                              i === idx ? { ...l, lotId: val ? String(val) : "" } : l
                            )
                          )
                        }
                      >
                        <SelectTrigger
                          id={`line-${idx}-lot`}
                          className="w-full"
                          aria-invalid={Boolean(lotError)}
                        >
                          <SelectValue placeholder={t("stock.sheet.selectLot")}>
                            {lotItems.find((o) => o.value === line.lotId)?.label ??
                              t("stock.sheet.selectLot")}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          {lotItems.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value}>
                              {opt.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {lotError && (
                        <p className="text-xs text-destructive">{t(lotError as MessageKey)}</p>
                      )}
                    </div>
                  )}

                  {/* New Lot fields (for opening) */}
                  {kind === "opening" && (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {selectedMat?.tracksLots && (
                        <div className="space-y-1.5">
                          <Label htmlFor={`line-${idx}-lot-code`}>
                            {t("stock.columns.lotCode")}
                            <span className="text-destructive"> *</span>
                          </Label>
                          <Input
                            id={`line-${idx}-lot-code`}
                            value={line.lotCode}
                            aria-invalid={Boolean(lotCodeError)}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((l, i) =>
                                  i === idx ? { ...l, lotCode: e.target.value } : l
                                )
                              )
                            }
                          />
                          {lotCodeError && (
                            <p className="text-xs text-destructive">
                              {t(lotCodeError as MessageKey)}
                            </p>
                          )}
                        </div>
                      )}

                      {selectedMat?.tracksExpiry && (
                        <div className="space-y-1.5">
                          <Label htmlFor={`line-${idx}-expiry`}>
                            {t("stock.columns.expiryDate")}
                            <span className="text-destructive"> *</span>
                          </Label>
                          <Input
                            id={`line-${idx}-expiry`}
                            type="date"
                            value={line.expiryDate}
                            aria-invalid={Boolean(expiryError)}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((l, i) =>
                                  i === idx ? { ...l, expiryDate: e.target.value } : l
                                )
                              )
                            }
                          />
                          {expiryError && (
                            <p className="text-xs text-destructive">
                              {t(expiryError as MessageKey)}
                            </p>
                          )}
                        </div>
                      )}

                      <div className="space-y-1.5">
                        <Label htmlFor={`line-${idx}-germination`}>
                          {t("stock.columns.germinationPct")}
                        </Label>
                        <Input
                          id={`line-${idx}-germination`}
                          type="number"
                          min="0"
                          max="100"
                          step="0.1"
                          placeholder="85"
                          value={line.germinationPct}
                          aria-invalid={Boolean(germError)}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((l, i) =>
                                i === idx ? { ...l, germinationPct: e.target.value } : l
                              )
                            )
                          }
                        />
                        {germError && (
                          <p className="text-xs text-destructive">
                            {t(germError as MessageKey)}
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Quantity & Unit & (Unit Price for opening) */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor={`line-${idx}-qty`}>
                        {t("stock.columns.quantity")}
                        <span className="text-destructive"> *</span>
                      </Label>
                      <div className="flex gap-2">
                        <Input
                          id={`line-${idx}-qty`}
                          placeholder={kind === "adjustment" ? "±0,00" : "0,00"}
                          value={line.qty}
                          aria-invalid={Boolean(qtyError)}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((l, i) =>
                                i === idx ? { ...l, qty: e.target.value } : l
                              )
                            )
                          }
                          className="flex-1"
                        />
                        <div className="w-28 shrink-0">
                          <Select
                            items={unitItems}
                            value={line.unit}
                            onValueChange={(val) =>
                              setLines((prev) =>
                                prev.map((l, i) =>
                                  i === idx ? { ...l, unit: val as Unit | "" } : l
                                )
                              )
                            }
                          >
                            <SelectTrigger
                              id={`line-${idx}-unit`}
                              className="w-full"
                              aria-invalid={Boolean(unitError)}
                            >
                              <SelectValue placeholder="—">
                                {unitItems.find((o) => o.value === line.unit)?.label ?? "—"}
                              </SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                              {unitItems.map((opt) => (
                                <SelectItem key={opt.value} value={opt.value}>
                                  {opt.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                      {qtyError && (
                        <p className="text-xs text-destructive">
                          {interpolateStockError(
                            qtyError,
                            errorParams,
                            selectedMat?.baseUnit,
                            locale,
                            t,
                            weightUnit
                          )}
                        </p>
                      )}
                      {unitError && (
                        <p className="text-xs text-destructive">{t(unitError as MessageKey)}</p>
                      )}
                    </div>

                    {kind === "opening" && (
                      <div className="space-y-1.5">
                        <Label htmlFor={`line-${idx}-unit-price`}>
                          {line.unit
                            ? t("stock.sheet.unitPriceWithUnit", {
                                unit: getUnitLabel(line.unit, locale),
                              })
                            : t("stock.sheet.unitPrice")}
                          <span className="text-destructive"> *</span>
                        </Label>
                        <Input
                          id={`line-${idx}-unit-price`}
                          placeholder="150,00"
                          value={line.unitPrice}
                          aria-invalid={Boolean(priceError)}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((l, i) =>
                                i === idx ? { ...l, unitPrice: e.target.value } : l
                              )
                            )
                          }
                        />
                        {priceError && (
                          <p className="text-xs text-destructive">
                            {t(priceError as MessageKey)}
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Reason field */}
                  {kind === "scrap" ? (
                    <div className="space-y-1.5">
                      <Label htmlFor={`line-${idx}-scrap-reason`}>
                        {t("stock.columns.reason")}
                        <span className="text-destructive"> *</span>
                      </Label>
                      <Select
                        items={scrapReasonItems}
                        value={line.reason}
                        onValueChange={(val) =>
                          setLines((prev) =>
                            prev.map((l, i) =>
                              i === idx ? { ...l, reason: val ? String(val) : "" } : l
                            )
                          )
                        }
                      >
                        <SelectTrigger
                          id={`line-${idx}-scrap-reason`}
                          className="w-full"
                          aria-invalid={Boolean(reasonError)}
                        >
                          <SelectValue placeholder="—">
                            {scrapReasonItems.find((o) => o.value === line.reason)?.label ?? "—"}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          {scrapReasonItems.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value}>
                              {opt.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {reasonError && (
                        <p className="text-xs text-destructive">
                          {t(reasonError as MessageKey)}
                        </p>
                      )}
                    </div>
                  ) : kind === "adjustment" ? (
                    <div className="space-y-1.5">
                      <Label htmlFor={`line-${idx}-adjust-reason`}>
                        {t("stock.columns.reason")}
                        <span className="text-destructive"> *</span>
                      </Label>
                      <Textarea
                        id={`line-${idx}-adjust-reason`}
                        rows={2}
                        value={line.reason}
                        aria-invalid={Boolean(reasonError)}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((l, i) =>
                              i === idx ? { ...l, reason: e.target.value } : l
                            )
                          )
                        }
                      />
                      {reasonError && (
                        <p className="text-xs text-destructive">
                          {t(reasonError as MessageKey)}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <Label htmlFor={`line-${idx}-reason`}>{t("stock.columns.reason")}</Label>
                      <Input
                        id={`line-${idx}-reason`}
                        value={line.reason}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((l, i) =>
                              i === idx ? { ...l, reason: e.target.value } : l
                            )
                          )
                        }
                      />
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          <Button
            type="button"
            variant="outline"
            className="w-full gap-2 border-dashed"
            onClick={addLine}
            disabled={pending}
          >
            <Plus className="size-4" />
            {t("stock.actions.addLine")}
          </Button>
        </form>

        <SheetFooter className="mt-auto border-t pt-4">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={pending}
          >
            {t("stock.actions.cancel")}
          </Button>
          <Button type="submit" form="movement-form" disabled={pending}>
            {pending ? "..." : t("stock.actions.submit")}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}
