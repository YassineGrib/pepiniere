import { useEffect, useRef, useState, type FormEvent } from "react"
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
  PAYMENT_KINDS,
  PAYMENT_METHODS,
  todayInAlgeria,
  type PaymentKind,
  type PaymentMethod,
} from "@workspace/domain"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { formatStockPrice } from "@/components/stock/quantity-format"
import { callAction } from "@/lib/call-action"
import {
  getEmployees,
  recordPaymentFn,
  type EmployeeListItemDto,
  type WagePaymentDetailDto,
} from "@/server/wages"
import { processActionResultError, type FormErrorState } from "./form-errors"

const PAYMENT_RENDERED_FIELDS = new Set([
  "employeeId",
  "payDate",
  "kind",
  "method",
  "amountDzd",
  "amount",
  "targetType",
  "targetRef",
  "note",
])

export function PaymentDialog({
  open,
  onOpenChange,
  prefilledWorkerId,
  prefilledWorkerName,
  prefilledKind,
  prefilledMonth,
  prefilledAmountDzd,
  onSuccess,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  prefilledWorkerId?: string
  prefilledWorkerName?: string
  prefilledKind?: PaymentKind
  prefilledMonth?: string
  prefilledAmountDzd?: string
  onSuccess: (payment: WagePaymentDetailDto) => void
}) {
  const { t, locale } = useI18n()
  const today = todayInAlgeria()

  const [employees, setEmployees] = useState<EmployeeListItemDto[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)

  const [requestId, setRequestId] = useState("")
  const prevOpenRef = useRef(false)

  const [employeeId, setEmployeeId] = useState(prefilledWorkerId ?? "")
  const [kind, setKind] = useState<PaymentKind>(prefilledKind ?? "advance")
  const [payDate, setPayDate] = useState(today)
  const [amountDzd, setAmountDzd] = useState(prefilledAmountDzd ?? "")
  const [method, setMethod] = useState<PaymentMethod | "">("")
  const [targetRef, setTargetRef] = useState(prefilledMonth ?? "")
  const [note, setNote] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [errorState, setErrorState] = useState<FormErrorState>({
    fieldErrors: {},
    bannerError: null,
  })

  useEffect(() => {
    if (open && !prevOpenRef.current) {
      setRequestId(crypto.randomUUID())
    }
    prevOpenRef.current = open
  }, [open])

  useEffect(() => {
    if (open) {
      if (prefilledWorkerId) {
        setEmployeeId(prefilledWorkerId)
      } else {
        setEmployeeId("")
      }
      setKind(prefilledKind ?? "advance")
      setPayDate(today)
      setAmountDzd(prefilledAmountDzd ?? "")
      setMethod("")
      setTargetRef(prefilledMonth ?? "")
      setNote("")
      setErrorState({ fieldErrors: {}, bannerError: null })

      if (!prefilledWorkerId) {
        getEmployees({ data: { active: true } })
          .then((res) => {
            setEmployees(res.rows)
            setLoadError(null)
          })
          .catch((err) => {
            setLoadError(err instanceof Error ? err.message : "errors.unexpected")
          })
      }
    }
  }, [open, prefilledWorkerId, prefilledKind, prefilledMonth, prefilledAmountDzd, today])

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    setErrorState({ fieldErrors: {}, bannerError: null })

    const result = await callAction(() =>
      recordPaymentFn({
        data: {
          input: {
            requestId,
            employeeId: employeeId.trim(),
            payDate: payDate.trim(),
            kind,
            method: method || undefined,
            amountDzd: amountDzd.trim(),
            targetType: "month",
            targetRef: targetRef.trim(),
            note: note.trim() || undefined,
          },
        },
      })
    )

    setSubmitting(false)

    if (result.ok) {
      onOpenChange(false)
      onSuccess(result.data)
    } else {
      const errorParams = { ...result.error.params }
      if (errorParams.remaining !== undefined) {
        const raw = String(errorParams.remaining).trim()
        if (/^-?\d+$/.test(raw)) {
          errorParams.remaining = formatStockPrice(BigInt(raw), locale)
        }
      }

      setErrorState(
        processActionResultError(
          { ...result.error, params: errorParams },
          (f) => PAYMENT_RENDERED_FIELDS.has(f),
          (k, p) => t(k, p)
        )
      )
    }
  }

  const isAdvance = kind === "advance"

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {isAdvance
              ? t("wages.payments.dialogAdvanceTitle")
              : t("wages.payments.dialogPaymentTitle")}
          </DialogTitle>
          <DialogDescription>
            {prefilledWorkerName ? prefilledWorkerName : t("wages.payments.subtitle")}
          </DialogDescription>
        </DialogHeader>

        {loadError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
          >
            <AlertCircle className="size-4 shrink-0 mt-0.5" />
            <span>{t(loadError as MessageKey)}</span>
          </div>
        )}

        {errorState.bannerError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
          >
            <AlertCircle className="size-4 shrink-0 mt-0.5" />
            <span>{errorState.bannerError}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {!prefilledWorkerId && (
            <div className="space-y-2">
              <Label htmlFor="workerId">{t("wages.payments.worker")} *</Label>
              <Select
                value={employeeId}
                onValueChange={(val) => {
                  setEmployeeId(val ?? "")
                  setErrorState((prev) => ({
                    ...prev,
                    fieldErrors: { ...prev.fieldErrors, employeeId: "" },
                  }))
                }}
              >
                <SelectTrigger id="workerId">
                  <SelectValue placeholder={t("wages.payments.selectWorkerPlaceholder")}>
                    {employeeId
                      ? (employees.find((emp) => emp.id === employeeId)?.name ?? employeeId)
                      : undefined}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {employees.map((emp) => (
                    <SelectItem key={emp.id} value={emp.id}>
                      {emp.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errorState.fieldErrors.employeeId && (
                <p className="text-xs text-destructive">
                  {t(errorState.fieldErrors.employeeId as MessageKey)}
                </p>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="kind">{t("wages.payments.kind")} *</Label>
              <Select
                value={kind}
                onValueChange={(val) => {
                  if (val) {
                    setKind(val as PaymentKind)
                    setErrorState((prev) => ({
                      ...prev,
                      fieldErrors: { ...prev.fieldErrors, kind: "" },
                    }))
                  }
                }}
                disabled={Boolean(prefilledKind)}
              >
                <SelectTrigger id="kind">
                  <SelectValue>
                    {kind ? t(`wages.paymentKinds.${kind}` as MessageKey) : undefined}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {PAYMENT_KINDS.map((k) => (
                    <SelectItem key={k} value={k}>
                      {t(`wages.paymentKinds.${k}` as MessageKey)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errorState.fieldErrors.kind && (
                <p className="text-xs text-destructive">{t(errorState.fieldErrors.kind as MessageKey)}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="payDate">{t("wages.payments.date")} *</Label>
              <Input
                id="payDate"
                type="date"
                value={payDate}
                onChange={(e) => {
                  setPayDate(e.target.value)
                  setErrorState((prev) => ({
                    ...prev,
                    fieldErrors: { ...prev.fieldErrors, payDate: "" },
                  }))
                }}
              />
              {errorState.fieldErrors.payDate && (
                <p className="text-xs text-destructive">
                  {t(errorState.fieldErrors.payDate as MessageKey)}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="amount">{t("wages.payments.amount")} *</Label>
              <Input
                id="amount"
                type="text"
                inputMode="decimal"
                value={amountDzd}
                onChange={(e) => {
                  setAmountDzd(e.target.value)
                  setErrorState((prev) => ({
                    ...prev,
                    fieldErrors: { ...prev.fieldErrors, amountDzd: "", amount: "" },
                  }))
                }}
                placeholder={t("wages.payments.amountPlaceholder")}
              />
              {errorState.fieldErrors.amountDzd && (
                <p className="text-xs text-destructive">
                  {t(errorState.fieldErrors.amountDzd as MessageKey, errorState.errorParams)}
                </p>
              )}
              {errorState.fieldErrors.amount && (
                <p className="text-xs text-destructive">
                  {t(errorState.fieldErrors.amount as MessageKey, errorState.errorParams)}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="method">{t("wages.payments.method")} *</Label>
              <Select
                value={method}
                onValueChange={(val) => {
                  setMethod((val ?? "") as PaymentMethod | "")
                  setErrorState((prev) => ({
                    ...prev,
                    fieldErrors: { ...prev.fieldErrors, method: "" },
                  }))
                }}
              >
                <SelectTrigger id="method">
                  <SelectValue placeholder={t("wages.payments.selectMethodPlaceholder")}>
                    {method ? t(`wages.paymentMethods.${method}` as MessageKey) : undefined}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {PAYMENT_METHODS.map((m) => (
                    <SelectItem key={m} value={m}>
                      {t(`wages.paymentMethods.${m}` as MessageKey)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errorState.fieldErrors.method && (
                <p className="text-xs text-destructive">
                  {t(errorState.fieldErrors.method as MessageKey)}
                </p>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="targetMonth">{t("wages.payments.targetMonth")} *</Label>
            <Input
              id="targetMonth"
              type="month"
              value={targetRef}
              onChange={(e) => {
                setTargetRef(e.target.value)
                setErrorState((prev) => ({
                  ...prev,
                  fieldErrors: { ...prev.fieldErrors, targetRef: "" },
                }))
              }}
            />
            <p className="text-xs text-muted-foreground">{t("wages.payments.targetMonthHelp")}</p>
            {errorState.fieldErrors.targetRef && (
              <p className="text-xs text-destructive">
                {t(errorState.fieldErrors.targetRef as MessageKey)}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="note">{t("wages.payments.note")}</Label>
            <Textarea
              id="note"
              rows={2}
              maxLength={200}
              value={note}
              onChange={(e) => {
                setNote(e.target.value)
                setErrorState((prev) => ({
                  ...prev,
                  fieldErrors: { ...prev.fieldErrors, note: "" },
                }))
              }}
              placeholder={t("wages.payments.notePlaceholder")}
            />
            {errorState.fieldErrors.note && (
              <p className="text-xs text-destructive">{t(errorState.fieldErrors.note as MessageKey)}</p>
            )}
          </div>

          <DialogFooter className="gap-2 sm:gap-0 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              {t("wages.payments.cancel")}
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? t("wages.workerDetail.saving") : t("wages.payments.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
