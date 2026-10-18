import { useState  } from "react"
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
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { callAction } from "@/lib/call-action"
import { releaseReturnItemFn  } from "@/server/commerce"
import type {ReturnViewDto} from "@/server/commerce";

const LOSS_CAUSES = ["disease", "drought", "pests", "damage", "other"] as const

export function ReleaseReturnDialog({
  open,
  onOpenChange,
  returnItem,
  locations,
  onSuccess,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  returnItem: {
    id: string
    batchNumber: string
    qty: number
    releasedQty: number
  } | null
  locations: Array<{ id: string; name: string; type: string }>
  onSuccess?: (ret: ReturnViewDto) => void
}) {
  const { t } = useI18n()
  const unreleased = returnItem ? returnItem.qty - returnItem.releasedQty : 0

  const [healthyQtyStr, setHealthyQtyStr] = useState<string>(() => String(unreleased))
  const [toLocationId, setToLocationId] = useState<string>("")
  const [lossCause, setLossCause] = useState<string>("disease")
  const [pending, setPending] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  // Target beds must be active and non-quarantine
  const targetLocations = locations.filter((l) => l.type !== "quarantine")
  const selectedLocation = targetLocations.find((l) => l.id === toLocationId)

  const healthyQty = Number(healthyQtyStr) || 0
  const lossQty = Math.max(0, unreleased - healthyQty)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!returnItem) return

    setFieldErrors({})
    setFormError(null)
    setPending(true)

    try {
      const res = await callAction(() =>
        releaseReturnItemFn({
          data: {
            returnItemId: returnItem.id,
            healthyQty,
            toLocationId,
            lossCause: lossQty > 0 ? lossCause : undefined,
            requestId: crypto.randomUUID(),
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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <form onSubmit={handleSubmit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{t("sales.returns.release")}</DialogTitle>
            <DialogDescription>
              {returnItem?.batchNumber} — {t("sales.orders.remaining")} : {unreleased}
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

          {/* Healthy Qty */}
          <div className="space-y-1.5">
            <Label htmlFor="release-healthy-qty">
              {t("sales.returns.healthy")}
              <span className="text-destructive"> *</span>
            </Label>
            <Input
              id="release-healthy-qty"
              type="number"
              min={0}
              max={unreleased}
              value={healthyQtyStr}
              onChange={(e) => {
                setHealthyQtyStr(e.target.value)
                if (fieldErrors.healthyQty) {
                  setFieldErrors((prev) => {
                    const next = { ...prev }
                    delete next.healthyQty
                    return next
                  })
                }
              }}
              aria-invalid={Boolean(fieldErrors.healthyQty)}
            />
            {fieldErrors.healthyQty && (
              <p className="text-xs text-destructive">
                {t(fieldErrors.healthyQty as MessageKey)}
              </p>
            )}
          </div>

          {/* Destination location */}
          <div className="space-y-1.5">
            <Label htmlFor="release-location">
              {t("sales.returns.location")}
              <span className="text-destructive"> *</span>
            </Label>
            <Select
              value={toLocationId}
              onValueChange={(val) => {
                setToLocationId(val ?? "")
                if (fieldErrors.toLocationId) {
                  setFieldErrors((prev) => {
                    const next = { ...prev }
                    delete next.toLocationId
                    return next
                  })
                }
              }}
            >
              <SelectTrigger id="release-location" aria-invalid={Boolean(fieldErrors.toLocationId)}>
                <SelectValue placeholder={t("catalogs.common.choose")}>
                  {selectedLocation ? selectedLocation.name : t("catalogs.common.choose")}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {targetLocations.map((loc) => (
                  <SelectItem key={loc.id} value={loc.id}>
                    {loc.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {fieldErrors.toLocationId && (
              <p className="text-xs text-destructive">
                {t(fieldErrors.toLocationId as MessageKey)}
              </p>
            )}
          </div>

          {/* Loss cause if healthy < unreleased */}
          {lossQty > 0 && (
            <div className="space-y-1.5 p-3 rounded-lg border border-amber-200 bg-amber-50 dark:border-amber-900/50 dark:bg-amber-950/20">
              <p className="text-xs font-medium text-amber-800 dark:text-amber-300">
                {t("sales.returns.loss")} : {lossQty}
              </p>
              <Label htmlFor="release-loss-cause" className="text-xs">
                {t("sales.returns.lossCause")}
                <span className="text-destructive"> *</span>
              </Label>
              <Select
                value={lossCause}
                onValueChange={(val) => {
                  setLossCause(val ?? "")
                  if (fieldErrors.lossCause) {
                    setFieldErrors((prev) => {
                      const next = { ...prev }
                      delete next.lossCause
                      return next
                    })
                  }
                }}
              >
                <SelectTrigger id="release-loss-cause" aria-invalid={Boolean(fieldErrors.lossCause)}>
                  <SelectValue placeholder={t("catalogs.common.choose")}>
                    {lossCause ? t(`quality.lossCauses.${lossCause}` as MessageKey) : t("catalogs.common.choose")}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {LOSS_CAUSES.map((cause) => (
                    <SelectItem key={cause} value={cause}>
                      {t(`quality.lossCauses.${cause}` as MessageKey)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {fieldErrors.lossCause && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.lossCause as MessageKey)}
                </p>
              )}
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={pending}
            >
              {t("catalogs.common.cancel")}
            </Button>
            <Button type="submit" disabled={pending || !toLocationId}>
              {pending && <Loader2 className="me-2 size-4 animate-spin" />}
              {t("sales.returns.release")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
