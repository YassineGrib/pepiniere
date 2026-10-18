import { useEffect, useMemo, useRef, useState  } from "react"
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
import { parseScaled, QTY_SCALE  } from "@workspace/domain"
import type {Unit} from "@workspace/domain";
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { callAction } from "@/lib/call-action"
import {
  baseQtyToDisplayValue,
  formatQuantity,
  getUnitLabel,
} from "@/components/stock/quantity-format"
import {
  receivePurchaseFn
  
  
  
} from "@/server/purchasing"
import type {PurchaseDetailDto, PurchaseDetailItemDto, PurchaseFormLocationOption} from "@/server/purchasing";

export type ReceiveDialogLineDraft = {
  itemId: string
  qty: string
  locationId: string
  lotCode: string
  expiryDate: string
  germinationPct: string
}

export function ReceiveDialog({
  open,
  purchase,
  locations,
  weightUnit = "ton",
  receiveNow = false,
  onOpenChange,
  onSuccess,
}: {
  open: boolean
  purchase: PurchaseDetailDto
  locations: PurchaseFormLocationOption[]
  weightUnit?: "ton" | "kg"
  receiveNow?: boolean
  onOpenChange: (open: boolean) => void
  onSuccess: () => void
}) {
  const { t, locale } = useI18n()

  const prevOpenRef = useRef(false)
  const [items, setItems] = useState<PurchaseDetailItemDto[]>([])
  const [idempotencyKey, setIdempotencyKey] = useState<string>("")
  const [notes, setNotes] = useState<string>("")
  const [lines, setLines] = useState<ReceiveDialogLineDraft[]>([])
  const [pending, setPending] = useState<boolean>(false)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [errorParams, setErrorParams] = useState<Record<string, string | number | undefined>>({})
  const [formError, setFormError] = useState<string | null>(null)

  useEffect(() => {
    if (open && !prevOpenRef.current) {
      const snap = purchase.items.filter((it) => {
        try {
          return parseScaled(it.remainingQty, QTY_SCALE) > 0n
        } catch {
          return Number(it.remainingQty) > 0
        }
      })
      setItems(snap)
      setIdempotencyKey(crypto.randomUUID())
      setNotes("")
      setFieldErrors({})
      setErrorParams({})
      setFormError(null)
      setPending(false)

      const initialLines: ReceiveDialogLineDraft[] = snap.map((it) => {
        const entryUnit =
          (it.entryUnit as Unit | null | undefined) ||
          (it.baseUnit === "g" ? "kg" : it.baseUnit === "ml" ? "l" : "unit")
        const defaultQtyVal = baseQtyToDisplayValue(it.remainingQty, entryUnit)
        return {
          itemId: it.id,
          qty: defaultQtyVal,
          locationId: "",
          lotCode: "",
          expiryDate: "",
          germinationPct: "",
        }
      })
      setLines(initialLines)
    }
    prevOpenRef.current = open
  }, [open, purchase.items])

  const locationItems = useMemo(() => {
    return locations.map((l) => ({
      value: l.id,
      label: l.name,
    }))
  }, [locations])

  const handleLineChange = (index: number, patch: Partial<ReceiveDialogLineDraft>) => {
    setLines((prev) =>
      prev.map((l, i) => (i === index ? { ...l, ...patch } : l))
    )
    setFieldErrors((prev) => {
      const next = { ...prev }
      for (const key of Object.keys(patch)) {
        delete next[`lines.${index}.${key}`]
      }
      return next
    })
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setPending(true)
    setFieldErrors({})
    setErrorParams({})
    setFormError(null)

    // Build payload lines (skipping lines where qty is empty or zero)
    const sentLines: Array<{
      purchaseItemId: string
      qty: string
      unit: string
      locationId: string
      lotCode?: string
      expiryDate?: string
      germinationPct?: number
    }> = []
    const sentIndices: number[] = []

    lines.forEach((line, idx) => {
      const trimmedQty = line.qty.trim()
      if (trimmedQty !== "" && trimmedQty !== "0") {
        const item = items.at(idx)
        if (!item) return
        sentLines.push({
          purchaseItemId: line.itemId,
          qty: trimmedQty,
          unit: item.entryUnit,
          locationId: line.locationId,
          lotCode: item.tracksLots ? line.lotCode.trim() || undefined : undefined,
          expiryDate: item.tracksExpiry ? line.expiryDate.trim() || undefined : undefined,
          germinationPct: line.germinationPct ? Number(line.germinationPct) : undefined,
        })
        sentIndices.push(idx)
      }
    })

    if (sentLines.length === 0) {
      setPending(false)
      setFormError(t("purchasing.receiveDialog.noItemsToReceive"))
      return
    }

    const result = await callAction(() =>
      receivePurchaseFn({
        data: {
          id: purchase.id,
          input: {
            idempotencyKey,
            receiveNow,
            notes: notes.trim() || null,
            lines: sentLines,
          },
        },
      })
    )

    setPending(false)

    if (result.ok) {
      onOpenChange(false)
      onSuccess()
      return
    }

    const rawErrors = result.error.fieldErrors ?? {}
    const remappedErrors: Record<string, string> = {}

    for (const [key, val] of Object.entries(rawErrors)) {
      const match = /^lines\.(\d+)\.(.+)$/.exec(key)
      if (match && match[1] && match[2]) {
        const sentIdx = Number(match[1])
        const origIdx = sentIndices[sentIdx] ?? sentIdx
        remappedErrors[`lines.${origIdx}.${match[2]}`] = val
      } else {
        remappedErrors[key] = val
      }
    }

    setFieldErrors(remappedErrors)
    const rawParams = result.error.params ?? {}
    const params: Record<string, string | number> = { ...rawParams }
    setErrorParams(params)

    const isFieldRendered = (key: string): boolean => {
      const match = /^lines\.(\d+)\.(.+)$/.exec(key)
      if (!match || !match[1] || !match[2]) return false
      const idx = Number(match[1])
      const prop = match[2]
      const item = items.at(idx)
      if (!item) return false
      if (prop === "qty" || prop === "locationId") return true
      if (prop === "lotCode" && item.tracksLots) return true
      if (prop === "expiryDate" && item.tracksExpiry) return true
      if (prop === "germinationPct" && (item.tracksLots || item.tracksExpiry)) return true
      return false
    }

    const unrenderedKeys = Object.keys(remappedErrors).filter((k) => !isFieldRendered(k))

    if (unrenderedKeys.length > 0) {
      const unrenderedMsgs = unrenderedKeys.map((k) => {
        const errKey = remappedErrors[k]
        if (errKey === "errors.purchase.overReceipt") {
          const remText = Object.hasOwn(params, "remaining") ? String(params.remaining) : ""
          return t("errors.purchase.overReceipt", { remaining: remText })
        }
        return t(errKey as MessageKey, params)
      })
      setFormError(unrenderedMsgs.join(" — "))
    } else if (Object.keys(remappedErrors).length === 0) {
      setFormError(t(result.error.key as MessageKey, params))
    }
  }

  const formatLineError = (
    key: string | undefined,
    item: PurchaseDetailItemDto
  ): string | null => {
    if (!key) return null
    if (key === "errors.purchase.overReceipt") {
      const rem = errorParams.remaining ?? item.remainingQty
      const formatted = formatQuantity(rem, item.baseUnit, locale, weightUnit)
      return t("errors.purchase.overReceipt", { remaining: formatted })
    }
    return t(key as MessageKey)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] !w-full flex-col sm:!w-[760px] sm:!max-w-[760px]">
        <DialogHeader>
          <DialogTitle>
            {receiveNow
              ? t("purchasing.receiveDialog.receiveNowTitle")
              : t("purchasing.receiveDialog.title")}
          </DialogTitle>
          <DialogDescription>
            {t("purchasing.receiveDialog.description")}
          </DialogDescription>
        </DialogHeader>

        <form
          id="receive-form"
          onSubmit={handleSubmit}
          className="flex-1 space-y-4 overflow-y-auto px-1 pb-4"
        >
          {formError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
            >
              <AlertCircle className="size-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          <div className="space-y-4">
            {items.length === 0 ? (
              <p className="text-sm text-muted-foreground py-4 text-center">
                {t("purchasing.receiveDialog.noItemsToReceive")}
              </p>
            ) : (
              items.map((item, idx) => {
                const line = lines.at(idx)
                if (!line) return null

                const qtyError = fieldErrors[`lines.${idx}.qty`]
                const locError = fieldErrors[`lines.${idx}.locationId`]
                const lotError = fieldErrors[`lines.${idx}.lotCode`]
                const expError = fieldErrors[`lines.${idx}.expiryDate`]
                const germError = fieldErrors[`lines.${idx}.germinationPct`]

                const remainingFormatted = formatQuantity(
                  item.remainingQty,
                  item.baseUnit,
                  locale,
                  weightUnit
                )

                return (
                  <div
                    key={item.id}
                    className="rounded-lg border bg-card p-4 space-y-3 shadow-xs"
                  >
                    <div className="flex items-center justify-between border-b pb-2">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-sm">
                          {item.materialName}
                        </span>
                      </div>
                      <div className="text-xs text-muted-foreground">
                        <span>{t("purchasing.receiveDialog.remaining")}: </span>
                        <span className="font-medium font-mono text-foreground" dir="ltr">
                          {remainingFormatted}
                        </span>
                      </div>
                    </div>

                    {/* Qty & Location row */}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label htmlFor={`receive-line-${idx}-qty`}>
                          {t("purchasing.receiveDialog.qtyToReceive")} (
                          {getUnitLabel(
                            (item.entryUnit as Unit | null | undefined) ||
                              (item.baseUnit === "g" ? "kg" : item.baseUnit === "ml" ? "l" : "unit"),
                            locale
                          )}
                          )
                          <span className="text-destructive"> *</span>
                        </Label>
                        <Input
                          id={`receive-line-${idx}-qty`}
                          placeholder={baseQtyToDisplayValue(
                            item.remainingQty,
                            (item.entryUnit as Unit | null | undefined) ||
                              (item.baseUnit === "g" ? "kg" : item.baseUnit === "ml" ? "l" : "unit")
                          )}
                          value={line.qty}
                          aria-invalid={Boolean(qtyError)}
                          onChange={(e) => handleLineChange(idx, { qty: e.target.value })}
                        />
                        {qtyError && (
                          <p className="text-xs text-destructive">
                            {formatLineError(qtyError, item)}
                          </p>
                        )}
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor={`receive-line-${idx}-location`}>
                          {t("purchasing.receiveDialog.location")}
                          <span className="text-destructive"> *</span>
                        </Label>
                        <Select
                          items={locationItems}
                          value={line.locationId}
                          onValueChange={(val) =>
                            handleLineChange(idx, { locationId: val ? String(val) : "" })
                          }
                        >
                          <SelectTrigger
                            id={`receive-line-${idx}-location`}
                            className="w-full"
                            aria-invalid={Boolean(locError)}
                          >
                            <SelectValue placeholder={t("purchasing.receiveDialog.selectLocation")}>
                              {locationItems.find((o) => o.value === line.locationId)?.label ??
                                t("purchasing.receiveDialog.selectLocation")}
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
                          <p className="text-xs text-destructive">
                            {t(locError as MessageKey)}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Lot & Expiry & Germination (if tracked) */}
                    {(item.tracksLots || item.tracksExpiry) && (
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        {item.tracksLots && (
                          <div className="space-y-1.5">
                            <Label htmlFor={`receive-line-${idx}-lot`}>
                              {t("purchasing.receiveDialog.lotCode")}
                              <span className="text-destructive"> *</span>
                            </Label>
                            <Input
                              id={`receive-line-${idx}-lot`}
                              value={line.lotCode}
                              aria-invalid={Boolean(lotError)}
                              onChange={(e) =>
                                handleLineChange(idx, { lotCode: e.target.value })
                              }
                            />
                            {lotError && (
                              <p className="text-xs text-destructive">
                                {t(lotError as MessageKey)}
                              </p>
                            )}
                          </div>
                        )}

                        {item.tracksExpiry && (
                          <div className="space-y-1.5">
                            <Label htmlFor={`receive-line-${idx}-expiry`}>
                              {t("purchasing.receiveDialog.expiryDate")}
                              <span className="text-destructive"> *</span>
                            </Label>
                            <Input
                              id={`receive-line-${idx}-expiry`}
                              type="date"
                              value={line.expiryDate}
                              aria-invalid={Boolean(expError)}
                              onChange={(e) =>
                                handleLineChange(idx, { expiryDate: e.target.value })
                              }
                            />
                            {expError && (
                              <p className="text-xs text-destructive">
                                {t(expError as MessageKey)}
                              </p>
                            )}
                          </div>
                        )}

                        <div className="space-y-1.5">
                          <Label htmlFor={`receive-line-${idx}-germ`}>
                            {t("purchasing.receiveDialog.germinationPct")}
                          </Label>
                          <Input
                            id={`receive-line-${idx}-germ`}
                            type="number"
                            min="0"
                            max="100"
                            step="0.1"
                            value={line.germinationPct}
                            aria-invalid={Boolean(germError)}
                            onChange={(e) =>
                              handleLineChange(idx, { germinationPct: e.target.value })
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
                  </div>
                )
              })
            )}
          </div>

          <div className="space-y-1.5 pt-2">
            <Label htmlFor="receive-notes">
              {t("purchasing.receiveDialog.notes")}
            </Label>
            <Textarea
              id="receive-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              maxLength={500}
            />
          </div>

          <DialogFooter className="gap-2 sm:gap-0 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={pending}
            >
              {t("purchasing.receiveDialog.cancel")}
            </Button>
            <Button
              type="submit"
              disabled={pending || items.length === 0}
            >
              {pending
                ? t("purchasing.actions.receiving")
                : receiveNow
                  ? t("purchasing.receiveDialog.submitReceiveNow")
                  : t("purchasing.receiveDialog.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
