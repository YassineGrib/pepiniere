import { useEffect, useState } from "react"
import { AlertCircle, AlertTriangle } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import { formatDZD } from "@workspace/domain"
import { intlLocale  } from "@workspace/i18n"
import type {MessageKey} from "@workspace/i18n";
import { useI18n } from "@workspace/i18n/react"

import { callAction } from "@/lib/call-action"
import { confirmOrderFn  } from "@/server/sales"
import type {OrderDetailDto} from "@/server/sales";

export function ConfirmOrderDialog({
  open,
  onOpenChange,
  orderId,
  orderNumber,
  onSuccess,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  orderId: string
  orderNumber: string
  onSuccess: (order: OrderDetailDto) => void
}) {
  const { t, locale } = useI18n()
  const dzdLocale = intlLocale(locale)

  const [confirming, setConfirming] = useState(false)
  const [errorBanner, setErrorBanner] = useState<string | null>(null)
  const [creditWarning, setCreditWarning] = useState<{
    balance: string
    limit: string
    projected: string
  } | null>(null)
  const [acknowledge, setAcknowledge] = useState(false)

  useEffect(() => {
    if (open) {
      setErrorBanner(null)
      setCreditWarning(null)
      setAcknowledge(false)
    }
  }, [open])

  const handleConfirm = async () => {
    setErrorBanner(null)
    setConfirming(true)

    try {
      const res = await callAction(() =>
        confirmOrderFn({
          data: {
            id: orderId,
            acknowledgeCreditLimit: acknowledge ? true : undefined,
          },
        })
      )

      if (res.ok) {
        onSuccess(res.data)
        onOpenChange(false)
      } else {
        const key = res.error.key
        const fieldError = res.error.fieldErrors?.acknowledgeCreditLimit
        const isCreditWarning =
          key === "errors.sales.creditLimitExceeded" ||
          fieldError === "errors.sales.creditLimitExceeded"

        if (isCreditWarning && res.error.params) {
          const params = res.error.params as Record<string, string | undefined>
          setCreditWarning({
            balance: String(params.balance ?? "0"),
            limit: String(params.limit ?? "0"),
            projected: String(params.projected ?? "0"),
          })
        } else {
          const params = res.error.params
          setErrorBanner(
            params?.available !== undefined
              ? t("errors.sales.insufficient", { available: params.available })
              : t(key as MessageKey) || key
          )
        }
      }
    } finally {
      setConfirming(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t("sales.orders.confirm")}</DialogTitle>
          <DialogDescription>
            {orderNumber}
          </DialogDescription>
        </DialogHeader>

        {/* Error Banner */}
        {errorBanner && (
          <div className="flex items-center gap-2 p-3 text-sm text-destructive bg-destructive/10 border border-destructive/20 rounded-md">
            <AlertCircle className="size-4 shrink-0" />
            <span>{errorBanner}</span>
          </div>
        )}

        {/* Credit Limit Warning */}
        {creditWarning && (
          <Card className="p-4 border-amber-500/40 bg-amber-500/10 space-y-3">
            <div className="flex items-center gap-2 text-amber-700 dark:text-amber-400 font-medium text-sm">
              <AlertTriangle className="size-4 shrink-0" />
              <span>{t("sales.orders.creditWarning")}</span>
            </div>
            <div className="text-xs space-y-1 font-mono text-muted-foreground">
              <div className="flex justify-between">
                <span>{t("sales.customers.balance")}:</span>
                <span className="font-semibold text-foreground">
                  {formatDZD(BigInt(creditWarning.balance), dzdLocale)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>{t("sales.customers.creditLimit")}:</span>
                <span className="font-semibold text-foreground">
                  {formatDZD(BigInt(creditWarning.limit), dzdLocale)}
                </span>
              </div>
              <div className="flex justify-between border-t pt-1">
                <span>{t("sales.orders.total")}:</span>
                <span className="font-semibold text-amber-700 dark:text-amber-400">
                  {formatDZD(BigInt(creditWarning.projected), dzdLocale)}
                </span>
              </div>
            </div>

            <label className="flex items-center gap-2 cursor-pointer pt-1 text-xs">
              <input
                type="checkbox"
                checked={acknowledge}
                onChange={(e) => setAcknowledge(e.target.checked)}
                className="size-4 rounded border-border"
              />
              <span className="font-medium">{t("sales.orders.acknowledge")}</span>
            </label>
          </Card>
        )}

        {!creditWarning && !errorBanner && (
          <p className="text-sm text-muted-foreground">
            {t("sales.orders.confirm")} ?
          </p>
        )}

        <DialogFooter className="pt-2">
          <Button
            type="button"
            variant="outline"
            disabled={confirming}
            onClick={() => onOpenChange(false)}
          >
            {t("settings.sachetTypes.cancel")}
          </Button>
          <Button
            type="button"
            disabled={confirming || (Boolean(creditWarning) && !acknowledge)}
            onClick={handleConfirm}
          >
            {confirming ? t("settings.saving") : t("sales.orders.confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
