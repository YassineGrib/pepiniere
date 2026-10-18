import { useCallback, useEffect, useState  } from "react"
import type {FormEvent} from "react";
import { AlertCircle, CheckCircle2, Plus, XCircle } from "lucide-react"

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
  cancelQualityCheckFn,
  getQualityBatchOptionsFn,
  listQualityChecksFn
  
  
} from "@/server/quality"
import type {QualityBatchOptionsDto, QualityCheckDetailDto} from "@/server/quality";
import { NewQualityDialog } from "./new-quality-dialog"
import { SplitReadyDialog } from "./split-ready-dialog"

const KNOWN_LOSS_CAUSES = new Set<string>([
  "disease",
  "drought",
  "pests",
  "damage",
  "other",
  "closing",
])

export function BatchQualitySection({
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
  const isAllowedStatus = status === "growing" || status === "ready"

  const [checks, setChecks] = useState<QualityCheckDetailDto[]>([])
  const [options, setOptions] = useState<QualityBatchOptionsDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [newDialogOpen, setNewDialogOpen] = useState(false)
  const [splitDialogOpen, setSplitDialogOpen] = useState(false)
  const [selectedCheckForApprove, setSelectedCheckForApprove] = useState<QualityCheckDetailDto | null>(null)

  const [cancelTarget, setCancelTarget] = useState<QualityCheckDetailDto | null>(null)
  const [cancelReason, setCancelReason] = useState("")
  const [cancelSubmitting, setCancelSubmitting] = useState(false)
  const [cancelError, setCancelError] = useState<string | null>(null)
  const [cancelFieldErrors, setCancelFieldErrors] = useState<Record<string, string>>({})

  const loadData = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const [checksRes, optsRes] = await Promise.all([
        listQualityChecksFn({ data: { batchId } }),
        getQualityBatchOptionsFn({ data: { batchId } }),
      ])
      setChecks(checksRes)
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

  const handleOpenApprove = (check: QualityCheckDetailDto) => {
    setSelectedCheckForApprove(check)
    setSplitDialogOpen(true)
  }

  const handleCancel = async (e: FormEvent) => {
    e.preventDefault()
    if (!cancelTarget) return
    setCancelSubmitting(true)
    setCancelError(null)
    setCancelFieldErrors({})

    const res = await callAction(() =>
      cancelQualityCheckFn({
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

  return (
    <div className="space-y-6">
      {/* Top Banner / Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b pb-4">
        <div>
          <h2 className="text-lg font-bold tracking-tight">
            {t("quality.checks.title")} — {batchNumber}
          </h2>
          <p className="text-xs text-muted-foreground">{t("quality.checks.subtitle")}</p>
        </div>

        {canRecord && (
          <Button
            size="sm"
            onClick={() => setNewDialogOpen(true)}
            disabled={!isAllowedStatus}
          >
            <Plus className="me-1.5 size-4" />
            {t("quality.checks.newCheck")}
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

      {/* Checks Table */}
      <Card className="p-4 space-y-4">
        {loading ? (
          <div className="flex items-center justify-center p-8">
            <span className="text-sm text-muted-foreground animate-pulse">...</span>
          </div>
        ) : checks.length === 0 ? (
          <p className="text-sm text-muted-foreground py-8 text-center">
            {t("quality.checks.empty")}
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("quality.checks.date")}</TableHead>
                <TableHead>{t("quality.checks.method")}</TableHead>
                <TableHead className="text-end">{t("quality.checks.inspected")}</TableHead>
                <TableHead className="text-end">{t("quality.checks.healthy")}</TableHead>
                <TableHead className="text-end">{t("quality.checks.weak")}</TableHead>
                <TableHead className="text-end">{t("quality.checks.rejected")}</TableHead>
                <TableHead className="text-end">{t("quality.checks.healthyEstimate")}</TableHead>
                <TableHead>{t("quality.checks.losses")}</TableHead>
                <TableHead>{t("quality.checks.status")}</TableHead>
                <TableHead className="text-end">{t("quality.checks.actions")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {checks.map((c) => (
                <TableRow
                  key={c.id}
                  className={c.status === "cancelled" ? "opacity-60" : ""}
                >
                  <TableCell className="font-mono text-xs">{c.checkDate}</TableCell>
                  <TableCell className="text-xs">
                    {c.method === "sample"
                      ? `${t("quality.germination.dialog.methodSample")} (${c.samplePct} %)`
                      : t("quality.germination.dialog.methodFull")}
                  </TableCell>
                  <TableCell className="text-end font-mono text-xs">
                    {formatStockNumber(c.inspected, locale)}
                  </TableCell>
                  <TableCell className="text-end font-mono text-xs font-semibold text-emerald-600">
                    {formatStockNumber(c.healthy, locale)}
                  </TableCell>
                  <TableCell className="text-end font-mono text-xs text-amber-600">
                    {formatStockNumber(c.weak, locale)}
                  </TableCell>
                  <TableCell className="text-end font-mono text-xs text-destructive">
                    {formatStockNumber(c.rejected, locale)}
                  </TableCell>
                  <TableCell className="text-end font-mono text-xs font-bold text-emerald-700 dark:text-emerald-400">
                    {formatStockNumber(c.estimatedHealthy, locale)}
                  </TableCell>
                  <TableCell className="text-xs">
                    {c.losses.length > 0 ? (
                      <div className="flex flex-wrap gap-1 max-w-[200px]">
                        {c.losses.map((l, i) => {
                          const label = KNOWN_LOSS_CAUSES.has(l.cause)
                            ? t(`quality.lossCauses.${l.cause}` as MessageKey)
                            : l.cause
                          return (
                            <Badge key={i} variant="outline" className="text-[10px]">
                              {label} ({formatStockNumber(l.count, locale)})
                            </Badge>
                          )
                        })}
                      </div>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell>
                    {c.status === "approved" ? (
                      <Badge
                        variant="outline"
                        className="border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 text-xs"
                      >
                        {t("quality.statuses.approved")}
                      </Badge>
                    ) : c.status === "draft" ? (
                      <Badge variant="secondary" className="text-xs">
                        {t("quality.statuses.draft")}
                      </Badge>
                    ) : (
                      <div className="space-y-0.5">
                        <Badge variant="outline" className="text-muted-foreground text-xs">
                          {t("quality.statuses.cancelled")}
                        </Badge>
                        {c.cancelReason && (
                          <p className="text-[10px] text-muted-foreground truncate max-w-[150px]">
                            {c.cancelReason}
                          </p>
                        )}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="text-end">
                    {c.status === "draft" && canApprove && (
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950"
                          onClick={() => handleOpenApprove(c)}
                        >
                          <CheckCircle2 className="me-1 size-3.5" />
                          {t("quality.checks.approve")}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 text-xs text-destructive hover:bg-destructive/10"
                          onClick={() => {
                            setCancelTarget(c)
                            setCancelReason("")
                            setCancelError(null)
                            setCancelFieldErrors({})
                          }}
                        >
                          <XCircle className="me-1 size-3.5" />
                          {t("quality.checks.cancel")}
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

      {/* New Quality Check Dialog */}
      <NewQualityDialog
        open={newDialogOpen}
        onOpenChange={setNewDialogOpen}
        batchId={batchId}
        availableSachets={options?.availableSachets ?? 0}
        options={options}
        onSuccess={() => {
          void loadData()
          onMutated?.()
        }}
      />

      {/* Split Ready Dialog */}
      <SplitReadyDialog
        open={splitDialogOpen}
        onOpenChange={setSplitDialogOpen}
        check={selectedCheckForApprove}
        locations={options?.locations ?? []}
        onSuccess={() => {
          void loadData()
          onMutated?.()
        }}
      />

      {/* Cancel Check Dialog */}
      <Dialog open={Boolean(cancelTarget)} onOpenChange={(open) => !open && setCancelTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleCancel} className="space-y-4">
            <DialogHeader>
              <DialogTitle>{t("quality.checks.cancelDialog.title")}</DialogTitle>
              <DialogDescription>
                {t("quality.checks.cancelDialog.description")}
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
              <Label htmlFor="cancel-check-reason">
                {t("quality.checks.cancelDialog.reason")}
                <span className="text-destructive"> *</span>
              </Label>
              <Textarea
                id="cancel-check-reason"
                rows={3}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder={t("quality.checks.cancelDialog.reasonPlaceholder")}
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
                {t("quality.checks.cancelDialog.cancel")}
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={cancelSubmitting || !cancelReason.trim()}
              >
                {cancelSubmitting
                  ? t("quality.checks.cancelDialog.cancelling")
                  : t("quality.checks.cancelDialog.confirm")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
