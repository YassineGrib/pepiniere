import { useState  } from "react"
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
import { PAY_TYPES, todayInAlgeria  } from "@workspace/domain"
import type {PayType} from "@workspace/domain";
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { callAction } from "@/lib/call-action"
import { addPayTermsFn  } from "@/server/wages"
import type {PayTermRowDto} from "@/server/wages";
import { processActionResultError  } from "./form-errors"
import type {FormErrorState} from "./form-errors";

const TERMS_RENDERED_FIELDS = new Set(["payType", "monthlySalaryDzd", "monthlySalary", "effectiveFrom"])

export function TermsDialog({
  open,
  onOpenChange,
  employeeId,
  onSuccess,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  employeeId: string
  onSuccess: (newTerm: PayTermRowDto) => void
}) {
  const { t } = useI18n()
  const today = todayInAlgeria()

  const [payType, setPayType] = useState<PayType | "">("")
  const [monthlySalary, setMonthlySalary] = useState("")
  const [effectiveFrom, setEffectiveFrom] = useState(today)
  const [submitting, setSubmitting] = useState(false)
  const [errorState, setErrorState] = useState<FormErrorState>({
    fieldErrors: {},
    bannerError: null,
  })

  const resetForm = () => {
    setPayType("")
    setMonthlySalary("")
    setEffectiveFrom(today)
    setErrorState({ fieldErrors: {}, bannerError: null })
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    setErrorState({ fieldErrors: {}, bannerError: null })

    const inputData: Record<string, unknown> = {
      payType: payType || undefined,
      effectiveFrom: effectiveFrom.trim(),
    }
    if (payType === "monthly") {
      inputData.monthlySalaryDzd = monthlySalary.trim()
    }

    const result = await callAction(() =>
      addPayTermsFn({
        data: {
          employeeId,
          terms: inputData,
        },
      })
    )

    setSubmitting(false)

    if (result.ok) {
      resetForm()
      onOpenChange(false)
      onSuccess(result.data)
    } else {
      setErrorState(
        processActionResultError(
          result.error,
          (f) => TERMS_RENDERED_FIELDS.has(f),
          (k, p) => t(k, p)
        )
      )
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) resetForm()
        onOpenChange(next)
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("wages.termsDialog.title")}</DialogTitle>
          <DialogDescription>{t("wages.termsDialog.description")}</DialogDescription>
        </DialogHeader>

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
          <div className="space-y-2">
            <Label htmlFor="payType">{t("wages.termsDialog.payType")} *</Label>
            <Select
              value={payType}
              onValueChange={(val) => {
                const next = (val ?? "")
                setPayType(next)
                if (next !== "monthly") {
                  setMonthlySalary("")
                }
                setErrorState((prev) => ({
                  ...prev,
                  fieldErrors: { ...prev.fieldErrors, payType: "" },
                }))
              }}
            >
              <SelectTrigger id="payType">
                <SelectValue placeholder={t("wages.termsDialog.selectPlaceholder")}>
                  {payType ? t(`wages.payTypes.${payType}` as MessageKey) : undefined}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {PAY_TYPES.map((type) => (
                  <SelectItem key={type} value={type}>
                    {t(`wages.payTypes.${type}` as MessageKey)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errorState.fieldErrors.payType && (
              <p className="text-xs text-destructive">{t(errorState.fieldErrors.payType as MessageKey)}</p>
            )}
          </div>

          {payType === "monthly" && (
            <div className="space-y-2">
              <Label htmlFor="monthlySalary">{t("wages.termsDialog.salary")} *</Label>
              <Input
                id="monthlySalary"
                type="text"
                inputMode="decimal"
                value={monthlySalary}
                onChange={(e) => {
                  setMonthlySalary(e.target.value)
                  setErrorState((prev) => ({
                    ...prev,
                    fieldErrors: { ...prev.fieldErrors, monthlySalaryDzd: "", monthlySalary: "" },
                  }))
                }}
                placeholder={t("wages.termsDialog.salaryPlaceholder")}
              />
              {errorState.fieldErrors.monthlySalaryDzd && (
                <p className="text-xs text-destructive">
                  {t(errorState.fieldErrors.monthlySalaryDzd as MessageKey)}
                </p>
              )}
              {errorState.fieldErrors.monthlySalary && (
                <p className="text-xs text-destructive">
                  {t(errorState.fieldErrors.monthlySalary as MessageKey)}
                </p>
              )}
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="effectiveFrom">{t("wages.termsDialog.effectiveFrom")} *</Label>
            <Input
              id="effectiveFrom"
              type="date"
              value={effectiveFrom}
              onChange={(e) => {
                setEffectiveFrom(e.target.value)
                setErrorState((prev) => ({
                  ...prev,
                  fieldErrors: { ...prev.fieldErrors, effectiveFrom: "" },
                }))
              }}
            />
            {errorState.fieldErrors.effectiveFrom && (
              <p className="text-xs text-destructive">
                {t(errorState.fieldErrors.effectiveFrom as MessageKey)}
              </p>
            )}
          </div>

          <DialogFooter className="gap-2 sm:gap-0 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                resetForm()
                onOpenChange(false)
              }}
              disabled={submitting}
            >
              {t("wages.termsDialog.cancel")}
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? t("wages.workerDetail.saving") : t("wages.termsDialog.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
