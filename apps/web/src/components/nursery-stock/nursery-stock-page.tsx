import { useCallback, useEffect, useState } from "react"
import {
  AlertCircle,
  AlertOctagon,
  ArrowRightLeft,
  RotateCcw,
  Sliders,
  Trees,
  Undo2,
} from "lucide-react"
import { Link } from "@tanstack/react-router"

import { Badge } from "@workspace/ui/components/badge"
import { Button, buttonVariants } from "@workspace/ui/components/button"
import { Card, CardContent } from "@workspace/ui/components/card"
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
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@workspace/ui/components/tabs"
import { can, NURSERY_MOVEMENT_TYPES  } from "@workspace/domain"
import type {NurseryMovementType} from "@workspace/domain";
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { formatStockNumber } from "@/components/stock/quantity-format"
import { rejectionKey } from "@/lib/call-action"
import {
  getNurseryStockOptionsFn,
  listNurseryMovementsFn,
  listNurseryStockFn
  
  
} from "@/server/quality"
import type {NurseryMovementRowDto, NurseryStockRowDto} from "@/server/quality";
import { AdjustDialog } from "./adjust-dialog"
import { LossDialog } from "./loss-dialog"
import { ReverseDialog } from "./reverse-dialog"
import { TransferDialog } from "./transfer-dialog"

const KNOWN_LOSS_CAUSES = new Set<string>([
  "disease",
  "drought",
  "pests",
  "damage",
  "other",
  "closing",
])

