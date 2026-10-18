import { useCallback, useEffect, useMemo, useState } from "react"
import { ArrowLeftRight, Lock, Plus, RotateCcw } from "lucide-react"
import { Link } from "@tanstack/react-router"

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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"
import type { StockMovementKind } from "@workspace/domain"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { rejectionKey } from "@/lib/call-action"
import {
  getMovements
  
  
} from "@/server/stock"
import type {MovementRowDto, StockFormOptions} from "@/server/stock";
import { MovementSheet } from "./movement-sheet"
import { ReverseDialog } from "./reverse-dialog"
import { formatQuantity, formatStockPrice } from "./quantity-format"

const MOVEMENT_TYPES = [
  "opening",
  "receipt",
  "issue",
  "transfer_out",
  "transfer_in",
  "adjustment",
  "scrap",
  "reversal",
] as const

export function MovementsTable({
  formOptions,
  permissions = [],
  weightUnit = "ton",
  onRefreshOptions,
}: {
  formOptions?: StockFormOptions
  permissions?: readonly string[]
  weightUnit?: "ton" | "kg"
  onRefreshOptions?: () => void
}) {
  const { t, locale } = useI18n()

  const canAdjust = permissions.includes("stock.adjust")
  const canIssue = permissions.includes("stock.issue")

  const [rows, setRows] = useState<MovementRowDto[] | null>(null)
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<MessageKey | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null)

  const [materialFilter, setMaterialFilter] = useState<string>("")
  const [locationFilter, setLocationFilter] = useState<string>("")
  const [typeFilter, setTypeFilter] = useState<string>("")

  // Sheet state
  const [sheetOpen, setSheetOpen] = useState(false)
  const [sheetKind, setSheetKind] = useState<StockMovementKind>("opening")

  // Reversal dialog state
  const [reverseTarget, setReverseTarget] = useState<MovementRowDto | null>(null)
  const [reverseDialogOpen, setReverseDialogOpen] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await getMovements({
        data: {
          materialId: materialFilter || undefined,
          locationId: locationFilter || undefined,
          type: typeFilter || undefined,
          limit: 50,
        },
      })
      setRows(res.rows)
      setNextCursor(res.nextCursor)
      setLoadError(null)
    } catch (failure) {
      setRows([])
      const key = rejectionKey(failure) as MessageKey
      setLoadError(key)
    }
  }, [materialFilter, locationFilter, typeFilter])

  useEffect(() => {
    void load()
  }, [load])

  const handleLoadMore = async () => {
    if (!nextCursor || loadingMore) return
    setLoadingMore(true)
    setLoadMoreError(null)
    try {
      const res = await getMovements({
        data: {
          materialId: materialFilter || undefined,
          locationId: locationFilter || undefined,
          type: typeFilter || undefined,
          limit: 50,
          cursor: nextCursor,
        },
      })
      setRows((prev) => (prev ? [...prev, ...res.rows] : res.rows))
      setNextCursor(res.nextCursor)
    } catch (failure) {
      const key = rejectionKey(failure) as MessageKey
      setLoadMoreError(t(key))
    } finally {
      setLoadingMore(false)
    }
  }

  const openSheetForKind = (kind: StockMovementKind) => {
    setSheetKind(kind)
    setSheetOpen(true)
  }

  const openReverse = (m: MovementRowDto) => {
    setReverseTarget(m)
    setReverseDialogOpen(true)
  }

  const materialFilterItems = useMemo(() => {
    const list = formOptions?.materials ?? []
    return [
      { value: "", label: t("stock.balances.allMaterials") },
      ...list.map((m) => ({ value: m.id, label: m.name })),
    ]
  }, [formOptions?.materials, t])

  const locationFilterItems = useMemo(() => {
    const list = formOptions?.locations ?? []
    return [
      { value: "", label: t("stock.balances.allLocations") },
      ...list.map((l) => ({ value: l.id, label: l.name })),
    ]
  }, [formOptions?.locations, t])

  const typeFilterItems = useMemo(() => {
    return [
      { value: "", label: t("stock.movements.allTypes") },
      ...MOVEMENT_TYPES.map((type) => ({
        value: type,
        label: t(`stock.types.${type}` as MessageKey),
      })),
    ]
  }, [t])

  const hasValueColumn = useMemo(() => {
    if (!rows || rows.length === 0) return false
    return rows.some((r) => r.value !== null)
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

  const colSpan = hasValueColumn ? 9 : 8

  return (
    <div className="space-y-4">
      {/* Action buttons toolbar: kind chosen from toolbar buttons */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {canAdjust && (
            <Button
              type="button"
              variant="default"
              size="sm"
              className="gap-1.5"
              onClick={() => openSheetForKind("opening")}
            >
              <Plus className="size-4" />
              {t("stock.actions.opening")}
            </Button>
          )}

          {canIssue && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => openSheetForKind("issue")}
            >
              <ArrowLeftRight className="size-4" />
              {t("stock.actions.issue")}
            </Button>
          )}

          {canIssue && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => openSheetForKind("transfer")}
            >
              <ArrowLeftRight className="size-4" />
              {t("stock.actions.transfer")}
            </Button>
          )}

          {canAdjust && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => openSheetForKind("adjustment")}
            >
              <Plus className="size-4" />
              {t("stock.actions.adjust")}
            </Button>
          )}

          {canAdjust && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5 text-destructive hover:bg-destructive/10"
              onClick={() => openSheetForKind("scrap")}
            >
              {t("stock.actions.scrap")}
            </Button>
          )}
        </div>
      </div>

      {/* Filters Toolbar */}
      <Card className="p-4">
        <div className="flex flex-wrap items-center gap-4">
          <div className="w-56 space-y-1">
            <Label htmlFor="mov-material-filter" className="text-xs text-muted-foreground">
              {t("stock.movements.filterMaterial")}
            </Label>
            <Select
              items={materialFilterItems}
              value={materialFilter}
              onValueChange={(val) => setMaterialFilter(val ? String(val) : "")}
            >
              <SelectTrigger id="mov-material-filter" className="w-full">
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

          <div className="w-56 space-y-1">
            <Label htmlFor="mov-location-filter" className="text-xs text-muted-foreground">
              {t("stock.movements.filterLocation")}
            </Label>
            <Select
              items={locationFilterItems}
              value={locationFilter}
              onValueChange={(val) => setLocationFilter(val ? String(val) : "")}
            >
              <SelectTrigger id="mov-location-filter" className="w-full">
                <SelectValue placeholder={t("stock.balances.allLocations")}>
                  {locationFilterItems.find((o) => o.value === locationFilter)?.label ??
                    t("stock.balances.allLocations")}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {locationFilterItems.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="w-56 space-y-1">
            <Label htmlFor="mov-type-filter" className="text-xs text-muted-foreground">
              {t("stock.movements.filterType")}
            </Label>
            <Select
              items={typeFilterItems}
              value={typeFilter}
              onValueChange={(val) => setTypeFilter(val ? String(val) : "")}
            >
              <SelectTrigger id="mov-type-filter" className="w-full">
                <SelectValue placeholder={t("stock.movements.allTypes")}>
                  {typeFilterItems.find((o) => o.value === typeFilter)?.label ??
                    t("stock.movements.allTypes")}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {typeFilterItems.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </Card>

      {/* Movements Table */}
      <Card>
        <div className="overflow-x-auto p-2">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("stock.columns.date")}</TableHead>
                <TableHead>{t("stock.columns.type")}</TableHead>
                <TableHead>{t("stock.columns.material")}</TableHead>
                <TableHead>{t("stock.columns.lotCode")}</TableHead>
                <TableHead>{t("stock.columns.location")}</TableHead>
                <TableHead className="text-end">{t("stock.columns.quantity")}</TableHead>
                {hasValueColumn && (
                  <TableHead className="text-end">{t("stock.columns.value")}</TableHead>
                )}
                <TableHead>{t("stock.columns.reason")}</TableHead>
                <TableHead className="text-end">{t("stock.columns.actions")}</TableHead>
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
                    {t("stock.movements.empty")}
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((row) => {
                  const baseUnit = row.baseUnit
                  const dateFormatted = row.postedAt ? row.postedAt.slice(0, 16).replace("T", " ") : "—"

                  const isReversal = Boolean(row.reversesId)
                  const isReversed = row.reversed
                  const hasRef = Boolean(row.refType)
                  const canReverseThis = canAdjust && !isReversal && !isReversed && !hasRef

                  return (
                    <TableRow
                      key={row.id}
                      className={isReversed ? "opacity-60 bg-muted/10 line-through" : ""}
                    >
                      <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                        {dateFormatted}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <Badge variant="outline" className="text-xs">
                            {t(`stock.types.${row.type}` as MessageKey)}
                          </Badge>
                          {isReversed && (
                            <Badge variant="destructive" className="text-[10px] py-0 px-1 no-underline">
                              {t("stock.movements.reversalBadge")}
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="font-medium">{row.materialName}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-xs font-medium">{row.lotCode}</span>
                          {row.isAuto && (
                            <Badge variant="secondary" className="text-[10px] py-0 px-1">
                              {t("stock.badges.auto")}
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-muted-foreground text-sm">
                        {row.locationName}
                      </TableCell>
                      <TableCell className="text-end font-semibold">
                        {formatQuantity(row.qty, baseUnit, locale, weightUnit, { signed: true })}
                      </TableCell>
                      {hasValueColumn && (
                        <TableCell className="text-end font-medium">
                          {formatStockPrice(row.value, locale)}
                        </TableCell>
                      )}
                      <TableCell className="text-xs text-muted-foreground max-w-[200px] truncate">
                        {row.reason ? (
                          row.reason === "damaged" || row.reason === "expired" || row.reason === "other"
                            ? t(`stock.scrapReasons.${row.reason}` as MessageKey)
                            : row.reason
                        ) : "—"}
                      </TableCell>
                      <TableCell className="text-end">
                        {row.refType ? (
                          row.refType === "purchase" && row.refId ? (
                            <Link
                              to="/stock/purchases/$id"
                              params={{ id: row.refId }}
                              className="text-xs text-primary hover:underline font-medium whitespace-nowrap"
                            >
                              {t("stock.movements.viewPurchase")}
                            </Link>
                          ) : row.refType === "count" && row.refId ? (
                            <Link
                              to="/stock/counts/$id"
                              params={{ id: row.refId }}
                              className="text-xs text-primary hover:underline font-medium whitespace-nowrap"
                            >
                              {t("stock.movements.viewCount")}
                            </Link>
                          ) : row.refType === "purchase_receipt" ? (
                            <span className="text-xs text-muted-foreground whitespace-nowrap">
                              {t("stock.movements.linkedToPurchaseReceipt")}
                            </span>
                          ) : (
                            <span className="text-xs text-muted-foreground whitespace-nowrap">
                              {row.refType}
                            </span>
                          )
                        ) : canReverseThis ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="gap-1 text-xs text-destructive hover:bg-destructive/10"
                            onClick={() => openReverse(row)}
                          >
                            <RotateCcw className="size-3.5" />
                            {t("stock.movements.reverseAction")}
                          </Button>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  )
                })
              )}
            </TableBody>
          </Table>
        </div>

        {nextCursor && (
          <div className="flex flex-col items-center gap-2 p-4 border-t">
            {loadMoreError && (
              <p className="text-xs text-destructive">{loadMoreError}</p>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loadingMore}
              onClick={handleLoadMore}
            >
              {loadingMore ? "..." : t("stock.movements.loadMore")}
            </Button>
          </div>
        )}
      </Card>

      {/* Movement Sheet */}
      {formOptions && (
        <MovementSheet
          open={sheetOpen}
          kind={sheetKind}
          options={formOptions}
          weightUnit={weightUnit}
          onOpenChange={setSheetOpen}
          onSaved={() => {
            void load()
            onRefreshOptions?.()
          }}
        />
      )}

      {/* Reverse confirmation dialog */}
      <ReverseDialog
        open={reverseDialogOpen}
        movement={reverseTarget}
        weightUnit={weightUnit}
        onOpenChange={setReverseDialogOpen}
        onSuccess={() => {
          void load()
          onRefreshOptions?.()
        }}
      />
    </div>
  )
}
