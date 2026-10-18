import { useEffect, useState  } from "react"
import type {FormEvent} from "react";
import { AlertCircle, Loader2 } from "lucide-react"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import { Label } from "@workspace/ui/components/label"
import { Textarea } from "@workspace/ui/components/textarea"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { callAction } from "@/lib/call-action"
import {
  getMovements,
  reverseStockFn
  
} from "@/server/stock"
import type {MovementRowDto} from "@/server/stock";
import { formatQuantity, interpolateStockError } from "./quantity-format"

export function ReverseDialog({
  open,
  movement,
  weightUnit = "ton",
  onOpenChange,
  onSuccess,
}: {
  open: boolean
  movement: MovementRowDto | null
  weightUnit?: "ton" | "kg"
  onOpenChange: (open: boolean) => void
  onSuccess: () => void
}) {
  const { t, locale } = useI18n()
  const [reason, setReason] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [groupMovements, setGroupMovements] = useState<MovementRowDto[]>([])
  const [loadingGroup, setLoadingGroup] = useState(false)

  useEffect(() => {
    if (open && movement) {
      setReason("")
      setError(null)
      setPending(false)
      setLoadingGroup(true)
      getMovements({
        data: {
          groupId: movement.groupId,
        },
      })
        .then((res) => {
          setGroupMovements(res.rows.length > 0 ? res.rows : [movement])
        })
        .catch(() => {
          setGroupMovements([movement])
        })
        .finally(() => {
          setLoadingGroup(false)
        })
    } else if (!open) {
      setGroupMovements([])
    }
  }, [open, movement])

  if (!movement) {
    return null
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    const trimmed = reason.trim()
    if (!trimmed) {
      setError(t("errors.field.required"))
      return
    }

    setPending(true)
    setError(null)

    const result = await callAction(() =>
      reverseStockFn({
        data: {
          movementId: movement.id,
          reason: trimmed,
        },
      })
    )

    setPending(false)

    if (result.ok) {
      onOpenChange(false)
      onSuccess()
    } else {
      const fieldErrors = result.error.fieldErrors
      if (fieldErrors) {
        const entries = Object.entries(fieldErrors)
        if (entries.length > 0 && entries[0]) {
          const [, errKey] = entries[0]
          const msg = interpolateStockError(
            errKey,
            result.error.params,
            movement.baseUnit,
            locale,
            t,
            weightUnit
          )
          setError(msg)
          return
        }
      }
      setError(t(result.error.key as MessageKey))
    }
  }

  const title =
    groupMovements.length > 0
      ? t("stock.reverseDialog.titleGroup", { count: groupMovements.length })
      : t("stock.reverseDialog.title")

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{t("stock.reverseDialog.description")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <span className="text-xs font-medium text-muted-foreground">
              {t("stock.reverseDialog.movementsToReverse")}
            </span>
            {loadingGroup ? (
              <div className="flex items-center justify-center p-4 border rounded-lg bg-muted/40 text-xs text-muted-foreground gap-2">
                <Loader2 className="size-4 animate-spin" />
                <span>...</span>
              </div>
            ) : (
              <div className="max-h-48 overflow-y-auto rounded-lg border bg-muted/40 p-2 text-xs divide-y divide-border/50">
                {groupMovements.map((m) => (
                  <div
                    key={m.id}
                    className="py-1.5 first:pt-0 last:pb-0 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-wrap">
                      <Badge variant="outline" className="text-[10px] px-1 py-0 shrink-0">
                        {t(`stock.types.${m.type}` as MessageKey)}
                      </Badge>
                      <span className="font-medium truncate">{m.materialName}</span>
                      <span className="font-mono text-muted-foreground shrink-0">
                        {m.lotCode}
                      </span>
                      <span className="text-muted-foreground shrink-0">
                        • {m.locationName}
                      </span>
                    </div>
                    <span className="font-semibold shrink-0" dir="ltr">
                      {formatQuantity(m.qty, m.baseUnit, locale, weightUnit, {
                        signed: true,
                      })}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
            >
              <AlertCircle className="size-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="reverse-reason">
              {t("stock.reverseDialog.reasonLabel")}
              <span className="text-destructive"> *</span>
            </Label>
            <Textarea
              id="reverse-reason"
              value={reason}
              maxLength={200}
              onChange={(e) => {
                setReason(e.target.value)
                if (error) setError(null)
              }}
              placeholder={t("stock.reverseDialog.reasonPlaceholder")}
              rows={3}
              aria-invalid={Boolean(error)}
              disabled={pending}
            />
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={pending}
            >
              {t("stock.reverseDialog.cancel")}
            </Button>
            <Button type="submit" variant="destructive" disabled={pending || !reason.trim()}>
              {pending ? "..." : t("stock.reverseDialog.confirm")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
