import { useEffect, useState, type FormEvent } from "react"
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
import { Label } from "@workspace/ui/components/label"
import { Textarea } from "@workspace/ui/components/textarea"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { callAction } from "@/lib/call-action"
import { reverseStockFn, type MovementRowDto } from "@/server/stock"

export function ReverseDialog({
  open,
  movement,
  onOpenChange,
  onSuccess,
}: {
  open: boolean
  movement: MovementRowDto | null
  onOpenChange: (open: boolean) => void
  onSuccess: () => void
}) {
  const { t } = useI18n()
  const [reason, setReason] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  useEffect(() => {
    if (open) {
      setReason("")
      setError(null)
      setPending(false)
    }
  }, [open, movement])

  if (!movement) {
    return null
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    const trimmed = reason.trim()
    if (!trimmed) {
      setError("errors.field.required")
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
      setError(result.error.key)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>{t("stock.reverseDialog.title")}</DialogTitle>
          <DialogDescription>{t("stock.reverseDialog.description")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="rounded-lg border bg-muted/40 p-3 text-sm space-y-1">
            <div className="flex justify-between">
              <span className="text-muted-foreground">{t("stock.columns.material")}:</span>
              <span className="font-medium">{movement.materialName}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">{t("stock.columns.lotCode")}:</span>
              <span className="font-mono">{movement.lotCode}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">{t("stock.columns.location")}:</span>
              <span>{movement.locationName}</span>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
            >
              <AlertCircle className="size-4 shrink-0" />
              <span>{t(error as MessageKey)}</span>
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