export function NurseryStockPage({
  permissions = [],
}: {
  permissions?: readonly string[]
}) {
  const { t, locale } = useI18n()
  const canApprove = can(permissions, "batch.approve")

  const [activeTab, setActiveTab] = useState<"stock" | "movements">("stock")

  // Options
  const [locations, setLocations] = useState<Array<{ id: string; name: string }>>([])
  const [species, setSpecies] = useState<
    Array<{ id: string; nameFr: string; nameAr: string }>
  >([])

  // Stock state & filters
  const [stockRows, setStockRows] = useState<NurseryStockRowDto[]>([])
  const [stockLoading, setStockLoading] = useState(true)
  const [stockError, setStockError] = useState<MessageKey | null>(null)
  const [stockSpeciesFilter, setStockSpeciesFilter] = useState("all")
  const [stockLocationFilter, setStockLocationFilter] = useState("all")

  // Movements state & filters
  const [movements, setMovements] = useState<NurseryMovementRowDto[]>([])
  const [movementsLoading, setMovementsLoading] = useState(false)
  const [movementsError, setMovementsError] = useState<MessageKey | null>(null)
  const [movementTypeFilter, setMovementTypeFilter] = useState("all")
  const [movementLocationFilter, setMovementLocationFilter] = useState("all")
  const [movementDateFrom, setMovementDateFrom] = useState("")
  const [movementDateTo, setMovementDateTo] = useState("")

  // Action Dialog Targets
  const [transferTarget, setTransferTarget] = useState<NurseryStockRowDto | null>(null)
  const [lossTarget, setLossTarget] = useState<NurseryStockRowDto | null>(null)
  const [adjustTarget, setAdjustTarget] = useState<NurseryStockRowDto | null>(null)
  const [reverseTarget, setReverseTarget] = useState<NurseryMovementRowDto | null>(null)

  const loadOptions = useCallback(async () => {
    try {
      const res = await getNurseryStockOptionsFn()
      setLocations(res.locations.map((l: { id: string; name: string }) => ({ id: l.id, name: l.name })))
      setSpecies(res.species.map((s: { id: string; nameFr: string; nameAr: string }) => ({ id: s.id, nameFr: s.nameFr, nameAr: s.nameAr })))
    } catch (err) {
      setStockError(rejectionKey(err))
    }
  }, [])

  const loadStock = useCallback(async () => {
    setStockLoading(true)
    setStockError(null)
    try {
      const filter: { speciesId?: string; locationId?: string } = {}
      if (stockSpeciesFilter !== "all") filter.speciesId = stockSpeciesFilter
      if (stockLocationFilter !== "all") filter.locationId = stockLocationFilter
      const res = await listNurseryStockFn({ data: { filter } })
      setStockRows(res)
    } catch (err) {
      setStockError(rejectionKey(err))
    } finally {
      setStockLoading(false)
    }
  }, [stockSpeciesFilter, stockLocationFilter])

  const loadMovements = useCallback(async () => {
    setMovementsLoading(true)
    setMovementsError(null)
    try {
      const filter: {
        type?: NurseryMovementType
        locationId?: string
        fromDate?: string
        toDate?: string
      } = {}
      if (movementTypeFilter !== "all") {
        filter.type = movementTypeFilter as NurseryMovementType
      }
      if (movementLocationFilter !== "all") {
        filter.locationId = movementLocationFilter
      }
      if (movementDateFrom) filter.fromDate = movementDateFrom
      if (movementDateTo) filter.toDate = movementDateTo

      const res = await listNurseryMovementsFn({ data: { filter } })
      setMovements(res)
    } catch (err) {
      setMovementsError(rejectionKey(err))
    } finally {
      setMovementsLoading(false)
    }
  }, [movementTypeFilter, movementLocationFilter, movementDateFrom, movementDateTo])

  useEffect(() => {
    void loadOptions()
  }, [loadOptions])

  useEffect(() => {
    if (activeTab === "stock") {
      void loadStock()
    } else {
      void loadMovements()
    }
  }, [activeTab, loadStock, loadMovements])

  const renderMovementTypeBadge = (type: string) => {
    switch (type) {
      case "transfer_out":
      case "transfer_in":
        return (
          <Badge className="bg-sky-600 text-white dark:bg-sky-600 dark:text-white">
            {t(`nurseryStock.types.${type}` as MessageKey)}
          </Badge>
        )
      case "loss":
        return <Badge variant="destructive">{t(`nurseryStock.types.${type}` as MessageKey)}</Badge>
      case "adjustment":
        return (
          <Badge className="bg-amber-600 text-white dark:bg-amber-600 dark:text-white">
            {t(`nurseryStock.types.${type}` as MessageKey)}
          </Badge>
        )
      case "ready_in":
        return (
          <Badge className="bg-emerald-600 text-white dark:bg-emerald-600 dark:text-white">
            {t(`nurseryStock.types.${type}` as MessageKey)}
          </Badge>
        )
      case "reversal":
        return (
          <Badge variant="outline" className="text-orange-600 border-orange-400">
            {t(`nurseryStock.types.${type}` as MessageKey)}
          </Badge>
        )
      default:
        return <Badge variant="outline">{type}</Badge>
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b pb-4">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
            <Trees className="size-5" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">
              {t("nurseryStock.title")}
            </h1>
            <p className="text-sm text-muted-foreground">
              {t("nurseryStock.subtitle")}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={activeTab === "stock" ? stockLoading : movementsLoading}
            onClick={() => {
              if (activeTab === "stock") void loadStock()
              else void loadMovements()
            }}
          >
            <RotateCcw
              className={`me-1.5 size-4 ${
                (activeTab === "stock" ? stockLoading : movementsLoading) ? "animate-spin" : ""
              }`}
            />
            {t("care.tasks.actions.refresh")}
          </Button>
        </div>
      </div>

      <Tabs
        value={activeTab}
        onValueChange={(val: string | null) => setActiveTab((val ?? "stock") as "stock" | "movements")}
        className="w-full space-y-4"
      >
        <TabsList>
          <TabsTrigger value="stock">{t("nurseryStock.tabs.stock")}</TabsTrigger>
          <TabsTrigger value="movements">{t("nurseryStock.tabs.movements")}</TabsTrigger>
        </TabsList>

        {/* ------------------------------------------------------------------ */}
        {/* STOCK DISPONIBLE TAB */}
        {/* ------------------------------------------------------------------ */}
        <TabsContent value="stock" className="space-y-4">
          {/* Filters */}
          <Card className="p-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">{t("nurseryStock.filters.species")}</Label>
                <Select
                  value={stockSpeciesFilter}
                  onValueChange={(val: string | null) => setStockSpeciesFilter(val ? String(val) : "all")}
                >
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue placeholder={t("nurseryStock.filters.allSpecies")}>
                      {stockSpeciesFilter === "all"
                        ? t("nurseryStock.filters.allSpecies")
                        : locale === "ar"
                          ? species.find((sp) => sp.id === stockSpeciesFilter)?.nameAr ??
                            t("nurseryStock.filters.allSpecies")
                          : species.find((sp) => sp.id === stockSpeciesFilter)?.nameFr ??
                            t("nurseryStock.filters.allSpecies")}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t("nurseryStock.filters.allSpecies")}</SelectItem>
                    {species.map((sp) => (
                      <SelectItem key={sp.id} value={sp.id}>
                        {locale === "ar" ? sp.nameAr : sp.nameFr}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label className="text-xs">{t("nurseryStock.filters.location")}</Label>
                <Select
                  value={stockLocationFilter}
                  onValueChange={(val: string | null) => setStockLocationFilter(val ? String(val) : "all")}
                >
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue placeholder={t("nurseryStock.filters.allLocations")}>
                      {stockLocationFilter === "all"
                        ? t("nurseryStock.filters.allLocations")
                        : locations.find((loc) => loc.id === stockLocationFilter)?.name ??
                          t("nurseryStock.filters.allLocations")}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t("nurseryStock.filters.allLocations")}</SelectItem>
                    {locations.map((loc) => (
                      <SelectItem key={loc.id} value={loc.id}>
                        {loc.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </Card>

          {stockError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
            >
              <AlertCircle className="size-4 shrink-0" />
              <span>{t(stockError)}</span>
            </div>
          )}

          <Card>
            <CardContent className="p-0">
              {stockLoading ? (
                <div className="p-8 text-center text-sm text-muted-foreground animate-pulse">
                  ...
                </div>
              ) : (() => {
                const visibleStockRows = stockRows.filter(
                  (row) => !(row.onHand === 0 && row.batchStatus === "closed")
                )
                if (visibleStockRows.length === 0) {
                  return (
                    <div className="p-8 text-center text-sm text-muted-foreground">
                      {t("nurseryStock.emptyStock")}
                    </div>
                  )
                }
                return (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t("nurseryStock.columns.species")}</TableHead>
                        <TableHead>{t("nurseryStock.columns.batch")}</TableHead>
                        <TableHead>{t("nurseryStock.columns.location")}</TableHead>
                        <TableHead className="text-end">{t("nurseryStock.columns.onHand")}</TableHead>
                        <TableHead className="text-end">{t("nurseryStock.columns.reserved")}</TableHead>
                        <TableHead className="text-end">{t("nurseryStock.columns.available")}</TableHead>
                        <TableHead className="text-end"></TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {visibleStockRows.map((row) => {
                        const speciesName = locale === "ar" ? row.speciesNameAr : row.speciesNameFr
                        return (
                          <TableRow key={row.id}>
                            <TableCell className="font-medium">{speciesName}</TableCell>
                            <TableCell>
                              <Link
                                to="/production/batches/$id"
                                params={{ id: row.batchId }}
                                className={buttonVariants({ variant: "link", size: "sm" })}
                              >
                                <span className="font-mono font-semibold">{row.batchNumber}</span>
                              </Link>
                            </TableCell>
                            <TableCell className="text-muted-foreground">
                              {row.locationName}
                            </TableCell>
                            <TableCell className="text-end font-mono">
                              {formatStockNumber(row.onHand, locale)}
                            </TableCell>
                            <TableCell className="text-end font-mono text-amber-600">
                              {formatStockNumber(row.reserved, locale)}
                            </TableCell>
                            <TableCell className="text-end font-mono font-semibold text-emerald-600">
                              {formatStockNumber(row.available, locale)}
                            </TableCell>
                            <TableCell className="text-end whitespace-nowrap">
                              {canApprove && row.batchStatus === "ready" && (
                                <div className="flex items-center justify-end gap-1">
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-7 px-2 text-xs"
                                    disabled={row.available <= 0}
                                    onClick={() => setTransferTarget(row)}
                                  >
                                    <ArrowRightLeft className="me-1 size-3" />
                                    {t("nurseryStock.actions.transfer")}
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-7 px-2 text-xs text-destructive hover:bg-destructive/10"
                                    disabled={row.available <= 0}
                                    onClick={() => setLossTarget(row)}
                                  >
                                    <AlertOctagon className="me-1 size-3" />
                                    {t("nurseryStock.actions.loss")}
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="h-7 px-2 text-xs"
                                    onClick={() => setAdjustTarget(row)}
                                  >
                                    <Sliders className="me-1 size-3" />
                                    {t("nurseryStock.actions.adjustment")}
                                  </Button>
                                </div>
                              )}
                            </TableCell>
                          </TableRow>
                        )
                      })}
                    </TableBody>
                  </Table>
                )
              })()}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ------------------------------------------------------------------ */}
        {/* MOUVEMENTS TAB */}
        {/* ------------------------------------------------------------------ */}
        <TabsContent value="movements" className="space-y-4">
          {/* Filters */}
          <Card className="p-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">{t("nurseryStock.filters.type")}</Label>
                <Select
                  value={movementTypeFilter}
                  onValueChange={(val: string | null) => setMovementTypeFilter(val ? String(val) : "all")}
                >
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue placeholder={t("nurseryStock.filters.allTypes")}>
                      {movementTypeFilter === "all"
                        ? t("nurseryStock.filters.allTypes")
                        : t(`nurseryStock.types.${movementTypeFilter}` as MessageKey)}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t("nurseryStock.filters.allTypes")}</SelectItem>
                    {NURSERY_MOVEMENT_TYPES.map((type) => (
                      <SelectItem key={type} value={type}>
                        {t(`nurseryStock.types.${type}` as MessageKey)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label className="text-xs">{t("nurseryStock.filters.location")}</Label>
                <Select
                  value={movementLocationFilter}
                  onValueChange={(val: string | null) => setMovementLocationFilter(val ? String(val) : "all")}
                >
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue placeholder={t("nurseryStock.filters.allLocations")}>
                      {movementLocationFilter === "all"
                        ? t("nurseryStock.filters.allLocations")
                        : locations.find((loc) => loc.id === movementLocationFilter)?.name ??
                          t("nurseryStock.filters.allLocations")}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t("nurseryStock.filters.allLocations")}</SelectItem>
                    {locations.map((loc) => (
                      <SelectItem key={loc.id} value={loc.id}>
                        {loc.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label className="text-xs">{t("nurseryStock.filters.from")}</Label>
                <Input
                  type="date"
                  className="h-8 text-xs"
                  value={movementDateFrom}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => setMovementDateFrom(e.target.value)}
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs">{t("nurseryStock.filters.to")}</Label>
                <Input
                  type="date"
                  className="h-8 text-xs"
                  value={movementDateTo}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => setMovementDateTo(e.target.value)}
                />
              </div>
            </div>
          </Card>

          {movementsError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
            >
              <AlertCircle className="size-4 shrink-0" />
              <span>{t(movementsError)}</span>
            </div>
          )}

          <Card>
            <CardContent className="p-0">
              {movementsLoading ? (
                <div className="p-8 text-center text-sm text-muted-foreground animate-pulse">
                  ...
                </div>
              ) : movements.length === 0 ? (
                <div className="p-8 text-center text-sm text-muted-foreground">
                  {t("nurseryStock.emptyMovements")}
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("nurseryStock.columns.date")}</TableHead>
                      <TableHead>{t("nurseryStock.columns.type")}</TableHead>
                      <TableHead>{t("nurseryStock.columns.batch")}</TableHead>
                      <TableHead>{t("nurseryStock.columns.location")}</TableHead>
                      <TableHead className="text-end">{t("nurseryStock.columns.qty")}</TableHead>
                      <TableHead>{t("nurseryStock.columns.reason")}</TableHead>
                      <TableHead>{t("nurseryStock.columns.status")}</TableHead>
                      <TableHead className="text-end"></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(() => {
                      const reversedIds = new Set(
                        movements.map((m) => m.reversesId).filter((id): id is string => Boolean(id))
                      )
                      return movements.map((row) => {
                        const isNegative = row.qty < 0
                        const isPositive = row.qty > 0
                        const isReversed = reversedIds.has(row.id)
                        const isReversal = row.type === "reversal" || Boolean(row.reversesId)
                        const isClosing = row.refType === "batch" || row.reason === "closing"
                        const canReverse =
                          canApprove &&
                          !isClosing &&
                          !isReversal &&
                          !isReversed

                        const displayReason = (() => {
                          if (!row.reason) return "—"
                          if (row.type === "loss" && KNOWN_LOSS_CAUSES.has(row.reason)) {
                            return t(`quality.lossCauses.${row.reason}` as MessageKey)
                          }
                          return row.reason
                        })()

                        return (
                          <TableRow
                            key={row.id}
                            className={isReversed ? "opacity-60 bg-muted/20" : ""}
                          >
                            <TableCell className="font-mono text-xs whitespace-nowrap">
                              {row.postedAt.slice(0, 16).replace("T", " ")}
                            </TableCell>
                            <TableCell>{renderMovementTypeBadge(row.type)}</TableCell>
                            <TableCell>
                              <Link
                                to="/production/batches/$id"
                                params={{ id: row.batchId }}
                                className={buttonVariants({ variant: "link", size: "sm" })}
                              >
                                <span className="font-mono font-semibold">{row.batchNumber}</span>
                              </Link>
                            </TableCell>
                            <TableCell className="text-muted-foreground">
                              {row.locationName}
                            </TableCell>
                            <TableCell
                              className={`text-end font-mono font-medium ${
                                isPositive
                                  ? "text-emerald-600"
                                  : isNegative
                                    ? "text-destructive"
                                    : ""
                              }`}
                            >
                              {isPositive ? `+${formatStockNumber(row.qty, locale)}` : formatStockNumber(row.qty, locale)}
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground max-w-[200px] truncate">
                              {displayReason}
                            </TableCell>
                            <TableCell>
                              {isReversed && (
                                <Badge variant="outline" className="text-muted-foreground text-[10px]">
                                  {t("nurseryStock.reversed")}
                                </Badge>
                              )}
                            </TableCell>
                            <TableCell className="text-end whitespace-nowrap">
                              {canReverse && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 px-2 text-xs text-amber-600 hover:text-amber-700 hover:bg-amber-500/10"
                                  onClick={() => setReverseTarget(row)}
                                >
                                  <Undo2 className="me-1 size-3" />
                                  {t("nurseryStock.actions.reverse")}
                                </Button>
                              )}
                            </TableCell>
                          </TableRow>
                        )
                      })
                    })()}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Transfer Dialog */}
      <TransferDialog
        open={Boolean(transferTarget)}
        onOpenChange={(op) => {
          if (!op) setTransferTarget(null)
        }}
        target={transferTarget}
        locations={locations}
        onSuccess={() => {
          setTransferTarget(null)
          void loadStock()
        }}
      />

      {/* Loss Dialog */}
      <LossDialog
        open={Boolean(lossTarget)}
        onOpenChange={(op) => {
          if (!op) setLossTarget(null)
        }}
        target={lossTarget}
        onSuccess={() => {
          setLossTarget(null)
          void loadStock()
        }}
      />

      {/* Adjust Dialog */}
      <AdjustDialog
        open={Boolean(adjustTarget)}
        onOpenChange={(op) => {
          if (!op) setAdjustTarget(null)
        }}
        target={adjustTarget}
        onSuccess={() => {
          setAdjustTarget(null)
          void loadStock()
        }}
      />

      {/* Reverse Dialog */}
      <ReverseDialog
        open={Boolean(reverseTarget)}
        onOpenChange={(op) => {
          if (!op) setReverseTarget(null)
        }}
        target={reverseTarget}
        onSuccess={() => {
          setReverseTarget(null)
          void loadMovements()
        }}
      />
    </div>
  )
}
