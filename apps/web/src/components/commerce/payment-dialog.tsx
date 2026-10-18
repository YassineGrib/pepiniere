import { useCallback, useEffect, useState  } from "react"
import type {FormEvent} from "react";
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
import {
  CUSTOMER_PAYMENT_METHODS,
  formatDZD,
  parseDZD,
  todayInAlgeria
  
} from "@workspace/domain"
import type {CustomerPaymentMethod} from "@workspace/domain";
import { intlLocale  } from "@workspace/i18n"
import type {MessageKey} from "@workspace/i18n";
import { useI18n } from "@workspace/i18n/react"

import { callAction } from "@/lib/call-action"
import {
  previewAllocationFn,
  recordPaymentFn
  
} from "@/server/commerce"
import type {CustomerPaymentRowDto} from "@/server/commerce";

type ManualAlloc = {
  invoiceId: string
  invoiceNumber: string
  open: string
  amount: string
}

export function PaymentDialog({
  open,
  onOpenChange,
  initialCustomerId,
  customers,
  onSuccess,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  initialCustomerId?: string
  customers: Array<{ id: string; name: string }>
  onSuccess?: (payment: CustomerPaymentRowDto) => void
}) {
  const { t, locale } = useI18n()
  const iloc = intlLocale(locale)

  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const [customerId, setCustomerId] = useState(initialCustomerId ?? "")
  const [payDate, setPayDate] = useState<string>(() => todayInAlgeria())
  const [amountStr, setAmountStr] = useState("")
  const [method, setMethod] = useState<CustomerPaymentMethod>("cash")
  const [reference, setReference] = useState("")
  const [note, setNote] = useState("")
  const [isAuto, setIsAuto] = useState(true)
  const [allocations, setAllocations] = useState<ManualAlloc[]>([])
  const [unallocated, setUnallocated] = useState<string>("0")

  const [previewLoading, setPreviewLoading] = useState(false)
  const [pending, setPending] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  // Reset form when dialog opens
  useEffect(() => {
    if (open) {
      setRequestId(crypto.randomUUID())
      setCustomerId(initialCustomerId ?? "")
      setPayDate(todayInAlgeria())
      setAmountStr("")
      setMethod("cash")
      setReference("")
      setNote("")
      setIsAuto(true)
      setAllocations([])
      setUnallocated("0")
      setFormError(null)
      setFieldErrors({})
    }
  }, [open, initialCustomerId])

  // Update allocation preview
  const fetchPreview = useCallback(
    async (cId: string, amtStr: string) => {
      if (!cId || !amtStr.trim()) {
        setAllocations([])
        setUnallocated("0")
        return
      }
      try {
        parseDZD(amtStr)
      } catch {
        // Not a valid amount yet, wait for user to finish typing
        return
      }

      setPreviewLoading(true)
      try {
        const preview = await previewAllocationFn({
          data: { customerId: cId, amount: amtStr.trim() },
        })
        setAllocations(
          preview.allocations.map((a) => ({
            invoiceId: a.invoiceId,
            invoiceNumber: a.invoiceNumber,
            open: a.open,
            amount: a.amount,
          }))
        )
        setUnallocated(preview.unallocated)
      } catch (err) {
        // Ignore preview failure while typing
      } finally {
        setPreviewLoading(false)
      }
    },
    []
  )

  useEffect(() => {
    if (isAuto && customerId && amountStr) {
      void fetchPreview(customerId, amountStr)
    }
  }, [customerId, amountStr, isAuto, fetchPreview])

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setFieldErrors({})
    setFormError(null)
    setPending(true)

    try {
      const payload: {
        customerId: string
        payDate: string
        amount: string
        method: CustomerPaymentMethod
        reference: string | null
        note: string | null
        allocations?: Array<{ invoiceId: string; amount: string }>
      } = {
        customerId,
        payDate,
        amount: amountStr.trim(),
        method,
        reference: reference.trim() || null,
        note: note.trim() || null,
      }

      if (!isAuto && allocations.length > 0) {
        payload.allocations = allocations
          .filter((a) => a.amount.trim() !== "" && a.amount !== "0")
          .map((a) => ({
            invoiceId: a.invoiceId,
            amount: a.amount.trim(),
          }))
      }

      const res = await callAction(() =>
        recordPaymentFn({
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
        return
      }

      onOpenChange(false)
      onSuccess?.(res.data)
    } finally {
      setPending(false)
    }
  }

  const selectedCustomer = customers.find((c) => c.id === customerId)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <form onSubmit={handleSubmit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{t("sales.payments.add")}</DialogTitle>
            <DialogDescription>
              {t("sales.payments.title")}
            </DialogDescription>
          </DialogHeader>

          {/* Error Banner */}
          {formError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
            >
              <AlertCircle className="size-4 shrink-0" />
              <span>{t(formError as MessageKey)}</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {/* Customer */}
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="payment-customer">
                {t("sales.orders.customer")}
                <span className="text-destructive"> *</span>
              </Label>
              <Select
                value={customerId}
                onValueChange={(val) => {
                  setCustomerId(val ?? "")
                  if (fieldErrors.customerId) {
                    setFieldErrors((prev) => {
                      const next = { ...prev }
                      delete next.customerId
                      return next
                    })
                  }
                }}
              >
                <SelectTrigger id="payment-customer" aria-invalid={Boolean(fieldErrors.customerId)}>
                  <SelectValue placeholder={t("catalogs.common.choose")}>
                    {selectedCustomer ? selectedCustomer.name : t("catalogs.common.choose")}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {customers.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {fieldErrors.customerId && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.customerId as MessageKey)}
                </p>
              )}
            </div>

            {/* Date */}
            <div className="space-y-1.5">
              <Label htmlFor="payment-date">
                {t("sales.payments.payDate")}
                <span className="text-destructive"> *</span>
              </Label>
              <Input
                id="payment-date"
                type="date"
                value={payDate}
                onChange={(e) => {
                  setPayDate(e.target.value)
                  if (fieldErrors.payDate) {
                    setFieldErrors((prev) => {
                      const next = { ...prev }
                      delete next.payDate
                      return next
                    })
                  }
                }}
                aria-invalid={Boolean(fieldErrors.payDate)}
              />
              {fieldErrors.payDate && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.payDate as MessageKey)}
                </p>
              )}
            </div>

            {/* Amount */}
            <div className="space-y-1.5">
              <Label htmlFor="payment-amount">
                {t("sales.payments.amount")}
                <span className="text-destructive"> *</span>
              </Label>
              <Input
                id="payment-amount"
                type="text"
                value={amountStr}
                placeholder="Ex : 60 000,00"
                onChange={(e) => {
                  setAmountStr(e.target.value)
                  if (fieldErrors.amount) {
                    setFieldErrors((prev) => {
                      const next = { ...prev }
                      delete next.amount
                      return next
                    })
                  }
                }}
                aria-invalid={Boolean(fieldErrors.amount)}
              />
              {fieldErrors.amount && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.amount as MessageKey)}
                </p>
              )}
            </div>

            {/* Method */}
            <div className="space-y-1.5">
              <Label htmlFor="payment-method">
                {t("sales.payments.method")}
                <span className="text-destructive"> *</span>
              </Label>
              <Select
                value={method}
                onValueChange={(val) => {
                  setMethod(val as CustomerPaymentMethod)
                  if (fieldErrors.method) {
                    setFieldErrors((prev) => {
                      const next = { ...prev }
                      delete next.method
                      return next
                    })
                  }
                }}
              >
                <SelectTrigger id="payment-method" aria-invalid={Boolean(fieldErrors.method)}>
                  <SelectValue placeholder={t("catalogs.common.choose")}>
                    {t(`sales.paymentMethods.${method}` as MessageKey)}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {CUSTOMER_PAYMENT_METHODS.map((m) => (
                    <SelectItem key={m} value={m}>
                      {t(`sales.paymentMethods.${m}` as MessageKey)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {fieldErrors.method && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.method as MessageKey)}
                </p>
              )}
            </div>

            {/* Reference */}
            <div className="space-y-1.5">
              <Label htmlFor="payment-reference">
                {t("sales.payments.reference")}
              </Label>
              <Input
                id="payment-reference"
                type="text"
                value={reference}
                maxLength={60}
                placeholder="Ex : VIR-4471 / CHQ-10023"
                onChange={(e) => {
                  setReference(e.target.value)
                  if (fieldErrors.reference) {
                    setFieldErrors((prev) => {
                      const next = { ...prev }
                      delete next.reference
                      return next
                    })
                  }
                }}
                aria-invalid={Boolean(fieldErrors.reference)}
              />
              {fieldErrors.reference && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.reference as MessageKey)}
                </p>
              )}
            </div>
          </div>

          {/* Notes */}
          <div className="space-y-1.5">
            <Label htmlFor="payment-note">{t("sales.payments.note")}</Label>
            <Textarea
              id="payment-note"
              value={note}
              onChange={(e) => {
                setNote(e.target.value)
                if (fieldErrors.note) {
                  setFieldErrors((prev) => {
                    const next = { ...prev }
                    delete next.note
                    return next
                  })
                }
              }}
              rows={2}
              maxLength={500}
              aria-invalid={Boolean(fieldErrors.note)}
            />
            {fieldErrors.note && (
              <p className="text-xs text-destructive">
                {t(fieldErrors.note as MessageKey)}
              </p>
            )}
          </div>

          {/* Allocations section */}
          <div className="space-y-3 rounded-lg border p-3 bg-muted/20">
            <div className="flex items-center justify-between">
              <Label className="font-semibold text-sm">
                {t("sales.payments.allocations")}
              </Label>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={isAuto ? "default" : "outline"}
                  onClick={() => {
                    setIsAuto(true)
                    if (customerId && amountStr) {
                      void fetchPreview(customerId, amountStr)
                    }
                  }}
                >
                  {t("sales.payments.auto")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={!isAuto ? "default" : "outline"}
                  onClick={() => setIsAuto(false)}
                >
                  {t("catalogs.common.edit")}
                </Button>
              </div>
            </div>

            {previewLoading ? (
              <div className="flex items-center justify-center p-4 text-xs text-muted-foreground">
                <Loader2 className="me-2 size-4 animate-spin" />
                Chargement de l&apos;affectation...
              </div>
            ) : allocations.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Aucune facture impayée trouvée pour ce client. Le montant sera versé en crédit client.
              </p>
            ) : (
              <div className="space-y-2">
                {allocations.map((alloc, idx) => (
                  <div
                    key={alloc.invoiceId}
                    className="flex items-center justify-between gap-3 text-xs border rounded p-2 bg-background"
                  >
                    <div>
                      <span className="font-medium">{alloc.invoiceNumber}</span>
                      <span className="ms-2 text-muted-foreground">
                        (Ouvert : {formatDZD(BigInt(alloc.open), iloc)})
                      </span>
                    </div>
                    {isAuto ? (
                      <span className="font-semibold">
                        {formatDZD(BigInt(alloc.amount), iloc)}
                      </span>
                    ) : (
                      <Input
                        type="text"
                        className="w-32 h-7 text-xs"
                        value={alloc.amount}
                        onChange={(e) => {
                          const val = e.target.value
                          setAllocations((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, amount: val } : item
                            )
                          )
                        }}
                      />
                    )}
                  </div>
                ))}
              </div>
            )}

            <div className="flex justify-between items-center text-xs font-medium pt-2 border-t">
              <span>{t("sales.payments.unallocated")} :</span>
              <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                {formatDZD(BigInt(unallocated || "0"), iloc)}
              </span>
            </div>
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
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="me-2 size-4 animate-spin" />}
              {t("sales.payments.add")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
