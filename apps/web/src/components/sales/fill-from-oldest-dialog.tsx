import { useEffect, useState } from "react"
import { AlertCircle, AlertTriangle, Sparkles } from "lucide-react"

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
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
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
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { formatStockNumber } from "@/components/stock/quantity-format"
import {
  suggestLinesFn
  
  
} from "@/server/sales"
import type {OldestSuggestionDto, SpeciesOptionDto} from "@/server/sales";

export function FillFromOldestDialog({
  open,
  onOpenChange,
  speciesList,
  onApply,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  speciesList: SpeciesOptionDto[]
  onApply: (lines: Array<{ batchId: string; batchNumber: string; qty: number }>) => void
}) {
  const { t, locale } = useI18n()

  const [speciesId, setSpeciesId] = useState("")
  const [qty, setQty] = useState("")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [suggestion, setSuggestion] = useState<OldestSuggestionDto | null>(null)

  useEffect(() => {
    if (open) {
      setSpeciesId("")
      setQty("")
      setError(null)
      setSuggestion(null)
      setLoading(false)
    }
  }, [open])

  const handleCompute = async () => {
    setError(null)
    setSuggestion(null)

    if (!speciesId) {
      setError(t("errors.field.required"))
      return
    }

    const parsedQty = parseInt(qty.trim(), 10)
    if (Number.isNaN(parsedQty) || parsedQty <= 0) {
      setError(t("errors.field.range"))
      return
    }

    setLoading(true)
    try {
      const res = await suggestLinesFn({
        data: {
          speciesId,
          qty: parsedQty,
        },
      })
      setSuggestion(res)
    } catch (err) {
      setError(err instanceof Error ? err.message : "errors.unexpected")
    } finally {
      setLoading(false)
    }
  }

  const handleApply = () => {
    if (!suggestion || suggestion.lines.length === 0) return
    onApply(suggestion.lines)
    onOpenChange(false)
  }

  const selectedSpecies = speciesList.find((s) => s.id === speciesId)
  const speciesLabel = selectedSpecies
    ? locale === "ar"
      ? selectedSpecies.nameAr
      : selectedSpecies.nameFr
    : t("production.batches.allSpecies")

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="size-4 text-primary" />
            <span>{t("sales.orders.fillFromOldest")}</span>
          </DialogTitle>
          <DialogDescription>
            {t("sales.orders.lines")}
          </DialogDescription>
        </DialogHeader>

        {/* Error Banner */}
        {error && (
          <div className="flex items-center gap-2 p-3 text-sm text-destructive bg-destructive/10 border border-destructive/20 rounded-md">
            <AlertCircle className="size-4 shrink-0" />
            <span>{t(error as MessageKey) || error}</span>
          </div>
        )}

        <div className="space-y-3">
          {/* Species */}
          <div className="space-y-1">
            <Label htmlFor="suggest-species">
              {t("sales.orders.species")}
              <span className="text-destructive"> *</span>
            </Label>
            <Select
              value={speciesId}
              onValueChange={(val) => {
                setSpeciesId(val ?? "")
                setSuggestion(null)
                setError(null)
              }}
            >
              <SelectTrigger id="suggest-species">
                <SelectValue placeholder={t("production.batches.allSpecies")}>
                  {speciesId ? speciesLabel : t("production.batches.allSpecies")}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {speciesList.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {locale === "ar" ? s.nameAr : s.nameFr}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Target Quantity */}
          <div className="space-y-1">
            <Label htmlFor="suggest-qty">
              {t("sales.orders.qty")}
              <span className="text-destructive"> *</span>
            </Label>
            <div className="flex gap-2">
              <Input
                id="suggest-qty"
                type="number"
                min="1"
                step="1"
                value={qty}
                onChange={(e) => {
                  setQty(e.target.value)
                  setSuggestion(null)
                  setError(null)
                }}
                className="font-mono"
                placeholder="Ex. 1500"
              />
              <Button
                type="button"
                variant="outline"
                disabled={loading || !speciesId || !qty}
                onClick={handleCompute}
              >
                {loading ? t("settings.saving") : t("header.search")}
              </Button>
            </div>
          </div>

          {/* Results / Suggestion */}
          {suggestion && (
            <div className="space-y-3 pt-2">
              {suggestion.shortfall > 0 && (
                <div className="flex items-center gap-2 p-3 text-xs text-amber-800 dark:text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-md">
                  <AlertTriangle className="size-4 shrink-0 text-amber-600" />
                  <span>
                    {t("sales.orders.shortfall")}:{" "}
                    <strong>{formatStockNumber(suggestion.shortfall, locale)}</strong> plants
                  </span>
                </div>
              )}

              {suggestion.lines.length === 0 ? (
                <p className="text-xs text-center text-muted-foreground py-3">
                  {t("sales.orders.empty")}
                </p>
              ) : (
                <Card className="overflow-hidden">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t("sales.orders.batch")}</TableHead>
                        <TableHead className="text-end">{t("sales.orders.qty")}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {suggestion.lines.map((l) => (
                        <TableRow key={l.batchId}>
                          <TableCell className="font-mono font-medium">
                            {l.batchNumber}
                          </TableCell>
                          <TableCell className="text-end font-mono">
                            {formatStockNumber(l.qty, locale)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </Card>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            {t("settings.sachetTypes.cancel")}
          </Button>
          <Button
            type="button"
            disabled={!suggestion || suggestion.lines.length === 0}
            onClick={handleApply}
          >
            {t("settings.saved")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
