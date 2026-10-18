import { useCallback, useEffect, useState  } from "react"
import type {FormEvent} from "react";
import { AlertCircle, BadgeCheck, Check, RotateCcw, X } from "lucide-react"
import { Link } from "@tanstack/react-router"

import { Badge } from "@workspace/ui/components/badge"
import { Button, buttonVariants } from "@workspace/ui/components/button"
import { Card, CardContent, CardHeader, CardTitle } from "@workspace/ui/components/card"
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

import { callAction, rejectionKey } from "@/lib/call-action"
import { formatStockNumber } from "@/components/stock/quantity-format"
import {
  approveGerminationCountFn,
  cancelGerminationCountFn,
  cancelQualityCheckFn,
  listApprovalQueueFn
  
  
} from "@/server/quality"
import type {DraftApprovalQueueItemDto, QualityLossDetailDto} from "@/server/quality";
import { SplitReadyDialog } from "./split-ready-dialog"

const KNOWN_LOSS_CAUSES = new Set<string>([
  "disease",
  "drought",
  "pests",
  "damage",
  "other",
  "closing",
])

export function ApprovalQueuePage({
  permissions = [],
}: {
  permissions?: readonly string[]
}) {
  const { t, locale } = useI18n()
  const canApprove = can(permissions, "quality.approve")

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<MessageKey | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [draftCounts, setDraftCounts] = useState<DraftApprovalQueueItemDto[]>([])
  const [draftChecks, setDraftChecks] = useState<DraftApprovalQueueItemDto[]>([])
  const [locations, setLocations] = useState<{ id: string; name: string; type: string }[]>([])

  // Action state
  const [pendingAction, setPendingAction] = useState<string | null>(null)

  // Split dialog state
  const [approveCheckTarget, setApproveCheckTarget] = useState<DraftApprovalQueueItemDto | null>(null)

  // Cancel count dialog
  const [cancelCountTarget, setCancelCountTarget] = useState<DraftApprovalQueueItemDto | null>(null)
  const [cancelCountReason, setCancelCountReason] = useState("")

  // Cancel check dialog
  const [cancelCheckTarget, setCancelCheckTarget] = useState<DraftApprovalQueueItemDto | null>(null)
  const [cancelCheckReason, setCancelCheckReason] = useState("")

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await listApprovalQueueFn()
      setDraftCounts(res.counts)
      setDraftChecks(res.checks)
      setLocations(res.locations)
    } catch (err) {
      setError(rejectionKey(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const handleApproveCount = async (id: string) => {
    setPendingAction(`approve-count-${id}`)
    setActionError(null)
    const res = await callAction(() =>
      approveGerminationCountFn({
        data: { id },
      })
    )
    setPendingAction(null)
    if (res.ok) {
      void load()
    } else {
      setActionError(res.error.key ? t(res.error.key as MessageKey, res.error.params) : "Error")
    }
  }

  const handleCancelCount = async (e: FormEvent) => {
    e.preventDefault()
    if (!cancelCountTarget) return
    setPendingAction("cancel-count")
    setActionError(null)
    const res = await callAction(() =>
      cancelGerminationCountFn({
        data: {
          id: cancelCountTarget.id,
          reason: cancelCountReason.trim(),
        },
      })
    )
    setPendingAction(null)
    if (res.ok) {
      setCancelCountTarget(null)
      setCancelCountReason("")
      void load()
    } else {
      setActionError(res.error.key ? t(res.error.key as MessageKey, res.error.params) : "Error")
    }
  }

  const handleCancelCheck = async (e: FormEvent) => {
    e.preventDefault()
    if (!cancelCheckTarget) return
    setPendingAction("cancel-check")
    setActionError(null)
    const res = await callAction(() =>
      cancelQualityCheckFn({
        data: {
          id: cancelCheckTarget.id,
          reason: cancelCheckReason.trim(),
        },
      })
    )
    setPendingAction(null)
    if (res.ok) {
      setCancelCheckTarget(null)
      setCancelCheckReason("")
      void load()
    } else {
      setActionError(res.error.key ? t(res.error.key as MessageKey, res.error.params) : "Error")
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b pb-4">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-lg bg-purple-500/10 text-purple-600 dark:text-purple-400">
            <BadgeCheck className="size-5" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">
              {t("quality.approvalQueue.title")}
            </h1>
            <p className="text-sm text-muted-foreground">
              {t("quality.approvalQueue.subtitle")}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={loading}
            onClick={() => void load()}
          >
            <RotateCcw className={`me-1.5 size-4 ${loading ? "animate-spin" : ""}`} />
            {t("care.tasks.actions.refresh")}
          </Button>
        </div>
      </div>

      {actionError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
        >
          <AlertCircle className="size-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
        >
          <AlertCircle className="size-4 shrink-0" />
          <span>{t(error)}</span>
        </div>
      )}

      {/* Draft Quality Checks */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-3">
          <div>
            <CardTitle className="text-base font-semibold">
              {t("quality.approvalQueue.checksTitle", { count: draftChecks.length })}
            </CardTitle>
          </div>
          <Badge
            variant={draftChecks.length > 0 ? "default" : "secondary"}
            className={draftChecks.length > 0 ? "bg-purple-600 text-white" : ""}
          >
            {draftChecks.length}
          </Badge>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="p-8 text-center text-sm text-muted-foreground animate-pulse">
              ...
            </div>
          ) : draftChecks.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              {t("quality.approvalQueue.emptyChecks")}
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("quality.checks.date")}</TableHead>
                  <TableHead>{t("production.batches.fields.species")}</TableHead>
                  <TableHead>{t("quality.approvalQueue.batch")}</TableHead>
                  <TableHead>{t("quality.checks.method")}</TableHead>
                  <TableHead className="text-end">{t("quality.checks.inspected")}</TableHead>
                  <TableHead className="text-end">{t("quality.checks.healthy")}</TableHead>
                  <TableHead className="text-end">{t("quality.checks.weak")}</TableHead>
                  <TableHead className="text-end">{t("quality.checks.rejected")}</TableHead>
                  <TableHead className="text-end">{t("quality.checks.healthyEstimate")}</TableHead>
                  <TableHead>{t("quality.checks.losses")}</TableHead>
                  <TableHead>{t("production.batches.fields.notes")}</TableHead>
                  <TableHead className="text-end"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {draftChecks.map((row) => {
                  const speciesName = locale === "ar" ? row.speciesNameAr : row.speciesNameFr
                  return (
                    <TableRow key={row.id}>
                      <TableCell className="font-mono text-xs whitespace-nowrap">
                        {row.date}
                      </TableCell>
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
                      <TableCell className="text-xs">
                        {row.method === "sample"
                          ? `${t("quality.germination.dialog.methodSample")}${
                              row.samplePct ? ` (${row.samplePct} %)` : ""
                            }`
                          : t("quality.germination.dialog.methodFull")}
                      </TableCell>
                      <TableCell className="text-end font-mono">
                        {formatStockNumber(row.inspected, locale)}
                      </TableCell>
                      <TableCell className="text-end font-mono text-emerald-600 font-medium">
                        {formatStockNumber(row.healthy ?? 0, locale)}
                      </TableCell>
                      <TableCell className="text-end font-mono text-amber-600">
                        {formatStockNumber(row.weak ?? 0, locale)}
                      </TableCell>
                      <TableCell className="text-end font-mono text-destructive">
                        {formatStockNumber(row.rejected ?? 0, locale)}
                      </TableCell>
                      <TableCell className="text-end font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                        {formatStockNumber(row.estimatedHealthy ?? 0, locale)}
                      </TableCell>
                      <TableCell className="max-w-[200px]">
                        <div className="flex flex-wrap gap-1">
                          {row.losses && row.losses.length > 0 ? (
                            row.losses.map((lc: QualityLossDetailDto, idx: number) => {
                              const label = KNOWN_LOSS_CAUSES.has(lc.cause)
                                ? t(`quality.lossCauses.${lc.cause}` as MessageKey)
                                : lc.cause
                              return (
                                <Badge key={idx} variant="outline" className="text-[10px] py-0">
                                  {label}: {formatStockNumber(lc.count, locale)}
                                </Badge>
                              )
                            })
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground max-w-[150px] truncate">
                        {row.notes ?? "—"}
                      </TableCell>
                      <TableCell className="text-end whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1">
                          {canApprove && (
                            <Button
                              size="sm"
                              className="bg-emerald-600 hover:bg-emerald-700 text-white h-7 px-2 text-xs"
                              onClick={() => setApproveCheckTarget(row)}
                            >
                              <Check className="me-1 size-3.5" />
                              {t("quality.approvalQueue.approve")}
                            </Button>
                          )}
                          {canApprove && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-destructive hover:bg-destructive/10 h-7 px-2 text-xs"
                              onClick={() => {
                                setCancelCheckTarget(row)
                                setCancelCheckReason("")
                              }}
                            >
                              <X className="me-1 size-3.5" />
                              {t("quality.approvalQueue.cancel")}
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Draft Germination Counts */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-3">
          <div>
            <CardTitle className="text-base font-semibold">
              {t("quality.approvalQueue.countsTitle", { count: draftCounts.length })}
            </CardTitle>
          </div>
          <Badge
            variant={draftCounts.length > 0 ? "default" : "secondary"}
            className={draftCounts.length > 0 ? "bg-purple-600 text-white" : ""}
          >
            {draftCounts.length}
          </Badge>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="p-8 text-center text-sm text-muted-foreground animate-pulse">
              ...
            </div>
          ) : draftCounts.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              {t("quality.approvalQueue.emptyCounts")}
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("quality.checks.date")}</TableHead>
                  <TableHead>{t("production.batches.fields.species")}</TableHead>
                  <TableHead>{t("quality.approvalQueue.batch")}</TableHead>
                  <TableHead>{t("quality.germination.method")}</TableHead>
                  <TableHead className="text-end">{t("quality.germination.inspected")}</TableHead>
                  <TableHead className="text-end">{t("quality.germination.germinated")}</TableHead>
                  <TableHead className="text-end">{t("quality.germination.estimate")}</TableHead>
                  <TableHead className="text-end">{t("quality.germination.rate")}</TableHead>
                  <TableHead>{t("production.batches.fields.notes")}</TableHead>
                  <TableHead className="text-end"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {draftCounts.map((row) => {
                  const speciesName = locale === "ar" ? row.speciesNameAr : row.speciesNameFr
                  const isPending = pendingAction === `approve-count-${row.id}`
                  return (
                    <TableRow key={row.id}>
                      <TableCell className="font-mono text-xs whitespace-nowrap">
                        {row.date}
                      </TableCell>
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
                      <TableCell className="text-xs">
                        {row.method === "sample"
                          ? `${t("quality.germination.dialog.methodSample")}${
                              row.samplePct ? ` (${row.samplePct} %)` : ""
                            }`
                          : t("quality.germination.dialog.methodFull")}
                      </TableCell>
                      <TableCell className="text-end font-mono">
                        {formatStockNumber(row.inspected, locale)}
                      </TableCell>
                      <TableCell className="text-end font-mono font-medium">
                        {formatStockNumber(row.germinated ?? 0, locale)}
                      </TableCell>
                      <TableCell className="text-end font-mono font-semibold text-emerald-600">
                        {formatStockNumber(row.estimatedGerminated ?? 0, locale)}
                      </TableCell>
                      <TableCell className="text-end font-mono">
                        {row.ratePct ?? 0}%
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground max-w-[150px] truncate">
                        {row.notes ?? "—"}
                      </TableCell>
                      <TableCell className="text-end whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1">
                          {canApprove && (
                            <Button
                              size="sm"
                              className="bg-emerald-600 hover:bg-emerald-700 text-white h-7 px-2 text-xs"
                              disabled={isPending}
                              onClick={() => void handleApproveCount(row.id)}
                            >
                              <Check className="me-1 size-3.5" />
                              {isPending ? "..." : t("quality.approvalQueue.approve")}
                            </Button>
                          )}
                          {canApprove && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-destructive hover:bg-destructive/10 h-7 px-2 text-xs"
                              onClick={() => {
                                setCancelCountTarget(row)
                                setCancelCountReason("")
                              }}
                            >
                              <X className="me-1 size-3.5" />
                              {t("quality.approvalQueue.cancel")}
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Split Dialog for Approving Quality Check */}
      {approveCheckTarget && (
        <SplitReadyDialog
          open={Boolean(approveCheckTarget)}
          onOpenChange={(op: boolean) => {
            if (!op) setApproveCheckTarget(null)
          }}
          check={{
            id: approveCheckTarget.id,
            estimatedHealthy: approveCheckTarget.estimatedHealthy ?? 0,
            batchNumber: approveCheckTarget.batchNumber,
            speciesName:
              locale === "ar"
                ? approveCheckTarget.speciesNameAr
                : approveCheckTarget.speciesNameFr,
          }}
          locations={locations}
          onSuccess={() => {
            setApproveCheckTarget(null)
            void load()
          }}
        />
      )}

      {/* Cancel Count Dialog */}
      <Dialog
        open={Boolean(cancelCountTarget)}
        onOpenChange={(op: boolean) => {
          if (!op) setCancelCountTarget(null)
        }}
      >
        <DialogContent className="max-w-md">
          <form onSubmit={handleCancelCount} className="space-y-4">
            <DialogHeader>
              <DialogTitle>{t("quality.germination.cancelDialog.title")}</DialogTitle>
              <DialogDescription>
                {t("quality.germination.cancelDialog.description")}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-1.5">
              <Label htmlFor="cancel-count-reason">
                {t("quality.germination.cancelDialog.reason")}
                <span className="text-destructive"> *</span>
              </Label>
              <Textarea
                id="cancel-count-reason"
                rows={3}
                required
                maxLength={200}
                placeholder={t("quality.germination.cancelDialog.reasonPlaceholder")}
                value={cancelCountReason}
                onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setCancelCountReason(e.target.value)}
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={pendingAction === "cancel-count"}
                onClick={() => setCancelCountTarget(null)}
              >
                {t("quality.germination.cancelDialog.cancel")}
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={pendingAction === "cancel-count" || !cancelCountReason.trim()}
              >
                {pendingAction === "cancel-count" ? "..." : t("quality.germination.cancelDialog.confirm")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Cancel Check Dialog */}
      <Dialog
        open={Boolean(cancelCheckTarget)}
        onOpenChange={(op: boolean) => {
          if (!op) setCancelCheckTarget(null)
        }}
      >
        <DialogContent className="max-w-md">
          <form onSubmit={handleCancelCheck} className="space-y-4">
            <DialogHeader>
              <DialogTitle>{t("quality.checks.cancelDialog.title")}</DialogTitle>
              <DialogDescription>
                {t("quality.checks.cancelDialog.description")}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-1.5">
              <Label htmlFor="cancel-check-reason">
                {t("quality.checks.cancelDialog.reason")}
                <span className="text-destructive"> *</span>
              </Label>
              <Textarea
                id="cancel-check-reason"
                rows={3}
                required
                maxLength={200}
                placeholder={t("quality.checks.cancelDialog.reasonPlaceholder")}
                value={cancelCheckReason}
                onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setCancelCheckReason(e.target.value)}
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={pendingAction === "cancel-check"}
                onClick={() => setCancelCheckTarget(null)}
              >
                {t("quality.checks.cancelDialog.cancel")}
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={pendingAction === "cancel-check" || !cancelCheckReason.trim()}
              >
                {pendingAction === "cancel-check" ? "..." : t("quality.checks.cancelDialog.confirm")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
