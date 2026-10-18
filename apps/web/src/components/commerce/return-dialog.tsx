import { useCallback, useEffect, useMemo, useState  } from "react"
import type {FormEvent} from "react";
import { Link } from "@tanstack/react-router"
import { AlertCircle, Loader2 } from "lucide-react"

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
import { formatDZD, parseDZD, todayInAlgeria } from "@workspace/domain"
import { intlLocale  } from "@workspace/i18n"
import type {MessageKey} from "@workspace/i18n";
import { useI18n } from "@workspace/i18n/react"

import { callAction } from "@/lib/call-action"
import {
  createReturnFn,
  getCommerceReferenceDataFn,
  getDeliveryFn
  
} from "@/server/commerce"
import type {ReturnViewDto} from "@/server/commerce";

type ReturnLineDraft = {
  deliveryItemId: string
  batchNumber: string
  unitPrice: string
  maxReturnable: number
  qty: string
  locationId: string
}

export function ReturnDialog({
  open,
  onOpenChange,
  initialDeliveryId,
  deliveries,
  locations,
  onSuccess,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  initialDeliveryId?: string
  deliveries: Array<{ id: string; number: string; customerName: string }>
  locations: Array<{ id: string; name: string; type: string }>
  onSuccess?: (ret: ReturnViewDto) => void
}) {
  const { t, locale } = useI18n()
  const iloc = intlLocale(locale)

  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const [deliveryId, setDeliveryId] = useState(initialDeliveryId ?? "")
  const [returnDate, setReturnDate] = useState<string>(() => todayInAlgeria())
  const [reason, setReason] = useState("")
  const [creditAmountStr, setCreditAmountStr] = useState("")
  const [lines, setLines] = useState<ReturnLineDraft[]>([])
  const [referenceLocations, setReferenceLocations] = useState<
    Array<{ id: string; name: string; type: string }>
  >([])
  // Policy sales.returns_go_to: quality_review (default) requires a quarantine location
  const [returnsGoTo, setReturnsGoTo] = useState<"quality_review" | "stock">(
    "quality_review"
  )

  const [deliveryLoading, setDeliveryLoading] = useState(false)
  const [pending, setPending] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [errorParams, setErrorParams] = useState<Record<string, string | number> | undefined>()
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  const loadDeliveryItems = useCallback(async (delivId: string) => {
    if (!delivId) {
      setLines([])
      return
    }

    setDeliveryLoading(true)
    try {
      const del = await getDeliveryFn({ data: { id: delivId } })
      const drafts: ReturnLineDraft[] = del.items.map((it) => {
        const max = Math.max(0, it.qty - it.returnedQty)
        return {
          deliveryItemId: it.id,
          batchNumber: it.batchNumber,
          unitPrice: it.unitPrice,
          maxReturnable: max,
          qty: "0",
          locationId: it.locationId,
        }
      })
      setLines(drafts)
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "errors.unexpected")
    } finally {
      setDeliveryLoading(false)
    }
  }, [])

  // Reset and load delivery items when dialog opens
  useEffect(() => {
    if (open) {
      setRequestId(crypto.randomUUID())
      const initial =
        initialDeliveryId ?? (deliveries.length === 1 ? deliveries[0]?.id ?? "" : "")
      setDeliveryId(initial)
      setReturnDate(todayInAlgeria())
      setReason("")
      setCreditAmountStr("")
      setFormError(null)
      setErrorParams(undefined)
      setFieldErrors({})

      if (initial) {
        void loadDeliveryItems(initial)
      } else {
        setLines([])
      }

      // Always load the reference data: it carries the returns routing policy
      getCommerceReferenceDataFn()
        .then((ref) => {
          setReferenceLocations(ref.locations)
          setReturnsGoTo(ref.returnsGoTo)
        })
        .catch((err) => {
          setFormError(err instanceof Error ? err.message : "errors.unexpected")
        })
    }
  }, [open, initialDeliveryId, deliveries, loadDeliveryItems])

  // Locations allowed by the routing policy: quarantine locations for a
  // quality review, normal (non-quarantine) active locations for stock.
  const allowedLocations = useMemo(() => {
    const all = referenceLocations.length > 0 ? referenceLocations : locations
    return returnsGoTo === "quality_review"
      ? all.filter((l) => l.type === "quarantine")
      : all.filter((l) => l.type !== "quarantine")
  }, [referenceLocations, locations, returnsGoTo])

  // Keep each line's location within the allowed set (the delivered bed is not
  // a valid target when returns go to quality review).
  useEffect(() => {
    const allowedIds = new Set(allowedLocations.map((l) => l.id))
    const fallback = allowedLocations.length === 1 ? allowedLocations[0]?.id ?? "" : ""
    setLines((prev) => {
      const changed = prev.some((l) => (!l.locationId || !allowedIds.has(l.locationId)) && l.locationId !== fallback)
      const next = prev.map((line) => {
        if (line.locationId && allowedIds.has(line.locationId)) return line
        if (line.locationId === fallback) return line
        // location reassigned to fallback
        return { ...line, locationId: fallback }
      })
      return changed ? next : prev
    })
  }, [allowedLocations, lines])

  // Calculate default credit whenever lines change
  const defaultCredit = lines.reduce((sum, line) => {
    const q = Number(line.qty) || 0
    if (q <= 0) return sum
    const price = BigInt(line.unitPrice || "0")
    return sum + BigInt(q) * price
  }, 0n)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setFieldErrors({})
    setFormError(null)
    setErrorParams(undefined)
    setPending(true)

    try {
      const activeLines = lines.filter((l) => Number(l.qty) > 0)
      if (activeLines.length === 0) {
        setFormError("errors.field.required")
        return
      }

      let parsedCredit: string | null = null
      if (creditAmountStr.trim()) {
        try {
          parsedCredit = parseDZD(creditAmountStr).toString()
        } catch {
          setFieldErrors({ creditAmount: "errors.field.money" })
          return
        }
      }

      const payload = {
        deliveryId,
        returnDate,
        reason: reason.trim(),
        creditAmount: parsedCredit,
        items: activeLines.map((l) => ({
          deliveryItemId: l.deliveryItemId,
          qty: Number(l.qty),
          locationId: l.locationId || null,
        })),
      }

      const res = await callAction(() =>
        createReturnFn({
          data: {
            input: payload,
            requestId,
          },
        })
      )

      if (!res.ok) {
        if (res.error.fieldErrors) {
          setFieldErrors(res.error.fieldErrors)
        }
        setFormError(res.error.key)
        setErrorParams(res.error.params)
        return
      }

      onOpenChange(false)
      onSuccess?.(res.data)
    } finally {
      setPending(false)
    }
  }

  const selectedDelivery = deliveries.find((d) => d.id === deliveryId)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <form onSubmit={handleSubmit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{t("sales.returns.add")}</DialogTitle>
            <DialogDescription>
              {t("sales.returns.title")}
            </DialogDescription>
          </DialogHeader>

          {/* Error Banner */}
          {formError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
            >
              <AlertCircle className="size-4 shrink-0" />
              <span>
                {errorParams
                  ? t(formError as MessageKey, errorParams)
                  : t(formError as MessageKey)}
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {/* Delivery select */}
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="return-delivery">
                {t("sales.deliveries.deliveryNote")}
                <span className="text-destructive"> *</span>
              </Label>
              <Select
                value={deliveryId}
                onValueChange={(val) => {
                  const id = val ?? ""
                  setDeliveryId(id)
                  void loadDeliveryItems(id)
                  if (fieldErrors.deliveryId) {
                    setFieldErrors((prev) => {
                      const next = { ...prev }
                      delete next.deliveryId
                      return next
                    })
                  }
                }}
              >
                <SelectTrigger id="return-delivery" aria-invalid={Boolean(fieldErrors.deliveryId)}>
                  <SelectValue placeholder={t("catalogs.common.choose")}>
                    {selectedDelivery
                      ? `${selectedDelivery.number} — ${selectedDelivery.customerName}`
                      : t("catalogs.common.choose")}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {deliveries.map((d) => (
                    <SelectItem key={d.id} value={d.id}>
                      {d.number} — {d.customerName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {fieldErrors.deliveryId && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.deliveryId as MessageKey)}
                </p>
              )}
            </div>

            {/* Date */}
            <div className="space-y-1.5">
              <Label htmlFor="return-date">
                {t("sales.returns.returnDate")}
                <span className="text-destructive"> *</span>
              </Label>
              <Input
                id="return-date"
                type="date"
                value={returnDate}
                onChange={(e) => {
                  setReturnDate(e.target.value)
                  if (fieldErrors.returnDate) {
                    setFieldErrors((prev) => {
                      const next = { ...prev }
                      delete next.returnDate
                      return next
                    })
                  }
                }}
                aria-invalid={Boolean(fieldErrors.returnDate)}
              />
              {fieldErrors.returnDate && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.returnDate as MessageKey)}
                </p>
              )}
            </div>

            {/* Credit Amount */}
            <div className="space-y-1.5">
              <Label htmlFor="return-credit">
                {t("sales.returns.credit")} ({t("sales.returns.defaultCredit")}: {formatDZD(defaultCredit, iloc)})
              </Label>
              <Input
                id="return-credit"
                type="text"
                placeholder={formatDZD(defaultCredit, iloc)}
                value={creditAmountStr}
                onChange={(e) => {
                  setCreditAmountStr(e.target.value)
                  if (fieldErrors.creditAmount) {
                    setFieldErrors((prev) => {
                      const next = { ...prev }
                      delete next.creditAmount
                      return next
                    })
                  }
                }}
                aria-invalid={Boolean(fieldErrors.creditAmount)}
              />
              {fieldErrors.creditAmount && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.creditAmount as MessageKey)}
                </p>
              )}
            </div>
          </div>

          {/* Reason */}
          <div className="space-y-1.5">
            <Label htmlFor="return-reason">
              {t("sales.returns.reason")}
              <span className="text-destructive"> *</span>
            </Label>
            <Textarea
              id="return-reason"
              value={reason}
              onChange={(e) => {
                setReason(e.target.value)
                if (fieldErrors.reason) {
                  setFieldErrors((prev) => {
                    const next = { ...prev }
                    delete next.reason
                    return next
                  })
                }
              }}
              rows={2}
              maxLength={200}
              placeholder={t("sales.returns.reason")}
              aria-invalid={Boolean(fieldErrors.reason)}
            />
            {fieldErrors.reason && (
              <p className="text-xs text-destructive">
                {t(fieldErrors.reason as MessageKey)}
              </p>
            )}
          </div>

          {/* Lines Table */}
          <div className="space-y-2">
            <Label className="font-semibold text-sm">
              {t("sales.orders.lines")}
            </Label>
            {deliveryLoading ? (
              <div className="flex items-center justify-center p-4 text-xs text-muted-foreground">
                <Loader2 className="me-2 size-4 animate-spin" />
                {t("catalogs.common.loading")}
              </div>
            ) : lines.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                {t("sales.returns.selectDeliveryHint")}
              </p>
            ) : (
              <div className="space-y-2">
              <p className="text-xs text-muted-foreground">
                {t("sales.returns.routingHint", {
                  routing: t(`sales.routings.${returnsGoTo}` as MessageKey),
                })}
              </p>
              {allowedLocations.length === 0 ? (
                <div
                  role="alert"
                  className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-400"
                >
                  <AlertCircle className="size-4 shrink-0" />
                  <span className="flex-1">
                    {returnsGoTo === "quality_review"
                      ? t("sales.returns.noQuarantine")
                      : t("sales.returns.noStockLocation")}
                  </span>
                  <Link
                    to="/settings/$section"
                    params={{ section: "locations" }}
                    className="font-medium underline"
                  >
                    {t("sales.returns.createLocation")}
                  </Link>
                </div>
              ) : null}
              <div className="border rounded-lg overflow-hidden divide-y">
                {lines.map((line, idx) => {
                  const locs = allowedLocations
                  const lineError = fieldErrors[`items.${idx}.qty`]
                  const locError = fieldErrors[`items.${idx}.locationId`]
                  const selectedLoc = locs.find((l) => l.id === line.locationId)
                  return (
                    <div
                      key={line.deliveryItemId}
                      className="p-3 bg-card space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-sm">
                          {line.batchNumber}
                        </span>
                        <span className="text-muted-foreground">
                          {t("sales.returns.unitPrice")}: {formatDZD(BigInt(line.unitPrice || "0"), iloc)} | {t("sales.returns.returnable")}: {line.maxReturnable}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <Label className="text-xs">{t("sales.orders.qty")}</Label>
                          <Input
                            type="number"
                            min={0}
                            max={line.maxReturnable}
                            value={line.qty}
                            onChange={(e) => {
                              const val = e.target.value
                              setLines((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, qty: val } : item
                                )
                              )
                            }}
                            className="h-8 text-xs"
                          />
                          {lineError && (
                            <p className="text-[11px] text-destructive">
                              {t(lineError as MessageKey)}
                            </p>
                          )}
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs">
                            {returnsGoTo === "quality_review"
                              ? t("sales.returns.quarantineLocation")
                              : t("sales.returns.location")}
                          </Label>
                          <Select
                            value={line.locationId}
                            onValueChange={(val) => {
                              setLines((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, locationId: val ?? "" } : item
                                )
                              )
                            }}
                          >
                            <SelectTrigger className="h-8 text-xs">
                              <SelectValue placeholder={t("catalogs.common.choose")}>
                                {selectedLoc ? selectedLoc.name : t("catalogs.common.choose")}
                              </SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                              {locs.map((loc) => (
                                <SelectItem key={loc.id} value={loc.id}>
                                  {loc.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          {locError && (
                            <p className="text-[11px] text-destructive">
                              {t(locError as MessageKey)}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
              </div>
            )}
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={pending}
            >
              {t("catalogs.common.cancel")}
            </Button>
            <Button type="submit" disabled={pending || lines.length === 0}>
              {pending && <Loader2 className="me-2 size-4 animate-spin" />}
              {t("sales.returns.add")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
