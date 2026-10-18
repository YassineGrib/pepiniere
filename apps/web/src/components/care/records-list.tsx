import { useCallback, useEffect, useState  } from "react"
import type {FormEvent} from "react";
import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Droplets,
  Eye,
  Filter,
  Package,
  RefreshCw,
  Trash2,
  Users,
} from "lucide-react"

import { Badge } from "@workspace/ui/components/badge"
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
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@workspace/ui/components/sheet"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"
import { Textarea } from "@workspace/ui/components/textarea"
import {
  CARE_STEP_TYPES
  
} from "@workspace/domain"
import type {CareStepType} from "@workspace/domain";
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import {
  formatStockNumber,
  formatStockPrice,
} from "@/components/stock/quantity-format"
import { formatCareDate } from "./format-date"
import {
  cancelCareRecordFn,
  getCareRecordDetail,
  listCareRecordsFn
  
} from "@/server/care"
import type {CareRecordDetailDto} from "@/server/care";

export function RecordsList({
  batchId,
  selectedRecordId: propRecordId,
  onOpenRecordDialog,
}: {
  batchId?: string
  selectedRecordId?: string
  onOpenRecordDialog?: () => void
}) {
  const { t, locale } = useI18n()

  const [records, setRecords] = useState<CareRecordDetailDto[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<MessageKey | null>(null)

  // Filters
  const [filterType, setFilterType] = useState<string>("all")
  const [filterStatus, setFilterStatus] = useState<string>("all")
  const [fromDate, setFromDate] = useState("")
  const [toDate, setToDate] = useState("")

  // Detail Sheet state
  const [activeRecord, setActiveRecord] = useState<CareRecordDetailDto | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)

  // Cancel Dialog state
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false)
  const [cancelReason, setCancelReason] = useState("")
  const [cancelPending, setCancelPending] = useState(false)
  const [cancelError, setCancelError] = useState<string | null>(null)

  const loadRecords = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await listCareRecordsFn({
        data: {
          batchId,
          type: filterType !== "all" ? (filterType as CareStepType) : undefined,
          status:
            filterStatus === "posted" || filterStatus === "cancelled"
              ? filterStatus
              : undefined,
          fromDate: fromDate || undefined,
          toDate: toDate || undefined,
        },
      })
      setRecords(res.records)
    } catch (err) {
      setError(err instanceof Error ? (err.message as MessageKey) : "errors.unexpected")
    } finally {
      setLoading(false)
    }
  }, [batchId, filterType, filterStatus, fromDate, toDate])

  useEffect(() => {
    void loadRecords()
  }, [loadRecords])

  // Open detail if propRecordId is provided
  useEffect(() => {
    if (propRecordId) {
      setDetailLoading(true)
      getCareRecordDetail({ data: { id: propRecordId } })
        .then((res) => setActiveRecord(res.detail))
        .catch((err) => setDetailError(err instanceof Error ? err.message : "errors.unexpected"))
        .finally(() => setDetailLoading(false))
    }
  }, [propRecordId])

  // Handle open detail sheet
  const handleOpenDetail = async (recordId: string) => {
    setDetailLoading(true)
    setDetailError(null)
    try {
      const res = await getCareRecordDetail({ data: { id: recordId } })
      setActiveRecord(res.detail)
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : t("errors.unexpected"))
    } finally {
      setDetailLoading(false)
    }
  }

  // Cancel care record submit
  const handleCancelSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!activeRecord || !cancelReason.trim()) return
    setCancelPending(true)
    setCancelError(null)

    try {
      const res = await cancelCareRecordFn({
        data: {
          id: activeRecord.id,
          reason: cancelReason.trim(),
        },
      })

      if (!res.ok) {
        setCancelError(res.error.key)
        return
      }

      setCancelDialogOpen(false)
      setCancelReason("")
      // Reload active record details
      const updated = await getCareRecordDetail({ data: { id: activeRecord.id } })
      setActiveRecord(updated.detail)
      void loadRecords()
    } catch (err) {
      setCancelError(err instanceof Error ? err.message : "errors.unexpected")
    } finally {
      setCancelPending(false)
    }
  }

  return (
    <div className="space-y-4">
      {/* Filters Bar */}
      <Card className="p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Filter className="size-3.5" />
            <span>{t("care.records.filters.type")} :</span>
          </div>

          {/* Type Filter */}
          <Select value={filterType} onValueChange={(val) => setFilterType(val ?? "all")}>
            <SelectTrigger className="w-[170px] h-8 text-xs">
              <SelectValue placeholder={t("care.records.filters.type")}>
                {filterType === "all"
                  ? t("care.records.filters.type")
                  : t(`care.types.${filterType}` as MessageKey)}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("care.records.filters.type")}</SelectItem>
              {CARE_STEP_TYPES.map((st) => (
                <SelectItem key={st} value={st}>
                  {t(`care.types.${st}` as MessageKey)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Status Filter */}
          <Select value={filterStatus} onValueChange={(val) => setFilterStatus(val ?? "all")}>
            <SelectTrigger className="w-[160px] h-8 text-xs">
              <SelectValue placeholder={t("care.records.filters.status")}>
                {filterStatus === "all"
                  ? t("care.records.filters.status")
                  : filterStatus === "posted"
                    ? t("care.records.postedBadge")
                    : filterStatus === "cancelled"
                      ? t("care.records.cancelledBadge")
                      : t("care.records.filters.status")}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("care.records.filters.status")}</SelectItem>
              <SelectItem value="posted">{t("care.records.postedBadge")}</SelectItem>
              <SelectItem value="cancelled">{t("care.records.cancelledBadge")}</SelectItem>
            </SelectContent>
          </Select>

          {/* Date range */}
          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-muted-foreground">{t("care.records.filters.from")}</span>
            <Input
              type="date"
              className="w-[130px] h-8 text-xs"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
            />
            <span className="text-muted-foreground">{t("care.records.filters.to")}</span>
            <Input
              type="date"
              className="w-[130px] h-8 text-xs"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
            />
          </div>

          <div className="ms-auto flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 text-xs"
              onClick={() => void loadRecords()}
              disabled={loading}
            >
              <RefreshCw className={`me-1.5 size-3.5 ${loading ? "animate-spin" : ""}`} />
              {t("care.tasks.actions.refresh")}
            </Button>
          </div>
        </div>
      </Card>

      {/* Error notice */}
      {error && (
        <Card className="p-4 border-destructive/30 bg-destructive/10 text-destructive flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm">
            <AlertCircle className="size-4 shrink-0" />
            <span>{t(error)}</span>
          </div>
          <Button variant="outline" size="sm" onClick={() => void loadRecords()}>
            {t("care.tasks.actions.refresh")}
          </Button>
        </Card>
      )}

      {/* Records Table */}
      <Card className="p-0 overflow-hidden">
        {loading && records.length === 0 ? (
          <div className="p-12 text-center text-sm text-muted-foreground">
            <RefreshCw className="size-5 animate-spin mx-auto mb-2 opacity-50" />
            <span>{t("care.tasks.actions.refresh")}...</span>
          </div>
        ) : records.length === 0 ? (
          <div className="p-12 text-center text-sm text-muted-foreground space-y-3">
            <Calendar className="size-8 mx-auto opacity-30" />
            <p className="font-medium">{t("care.records.empty")}</p>
            {onOpenRecordDialog && (
              <Button size="sm" variant="outline" onClick={onOpenRecordDialog}>
                {t("care.tasks.actions.record")}
              </Button>
            )}
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-[120px]">{t("care.records.columns.date")}</TableHead>
                <TableHead className="w-[130px]">{t("care.records.columns.type")}</TableHead>
                <TableHead>{t("care.records.columns.batches")}</TableHead>
                <TableHead className="w-[100px] text-end">{t("care.records.columns.water")}</TableHead>
                <TableHead>{t("care.records.columns.materials")}</TableHead>
                <TableHead className="w-[100px] text-end">{t("care.records.columns.workers")}</TableHead>
                <TableHead className="w-[110px]">{t("care.records.columns.status")}</TableHead>
                <TableHead className="w-[80px] text-end"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {records.map((rec) => {
                const isCancelled = rec.status === "cancelled"
                return (
                  <TableRow
                    key={rec.id}
                    className={`cursor-pointer hover:bg-muted/50 ${isCancelled ? "opacity-60" : ""}`}
                    onClick={() => void handleOpenDetail(rec.id)}
                  >
                    {/* Date */}
                    <TableCell className="font-mono text-xs font-medium">
                      {formatCareDate(rec.recordDate, locale)}
                    </TableCell>

                    {/* Type */}
                    <TableCell className="text-xs">
                      <Badge variant="secondary">
                        {t(`care.types.${rec.type}` as MessageKey)}
                      </Badge>
                    </TableCell>

                    {/* Batches */}
                    <TableCell className="text-xs">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {rec.batches.map((b) => (
                          <Badge key={b.batchId} variant="outline" className="font-mono text-[11px] py-0">
                            {b.batchNumber}
                          </Badge>
                        ))}
                      </div>
                    </TableCell>

                    {/* Water */}
                    <TableCell className="text-xs font-mono text-end">
                      {rec.waterLitres ? (
                        <span className="text-sky-600 dark:text-sky-400">
                          {formatStockNumber(Number(rec.waterLitres), locale)} L
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>

                    {/* Materials Summary */}
                    <TableCell className="text-xs text-muted-foreground">
                      {rec.materials.length === 0 ? (
                        "—"
                      ) : rec.materials.length === 1 ? (
                        `${rec.materials[0]?.materialName} (${formatStockNumber(Number(rec.materials[0]?.qty), locale)} ${rec.materials[0]?.baseUnit})`
                      ) : (
                        <span>
                          {rec.materials.length === 1
                            ? t("care.records.materialsCountOne", { count: 1 })
                            : t("care.records.materialsCountOther", { count: rec.materials.length })}
                        </span>
                      )}
                    </TableCell>

                    {/* Workers Count */}
                    <TableCell className="text-xs text-end font-mono">
                      {rec.labor.length > 0 ? (
                        <span>{rec.labor.length}</span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>

                    {/* Status */}
                    <TableCell className="text-xs">
                      {rec.status === "posted" ? (
                        <Badge variant="outline" className="text-emerald-700 border-emerald-300 dark:text-emerald-400">
                          {t("care.records.postedBadge")}
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-muted-foreground">
                          {t("care.records.cancelledBadge")}
                        </Badge>
                      )}
                    </TableCell>

                    {/* Detail Button */}
                    <TableCell className="text-end">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="size-7"
                        onClick={(e) => {
                          e.stopPropagation()
                          void handleOpenDetail(rec.id)
                        }}
                      >
                        <Eye className="size-3.5 text-muted-foreground" />
                      </Button>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
      </Card>

      {/* Detail Sheet / Drawer */}
      <Sheet
        open={Boolean(activeRecord || detailLoading || detailError)}
        onOpenChange={(open) => {
          if (!open) {
            setActiveRecord(null)
            setDetailError(null)
          }
        }}
      >
        <SheetContent className="w-full sm:max-w-xl overflow-y-auto">
          {detailLoading ? (
            <div className="flex h-64 flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
              <RefreshCw className="size-5 animate-spin" />
              <span>{t("care.tasks.actions.refresh")}...</span>
            </div>
          ) : detailError ? (
            <div className="p-4 space-y-3">
              <div
                role="alert"
                className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive"
              >
                <AlertCircle className="size-4 shrink-0" />
                <span>{detailError}</span>
              </div>
            </div>
          ) : activeRecord && (
            <div className="space-y-6">
              <SheetHeader>
                <div className="flex items-center gap-2">
                  <Badge variant="secondary" className="text-xs">
                    {t(`care.types.${activeRecord.type}` as MessageKey)}
                  </Badge>
                  {activeRecord.status === "posted" ? (
                    <Badge variant="outline" className="text-emerald-700 border-emerald-300">
                      {t("care.records.postedBadge")}
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="text-muted-foreground">
                      {t("care.records.cancelledBadge")}
                    </Badge>
                  )}
                </div>
                <SheetTitle className="text-lg font-bold">
                  {t("care.records.detailTitle")}
                </SheetTitle>
                <SheetDescription className="font-mono text-xs">
                  {formatCareDate(activeRecord.recordDate, locale)} • ID: {activeRecord.id}
                </SheetDescription>
              </SheetHeader>

              {/* Cancel reason banner if cancelled */}
              {activeRecord.status === "cancelled" && activeRecord.cancelReason && (
                <div
                  role="alert"
                  className="p-3 rounded-lg border border-destructive/30 bg-destructive/10 text-xs text-destructive space-y-1"
                >
                  <span className="font-semibold">{t("care.records.cancelledBadge")} :</span>
                  <p>{activeRecord.cancelReason}</p>
                </div>
              )}

              {/* Section 1: Batches & Shares */}
              <Card className="p-4 space-y-3">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {t("care.records.sharesTitle")} ({activeRecord.batches.length})
                </h4>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("care.records.columns.batches")}</TableHead>
                      <TableHead className="text-end">{t("care.records.sachets")}</TableHead>
                      <TableHead className="text-end">{t("care.records.share")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {activeRecord.batches.map((b) => (
                      <TableRow key={b.batchId}>
                        <TableCell className="font-medium text-xs">
                          <span className="font-mono">{b.batchNumber}</span>
                          <span className="text-[11px] text-muted-foreground block">
                            {b.speciesName}
                          </span>
                        </TableCell>
                        <TableCell className="text-end font-mono text-xs">
                          {formatStockNumber(b.sachets, locale)}
                        </TableCell>
                        <TableCell className="text-end font-mono text-xs font-bold text-primary">
                          {formatStockNumber(b.sharePct, locale)} %
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Card>

              {/* Section 2: Consumed Materials */}
              <Card className="p-4 space-y-3">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <Package className="size-3.5" />
                  {t("care.records.materialsTitle")} ({activeRecord.materials.length})
                </h4>
                {activeRecord.materials.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-1">
                    {t("care.records.noMaterials")}
                  </p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t("care.recordDialog.material")}</TableHead>
                        <TableHead>{t("care.recordDialog.location")}</TableHead>
                        <TableHead>{t("care.recordDialog.lot")}</TableHead>
                        <TableHead className="text-end">{t("care.recordDialog.qty")}</TableHead>
                        {activeRecord.materials.some((m) => m.value !== null) && (
                          <TableHead className="text-end">{t("care.records.columns.value")}</TableHead>
                        )}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {activeRecord.materials.map((m, idx) => (
                        <TableRow key={idx}>
                          <TableCell className="text-xs font-medium">{m.materialName}</TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {m.locationName}
                          </TableCell>
                          <TableCell className="text-xs font-mono">
                            {m.lotCode ?? t("care.recordDialog.fifoLot")}
                          </TableCell>
                          <TableCell className="text-xs font-mono text-end">
                            {formatStockNumber(Number(m.qty), locale)} {m.baseUnit}
                          </TableCell>
                          {m.value !== null && (
                            <TableCell className="text-xs font-mono text-end text-muted-foreground">
                              {formatStockPrice(m.value, locale)}
                            </TableCell>
                          )}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </Card>

              {/* Section 3: Water Volume */}
              {activeRecord.waterLitres && (
                <Card className="p-4 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Droplets className="size-4 text-sky-500" />
                    <span className="text-xs font-medium">{t("care.records.waterTitle")}</span>
                  </div>
                  <span className="font-mono text-sm font-bold text-sky-600 dark:text-sky-400">
                    {formatStockNumber(Number(activeRecord.waterLitres), locale)} L
                  </span>
                </Card>
              )}

              {/* Section 4: Associated Tasks Done */}
              <Card className="p-4 space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {t("care.records.tasksTitle")} ({activeRecord.tasks.length})
                </h4>
                {activeRecord.tasks.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-1">
                    {t("care.records.noTasks")}
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {activeRecord.tasks.map((tk) => (
                      <div
                        key={tk.id}
                        className="flex items-center justify-between p-2 rounded bg-muted/40 text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <CheckCircle2 className="size-3.5 text-emerald-600" />
                          <span className="font-mono font-medium">{tk.batchNumber}</span>
                          <span className="text-muted-foreground">• {t(`care.types.${tk.type}` as MessageKey)}</span>
                        </div>
                        <span className="font-mono text-muted-foreground">{formatCareDate(tk.dueDate, locale)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              {/* Section 5: Labor Entries */}
              <Card className="p-4 space-y-3">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <Users className="size-3.5" />
                  {t("care.records.laborTitle")} ({activeRecord.labor.length})
                </h4>
                {activeRecord.labor.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-1">
                    {t("care.records.noLabor")}
                  </p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t("wages.labor.columns.worker")}</TableHead>
                        <TableHead>{t("wages.labor.columns.task")}</TableHead>
                        <TableHead className="text-end">{t("wages.labor.columns.produced")}</TableHead>
                        {activeRecord.labor.some((l) => l.amount !== null) && (
                          <TableHead className="text-end">{t("wages.labor.columns.amount")}</TableHead>
                        )}
                        <TableHead className="text-end">{t("wages.labor.columns.status")}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {activeRecord.labor.map((lb) => (
                        <TableRow key={lb.id}>
                          <TableCell className="text-xs font-medium">{lb.employeeName}</TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {t(`wages.tasks.${lb.task}` as MessageKey) || lb.task}
                          </TableCell>
                          <TableCell className="text-xs font-mono text-end">
                            {formatStockNumber(Number(lb.qtyProduced), locale)}
                          </TableCell>
                          {lb.amount !== null && (
                            <TableCell className="text-xs font-mono text-end font-medium">
                              {formatStockPrice(lb.amount, locale)}
                            </TableCell>
                          )}
                          <TableCell className="text-xs text-end">
                            <Badge variant="outline" className="text-[10px] py-0">
                              {t(`wages.laborStatuses.${lb.status}` as MessageKey) || lb.status}
                            </Badge>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </Card>

              {/* Notes */}
              {activeRecord.notes && (
                <div className="text-xs border-t pt-3 space-y-1">
                  <span className="text-muted-foreground font-medium">
                    {t("care.recordDialog.notes")} :
                  </span>
                  <p>{activeRecord.notes}</p>
                </div>
              )}

              {/* Cancel Button */}
              {activeRecord.status === "posted" && (
                <SheetFooter className="border-t pt-4">
                  <Button
                    type="button"
                    variant="destructive"
                    className="w-full"
                    onClick={() => {
                      setCancelDialogOpen(true)
                      setCancelReason("")
                      setCancelError(null)
                    }}
                  >
                    <Trash2 className="me-1.5 size-4" />
                    {t("care.records.cancelRecord")}
                  </Button>
                </SheetFooter>
              )}
            </div>
          )}
        </SheetContent>
      </Sheet>

      {/* Cancel Confirmation Dialog */}
      <Dialog open={cancelDialogOpen} onOpenChange={setCancelDialogOpen}>
        <DialogContent className="max-w-md">
          {activeRecord && (
            <form onSubmit={handleCancelSubmit} className="space-y-4">
              <DialogHeader>
                <DialogTitle className="text-destructive flex items-center gap-2">
                  <AlertTriangle className="size-5" />
                  {t("care.records.cancelDialog.title")}
                </DialogTitle>
                <DialogDescription>
                  {t("care.records.cancelDialog.description")}
                </DialogDescription>
              </DialogHeader>

              {cancelError && (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive"
                >
                  <AlertCircle className="size-4 shrink-0" />
                  <span>{t(cancelError as MessageKey) || cancelError}</span>
                </div>
              )}

              {/* Reversals breakdown list */}
              <div className="p-3 rounded-lg border bg-muted/40 space-y-2 text-xs">
                <span className="font-semibold block">
                  {t("care.records.cancelDialog.reversalsTitle")}
                </span>
                <ul className="list-disc list-inside space-y-1 text-muted-foreground">
                  {activeRecord.materials.length > 0 && (
                    <li>{t("care.records.cancelDialog.stockReversal")}</li>
                  )}
                  {activeRecord.labor.length > 0 && (
                    <li>
                      {activeRecord.labor.length === 1
                        ? t("care.records.cancelDialog.laborCancellationOne", { count: 1 })
                        : t("care.records.cancelDialog.laborCancellationOther", {
                            count: activeRecord.labor.length,
                          })}
                    </li>
                  )}
                  {activeRecord.tasks.length > 0 && (
                    <li>
                      {activeRecord.tasks.length === 1
                        ? t("care.records.cancelDialog.tasksResetOne", { count: 1 })
                        : t("care.records.cancelDialog.tasksResetOther", {
                            count: activeRecord.tasks.length,
                          })}
                    </li>
                  )}
                </ul>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="cancel-care-reason">
                  {t("care.records.cancelDialog.reason")}
                  <span className="text-destructive"> *</span>
                </Label>
                <Textarea
                  id="cancel-care-reason"
                  placeholder={t("care.records.cancelDialog.reasonPlaceholder")}
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  rows={3}
                  required
                />
              </div>

              <DialogFooter className="gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setCancelDialogOpen(false)}
                  disabled={cancelPending}
                >
                  {t("care.records.cancelDialog.cancel")}
                </Button>
                <Button
                  type="submit"
                  variant="destructive"
                  disabled={cancelPending || !cancelReason.trim()}
                >
                  {cancelPending
                    ? t("care.records.cancelDialog.cancelling")
                    : t("care.records.cancelDialog.confirm")}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
