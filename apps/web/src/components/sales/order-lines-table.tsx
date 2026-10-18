import { useMemo } from "react"
import { Plus, Trash2 } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import { Input } from "@workspace/ui/components/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"
import { formatDZD, parseDZD } from "@workspace/domain"
import { intlLocale  } from "@workspace/i18n"
import type {MessageKey} from "@workspace/i18n";
import { useI18n } from "@workspace/i18n/react"

import { formatStockNumber } from "@/components/stock/quantity-format"
import type { BatchAvailabilityDto, OrderLineDto } from "@/server/sales"

export type OrderLineDraft = {
  clientId: string
  batchId: string
  batchNumber?: string
  qty: string
  unitPrice: string
  listPrice?: string | null
  priceNote: string
}

export function rekeyArrayErrors(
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

export function OrderLinesTable({
  isDraft,
  canManagePricing,
  lines,
  viewLines,
  readyBatches,
  fieldErrors = {},
  onChangeLines,
  onClearFieldError,
}: {
  isDraft: boolean
  canManagePricing: boolean
  lines?: OrderLineDraft[]
  viewLines?: OrderLineDto[]
  readyBatches?: BatchAvailabilityDto[]
  fieldErrors?: Record<string, string>
  onChangeLines?: (next: OrderLineDraft[]) => void
  onClearFieldError?: (field: string) => void
}) {
  const { t, locale } = useI18n()
  const dzdLocale = intlLocale(locale)

  const batchesMap = useMemo(() => {
    return new Map(readyBatches?.map((b) => [b.batchId, b]) ?? [])
  }, [readyBatches])

  // Calculation for draft totals
  const draftTotals = useMemo(() => {
    let totalQty = 0
    let totalAmountCentimes = 0n

    if (lines) {
      for (const line of lines) {
        const q = parseInt(line.qty.trim(), 10)
        if (!Number.isNaN(q) && q > 0) {
          totalQty += q
          try {
            if (line.unitPrice.trim()) {
              const parsed = parseDZD(line.unitPrice.trim())
              totalAmountCentimes += BigInt(q) * parsed
            } else if (line.listPrice) {
              totalAmountCentimes += BigInt(q) * BigInt(line.listPrice)
            }
          } catch {
            // Unparseable price
          }
        }
      }
    }

    return { totalQty, totalAmountCentimes }
  }, [lines])

  // View mode table
  if (!isDraft && viewLines) {
    const totalQty = viewLines.reduce((sum, l) => sum + l.qty, 0)
    const totalRemaining = viewLines.reduce((sum, l) => sum + l.remaining, 0)
    const totalAmount = viewLines.reduce((sum, l) => sum + BigInt(l.amount), 0n)

    return (
      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">#</TableHead>
              <TableHead>{t("sales.orders.batch")}</TableHead>
              <TableHead>{t("sales.orders.species")}</TableHead>
              <TableHead className="text-end">{t("sales.orders.qty")}</TableHead>
              <TableHead className="text-end">{t("sales.orders.unitPrice")}</TableHead>
              <TableHead className="text-end">{t("sales.orders.amount")}</TableHead>
              <TableHead className="text-end">{t("sales.orders.reserved")}</TableHead>
              <TableHead className="text-end">{t("sales.orders.dispatched")}</TableHead>
              <TableHead className="text-end">{t("sales.orders.remaining")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {viewLines.map((line, idx) => (
              <TableRow key={line.id}>
                <TableCell className="text-muted-foreground text-xs">{idx + 1}</TableCell>
                <TableCell className="font-mono font-medium">
                  {line.batchNumber}
                </TableCell>
                <TableCell>
                  {locale === "ar" ? line.speciesNameAr : line.speciesNameFr}
                </TableCell>
                <TableCell className="text-end font-mono">
                  {formatStockNumber(line.qty, locale)}
                </TableCell>
                <TableCell className="text-end font-mono">
                  {formatDZD(BigInt(line.unitPrice), dzdLocale)}
                  {line.priceNote && (
                    <span className="block text-[11px] text-muted-foreground italic">
                      {line.priceNote}
                    </span>
                  )}
                </TableCell>
                <TableCell className="text-end font-mono font-medium">
                  {formatDZD(BigInt(line.amount), dzdLocale)}
                </TableCell>
                <TableCell className="text-end font-mono">
                  {formatStockNumber(line.reservedQty, locale)}
                  {line.reservations.length > 0 && (
                    <div className="text-[10px] text-muted-foreground">
                      {line.reservations.map((r) => `${r.locationName}: ${r.qty}`).join(", ")}
                    </div>
                  )}
                </TableCell>
                <TableCell className="text-end font-mono">
                  {formatStockNumber(line.dispatchedQty, locale)}
                  {line.returnedQty > 0 && (
                    <span className="block text-[10px] text-destructive">
                      ({t("sales.orders.returned")}: {line.returnedQty})
                    </span>
                  )}
                </TableCell>
                <TableCell className="text-end font-mono font-semibold">
                  {formatStockNumber(line.remaining, locale)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
          <tfoot>
            <tr className="border-t bg-muted/30 font-semibold text-xs">
              <td colSpan={3} className="p-3">
                {t("sales.orders.total")}
              </td>
              <td className="p-3 text-end font-mono">
                {formatStockNumber(totalQty, locale)}
              </td>
              <td className="p-3"></td>
              <td className="p-3 text-end font-mono">
                {formatDZD(totalAmount, dzdLocale)}
              </td>
              <td className="p-3"></td>
              <td className="p-3"></td>
              <td className="p-3 text-end font-mono">
                {formatStockNumber(totalRemaining, locale)}
              </td>
            </tr>
          </tfoot>
        </Table>
      </Card>
    )
  }

  // Draft mode editable lines
  const draftLines = lines ?? []

  const handleAddLine = () => {
    if (!onChangeLines) return
    const newLine: OrderLineDraft = {
      clientId: crypto.randomUUID(),
      batchId: "",
      qty: "",
      unitPrice: "",
      priceNote: "",
    }
    onChangeLines([...draftLines, newLine])
  }

  const handleRemoveLine = (idx: number) => {
    if (!onChangeLines) return
    const next = draftLines.filter((_, i) => i !== idx)
    onChangeLines(next)
  }

  const handleUpdateLine = (idx: number, patch: Partial<OrderLineDraft>) => {
    if (!onChangeLines) return
    const next = draftLines.map((line, i) => {
      if (i === idx) {
        return { ...line, ...patch }
      }
      return line
    })
    onChangeLines(next)
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">{t("sales.orders.lines")}</h3>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={handleAddLine}
          disabled={draftLines.length >= 100}
        >
          <Plus className="me-1.5 size-3.5" />
          {t("sales.orders.addLine")}
        </Button>
      </div>

      {fieldErrors.lines && (
        <p className="text-xs text-destructive">
          {t(fieldErrors.lines as MessageKey) || fieldErrors.lines}
        </p>
      )}

      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">#</TableHead>
              <TableHead className="min-w-56">{t("sales.orders.batch")}</TableHead>
              <TableHead className="w-28 text-end">{t("sales.orders.qty")}</TableHead>
              <TableHead className="w-32 text-end">{t("sales.orders.unitPrice")}</TableHead>
              <TableHead className="min-w-44">{t("sales.orders.priceNote")}</TableHead>
              <TableHead className="w-32 text-end">{t("sales.orders.amount")}</TableHead>
              <TableHead className="w-12"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {draftLines.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="h-24 text-center text-muted-foreground">
                  {t("sales.orders.noLines")}
                </TableCell>
              </TableRow>
            ) : (
              draftLines.map((line, idx) => {
                const batchErr = fieldErrors[`lines.${idx}.batchId`]
                const qtyErr = fieldErrors[`lines.${idx}.qty`]
                const priceErr = fieldErrors[`lines.${idx}.unitPrice`]
                const noteErr = fieldErrors[`lines.${idx}.priceNote`]

                const selectedBatch = batchesMap.get(line.batchId)

                // Compute line amount
                let lineAmountText = "0,00 DA"
                const parsedQ = parseInt(line.qty.trim(), 10)
                if (!Number.isNaN(parsedQ) && parsedQ > 0) {
                  try {
                    let priceVal: bigint | null = null
                    if (line.unitPrice.trim()) {
                      priceVal = parseDZD(line.unitPrice.trim())
                    } else if (line.listPrice) {
                      priceVal = BigInt(line.listPrice)
                    }
                    if (priceVal !== null) {
                      lineAmountText = formatDZD(BigInt(parsedQ) * priceVal, dzdLocale)
                    }
                  } catch {
                    // Ignore unparseable
                  }
                }

                return (
                  <TableRow key={line.clientId}>
                    <TableCell className="text-muted-foreground text-xs">{idx + 1}</TableCell>
                    {/* Batch Selection */}
                    <TableCell>
                      <div className="space-y-1">
                        <Select
                          value={line.batchId}
                          onValueChange={(val) => {
                            const b = batchesMap.get(val ?? "")
                            handleUpdateLine(idx, {
                              batchId: val ?? "",
                              batchNumber: b?.batchNumber,
                            })
                            if (batchErr && onClearFieldError) {
                              onClearFieldError(`lines.${idx}.batchId`)
                            }
                          }}
                        >
                          <SelectTrigger
                            className="w-full h-8"
                            aria-invalid={Boolean(batchErr)}
                          >
                            <SelectValue placeholder={t("sales.orders.batch")}>
                              {selectedBatch
                                ? `${selectedBatch.batchNumber} (${t("sales.orders.available")}: ${formatStockNumber(selectedBatch.available, locale)})`
                                : t("sales.orders.batch")}
                            </SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            {readyBatches?.map((b) => (
                              <SelectItem key={b.batchId} value={b.batchId}>
                                <div className="flex items-center justify-between w-full gap-2">
                                  <span className="font-mono">{b.batchNumber}</span>
                                  <span className="text-xs text-muted-foreground">
                                    {t("sales.orders.available")}: {formatStockNumber(b.available, locale)}
                                  </span>
                                </div>
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {batchErr && (
                          <p className="text-[11px] text-destructive">
                            {t(batchErr as MessageKey) || batchErr}
                          </p>
                        )}
                      </div>
                    </TableCell>

                    {/* Quantity */}
                    <TableCell>
                      <div className="space-y-1">
                        <Input
                          type="number"
                          min="1"
                          step="1"
                          value={line.qty}
                          onChange={(e) => {
                            handleUpdateLine(idx, { qty: e.target.value })
                            if (qtyErr && onClearFieldError) {
                              onClearFieldError(`lines.${idx}.qty`)
                            }
                          }}
                          className="h-8 text-end font-mono"
                          aria-invalid={Boolean(qtyErr)}
                        />
                        {qtyErr && (
                          <p className="text-[11px] text-destructive text-end">
                            {t(qtyErr as MessageKey) || qtyErr}
                          </p>
                        )}
                      </div>
                    </TableCell>

                    {/* Unit Price */}
                    <TableCell>
                      <div className="space-y-1">
                        <Input
                          inputMode="decimal"
                          dir="ltr"
                          value={line.unitPrice}
                          disabled={!canManagePricing}
                          placeholder={
                            line.listPrice
                              ? (Number(line.listPrice) / 100).toFixed(2).replace(".", ",")
                              : "0,00"
                          }
                          onChange={(e) => {
                            handleUpdateLine(idx, { unitPrice: e.target.value })
                            if (priceErr && onClearFieldError) {
                              onClearFieldError(`lines.${idx}.unitPrice`)
                            }
                          }}
                          className="h-8 text-end font-mono"
                          aria-invalid={Boolean(priceErr)}
                        />
                        {priceErr && (
                          <p className="text-[11px] text-destructive text-end">
                            {t(priceErr as MessageKey) || priceErr}
                          </p>
                        )}
                      </div>
                    </TableCell>

                    {/* Price Note */}
                    <TableCell>
                      <div className="space-y-1">
                        <Input
                          value={line.priceNote}
                          maxLength={200}
                          placeholder={t("sales.orders.priceNote")}
                          disabled={!canManagePricing}
                          onChange={(e) => {
                            handleUpdateLine(idx, { priceNote: e.target.value })
                            if (noteErr && onClearFieldError) {
                              onClearFieldError(`lines.${idx}.priceNote`)
                            }
                          }}
                          className="h-8 text-xs"
                          aria-invalid={Boolean(noteErr)}
                        />
                        {noteErr && (
                          <p className="text-[11px] text-destructive">
                            {t(noteErr as MessageKey) || noteErr}
                          </p>
                        )}
                      </div>
                    </TableCell>

                    {/* Line Amount */}
                    <TableCell className="text-end font-mono text-xs font-medium">
                      {lineAmountText}
                    </TableCell>

                    {/* Delete Action */}
                    <TableCell className="text-end">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="size-7 p-0 text-muted-foreground hover:text-destructive"
                        onClick={() => handleRemoveLine(idx)}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </TableCell>
                  </TableRow>
                )
              })
            )}
          </TableBody>
          <tfoot>
            <tr className="border-t bg-muted/30 font-semibold text-xs">
              <td colSpan={2} className="p-3">
                {t("sales.orders.total")}
              </td>
              <td className="p-3 text-end font-mono">
                {formatStockNumber(draftTotals.totalQty, locale)}
              </td>
              <td colSpan={2} className="p-3"></td>
              <td className="p-3 text-end font-mono">
                {formatDZD(draftTotals.totalAmountCentimes, dzdLocale)}
              </td>
              <td className="p-3"></td>
            </tr>
          </tfoot>
        </Table>
      </Card>
    </div>
  )
}
