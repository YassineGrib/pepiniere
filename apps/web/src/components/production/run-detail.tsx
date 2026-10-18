import { useCallback, useEffect, useState  } from "react"
import type {FormEvent} from "react";
import { Link } from "@tanstack/react-router"
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Layers,
  RotateCcw,
  Trash2,
  X,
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
import { Label } from "@workspace/ui/components/label"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"
import { Textarea } from "@workspace/ui/components/textarea"
import { can  } from "@workspace/domain"
import type {RunStatus} from "@workspace/domain";
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { callAction, rejectionKey } from "@/lib/call-action"
import {
  formatQuantity,
  formatStockNumber,
  formatStockPrice,
  formatUnitCost,
} from "@/components/stock/quantity-format"
import {
  approveRunFn,
  cancelRunFn,
  getLaborForSource,
  getRunDetail,
  rejectRunFn
  
  
  
} from "@/server/production"
import type {LaborEntryDetailDto, ProductionFormOptions, RunDetailDto} from "@/server/production";
import { processActionResultError } from "./form-errors"

export function RunDetail({
  runId,
  permissions = [],
  formOptions,
}: {
  runId: string
  permissions?: readonly string[]
  formOptions?: ProductionFormOptions
}) {
  const { t, locale } = useI18n()
  const canCreate = can(permissions, "batch.create")
  const canApprove = can(permissions, "batch.approve")

  const weightUnit = formOptions?.weightUnit ?? "ton"

  const [run, setRun] = useState<RunDetailDto | null>(null)
  const [laborEntries, setLaborEntries] = useState<LaborEntryDetailDto[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<MessageKey | null>(null)

  // Action states
  const [actionError, setActionError] = useState<string | null>(null)
  const [isActing, setIsActing] = useState(false)

  // Dialogs
  const [isApproveOpen, setIsApproveOpen] = useState(false)
  const [approveError, setApproveError] = useState<string | null>(null)

  const [isRejectOpen, setIsRejectOpen] = useState(false)
  const [rejectReason, setRejectReason] = useState("")
  const [rejectReasonError, setRejectReasonError] = useState<MessageKey | null>(null)
  const [rejectError, setRejectError] = useState<string | null>(null)
  const [rejectErrorParams, setRejectErrorParams] = useState<Record<string, string | number> | undefined>()

  const [isCancelOpen, setIsCancelOpen] = useState(false)
  const [cancelReason, setCancelReason] = useState("")
  const [cancelReasonError, setCancelReasonError] = useState<MessageKey | null>(null)
  const [cancelError, setCancelError] = useState<string | null>(null)
  const [cancelErrorParams, setCancelErrorParams] = useState<Record<string, string | number> | undefined>()

  const load = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const [res, laborRes] = await Promise.all([
        getRunDetail({ data: { id: runId } }),
        getLaborForSource({ data: { sourceType: "run", sourceId: runId } }),
      ])
      setRun(res.detail)
      setLaborEntries(laborRes.rows)
    } catch (failure) {
      const key = rejectionKey(failure) as MessageKey
      setLoadError(key)
    } finally {
      setLoading(false)
    }
  }, [runId])

  useEffect(() => {
    void load()
  }, [load])

  // Approve action
  async function handleApprove() {
    setIsActing(true)
    setApproveError(null)
    setActionError(null)
    const result = await callAction(() =>
      approveRunFn({
        data: { id: runId },
      })
    )
    setIsActing(false)

    if (!result.ok) {
      const state = processActionResultError(result.error, () => false, t)
      setApproveError(state.bannerError)
      return
    }

    setIsApproveOpen(false)
    void load()
  }

  // Reject action
  async function handleReject(e: FormEvent) {
    e.preventDefault()
    setRejectReasonError(null)
    setRejectError(null)
    setRejectErrorParams(undefined)
    const trimmed = rejectReason.trim()
    if (!trimmed) {
      setRejectReasonError("errors.field.required")
      return
    }
    if (trimmed.length > 200) {
      setRejectReasonError("errors.field.range")
      return
    }

    setIsActing(true)
    setActionError(null)
    const result = await callAction(() =>
      rejectRunFn({
        data: { id: runId, reason: trimmed },
      })
    )
    setIsActing(false)

    if (!result.ok) {
      const state = processActionResultError(
        result.error,
        (field) => field === "reason",
        t
      )
      if (state.fieldErrors.reason) {
        setRejectReasonError(state.fieldErrors.reason as MessageKey)
      }
      setRejectError(state.bannerError)
      setRejectErrorParams(state.errorParams)
      return
    }

    setIsRejectOpen(false)
    setRejectReason("")
    void load()
  }

  // Cancel action
  async function handleCancel(e: FormEvent) {
    e.preventDefault()
    setCancelReasonError(null)
    setCancelError(null)
    setCancelErrorParams(undefined)
    const trimmed = cancelReason.trim()
    if (!trimmed) {
      setCancelReasonError("errors.field.required")
      return
    }
    if (trimmed.length > 200) {
      setCancelReasonError("errors.field.range")
      return
    }

    setIsActing(true)
    setActionError(null)
    const result = await callAction(() =>
      cancelRunFn({
        data: { id: runId, reason: trimmed },
      })
    )
    setIsActing(false)

    if (!result.ok) {
      const state = processActionResultError(
        result.error,
        (field) => field === "reason",
        t
      )
      if (state.fieldErrors.reason) {
        setCancelReasonError(state.fieldErrors.reason as MessageKey)
      }
      setCancelError(state.bannerError)
      setCancelErrorParams(state.errorParams)
      return
    }

    setIsCancelOpen(false)
    setCancelReason("")
    void load()
  }

  function renderStatusBadge(status: RunStatus) {
    switch (status) {
      case "pending_approval":
        return (
          <Badge
            variant="outline"
            className="border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-400"
          >
            {t("production.runs.statuses.pending_approval")}
          </Badge>
        )
      case "posted":
        return (
          <Badge
            variant="outline"
            className="border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
          >
            {t("production.runs.statuses.posted")}
          </Badge>
        )
      case "cancelled":
        return (
          <Badge variant="outline" className="text-muted-foreground">
            {t("production.runs.statuses.cancelled")}
          </Badge>
        )
    }
  }

  const approvedLaborCount = laborEntries.filter((e) => e.status === "approved").length

  function renderLaborStatusBadge(status: string) {
    switch (status) {
      case "draft":
        return (
          <Badge
            variant="outline"
            className="border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-400"
          >
            {t("wages.laborStatuses.draft")}
          </Badge>
        )
      case "approved":
        return (
          <Badge
            variant="outline"
            className="border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
          >
            {t("wages.laborStatuses.approved")}
          </Badge>
        )
      case "cancelled":
        return (
          <Badge variant="outline" className="text-muted-foreground">
            {t("wages.laborStatuses.cancelled")}
          </Badge>
        )
      default:
        return <Badge variant="outline">{status}</Badge>
    }
  }

  if (loadError) {
    return (
      <Card className="flex flex-col items-center justify-center p-8 text-center space-y-3">
        <div className="flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <AlertCircle className="size-6" />
        </div>
        <h3 className="text-lg font-semibold">{t(loadError)}</h3>
        <Button variant="outline" onClick={() => void load()}>
          <RotateCcw className="me-2 size-4" />
          {t("stock.actions.retry")}
        </Button>
      </Card>
    )
  }

  if (loading || !run) {
    return (
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-2">
          <Link
            to="/production/runs"
            className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
          >
            <ArrowLeft className="size-3.5" />
            {t("production.runs.actions.backToList")}
          </Link>
        </div>
        <Card className="p-8 text-center text-muted-foreground">
          ...
        </Card>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Back link */}
      <div>
        <Link
          to="/production/runs"
          className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
        >
          <ArrowLeft className="size-3.5" />
          {t("production.runs.actions.backToList")}
        </Link>
      </div>

      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Layers className="size-5 text-muted-foreground" />
            <h1 className="text-2xl font-bold tracking-tight">{run.number}</h1>
            <Badge variant="secondary">
              {t(`production.runs.types.${run.type}`)}
            </Badge>
            {renderStatusBadge(run.status)}
            {run.overConsumption && (
              <Badge
                variant="outline"
                className="border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-400"
              >
                {t("production.runs.overConsumptionBadge")}
              </Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            {run.runDate}
          </p>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          {run.status === "pending_approval" && canApprove && (
            <>
              <Button
                size="sm"
                className="bg-emerald-600 hover:bg-emerald-700 text-white"
                onClick={() => {
                  setApproveError(null)
                  setIsApproveOpen(true)
                }}
                disabled={isActing}
              >
                <Check className="me-1.5 size-4" />
                {t("production.runs.actions.approve")}
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="text-destructive border-destructive/30 hover:bg-destructive/10"
                onClick={() => {
                  setRejectReason("")
                  setRejectReasonError(null)
                  setRejectError(null)
                  setRejectErrorParams(undefined)
                  setIsRejectOpen(true)
                }}
                disabled={isActing}
              >
                <X className="me-1.5 size-4" />
                {t("production.runs.actions.reject")}
              </Button>
            </>
          )}

          {run.status === "posted" && canCreate && (
            <Button
              variant="outline"
              size="sm"
              className="text-destructive border-destructive/30 hover:bg-destructive/10"
              onClick={() => {
                setCancelReason("")
                setCancelReasonError(null)
                setCancelError(null)
                setCancelErrorParams(undefined)
                setIsCancelOpen(true)
              }}
              disabled={isActing}
            >
              <Trash2 className="me-1.5 size-4" />
              {t("production.runs.actions.cancel")}
            </Button>
          )}
        </div>
      </div>

      {/* Action Error Banner */}
      {actionError && (
        <Card className="flex items-start gap-3 border-destructive/50 bg-destructive/5 p-4 text-sm text-destructive">
          <AlertCircle className="size-5 shrink-0 mt-0.5" />
          <div className="flex-1 space-y-1">
            <p className="font-semibold">{actionError}</p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setActionError(null)}
            className="h-7 px-2 text-destructive"
          >
            <X className="size-4" />
          </Button>
        </Card>
      )}

      {/* Cancellation Banner */}
      {run.status === "cancelled" && (
        <Card className="border-muted bg-muted/30 p-4 space-y-1 text-sm">
          <div className="flex items-center gap-2 font-medium text-muted-foreground">
            <X className="size-4" />
            <span>{t("production.runs.statuses.cancelled")}</span>
            {run.cancelledAt && (
              <span className="text-xs">
                ({new Date(run.cancelledAt).toLocaleDateString(locale)})
              </span>
            )}
          </div>
          {run.cancelReason && (
            <p className="text-xs text-muted-foreground">
              {run.cancelReason}
            </p>
          )}
        </Card>
      )}

      {/* Summary Grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {/* Output */}
        <Card className="p-4 space-y-2">
          <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            {t("production.runs.columns.output")}
          </h2>
          <div className="space-y-1">
            <p className="text-base font-semibold">{run.outputMaterialName}</p>
            <p className="text-xs text-muted-foreground">{run.outputLocationName}</p>
            <p className="text-sm font-medium text-emerald-600 dark:text-emerald-400">
              {formatQuantity(run.outputQty, run.baseUnit, locale, weightUnit)}
            </p>
          </div>
        </Card>

        {/* Waste & Output Lot */}
        <Card className="p-4 space-y-2">
          <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            {t("production.runs.columns.waste")} & {t("production.runs.detail.outputLot")}
          </h2>
          <div className="space-y-1 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">{t("production.runs.columns.waste")}:</span>
              <span className="font-medium">
                {formatQuantity(run.wasteQty, run.baseUnit, locale, weightUnit)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">{t("production.runs.detail.outputLot")}:</span>
              <span className="font-mono font-medium">
                {run.outputLot ? run.outputLot.lotCode : "—"}
              </span>
            </div>
            {run.recipeName && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t("production.runs.mixing.recipe")}:</span>
                <span className="font-medium">{run.recipeName}</span>
              </div>
            )}
          </div>
        </Card>

        {/* Cost & Financials */}
        <Card className="p-4 space-y-2">
          <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            {t("production.runs.detail.unitCost")} & {t("production.runs.detail.totalValue")}
          </h2>
          <div className="space-y-1 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">{t("production.runs.detail.unitCost")}:</span>
              <span className="font-medium">
                {run.unitCostMicro !== null
                  ? formatUnitCost(
                      run.unitCostMicro,
                      run.baseUnit,
                      locale,
                      weightUnit,
                      run.outputQty
                    )
                  : "—"}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">{t("production.runs.detail.totalValue")}:</span>
              <span className="font-medium">
                {run.totalValue !== null
                  ? formatStockPrice(run.totalValue, locale)
                  : "—"}
              </span>
            </div>
          </div>
        </Card>
      </div>

      {/* Notes if present */}
      {run.notes && (
        <Card className="p-4 space-y-1 text-sm">
          <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            {t("production.runs.sieving.notes")}
          </span>
          <p className="text-xs text-muted-foreground whitespace-pre-wrap">{run.notes}</p>
        </Card>
      )}

      {/* Consumed Inputs Table */}
      <Card className="space-y-3 p-4">
        <h2 className="text-base font-semibold">
          {t("production.runs.detail.inputsTitle")}
        </h2>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-12">#</TableHead>
              <TableHead>{t("production.runs.detail.material")}</TableHead>
              <TableHead>{t("production.runs.detail.location")}</TableHead>
              <TableHead>{t("production.runs.detail.lot")}</TableHead>
              {run.type === "mixing" && (
                <TableHead>{t("production.runs.detail.expectedQty")}</TableHead>
              )}
              <TableHead className="text-end">
                {t("production.runs.detail.actualQty")}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {run.inputs.map((inp) => (
              <TableRow key={inp.id}>
                <TableCell className="font-mono text-xs text-muted-foreground">
                  {inp.position}
                </TableCell>
                <TableCell className="font-medium">{inp.materialName}</TableCell>
                <TableCell className="text-muted-foreground">
                  {inp.locationName}
                </TableCell>
                <TableCell className="font-mono text-xs">
                  {inp.lotCode ?? t("production.runs.sieving.fifo")}
                </TableCell>
                {run.type === "mixing" && (
                  <TableCell className="text-muted-foreground">
                    {inp.expectedQty !== null
                      ? formatQuantity(inp.expectedQty, inp.baseUnit, locale, weightUnit)
                      : "—"}
                  </TableCell>
                )}
                <TableCell className="text-end font-semibold">
                  {formatQuantity(inp.qty, inp.baseUnit, locale, weightUnit)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      {/* Linked Labor Table */}
      <Card className="space-y-3 p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">
            {t("production.runs.detail.laborTitle")}
          </h2>
          {laborEntries.length > 0 && (
            <span className="text-xs text-muted-foreground font-mono">
              {t("production.runs.detail.laborCount", { count: laborEntries.length })}
            </span>
          )}
        </div>
        {laborEntries.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t("production.runs.detail.noLabor")}
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("wages.labor.columns.worker")}</TableHead>
                <TableHead>{t("wages.labor.columns.task")}</TableHead>
                <TableHead>{t("wages.labor.columns.produced")}</TableHead>
                <TableHead>{t("wages.labor.columns.accepted")}</TableHead>
                <TableHead>{t("wages.labor.columns.amount")}</TableHead>
                <TableHead className="text-end">{t("wages.labor.columns.status")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {laborEntries.map((entry) => (
                <TableRow key={entry.id}>
                  <TableCell className="font-medium">{entry.employeeName}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {t(`wages.tasks.${entry.task}` as MessageKey) || entry.task}
                  </TableCell>
                  <TableCell className="font-mono text-xs">
                    {formatStockNumber(Number(entry.qtyProduced), locale)}
                  </TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">
                    {entry.qtyAccepted !== null
                      ? formatStockNumber(Number(entry.qtyAccepted), locale)
                      : "—"}
                  </TableCell>
                  <TableCell className="font-medium">
                    {entry.amount !== null
                      ? formatStockPrice(entry.amount, locale)
                      : "—"}
                  </TableCell>
                  <TableCell className="text-end">
                    {renderLaborStatusBadge(entry.status)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>

      {/* Approve Dialog */}
      <Dialog open={isApproveOpen} onOpenChange={setIsApproveOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("production.runs.approveDialog.title")}</DialogTitle>
            <DialogDescription>
              {t("production.runs.approveDialog.description")}
            </DialogDescription>
          </DialogHeader>
          {approveError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
            >
              <AlertCircle className="size-4 shrink-0" />
              <span>{approveError}</span>
            </div>
          )}
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              onClick={() => setIsApproveOpen(false)}
              disabled={isActing}
            >
              {t("production.runs.approveDialog.cancel")}
            </Button>
            <Button
              className="bg-emerald-600 hover:bg-emerald-700 text-white"
              onClick={() => void handleApprove()}
              disabled={isActing}
            >
              {isActing
                ? t("production.runs.actions.approving")
                : t("production.runs.approveDialog.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reject Dialog */}
      <Dialog open={isRejectOpen} onOpenChange={setIsRejectOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("production.runs.rejectDialog.title")}</DialogTitle>
            <DialogDescription>
              {t("production.runs.rejectDialog.description")}
            </DialogDescription>
          </DialogHeader>
          {rejectError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
            >
              <AlertCircle className="size-4 shrink-0" />
              <span>{rejectError}</span>
            </div>
          )}
          <form onSubmit={(e) => void handleReject(e)} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="reject-run-reason" className="text-xs">
                {t("production.runs.rejectDialog.reason")}
              </Label>
              <Textarea
                id="reject-run-reason"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder={t("production.runs.rejectDialog.reasonPlaceholder")}
                rows={3}
                maxLength={200}
                required
                aria-invalid={Boolean(rejectReasonError)}
              />
              {rejectReasonError && (
                <p className="text-xs text-destructive">{t(rejectReasonError, rejectErrorParams)}</p>
              )}
            </div>
            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsRejectOpen(false)}
                disabled={isActing}
              >
                {t("production.runs.rejectDialog.cancel")}
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={isActing || !rejectReason.trim()}
              >
                {isActing
                  ? t("production.runs.actions.rejecting")
                  : t("production.runs.rejectDialog.confirm")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Cancel Dialog */}
      <Dialog open={isCancelOpen} onOpenChange={setIsCancelOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("production.runs.cancelDialog.title")}</DialogTitle>
            <DialogDescription>
              {t("production.runs.cancelDialog.description")}
            </DialogDescription>
          </DialogHeader>
          {approvedLaborCount > 0 && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-300"
            >
              <AlertCircle className="size-4 shrink-0" />
              <span>
                {t("production.runs.cancelDialog.approvedLaborWarning", {
                  count: approvedLaborCount,
                })}
              </span>
            </div>
          )}
          {cancelError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
            >
              <AlertCircle className="size-4 shrink-0" />
              <span>{cancelError}</span>
            </div>
          )}
          <form onSubmit={(e) => void handleCancel(e)} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="cancel-run-reason" className="text-xs">
                {t("production.runs.cancelDialog.reason")}
              </Label>
              <Textarea
                id="cancel-run-reason"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder={t("production.runs.cancelDialog.reasonPlaceholder")}
                rows={3}
                maxLength={200}
                required
                aria-invalid={Boolean(cancelReasonError)}
              />
              {cancelReasonError && (
                <p className="text-xs text-destructive">{t(cancelReasonError, cancelErrorParams)}</p>
              )}
            </div>
            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsCancelOpen(false)}
                disabled={isActing}
              >
                {t("production.runs.cancelDialog.cancel")}
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={isActing || !cancelReason.trim()}
              >
                {isActing
                  ? t("production.runs.actions.cancelling")
                  : t("production.runs.cancelDialog.confirm")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
