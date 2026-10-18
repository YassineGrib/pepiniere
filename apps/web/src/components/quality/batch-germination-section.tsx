import { useCallback, useEffect, useState  } from "react"
import type {FormEvent} from "react";
import { AlertCircle, CheckCircle2, Plus, Sparkles, XCircle } from "lucide-react"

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
import { can } from "@workspace/domain"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { callAction } from "@/lib/call-action"
import { formatStockNumber } from "@/components/stock/quantity-format"
import { processActionResultError } from "@/components/production/form-errors"
import {
  approveGerminationCountFn,
  cancelGerminationCountFn,
  getQualityBatchOptionsFn,
  listGerminationCountsFn
  
  
} from "@/server/quality"
import type {GerminationCountItemDto, QualityBatchOptionsDto} from "@/server/quality";
import { NewGerminationDialog } from "./new-germination-dialog"

export function BatchGerminationSection({
  batchId,
  batchNumber,
  status,
  permissions = [],
  onMutated,
}: {
  batchId: string
  batchNumber: string
  status?: string
  permissions?: readonly string[]
  onMutated?: () => void
}) {
  const { t, locale } = useI18n()

  const canRecord = can(permissions, "care.record") || can(permissions, "quality.approve")
  const canApprove = can(permissions, "quality.approve")
  const isAllowedStatus = status === "growing" || status === "quality_review" || status === "ready"

  const [counts, setCounts] = useState<GerminationCountItemDto[]>([])
  const [germinatedFigure, setGerminatedFigure] = useState<number | null>(null)
  const [sownSachets, setSownSachets] = useState<number>(0)
  const [options, setOptions] = useState<QualityBatchOptionsDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [dialogOpen, setDialogOpen] = useState(false)
  const [cancelTarget, setCancelTarget] = useState<GerminationCountItemDto | null>(null)
  const [cancelReason, setCancelReason] = useState("")
  const [cancelSubmitting, setCancelSubmitting] = useState(false)
  const [cancelError, setCancelError] = useState<string | null>(null)
  const [cancelFieldErrors, setCancelFieldErrors] = useState<Record<string, string>>({})
  const [pendingApproveId, setPendingApproveId] = useState<string | null>(null)

  const loadData = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const [countsRes, optsRes] = await Promise.all([
        listGerminationCountsFn({ data: { batchId } }),
        getQualityBatchOptionsFn({ data: { batchId } }),
      ])
      setCounts(countsRes.items)
      setGerminatedFigure(countsRes.germinatedFigure)
      setSownSachets(countsRes.sownSachets)
      setOptions(optsRes)
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "errors.unexpected")
    } finally {
      setLoading(false)
    }
  }, [batchId])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const handleApprove = async (id: string) => {
    setPendingApproveId(id)
    const res = await callAction(() =>
      approveGerminationCountFn({
        data: { id },
      })
    )
    setPendingApproveId(null)
    if (res.ok) {
      void loadData()
      onMutated?.()
    }
  }

  const handleCancel = async (e: FormEvent) => {
    e.preventDefault()
    if (!cancelTarget) return
    setCancelSubmitting(true)
    setCancelError(null)
    setCancelFieldErrors({})

    const res = await callAction(() =>
      cancelGerminationCountFn({
        data: {
          id: cancelTarget.id,
          reason: cancelReason.trim(),
        },
      })
    )

    setCancelSubmitting(false)
    if (res.ok) {
      setCancelTarget(null)
      setCancelReason("")
      void loadData()
    } else {
      const state = processActionResultError(
        res.error,
        (field) => field === "reason",
        t
      )
      setCancelFieldErrors(state.fieldErrors)
      setCancelError(state.bannerError)
    }
  }

  const latestApproved = counts.find((c) => c.status === "approved")

  return (
    <div className="space-y-6">
      {/* Top Banner / Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b pb-4">
        <div>
          <h2 className="text-lg font-bold tracking-tight">
            {t("quality.germination.title")} — {batchNumber}
          </h2>
          <p className="text-xs text-muted-foreground">{t("quality.germination.subtitle")}</p>
        </div>

        {canRecord && (
          <Button
            size="sm"
            onClick={() => setDialogOpen(true)}
            disabled={!isAllowedStatus}
          >
            <Plus className="me-1.5 size-4" />
            {t("quality.germination.newCount")}
          </Button>
        )}
      </div>

      {loadError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
        >
          <AlertCircle className="size-4 shrink-0" />
          <span>{t(loadError as MessageKey)}</span>
        </div>
      )}

      {/* Latest Approved Figure Banner */}
      {germinatedFigure !== null && (
        <Card className="border-emerald-300 dark:border-emerald-800 bg-emerald-50/40 dark:bg-emerald-950/20 p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles className="size-5 text-emerald-600 dark:text-emerald-400" />
              <div>
                <span className="font-semibold text-sm text-emerald-950 dark:text-emerald-100">
                  {t("quality.germination.latestFigure", {
                    count: formatStockNumber(germinatedFigure, locale),
                    rate: latestApproved ? formatStockNumber(latestApproved.ratePct, locale) : "—",
                  })}
                </span>
                <p className="text-xs text-muted-foreground">
                  {latestApproved
                    ? `${t("quality.germination.method")} : ${
                        latestApproved.method === "sample"
                          ? `${t("quality.germination.dialog.methodSample")} (${latestApproved.samplePct} %)`
                          : t("quality.germination.dialog.methodFull")
                      } • ${latestApproved.countDate}`
                    : ""}
                </p>
              </div>
            </div>
            <Badge className="bg-emerald-600 text-white font-mono text-xs">
              {latestApproved ? `${formatStockNumber(latestApproved.ratePct, locale)} %` : ""}
            </Badge>
          </div>
        </Card>
      )}

      {/* Counts Table */}
      <Card className="p-4 space-y-4">
        {loading ? (
          <div className="flex items-center justify-center p-8">
            <span className="text-sm text-muted-foreground animate-pulse">...</span>
          </div>
        ) : counts.length === 0 ? (
          <p className="text-sm text-muted-foreground py-8 text-center">
            {t("quality.germination.empty")}
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("quality.checks.date")}</TableHead>
                <TableHead>{t("quality.germination.method")}</TableHead>
                <TableHead className="text-end">{t("quality.germination.inspected")}</TableHead>
                <TableHead className="text-end">{t("quality.germination.germinated")}</TableHead>
                <TableHead className="text-end">{t("quality.germination.estimate")}</TableHead>
                <TableHead className="text-end">{t("quality.germination.rate")}</TableHead>
                <TableHead>{t("quality.germination.status")}</TableHead>
                <TableHead className="text-end">{t("quality.germination.actions")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {counts.map((item) => (
                <TableRow
                  key={item.id}
                  className={item.status === "cancelled" ? "opacity-60" : ""}
                >
                  <TableCell className="font-mono text-xs">{item.countDate}</TableCell>
                  <TableCell className="text-xs">
                    {item.method === "sample"
                      ? `${t("quality.germination.dialog.methodSample")} (${item.samplePct} %)`
                      : t("quality.germination.dialog.methodFull")}
                  </TableCell>
                  <TableCell className="text-end font-mono text-xs">
                    {formatStockNumber(item.inspected, locale)}
                  </TableCell>
                  <TableCell className="text-end font-mono text-xs font-semibold">
                    {formatStockNumber(item.germinated, locale)}
                  </TableCell>
                  <TableCell className="text-end font-mono text-xs font-bold text-emerald-700 dark:text-emerald-400">
                    {item.estimatedGerminated != null
                      ? formatStockNumber(item.estimatedGerminated, locale)
                      : "—"}
                  </TableCell>
                  <TableCell className="text-end font-mono text-xs">
                    {formatStockNumber(item.ratePct, locale)} %
                  </TableCell>
                  <TableCell>
                    {item.status === "approved" ? (
                      <Badge
                        variant="outline"
                        className="border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 text-xs"
                      >
                        {t("quality.statuses.approved")}
                      </Badge>
                    ) : item.status === "draft" ? (
                      <Badge variant="secondary" className="text-xs">
                        {t("quality.statuses.draft")}
                      </Badge>
                    ) : (
                      <div className="space-y-0.5">
                        <Badge variant="outline" className="text-muted-foreground text-xs">
                          {t("quality.statuses.cancelled")}
                        </Badge>
                        {item.cancelReason && (
                          <p className="text-[10px] text-muted-foreground truncate max-w-[150px]">
                            {item.cancelReason === "batch cancelled"
                              ? t("quality.germination.cancelReasons.batchCancelled")
                              : item.cancelReason === "batch closed"
                                ? t("quality.germination.cancelReasons.batchClosed")
                                : item.cancelReason}
                          </p>
                        )}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="text-end">
                    {item.status === "draft" && canApprove && (
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950"
                          disabled={pendingApproveId === item.id}
                          onClick={() => void handleApprove(item.id)}
                        >
                          <CheckCircle2 className="me-1 size-3.5" />
                          {pendingApproveId === item.id ? "..." : t("quality.germination.approve")}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 text-xs text-destructive hover:bg-destructive/10"
                          onClick={() => {
                            setCancelTarget(item)
                            setCancelReason("")
                            setCancelError(null)
                            setCancelFieldErrors({})
                          }}
                        >
                          <XCircle className="me-1 size-3.5" />
                          {t("quality.germination.cancel")}
                        </Button>
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>

      {/* New Germination Count Dialog */}
      <NewGerminationDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        batchId={batchId}
        sownSachets={sownSachets}
        options={options}
        onSuccess={() => {
          void loadData()
          onMutated?.()
        }}
      />

      {/* Cancel Count Dialog */}
      <Dialog open={Boolean(cancelTarget)} onOpenChange={(open) => !open && setCancelTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleCancel} className="space-y-4">
            <DialogHeader>
              <DialogTitle>{t("quality.germination.cancelDialog.title")}</DialogTitle>
              <DialogDescription>
                {t("quality.germination.cancelDialog.description")}
              </DialogDescription>
            </DialogHeader>

            {cancelError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
              >
                <AlertCircle className="size-4 shrink-0" />
                <span>{cancelError}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="cancel-count-reason">
                {t("quality.germination.cancelDialog.reason")}
                <span className="text-destructive"> *</span>
              </Label>
              <Textarea
                id="cancel-count-reason"
                rows={3}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder={t("quality.germination.cancelDialog.reasonPlaceholder")}
                aria-invalid={Boolean(cancelFieldErrors.reason)}
              />
              {cancelFieldErrors.reason && (
                <p className="text-xs text-destructive">
                  {t(cancelFieldErrors.reason as MessageKey)}
                </p>
              )}
            </div>

            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => setCancelTarget(null)}
                disabled={cancelSubmitting}
              >
                {t("quality.germination.cancelDialog.cancel")}
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={cancelSubmitting || !cancelReason.trim()}
              >
                {cancelSubmitting
                  ? t("quality.germination.cancelDialog.cancelling")
                  : t("quality.germination.cancelDialog.confirm")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
