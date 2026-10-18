import { Fragment, useCallback, useEffect, useMemo, useState } from "react"
import { ChevronDown, ChevronRight, Lock } from "lucide-react"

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
  getStockOverview
  
  
} from "@/server/stock"
import type {BalanceRowDto, StockFormOptions} from "@/server/stock";
import { formatQuantity, formatStockPrice } from "./quantity-format"

type MaterialLocationGroup = {
  key: string
  materialId: string
  materialName: string
  baseUnit: string
  locationId: string
  locationName: string
  minStock: string | null
  low: boolean
  totalOnHandMilli: bigint
  totalValueCentimes: bigint | null
  hasExpired: boolean
  hasExpiringSoon: boolean
  lots: BalanceRowDto[]
}

export function BalancesTable({
  formOptions,
  weightUnit = "ton",
}: {
  formOptions?: StockFormOptions
  weightUnit?: "ton" | "kg"
}) {
  const { t, locale } = useI18n()

  const [rows, setRows] = useState<BalanceRowDto[] | null>(null)
  const [loadError, setLoadError] = useState<MessageKey | null>(null)
  const [materialFilter, setMaterialFilter] = useState<string>("")
  const [locationFilter, setLocationFilter] = useState<string>("")
  const [lowOnly, setLowOnly] = useState<boolean>(false)
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(new Set())

  const load = useCallback(async () => {
    try {
      const res = await getStockOverview({
        data: {
          materialId: materialFilter || undefined,
          locationId: locationFilter || undefined,
          lowOnly: lowOnly || undefined,
        },
      })
      setRows(res.rows)
      setLoadError(null)
    } catch (failure) {
      setRows([])
      const key = rejectionKey(failure) as MessageKey
      setLoadError(key)
    }
  }, [materialFilter, locationFilter, lowOnly])

  useEffect(() => {
    void load()
  }, [load])

  const toggleExpand = (key: string) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev)
      if (next.has(key)) {
        next.delete(key)
      } else {
        next.add(key)
      }
      return next
    })
  }

  const hasValueColumn = useMemo(() => {
    if (!rows || rows.length === 0) return false
    return rows.some((r) => r.value !== null)
  }, [rows])

  const groups = useMemo<MaterialLocationGroup[]>(() => {
    if (!rows) return []
    const map = new Map<string, MaterialLocationGroup>()

    for (const r of rows) {
      const key = `${r.materialId}:${r.locationId}`
      let grp = map.get(key)
      if (!grp) {
        grp = {
          key,
          materialId: r.materialId,
          materialName: r.materialName,
          baseUnit: r.baseUnit,
          locationId: r.locationId,
          locationName: r.locationName,
          minStock: r.minStock,
          low: r.low,
          totalOnHandMilli: 0n,
          totalValueCentimes: null,
          hasExpired: false,
          hasExpiringSoon: false,
          lots: [],
        }
        map.set(key, grp)
      }

      grp.lots.push(r)
      const onHandMilli = BigInt(Math.round(Number(r.onHand) * 1000))
      grp.totalOnHandMilli += onHandMilli

      if (r.value !== null) {
        try {
          const valCentimes = BigInt(r.value)
          grp.totalValueCentimes = (grp.totalValueCentimes ?? 0n) + valCentimes
        } catch {
          // ignore
        }
      }

      if (r.expired) grp.hasExpired = true
      if (r.expiringSoon) grp.hasExpiringSoon = true
      if (r.low) grp.low = true
    }

    return Array.from(map.values())
  }, [rows])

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

  const colSpan = hasValueColumn ? 6 : 5

  return (
    <div className="space-y-4">
      {/* Filters Toolbar */}
      <Card className="p-4">
        <div className="flex flex-wrap items-center gap-4">
          <div className="w-56 space-y-1">
            <Label htmlFor="material-filter" className="text-xs text-muted-foreground">
              {t("stock.balances.filterMaterial")}
            </Label>
            <Select
              items={materialFilterItems}
              value={materialFilter}
              onValueChange={(val) => setMaterialFilter(val ? String(val) : "")}
            >
              <SelectTrigger id="material-filter" className="w-full">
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
            <Label htmlFor="location-filter" className="text-xs text-muted-foreground">
              {t("stock.balances.filterLocation")}
            </Label>
            <Select
              items={locationFilterItems}
              value={locationFilter}
              onValueChange={(val) => setLocationFilter(val ? String(val) : "")}
            >
              <SelectTrigger id="location-filter" className="w-full">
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

          <div className="flex items-center gap-2 pt-5">
            <Switch
              id="low-only-switch"
              checked={lowOnly}
              onCheckedChange={setLowOnly}
            />
            <Label htmlFor="low-only-switch" className="cursor-pointer text-sm font-medium">
              {t("stock.balances.lowOnly")}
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
                <TableHead className="w-10">
                  <span className="sr-only">Expand</span>
                </TableHead>
                <TableHead>{t("stock.columns.material")}</TableHead>
                <TableHead>{t("stock.columns.location")}</TableHead>
                <TableHead className="text-end">{t("stock.columns.onHand")}</TableHead>
                {hasValueColumn && (
                  <TableHead className="text-end">{t("stock.columns.value")}</TableHead>
                )}
                <TableHead className="text-center">{t("stock.columns.status")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows === null ? (
                <TableRow>
                  <TableCell colSpan={colSpan} className="h-24 animate-pulse text-center">
                    <span className="text-sm text-muted-foreground">...</span>
                  </TableCell>
                </TableRow>
              ) : groups.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={colSpan}
                    className="h-24 text-center text-muted-foreground"
                  >
                    {t("stock.balances.empty")}
                  </TableCell>
                </TableRow>
              ) : (
                groups.map((grp) => {
                  const isExpanded = expandedKeys.has(grp.key)
                  const totalOnHandStr = (Number(grp.totalOnHandMilli) / 1000).toString()

                  return (
                    <Fragment key={grp.key}>
                      <TableRow
                        className="cursor-pointer hover:bg-muted/50 font-medium"
                        onClick={() => toggleExpand(grp.key)}
                      >
                        <TableCell className="w-10 p-2 text-center">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="size-6 p-0"
                            onClick={(e) => {
                              e.stopPropagation()
                              toggleExpand(grp.key)
                            }}
                          >
                            {isExpanded ? (
                              <ChevronDown className="size-4" />
                            ) : (
                              <ChevronRight className="size-4 rtl:rotate-180" />
                            )}
                          </Button>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <span>{grp.materialName}</span>
                            <span className="text-xs text-muted-foreground">
                              ({grp.lots.length > 1
                                ? t("stock.balances.lotsCount", { count: grp.lots.length })
                                : t("stock.balances.oneLot")})
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {grp.locationName}
                        </TableCell>
                        <TableCell className="text-end font-semibold">
                          {formatQuantity(totalOnHandStr, grp.baseUnit, locale, weightUnit)}
                        </TableCell>
                        {hasValueColumn && (
                          <TableCell className="text-end font-semibold">
                            {formatStockPrice(grp.totalValueCentimes, locale)}
                          </TableCell>
                        )}
                        <TableCell className="text-center">
                          <div className="flex items-center justify-center gap-1.5 flex-wrap">
                            {grp.low && (
                              <Badge variant="destructive">
                                {t("stock.badges.low")}
                              </Badge>
                            )}
                            {grp.hasExpired && (
                              <Badge variant="destructive">
                                {t("stock.badges.expired")}
                              </Badge>
                            )}
                            {!grp.hasExpired && grp.hasExpiringSoon && (
                              <Badge
                                variant="outline"
                                className="border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-400"
                              >
                                {t("stock.badges.expiringSoon")}
                              </Badge>
                            )}
                            {!grp.low && !grp.hasExpired && !grp.hasExpiringSoon && (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>

                      {/* Expandable Lot Sub-Rows as direct siblings */}
                      {isExpanded &&
                        grp.lots.map((lot) => (
                          <TableRow
                            key={lot.lotId}
                            className="bg-muted/20 text-xs text-muted-foreground"
                          >
                            <TableCell className="w-10" />
                            <TableCell className="ps-8">
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-foreground font-medium">
                                  {lot.lotCode}
                                </span>
                                {lot.isAuto && (
                                  <Badge variant="secondary" className="text-[10px] py-0 px-1">
                                    {t("stock.badges.auto")}
                                  </Badge>
                                )}
                              </div>
                            </TableCell>
                            <TableCell>
                              {lot.expiryDate ? (
                                <span>
                                  {t("stock.columns.expiryDate")}: {lot.expiryDate}
                                </span>
                              ) : (
                                "—"
                              )}
                            </TableCell>
                            <TableCell className="text-end font-medium text-foreground">
                              {formatQuantity(lot.onHand, grp.baseUnit, locale, weightUnit)}
                            </TableCell>
                            {hasValueColumn && (
                              <TableCell className="text-end">
                                {formatStockPrice(lot.value, locale)}
                              </TableCell>
                            )}
                            <TableCell className="text-center">
                              {lot.expired ? (
                                <Badge variant="destructive" className="text-[10px] py-0 px-1">
                                  {t("stock.badges.expired")}
                                </Badge>
                              ) : lot.expiringSoon ? (
                                <Badge
                                  variant="outline"
                                  className="text-[10px] py-0 px-1 border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-400"
                                >
                                  {t("stock.badges.expiringSoon")}
                                </Badge>
                              ) : (
                                "—"
                              )}
                            </TableCell>
                          </TableRow>
                        ))}
                    </Fragment>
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
