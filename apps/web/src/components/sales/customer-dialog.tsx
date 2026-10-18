import { useEffect, useState  } from "react"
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
import {
  CUSTOMER_SEGMENTS
  
} from "@workspace/domain"
import type {CustomerSegment} from "@workspace/domain";
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { callAction } from "@/lib/call-action"
import {
  createCustomerFn,
  updateCustomerFn
  
} from "@/server/sales"
import type {CustomerRowDto} from "@/server/sales";

export function CustomerDialog({
  open,
  onOpenChange,
  customer,
  onSuccess,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  customer?: CustomerRowDto | null
  onSuccess: (saved: CustomerRowDto) => void
}) {
  const { t } = useI18n()
  const isEdit = Boolean(customer)

  const [name, setName] = useState("")
  const [segment, setSegment] = useState<CustomerSegment | "">("")
  const [phone, setPhone] = useState("")
  const [address, setAddress] = useState("")
  const [wilaya, setWilaya] = useState("")
  const [taxIds, setTaxIds] = useState("")
  const [creditLimit, setCreditLimit] = useState("")
  const [notes, setNotes] = useState("")

  const [saving, setSaving] = useState(false)
  const [errorBanner, setErrorBanner] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  // Reset form when dialog opens
  useEffect(() => {
    if (open) {
      setErrorBanner(null)
      setFieldErrors({})
      if (customer) {
        setName(customer.name)
        setSegment(customer.segment)
        setPhone(customer.phone ?? "")
        setAddress(customer.address ?? "")
        setWilaya(customer.wilaya ?? "")
        setTaxIds(customer.taxIds ?? "")
        setCreditLimit(
          customer.creditLimit !== null
            ? (Number(customer.creditLimit) / 100).toFixed(2).replace(".", ",")
            : ""
        )
        setNotes(customer.notes ?? "")
      } else {
        setName("")
        setSegment("") // Start empty so required choice surfaces
        setPhone("")
        setAddress("")
        setWilaya("")
        setTaxIds("")
        setCreditLimit("")
        setNotes("")
      }
    }
  }, [open, customer])

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setErrorBanner(null)
    setFieldErrors({})
    setSaving(true)

    const payload = {
      name: name.trim(),
      segment: segment || "",
      phone: phone.trim() || null,
      address: address.trim() || null,
      wilaya: wilaya.trim() || null,
      taxIds: taxIds.trim() || null,
      creditLimit: creditLimit.trim() || null,
      notes: notes.trim() || null,
    }

    try {
      if (isEdit && customer) {
        const res = await callAction(() =>
          updateCustomerFn({
            data: {
              id: customer.id,
              input: payload,
            },
          })
        )

        if (res.ok) {
          onSuccess(res.data)
          onOpenChange(false)
        } else {
          if (res.error.fieldErrors) {
            setFieldErrors(res.error.fieldErrors)
          }
          setErrorBanner(res.error.key)
        }
      } else {
        const res = await callAction(() =>
          createCustomerFn({
            data: payload,
          })
        )

        if (res.ok) {
          onSuccess(res.data)
          onOpenChange(false)
        } else {
          if (res.error.fieldErrors) {
            setFieldErrors(res.error.fieldErrors)
          }
          setErrorBanner(res.error.key)
        }
      }
    } finally {
      setSaving(false)
    }
  }

  const segmentPlaceholder = t("sales.customers.segment")

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <form onSubmit={handleSubmit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>
              {isEdit ? t("sales.customers.edit") : t("sales.customers.add")}
            </DialogTitle>
            <DialogDescription>
              {t("sales.customers.title")}
            </DialogDescription>
          </DialogHeader>

          {/* Error Banner */}
          {errorBanner && (
            <div className="flex items-center gap-2 p-3 text-sm text-destructive bg-destructive/10 border border-destructive/20 rounded-md">
              <AlertCircle className="size-4 shrink-0" />
              <span>{t(errorBanner as MessageKey) || errorBanner}</span>
            </div>
          )}

          <div className="space-y-3">
            {/* Name */}
            <div className="space-y-1">
              <Label htmlFor="customer-name">
                {t("sales.customers.name")}
                <span className="text-destructive"> *</span>
              </Label>
              <Input
                id="customer-name"
                value={name}
                onChange={(e) => {
                  setName(e.target.value)
                  if (fieldErrors.name) {
                    setFieldErrors((prev) => {
                      const next = { ...prev }
                      delete next.name
                      return next
                    })
                  }
                }}
                aria-invalid={Boolean(fieldErrors.name)}
              />
              {fieldErrors.name && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.name as MessageKey) || fieldErrors.name}
                </p>
              )}
            </div>

            {/* Segment */}
            <div className="space-y-1">
              <Label htmlFor="customer-segment">
                {t("sales.customers.segment")}
                <span className="text-destructive"> *</span>
              </Label>
              <Select
                value={segment}
                onValueChange={(val) => {
                  setSegment(val as CustomerSegment)
                  if (fieldErrors.segment) {
                    setFieldErrors((prev) => {
                      const next = { ...prev }
                      delete next.segment
                      return next
                    })
                  }
                }}
              >
                <SelectTrigger id="customer-segment" aria-invalid={Boolean(fieldErrors.segment)}>
                  <SelectValue placeholder={segmentPlaceholder}>
                    {segment
                      ? t(`sales.segments.${segment}` as MessageKey)
                      : segmentPlaceholder}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {CUSTOMER_SEGMENTS.map((s) => (
                    <SelectItem key={s} value={s}>
                      {t(`sales.segments.${s}` as MessageKey)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {fieldErrors.segment && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.segment as MessageKey) || fieldErrors.segment}
                </p>
              )}
            </div>

            {/* Phone & Wilaya */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="customer-phone">{t("sales.customers.phone")}</Label>
                <Input
                  id="customer-phone"
                  dir="ltr"
                  value={phone}
                  onChange={(e) => {
                    setPhone(e.target.value)
                    if (fieldErrors.phone) {
                      setFieldErrors((prev) => {
                        const next = { ...prev }
                        delete next.phone
                        return next
                      })
                    }
                  }}
                  aria-invalid={Boolean(fieldErrors.phone)}
                />
                {fieldErrors.phone && (
                  <p className="text-xs text-destructive">
                    {t(fieldErrors.phone as MessageKey) || fieldErrors.phone}
                  </p>
                )}
              </div>

              <div className="space-y-1">
                <Label htmlFor="customer-wilaya">{t("sales.customers.wilaya")}</Label>
                <Input
                  id="customer-wilaya"
                  value={wilaya}
                  onChange={(e) => {
                    setWilaya(e.target.value)
                    if (fieldErrors.wilaya) {
                      setFieldErrors((prev) => {
                        const next = { ...prev }
                        delete next.wilaya
                        return next
                      })
                    }
                  }}
                  aria-invalid={Boolean(fieldErrors.wilaya)}
                />
                {fieldErrors.wilaya && (
                  <p className="text-xs text-destructive">
                    {t(fieldErrors.wilaya as MessageKey) || fieldErrors.wilaya}
                  </p>
                )}
              </div>
            </div>

            {/* Address */}
            <div className="space-y-1">
              <Label htmlFor="customer-address">{t("sales.customers.address")}</Label>
              <Input
                id="customer-address"
                value={address}
                onChange={(e) => {
                  setAddress(e.target.value)
                  if (fieldErrors.address) {
                    setFieldErrors((prev) => {
                      const next = { ...prev }
                      delete next.address
                      return next
                    })
                  }
                }}
                aria-invalid={Boolean(fieldErrors.address)}
              />
              {fieldErrors.address && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.address as MessageKey) || fieldErrors.address}
                </p>
              )}
            </div>

            {/* Tax IDs (NIF / NIS / RC / AI) */}
            <div className="space-y-1">
              <Label htmlFor="customer-taxIds">{t("sales.customers.taxIds")}</Label>
              <Input
                id="customer-taxIds"
                value={taxIds}
                onChange={(e) => {
                  setTaxIds(e.target.value)
                  if (fieldErrors.taxIds) {
                    setFieldErrors((prev) => {
                      const next = { ...prev }
                      delete next.taxIds
                      return next
                    })
                  }
                }}
                aria-invalid={Boolean(fieldErrors.taxIds)}
              />
              {fieldErrors.taxIds && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.taxIds as MessageKey) || fieldErrors.taxIds}
                </p>
              )}
            </div>

            {/* Credit Limit */}
            <div className="space-y-1">
              <Label htmlFor="customer-creditLimit">{t("sales.customers.creditLimit")}</Label>
              <div className="relative">
                <Input
                  id="customer-creditLimit"
                  inputMode="decimal"
                  dir="ltr"
                  value={creditLimit}
                  onChange={(e) => {
                    setCreditLimit(e.target.value)
                    if (fieldErrors.creditLimit) {
                      setFieldErrors((prev) => {
                        const next = { ...prev }
                        delete next.creditLimit
                        return next
                      })
                    }
                  }}
                  aria-invalid={Boolean(fieldErrors.creditLimit)}
                  placeholder="0,00"
                />
                <span className="pointer-events-none absolute inset-y-0 end-2.5 flex items-center text-xs text-muted-foreground">
                  DA
                </span>
              </div>
              {fieldErrors.creditLimit && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.creditLimit as MessageKey) || fieldErrors.creditLimit}
                </p>
              )}
            </div>

            {/* Notes */}
            <div className="space-y-1">
              <Label htmlFor="customer-notes">{t("sales.customers.notes")}</Label>
              <Textarea
                id="customer-notes"
                value={notes}
                maxLength={500}
                rows={2}
                onChange={(e) => {
                  setNotes(e.target.value)
                  if (fieldErrors.notes) {
                    setFieldErrors((prev) => {
                      const next = { ...prev }
                      delete next.notes
                      return next
                    })
                  }
                }}
                aria-invalid={Boolean(fieldErrors.notes)}
              />
              {fieldErrors.notes && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.notes as MessageKey) || fieldErrors.notes}
                </p>
              )}
            </div>
          </div>

          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => onOpenChange(false)}
            >
              {t("settings.sachetTypes.cancel")}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving
                ? t("settings.saving")
                : isEdit
                  ? t("settings.sachetTypes.save")
                  : t("sales.customers.add")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
