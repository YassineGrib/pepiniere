import { useCallback, useEffect, useMemo, useState } from "react"
import { Lock, RotateCcw } from "lucide-react"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import { Label } from "@workspace/ui/components/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import { Switch } from "@workspace/ui/components/switch"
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

import { rejectionKey } from "@/lib/call-action"
import {
  getLots
  
  
} from "@/server/stock"
import type {LotRowDto, StockFormOptions} from "@/server/stock";
import { formatQuantity, formatUnitCost } from "./quantity-format"

export function LotsTable({
  formOptions,
  weightUnit = "ton",
}: {
  formOptions?: StockFormOptions
  weightUnit?: "ton" | "kg"
}) {
  const { t, locale } = useI18n()

  const [rows, setRows] = useState<LotRowDto[] | null>(null)
  const [loadError, setLoadError] = useState<MessageKey | null>(null)
  const [materialFilter, setMaterialFilter] = useState<string>("")
  const [includeEmpty, setIncludeEmpty] = useState<boolean>(false)

  const load = useCallback(async () => {
    try {
      const res = await getLots({
        data: {
          materialId: materialFilter || undefined,
          includeEmpty: includeEmpty || undefined,
        },
      })
      setRows(res.rows)
      setLoadError(null)
    } catch (failure) {
      setRows([])
      const key = rejectionKey(failure) as MessageKey
      setLoadError(key)
    }
  }, [materialFilter, includeEmpty])

  useEffect(() => {
    void load()
  }, [load])

  const materialFilterItems = useMemo(() => {
    const list = formOptions?.materials ?? []
    return [
      { value: "", label: t("stock.balances.allMaterials") },
      ...list.map((m) => ({ value: m.id, label: m.name })),
    ]
  }, [formOptions?.materials, t])

  const hasCostColumn = useMemo(() => {
    if (!rows || rows.length === 0) return false
    return rows.some((r) => r.unitCost !== null)
  }, [rows])

  if (loadError === "errors.permission") {
    return (
      <Card className="flex flex-col items-center justify-center p-8 text-center space-y-3">
        <div className="flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <Lock className="size-6" />
        </div>
        <h3 className="text-lg font-semibold">{t("stock.noAccess")}</h3>
        <p className="text-sm text-muted-foreground max-w-md">
          {t("stock.noAccessDescription")}
        </p>
      </Card>
    )
  }

  if (loadError) {
    return (
      <Card className="flex flex-col items-center justify-center p-8 text-center space-y-3">
        <div className="flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <RotateCcw className="size-6" />
        </div>
        <h3 className="text-lg font-semibold">{t(loadError)}</h3>
        <Button variant="outline" onClick={() => void load()}>
          <RotateCcw className="me-2 size-4" />
          {t("stock.actions.retry")}
        </Button>
      </Card>
    )
  }

  const colSpan = hasCostColumn ? 7 : 6

  return (
    <div className="space-y-4">
      {/* Filters Toolbar */}
      <Card className="p-4">
        <div className="flex flex-wrap items-center gap-4">
          <div className="w-64 space-y-1">
            <Label htmlFor="material-lot-filter" className="text-xs text-muted-foreground">
              {t("stock.lots.filterMaterial")}
            </Label>
            <Select
              items={materialFilterItems}
              value={materialFilter}
              onValueChange={(val) => setMaterialFilter(val ? String(val) : "")}
            >
              <SelectTrigger id="material-lot-filter" className="w-full">
                <SelectValue placeholder={t("stock.balances.allMaterials")}>
                  {materialFilterItems.find((o) => o.value === materialFilter)?.label ??
                    t("stock.balances.allMaterials")}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {materialFilterItems.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center gap-2 pt-5">
            <Switch
              id="include-empty-switch"
              checked={includeEmpty}
              onCheckedChange={setIncludeEmpty}
            />
            <Label htmlFor="include-empty-switch" className="cursor-pointer text-sm font-medium">
              {t("stock.lots.includeEmpty")}
            </Label>
          </div>
        </div>
      </Card>

      {/* Table */}
      <Card>
        <div className="overflow-x-auto p-2">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("stock.columns.material")}</TableHead>
                <TableHead>{t("stock.columns.lotCode")}</TableHead>
                <TableHead>{t("stock.columns.receivedAt")}</TableHead>
                <TableHead>{t("stock.columns.expiryDate")}</TableHead>
                <TableHead className="text-center">{t("stock.columns.germinationPct")}</TableHead>
                <TableHead className="text-end">{t("stock.columns.onHand")}</TableHead>
                {hasCostColumn && (
                  <TableHead className="text-end">{t("stock.columns.unitCost")}</TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows === null ? (
                <TableRow>
                  <TableCell colSpan={colSpan} className="h-24 animate-pulse text-center">
                    <span className="text-sm text-muted-foreground">...</span>
                  </TableCell>
                </TableRow>
              ) : rows.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={colSpan}
                    className="h-24 text-center text-muted-foreground"
                  >
                    {t("stock.lots.empty")}
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((row) => {
                  const baseUnit = row.baseUnit
                  const receivedDateFormatted = row.receivedAt ? row.receivedAt.slice(0, 10) : "—"

                  return (
                    <TableRow key={row.id}>
                      <TableCell className="font-medium">{row.materialName}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-medium">{row.lotCode}</span>
                          {row.isAuto && (
                            <Badge variant="secondary" className="text-[10px] py-0 px-1">
                              {t("stock.badges.auto")}
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-muted-foreground text-sm">
                        {receivedDateFormatted}
                      </TableCell>
                      <TableCell className="text-muted-foreground text-sm">
                        {row.expiryDate ?? "—"}
                      </TableCell>
                      <TableCell className="text-center text-sm">
                        {row.germinationPct !== null ? `${row.germinationPct} %` : "—"}
                      </TableCell>
                      <TableCell className="text-end font-semibold">
                        {formatQuantity(row.onHand, baseUnit, locale, weightUnit)}
                      </TableCell>
                      {hasCostColumn && (
                        <TableCell className="text-end font-medium">
                          {formatUnitCost(row.unitCost, baseUnit, locale, weightUnit, row.onHand)}
                        </TableCell>
                      )}
                    </TableRow>
                  )
                })
              )}
            </TableBody>
          </Table>
        </div>
      </Card>
    </div>
  )
}
