import { useCallback, useEffect, useMemo, useState  } from "react"
import type {FormEvent} from "react";
import { Link } from "@tanstack/react-router"
import { AlertCircle, Check, Layers, Plus, RotateCcw, X } from "lucide-react"

import { Badge } from "@workspace/ui/components/badge"
import { Button, buttonVariants } from "@workspace/ui/components/button"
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
import { Tabs, TabsList, TabsTrigger } from "@workspace/ui/components/tabs"
import { Textarea } from "@workspace/ui/components/textarea"
import { can   } from "@workspace/domain"
import type {RunStatus, RunType} from "@workspace/domain";
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { callAction, rejectionKey } from "@/lib/call-action"
import { formatQuantity } from "@/components/stock/quantity-format"
import {
  approveRunFn,
  getRuns,
  rejectRunFn
  
  
} from "@/server/production"
import type {ProductionFormOptions, RunSummaryRowDto} from "@/server/production";
import { processActionResultError } from "./form-errors"

export function RunsTable({
  formOptions,
  permissions = [],
}: {
  formOptions?: ProductionFormOptions
  permissions?: readonly string[]
}) {
  const { t, locale } = useI18n()
  const canCreate = can(permissions, "batch.create")
  const canApprove = can(permissions, "batch.approve")

  const [activeTab, setActiveTab] = useState<"all" | "pending">("all")
  const [rows, setRows] = useState<RunSummaryRowDto[] | null>(null)
  const [loadError, setLoadError] = useState<MessageKey | null>(null)
  const [loading, setLoading] = useState(false)

  // Filters
  const [typeFilter, setTypeFilter] = useState<string>("")
  const [statusFilter, setStatusFilter] = useState<string>("")

  // Action states
  const [pendingActionRunId, setPendingActionRunId] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  // Reject dialog
  const [rejectTargetId, setRejectTargetId] = useState<string | null>(null)
  const [rejectReason, setRejectReason] = useState("")
  const [rejectError, setRejectError] = useState<string | null>(null)
  const [rejectFieldErrors, setRejectFieldErrors] = useState<Record<string, string>>({})
  const [rejectErrorParams, setRejectErrorParams] = useState<Record<string, string | number> | undefined>()

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const status =
        activeTab === "pending"
          ? ("pending_approval" as RunStatus)
          : ((statusFilter || undefined) as RunStatus | undefined)

      const res = await getRuns({
        data: {
          type: (typeFilter || undefined) as RunType | undefined,
          status,
        },
      })
      setRows(res.rows)
      setLoadError(null)
    } catch (failure) {
      setRows([])
      const key = rejectionKey(failure) as MessageKey
      setLoadError(key)
    } finally {
      setLoading(false)
    }
  }, [activeTab, typeFilter, statusFilter])

  useEffect(() => {
    void load()
  }, [load])

  const handleApprove = async (runId: string) => {
    setPendingActionRunId(runId)
    setActionError(null)

    const res = await callAction(() =>
      approveRunFn({
        data: { id: runId },
      })
    )

    setPendingActionRunId(null)
    if (res.ok) {
      void load()
    } else {
      const state = processActionResultError(res.error, () => false, t)
      setActionError(state.bannerError)
    }
  }

  const handleReject = async (e: FormEvent) => {
    e.preventDefault()
    if (!rejectTargetId) return
    setPendingActionRunId(rejectTargetId)
    setRejectError(null)
    setRejectFieldErrors({})
    setRejectErrorParams(undefined)

    const res = await callAction(() =>
      rejectRunFn({
        data: { id: rejectTargetId, reason: rejectReason.trim() },
      })
    )

    setPendingActionRunId(null)
    if (res.ok) {
      setRejectTargetId(null)
      setRejectReason("")
      void load()
    } else {
      const state = processActionResultError(
        res.error,
        (field) => field === "reason",
        t
      )
      setRejectFieldErrors(state.fieldErrors)
      setRejectError(state.bannerError)
      setRejectErrorParams(state.errorParams)
    }
  }

  const typeFilterItems = useMemo(
    () => [
      { value: "", label: t("production.runs.allTypes") },
      { value: "sieving", label: t("production.runs.types.sieving") },
      { value: "mixing", label: t("production.runs.types.mixing") },
    ],
    [t]
  )

  const statusFilterItems = useMemo(
    () => [
      { value: "", label: t("production.runs.allStatuses") },
      { value: "pending_approval", label: t("production.runs.statuses.pending_approval") },
      { value: "posted", label: t("production.runs.statuses.posted") },
      { value: "cancelled", label: t("production.runs.statuses.cancelled") },
    ],
    [t]
  )

  const renderStatusBadge = (status: RunStatus) => {
    switch (status) {
      case "pending_approval":
        return (
          <Badge className="bg-amber-600 text-white dark:bg-amber-600 dark:text-white">
            {t("production.runs.statuses.pending_approval")}
          </Badge>
        )
      case "posted":
        return (
          <Badge className="bg-emerald-600 text-white dark:bg-emerald-600 dark:text-white">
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

  return (
    <div className="flex flex-col gap-4">
      {actionError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
        >
          <AlertCircle className="size-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {/* Tabs and Actions bar */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <Tabs
          value={activeTab}
          onValueChange={(val) => setActiveTab(val as "all" | "pending")}
          className="w-auto"
        >
          <TabsList>
            <TabsTrigger value="all">{t("production.runs.tabAll")}</TabsTrigger>
            <TabsTrigger value="pending">{t("production.runs.tabPending")}</TabsTrigger>
          </TabsList>
        </Tabs>

        {canCreate && (
          <div className="flex items-center gap-2">
            <Link
              to="/production/runs/$id"
              params={{ id: "new-sieving" }}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <Plus className="me-1.5 size-4" />
              {t("production.runs.newSieving")}
            </Link>
            <Link
              to="/production/runs/$id"
              params={{ id: "new-mixing" }}
              className={buttonVariants({ size: "sm" })}
            >
              <Plus className="me-1.5 size-4" />
              {t("production.runs.newMixing")}
            </Link>
          </div>
        )}
      </div>

      {/* Filters (only on "all" tab) */}
      {activeTab === "all" && (
        <div className="flex flex-wrap items-center gap-3">
          {/* Type Filter */}
          <div className="flex items-center gap-2">
            <Label htmlFor="run-type-filter" className="text-xs text-muted-foreground">
              {t("production.runs.columns.type")}
            </Label>
            <Select
              items={typeFilterItems}
              value={typeFilter}
              onValueChange={(val) => setTypeFilter(val ? String(val) : "")}
            >
              <SelectTrigger id="run-type-filter" className="h-8 w-[140px] text-xs">
                <SelectValue placeholder={t("production.runs.allTypes")}>
                  {typeFilterItems.find((o) => o.value === typeFilter)?.label ??
                    t("production.runs.allTypes")}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {typeFilterItems.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value} className="text-xs">
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Status Filter */}
          <div className="flex items-center gap-2">
            <Label htmlFor="run-status-filter" className="text-xs text-muted-foreground">
              {t("production.runs.columns.status")}
            </Label>
            <Select
              items={statusFilterItems}
              value={statusFilter}
              onValueChange={(val) => setStatusFilter(val ? String(val) : "")}
            >
              <SelectTrigger id="run-status-filter" className="h-8 w-[170px] text-xs">
                <SelectValue placeholder={t("production.runs.allStatuses")}>
                  {statusFilterItems.find((o) => o.value === statusFilter)?.label ??
                    t("production.runs.allStatuses")}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {statusFilterItems.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value} className="text-xs">
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      )}

      {/* Error state */}
      {loadError && (
        <Card className="flex flex-col items-center justify-center p-6 text-center space-y-3">
          <div className="flex size-10 items-center justify-center rounded-full bg-destructive/10 text-destructive">
            <AlertCircle className="size-5" />
          </div>
          <p className="text-sm font-medium">{t(loadError)}</p>
          <Button variant="outline" size="sm" onClick={() => void load()}>
            <RotateCcw className="me-2 size-3.5" />
            {t("stock.actions.retry")}
          </Button>
        </Card>
      )}

      {/* Table */}
      {!loadError && (
        <Card className="overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("production.runs.columns.number")}</TableHead>
                <TableHead>{t("production.runs.columns.type")}</TableHead>
                <TableHead>{t("production.runs.columns.date")}</TableHead>
                <TableHead>{t("production.runs.columns.output")}</TableHead>
                <TableHead>{t("production.runs.columns.waste")}</TableHead>
                <TableHead>{t("production.runs.columns.status")}</TableHead>
                <TableHead className="text-end">{t("production.runs.columns.actions")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && rows === null ? (
                <TableRow>
                  <TableCell colSpan={7} className="h-32 text-center text-muted-foreground">
                    ...
                  </TableCell>
                </TableRow>
              ) : rows && rows.length > 0 ? (
                rows.map((row) => (
                  <TableRow key={row.id} className="hover:bg-muted/50">
                    <TableCell className="font-mono font-medium">
                      <Link
                        to="/production/runs/$id"
                        params={{ id: row.id }}
                        className="hover:underline flex items-center gap-1.5"
                      >
                        <Layers className="size-3.5 text-muted-foreground shrink-0" />
                        <span>{row.number}</span>
                      </Link>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">
                        {row.type === "sieving"
                          ? t("production.runs.types.sieving")
                          : t("production.runs.types.mixing")}
                      </Badge>
                    </TableCell>
                    <TableCell className="font-mono text-xs">{row.runDate}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-xs">{row.outputMaterialName} :</span>
                        <span className="font-mono text-xs">
                          {formatQuantity(row.outputQty, row.baseUnit, locale, formOptions?.weightUnit ?? "ton")}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">
                      {formatQuantity(row.wasteQty, row.baseUnit, locale, formOptions?.weightUnit ?? "ton")}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {renderStatusBadge(row.status)}
                        {row.overConsumption && (
                          <Badge variant="destructive" className="text-[10px] py-0 px-1.5">
                            {t("production.runs.overConsumptionBadge")}
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-end">
                      {row.status === "pending_approval" && canApprove ? (
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            size="sm"
                            variant="default"
                            className="h-7 text-xs px-2.5 bg-emerald-600 hover:bg-emerald-700"
                            disabled={pendingActionRunId === row.id}
                            onClick={() => void handleApprove(row.id)}
                          >
                            <Check className="me-1 size-3.5" />
                            {t("production.runs.actions.approve")}
                          </Button>
                          <Button
                            size="sm"
                            variant="destructive"
                            className="h-7 text-xs px-2.5"
                            disabled={pendingActionRunId === row.id}
                            onClick={() => {
                              setRejectError(null)
                              setRejectFieldErrors({})
                              setRejectErrorParams(undefined)
                              setRejectTargetId(row.id)
                              setRejectReason("")
                            }}
                          >
                            <X className="me-1 size-3.5" />
                            {t("production.runs.actions.reject")}
                          </Button>
                        </div>
                      ) : (
                        <Link
                          to="/production/runs/$id"
                          params={{ id: row.id }}
                          className={buttonVariants({ variant: "ghost", size: "sm" })}
                        >
                          {t("production.runs.actions.view")}
                        </Link>
                      )}
                    </TableCell>
                  </TableRow>
                ))
              ) : (
                <TableRow>
                  <TableCell colSpan={7} className="h-32 text-center text-muted-foreground">
                    {activeTab === "pending"
                      ? t("production.runs.emptyPending")
                      : t("production.runs.empty")}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </Card>
      )}

      {/* Reject Dialog */}
      <Dialog
        open={Boolean(rejectTargetId)}
        onOpenChange={(op) => !op && setRejectTargetId(null)}
      >
        <DialogContent className="max-w-md">
          <form onSubmit={handleReject} className="space-y-4">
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

            <div className="space-y-1.5">
              <Label htmlFor="reject-run-reason">
                {t("production.runs.rejectDialog.reason")}
                <span className="text-destructive"> *</span>
              </Label>
              <Textarea
                id="reject-run-reason"
                rows={3}
                required
                maxLength={200}
                placeholder={t("production.runs.rejectDialog.reasonPlaceholder")}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                aria-invalid={Boolean(rejectFieldErrors.reason)}
              />
              {rejectFieldErrors.reason && (
                <p className="text-xs text-destructive">
                  {t(rejectFieldErrors.reason as MessageKey, rejectErrorParams)}
                </p>
              )}
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={Boolean(pendingActionRunId)}
                onClick={() => setRejectTargetId(null)}
              >
                {t("production.runs.rejectDialog.cancel")}
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={Boolean(pendingActionRunId) || !rejectReason.trim()}
              >
                {pendingActionRunId ? "..." : t("production.runs.rejectDialog.confirm")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
