import { useEffect, useMemo, useState  } from "react"
import type {FormEvent} from "react";
import { Link, useRouteContext } from "@tanstack/react-router"
import {
  AlertCircle,
  CheckCircle2,
  ClipboardList,
  Edit2,
  Plus,
  Trash2,
  User,
  Users,
  Wallet,
  XCircle,
} from "lucide-react"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import { Checkbox } from "@workspace/ui/components/checkbox"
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@workspace/ui/components/tabs"
import { Textarea } from "@workspace/ui/components/textarea"
import {
  can,
  LABOR_STATUSES,
  todayInAlgeria
  
  
} from "@workspace/domain"
import type {LaborStatus, PaymentKind} from "@workspace/domain";
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { formatStockPrice } from "@/components/stock/quantity-format"
import { callAction } from "@/lib/call-action"
import {
  approveLaborEntriesFn,
  cancelLaborEntryFn,
  createManualLaborFn,
  getEmployees,
  getLaborEntries,
  getPieceBalances,
  getPieceStatementFn,
  updateLaborEntryFn
  
  
  
} from "@/server/wages"
import type {EmployeeListItemDto, LaborEntryDetailDto, PieceBalanceItemDto} from "@/server/wages";
import { PaymentDialog } from "./payment-dialog"
import { PieceStatement } from "./piece-statement"
import { formatLaborInputQuantity, formatLaborQuantity } from "./quantity-format"

const WAGE_TASKS = [
  "sieving",
  "mixing",
  "filling",
  "sowing",
  "irrigation",
  "treatment",
  "weeding",
  "sorting",
  "misc",
] as const

export function LaborList({
  permissions,
}: {
  permissions?: readonly string[]
}) {
  const { t, locale } = useI18n()
  const today = todayInAlgeria()

  const routeContext = useRouteContext({ strict: false })
  const viewer = routeContext.viewer
  const effectivePermissions =
    permissions ??
    (viewer?.status === "ready" ? viewer.permissions : [])
  const canRecord = can(effectivePermissions, "wages.record")
  const hasWagesView = can(effectivePermissions, "wages.view")

  const [activeTab, setActiveTab] = useState<"entries" | "balances">("entries")

  // Entries State
  const [entries, setEntries] = useState<LaborEntryDetailDto[]>([])
  const [employees, setEmployees] = useState<EmployeeListItemDto[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Filters
  const [statusFilter, setStatusFilter] = useState<string>("all")
  const [workerFilter, setWorkerFilter] = useState<string>("all")
  const [taskFilter, setTaskFilter] = useState<string>("all")
  const [fromDate, setFromDate] = useState<string>("")
  const [toDate, setToDate] = useState<string>("")

  // Selection for bulk approve
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [approving, setApproving] = useState(false)

  // Edit draft dialog
  const [editItem, setEditItem] = useState<LaborEntryDetailDto | null>(null)
  const [editQtyProduced, setEditQtyProduced] = useState("")
  const [editQtyAccepted, setEditQtyAccepted] = useState("")
  const [editBonusDzd, setEditBonusDzd] = useState("")
  const [editNotes, setEditNotes] = useState("")
  const [editSubmitting, setEditSubmitting] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)

  // Cancel dialog
  const [cancelItem, setCancelItem] = useState<LaborEntryDetailDto | null>(null)
  const [cancelReason, setCancelReason] = useState("")
  const [cancelSubmitting, setCancelSubmitting] = useState(false)
  const [cancelError, setCancelError] = useState<string | null>(null)

  // Manual entry dialog
  const [manualOpen, setManualOpen] = useState(false)
  const [manualTask, setManualTask] = useState<string>("")
  const [manualDate, setManualDate] = useState(today)
  const [manualMode, setManualMode] = useState<"team" | "per_worker">("team")
  const [manualWorkers, setManualWorkers] = useState<string[]>([])
  const [manualTeamQty, setManualTeamQty] = useState("")
  const [manualTeamAccepted, setManualTeamAccepted] = useState("")
  const [manualTeamBonus, setManualTeamBonus] = useState("")
  const [manualPerWorker, setManualPerWorker] = useState<
    Array<{ employeeId: string; qtyProduced: string; qtyAccepted: string; bonusDzd: string }>
  >([])
  const [manualSubmitting, setManualSubmitting] = useState(false)
  const [manualError, setManualError] = useState<string | null>(null)
  const [manualRequestId, setManualRequestId] = useState<string>("")
  const [manualFieldErrors, setManualFieldErrors] = useState<Record<string, string | undefined>>({})

  // Balances Tab State
  const [balances, setBalances] = useState<PieceBalanceItemDto[]>([])
  const [balancesLoading, setBalancesLoading] = useState(false)
  const [statementSummaries, setStatementSummaries] = useState<
    Map<
      string,
      {
        earnings: string | null
        topUps: string | null
        advances: string | null
        payments: string | null
      }
    >
  >(new Map())
  const [selectedStatementWorker, setSelectedStatementWorker] = useState<{
    id: string
    name: string
  } | null>(null)

  // Payment dialog state for balances tab
  const [paymentDialogOpen, setPaymentDialogOpen] = useState(false)
  const [paymentWorkerId, setPaymentWorkerId] = useState("")
  const [paymentWorkerName, setPaymentWorkerName] = useState("")
  const [paymentKind, setPaymentKind] = useState<PaymentKind>("payment")
  const [paymentAmountDzd, setPaymentAmountDzd] = useState<string | undefined>()

  const loadEntries = async () => {
    setLoading(true)
    setError(null)
    try {
      const [entriesRes, empRes] = await Promise.all([
        getLaborEntries({
          data: {
            status: statusFilter !== "all" ? (statusFilter as LaborStatus) : undefined,
            employeeId: workerFilter !== "all" ? workerFilter : undefined,
            task: taskFilter !== "all" ? taskFilter : undefined,
            from: fromDate || undefined,
            to: toDate || undefined,
          },
        }),
        getEmployees({ data: { active: true } }),
      ])
      setEntries(entriesRes.rows)
      setEmployees(empRes.rows)
      setSelectedIds([])
    } catch (err) {
      setError(err instanceof Error ? err.message : "errors.server")
    } finally {
      setLoading(false)
    }
  }

  const loadBalances = async () => {
    setBalancesLoading(true)
    try {
      const res = await getPieceBalances()
      setBalances(res.rows)
      const summariesMap = new Map<
        string,
        {
          earnings: string | null
          topUps: string | null
          advances: string | null
          payments: string | null
        }
      >()
      await Promise.all(
        res.rows.map(async (b) => {
          try {
            const stmtRes = await getPieceStatementFn({
              data: { employeeId: b.employeeId, date: today },
            })
            summariesMap.set(b.employeeId, {
              earnings: stmtRes.statement.earnings,
              topUps: stmtRes.statement.topUps,
              advances: stmtRes.statement.advances,
              payments: stmtRes.statement.payments,
            })
          } catch {
            summariesMap.set(b.employeeId, {
              earnings: null,
              topUps: null,
              advances: null,
              payments: null,
            })
          }
        })
      )
      setStatementSummaries(summariesMap)
    } catch {
      // ignore
    } finally {
      setBalancesLoading(false)
    }
  }

  useEffect(() => {
    if (activeTab === "entries") {
      void loadEntries()
    } else {
      void loadBalances()
    }
  }, [activeTab, statusFilter, workerFilter, taskFilter, fromDate, toDate])

  const draftEntries = useMemo(() => {
    return entries.filter((e) => e.status === "draft")
  }, [entries])

  const toggleSelectAllDrafts = () => {
    if (selectedIds.length === draftEntries.length) {
      setSelectedIds([])
    } else {
      setSelectedIds(draftEntries.map((e) => e.id))
    }
  }

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    )
  }

  const handleBulkApprove = async () => {
    if (selectedIds.length === 0) return
    setApproving(true)
    const res = await callAction(() =>
      approveLaborEntriesFn({
        data: { ids: selectedIds },
      })
    )
    setApproving(false)
    if (res.ok) {
      void loadEntries()
    } else {
      setError(t(res.error.key as MessageKey))
    }
  }

  const openEditDraft = (item: LaborEntryDetailDto) => {
    setEditItem(item)
    setEditQtyProduced(formatLaborInputQuantity(item.qtyProduced))
    setEditQtyAccepted(formatLaborInputQuantity(item.qtyAccepted))
    setEditBonusDzd(item.bonus ? (Number(item.bonus) / 100).toString() : "")
    setEditNotes(item.notes ?? "")
    setEditError(null)
  }

  const handleEditDraftSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!editItem) return
    setEditSubmitting(true)
    setEditError(null)

    const res = await callAction(() =>
      updateLaborEntryFn({
        data: {
          id: editItem.id,
          input: {
            qtyProduced: editQtyProduced.trim() || undefined,
            qtyAccepted: editQtyAccepted.trim() ? editQtyAccepted.trim() : null,
            bonusDzd: editBonusDzd.trim() ? editBonusDzd.trim() : null,
            notes: editNotes.trim() ? editNotes.trim() : null,
          },
        },
      })
    )

    setEditSubmitting(false)
    if (res.ok) {
      setEditItem(null)
      void loadEntries()
    } else {
      setEditError(t(res.error.key as MessageKey))
    }
  }

  const openCancel = (item: LaborEntryDetailDto) => {
    setCancelItem(item)
    setCancelReason("")
    setCancelError(null)
  }

  const handleCancelSubmit = async () => {
    if (!cancelItem) return
    if (!cancelReason.trim()) {
      setCancelError(t("errors.field.required"))
      return
    }
    setCancelSubmitting(true)
    setCancelError(null)

    const res = await callAction(() =>
      cancelLaborEntryFn({
        data: {
          id: cancelItem.id,
          reason: cancelReason.trim(),
        },
      })
    )

    setCancelSubmitting(false)
    if (res.ok) {
      setCancelItem(null)
      void loadEntries()
    } else {
      setCancelError(t(res.error.key as MessageKey))
    }
  }

  const openManualEntry = () => {
    setManualRequestId(crypto.randomUUID())
    setManualFieldErrors({})
    setManualTask("")
    setManualDate(today)
    setManualMode("team")
    setManualWorkers([])
    setManualTeamQty("")
    setManualTeamAccepted("")
    setManualTeamBonus("")
    setManualPerWorker([])
    setManualError(null)
    setManualOpen(true)
  }

  const addManualWorker = (id: string) => {
    if (!id || manualWorkers.includes(id)) return
    setManualWorkers((prev) => [...prev, id])
    setManualPerWorker((prev) => [
      ...prev,
      { employeeId: id, qtyProduced: "", qtyAccepted: "", bonusDzd: "" },
    ])
  }

  const removeManualWorker = (id: string) => {
    const idx = manualWorkers.indexOf(id)
    setManualWorkers((prev) => prev.filter((i) => i !== id))
    setManualPerWorker((prev) => prev.filter((w) => w.employeeId !== id))
    setManualFieldErrors((prev) => {
      const next: Record<string, string | undefined> = {}
      for (const [key, val] of Object.entries(prev)) {
        if (
          key === `employeeIds.${idx}` ||
          key === `perWorker.${idx}` ||
          key.startsWith(`perWorker.${idx}.`)
        ) {
          continue
        }
        const empMatch = key.match(/^employeeIds\.(\d+)$/)
        if (empMatch && empMatch[1]) {
          const num = parseInt(empMatch[1], 10)
          if (num > idx) {
            next[`employeeIds.${num - 1}`] = val
            continue
          }
        }
        const pwMatch = key.match(/^perWorker\.(\d+)(\..+)?$/)
        if (pwMatch && pwMatch[1]) {
          const num = parseInt(pwMatch[1], 10)
          if (num > idx) {
            next[`perWorker.${num - 1}${pwMatch.at(2) ?? ""}`] = val
            continue
          }
        }
        next[key] = val
      }
      return next
    })
  }

  const updateManualPerWorkerLine = (
    id: string,
    patch: Partial<{ qtyProduced: string; qtyAccepted: string; bonusDzd: string }>
  ) => {
    setManualPerWorker((prev) =>
      prev.map((w) => (w.employeeId === id ? { ...w, ...patch } : w))
    )
  }

  const handleManualSubmit = async (e: FormEvent) => {
    e.preventDefault()
    const fieldErrs: Record<string, string> = {}
    if (!manualTask) {
      fieldErrs.task = "errors.field.required"
    }
    if (manualWorkers.length === 0) {
      fieldErrs.employeeIds = "errors.field.required"
    }
    if (manualMode === "team" && !manualTeamQty.trim()) {
      fieldErrs.teamQty = "errors.field.required"
    }

    if (Object.keys(fieldErrs).length > 0) {
      setManualFieldErrors(fieldErrs)
      setManualError(t("errors.field.required"))
      return
    }

    setManualSubmitting(true)
    setManualError(null)
    setManualFieldErrors({})

    const reqId = manualRequestId || crypto.randomUUID()
    if (!manualRequestId) {
      setManualRequestId(reqId)
    }

    const payload: Record<string, unknown> = {
      requestId: reqId,
      task: manualTask,
      workDate: manualDate,
      mode: manualMode,
    }

    if (manualMode === "team") {
      payload.employeeIds = manualWorkers
      payload.teamQty = manualTeamQty.trim() || undefined
      payload.teamAccepted = manualTeamAccepted.trim() || undefined
      payload.teamBonus = manualTeamBonus.trim() || undefined
      payload.teamBonusDzd = manualTeamBonus.trim() || undefined
    } else {
      payload.perWorker = manualPerWorker.map((w) => ({
        employeeId: w.employeeId,
        qtyProduced: w.qtyProduced.trim(),
        qtyAccepted: w.qtyAccepted.trim() || undefined,
        bonusDzd: w.bonusDzd.trim() || undefined,
      }))
    }

    const res = await callAction(() =>
      createManualLaborFn({
        data: {
          input: payload as any,
          idempotencyKey: reqId,
        },
      })
    )

    setManualSubmitting(false)
    if (res.ok) {
      setManualOpen(false)
      setManualRequestId("")
      setManualFieldErrors({})
      void loadEntries()
    } else {
      setManualError(t(res.error.key as MessageKey))
      if (res.error.fieldErrors) {
        setManualFieldErrors(res.error.fieldErrors)
      }
    }
  }

  const openBalancePayment = (item: PieceBalanceItemDto, kind: PaymentKind) => {
    setPaymentWorkerId(item.employeeId)
    setPaymentWorkerName(item.employeeName)
    setPaymentKind(kind)
    if (kind === "payment" && item.balance) {
      const balCentimes = BigInt(item.balance)
      if (balCentimes > 0n) {
        setPaymentAmountDzd((Number(balCentimes) / 100).toString())
      } else {
        setPaymentAmountDzd(undefined)
      }
    } else {
      setPaymentAmountDzd(undefined)
    }
    setPaymentDialogOpen(true)
  }

  const getStatusBadge = (status: LaborStatus) => {
    switch (status) {
      case "draft":
        return <Badge variant="secondary">{t("wages.laborStatuses.draft")}</Badge>
      case "approved":
        return (
          <Badge variant="outline" className="border-emerald-500/40 text-emerald-600 dark:text-emerald-400">
            {t("wages.laborStatuses.approved")}
          </Badge>
        )
      case "cancelled":
        return <Badge variant="destructive">{t("wages.laborStatuses.cancelled")}</Badge>
      default:
        return <Badge variant="outline">{status}</Badge>
    }
  }

  const getSourceDisplay = (entry: LaborEntryDetailDto) => {
    if (entry.sourceType === "run" && entry.sourceId) {
      return (
        <Link
          to="/production/runs/$id"
          params={{ id: entry.sourceId }}
          className="text-primary hover:underline font-mono text-xs"
        >
          {t("wages.labor.sourceRun", { number: entry.sourceId.slice(0, 8) })}
        </Link>
      )
    }
    if (entry.sourceType === "operation" && entry.sourceId) {
      return (
        <span className="font-mono text-xs text-muted-foreground">
          {t("wages.labor.sourceOp", { type: entry.sourceId.slice(0, 8) })}
        </span>
      )
    }
    return <span className="text-xs text-muted-foreground">{t("wages.labor.sourceManual")}</span>
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <ClipboardList className="size-6 text-primary" />
            {t("wages.labor.title")}
          </h1>
          <p className="text-sm text-muted-foreground">{t("wages.labor.subtitle")}</p>
        </div>

        {canRecord && (
          <Button type="button" onClick={openManualEntry}>
            <Plus className="me-2 size-4" />
            {t("wages.labor.manualEntry")}
          </Button>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
        >
          <AlertCircle className="size-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={(val) => setActiveTab(val as "entries" | "balances")}>
        <TabsList>
          <TabsTrigger value="entries" className="flex items-center gap-2">
            <ClipboardList className="size-4" />
            {t("wages.labor.tabEntries")}
          </TabsTrigger>
          <TabsTrigger value="balances" className="flex items-center gap-2">
            <Wallet className="size-4" />
            {t("wages.labor.tabBalances")}
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: Entries */}
        <TabsContent value="entries" className="space-y-4 pt-2">
          {/* Filters */}
          <Card className="p-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
              {/* Status */}
              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">
                  {t("wages.labor.filterStatus")}
                </label>
                <Select value={statusFilter} onValueChange={(val) => setStatusFilter(val ?? "all")}>
                  <SelectTrigger>
                    <SelectValue placeholder={t("wages.labor.filterStatus")}>
                      {statusFilter === "all"
                        ? t("wages.labor.filterStatus")
                        : t(`wages.laborStatuses.${statusFilter}` as MessageKey)}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t("wages.labor.filterStatus")}</SelectItem>
                    {LABOR_STATUSES.map((s) => (
                      <SelectItem key={s} value={s}>
                        {t(`wages.laborStatuses.${s}` as MessageKey)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Worker */}
              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">
                  {t("wages.labor.filterWorker")}
                </label>
                <Select value={workerFilter} onValueChange={(val) => setWorkerFilter(val ?? "all")}>
                  <SelectTrigger>
                    <SelectValue placeholder={t("wages.labor.filterWorker")}>
                      {workerFilter === "all"
                        ? t("wages.labor.filterWorker")
                        : (employees.find((e) => e.id === workerFilter)?.name ?? workerFilter)}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t("wages.labor.filterWorker")}</SelectItem>
                    {employees.map((e) => (
                      <SelectItem key={e.id} value={e.id}>
                        {e.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Task */}
              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">
                  {t("wages.labor.filterTask")}
                </label>
                <Select value={taskFilter} onValueChange={(val) => setTaskFilter(val ?? "all")}>
                  <SelectTrigger>
                    <SelectValue placeholder={t("wages.labor.filterTask")}>
                      {taskFilter === "all"
                        ? t("wages.labor.filterTask")
                        : t(`wages.tasks.${taskFilter}` as MessageKey)}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t("wages.labor.filterTask")}</SelectItem>
                    {WAGE_TASKS.map((task: string) => (
                      <SelectItem key={task} value={task}>
                        {t(`wages.tasks.${task}` as MessageKey)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* From Date */}
              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">
                  {t("wages.payments.filterFrom")}
                </label>
                <Input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                />
              </div>

              {/* To Date */}
              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">
                  {t("wages.payments.filterTo")}
                </label>
                <Input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                />
              </div>
            </div>
          </Card>

          {/* Bulk approve banner */}
          {canRecord && selectedIds.length > 0 && (
            <div className="flex items-center justify-between p-3 bg-primary/10 border border-primary/30 rounded-lg">
              <span className="text-sm font-medium">
                {t("wages.labor.approveSelected", { count: selectedIds.length })}
              </span>
              <Button
                type="button"
                size="sm"
                onClick={handleBulkApprove}
                disabled={approving}
              >
                <CheckCircle2 className="me-2 size-4" />
                {approving ? t("wages.labor.approving") : t("wages.labor.approveSelected", { count: selectedIds.length })}
              </Button>
            </div>
          )}

          {/* Entries Table */}
          <Card className="overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  {canRecord && (
                    <TableHead className="w-10">
                      <Checkbox
                        checked={
                          draftEntries.length > 0 && selectedIds.length === draftEntries.length
                        }
                        onCheckedChange={toggleSelectAllDrafts}
                        disabled={draftEntries.length === 0}
                      />
                    </TableHead>
                  )}
                  <TableHead>{t("wages.labor.columns.date")}</TableHead>
                  <TableHead>{t("wages.labor.columns.worker")}</TableHead>
                  <TableHead>{t("wages.labor.columns.task")}</TableHead>
                  <TableHead>{t("wages.labor.columns.source")}</TableHead>
                  <TableHead className="text-end">{t("wages.labor.columns.produced")}</TableHead>
                  <TableHead className="text-end">{t("wages.labor.columns.accepted")}</TableHead>
                  {hasWagesView && (
                    <>
                      <TableHead className="text-end">{t("wages.labor.columns.rate")}</TableHead>
                      <TableHead className="text-end">{t("wages.labor.columns.bonus")}</TableHead>
                      <TableHead className="text-end">{t("wages.labor.columns.amount")}</TableHead>
                    </>
                  )}
                  <TableHead>{t("wages.labor.columns.status")}</TableHead>
                  {canRecord && (
                    <TableHead className="text-end">{t("wages.labor.columns.actions")}</TableHead>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell
                      colSpan={canRecord ? (hasWagesView ? 11 : 8) : hasWagesView ? 10 : 7}
                      className="text-center py-8 text-muted-foreground"
                    >
                      ...
                    </TableCell>
                  </TableRow>
                ) : entries.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={canRecord ? (hasWagesView ? 11 : 8) : hasWagesView ? 10 : 7}
                      className="text-center py-8 text-muted-foreground"
                    >
                      {t("wages.labor.empty")}
                    </TableCell>
                  </TableRow>
                ) : (
                  entries.map((entry) => {
                    const isDraft = entry.status === "draft"
                    const isSelected = selectedIds.includes(entry.id)

                    return (
                      <TableRow key={entry.id}>
                        {canRecord && (
                          <TableCell>
                            {isDraft && (
                              <Checkbox
                                checked={isSelected}
                                onCheckedChange={() => toggleSelect(entry.id)}
                              />
                            )}
                          </TableCell>
                        )}
                        <TableCell className="text-xs whitespace-nowrap">{entry.workDate}</TableCell>
                        <TableCell className="font-medium whitespace-nowrap">
                          {entry.employeeName}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          {t(`wages.tasks.${entry.task}` as MessageKey)}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">{getSourceDisplay(entry)}</TableCell>
                        <TableCell className="text-end font-mono">
                          {formatLaborQuantity(entry.qtyProduced, entry.basis, entry.task, locale)}
                        </TableCell>
                        <TableCell className="text-end font-mono">
                          {entry.qtyAccepted !== null
                            ? formatLaborQuantity(entry.qtyAccepted, entry.basis, entry.task, locale)
                            : "—"}
                        </TableCell>
                        {hasWagesView && (
                          <>
                            <TableCell className="text-end font-mono text-xs">
                              {entry.rate ? formatStockPrice(entry.rate, locale) : "—"}
                            </TableCell>
                            <TableCell className="text-end font-mono text-xs">
                              {entry.bonus ? formatStockPrice(entry.bonus, locale) : "—"}
                            </TableCell>
                            <TableCell className="text-end font-mono font-semibold">
                              {entry.amount ? formatStockPrice(entry.amount, locale) : "—"}
                            </TableCell>
                          </>
                        )}
                        <TableCell>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {getStatusBadge(entry.status)}
                            {entry.amount === null && (
                              <span className="text-[11px] text-muted-foreground">
                                {t("wages.labor.unpaidBadge")}
                              </span>
                            )}
                          </div>
                        </TableCell>
                        {canRecord && (
                          <TableCell className="text-end">
                            {isDraft && (
                              <div className="flex items-center justify-end gap-1">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  className="h-8 px-2"
                                  onClick={() => openEditDraft(entry)}
                                >
                                  <Edit2 className="size-3.5 me-1" />
                                  {t("wages.labor.editDraft")}
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  className="h-8 px-2 text-destructive hover:bg-destructive/10"
                                  onClick={() => openCancel(entry)}
                                >
                                  <Trash2 className="size-3.5 me-1" />
                                  {t("wages.labor.cancelEntry")}
                                </Button>
                              </div>
                            )}
                          </TableCell>
                        )}
                      </TableRow>
                    )
                  })
                )}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>

        {/* Tab 2: Balances */}
        <TabsContent value="balances" className="space-y-4 pt-2">
          {selectedStatementWorker ? (
            <div className="space-y-4">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setSelectedStatementWorker(null)}
              >
                &larr; {t("wages.contracts.backToList")}
              </Button>
              <PieceStatement
                employeeId={selectedStatementWorker.id}
                employeeName={selectedStatementWorker.name}
                permissions={effectivePermissions}
                onRefresh={loadBalances}
              />
            </div>
          ) : (
            <Card className="overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("wages.piece.columns.worker")}</TableHead>
                    <TableHead>{t("wages.piece.columns.status")}</TableHead>
                    <TableHead className="text-end">{t("wages.piece.columns.earnings")}</TableHead>
                    <TableHead className="text-end">{t("wages.piece.columns.topUps")}</TableHead>
                    <TableHead className="text-end">{t("wages.piece.columns.advances")}</TableHead>
                    <TableHead className="text-end">{t("wages.piece.columns.payments")}</TableHead>
                    <TableHead className="text-end">{t("wages.piece.columns.balance")}</TableHead>
                    <TableHead className="text-end">{t("wages.piece.columns.actions")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {balancesLoading ? (
                    <TableRow>
                      <TableCell colSpan={8} className="text-center py-8 text-muted-foreground">
                        ...
                      </TableCell>
                    </TableRow>
                  ) : balances.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={8} className="text-center py-8 text-muted-foreground">
                        {t("wages.piece.emptyBalances")}
                      </TableCell>
                    </TableRow>
                  ) : (
                    balances.map((b) => {
                      const summary = statementSummaries.get(b.employeeId)
                      return (
                        <TableRow key={b.employeeId}>
                          <TableCell className="font-semibold">{b.employeeName}</TableCell>
                          <TableCell>
                            <Badge variant={b.active ? "outline" : "secondary"}>
                              {b.active ? t("wages.activeStatus") : t("wages.inactiveStatus")}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-end font-mono">
                            {summary?.earnings ? formatStockPrice(summary.earnings, locale) : "—"}
                          </TableCell>
                          <TableCell className="text-end font-mono text-purple-600 dark:text-purple-400">
                            {summary?.topUps ? formatStockPrice(summary.topUps, locale) : "—"}
                          </TableCell>
                          <TableCell className="text-end font-mono text-amber-600 dark:text-amber-400">
                            {summary?.advances ? formatStockPrice(summary.advances, locale) : "—"}
                          </TableCell>
                          <TableCell className="text-end font-mono text-emerald-600 dark:text-emerald-400">
                            {summary?.payments ? formatStockPrice(summary.payments, locale) : "—"}
                          </TableCell>
                          <TableCell className="text-end font-mono font-bold text-base">
                            {b.balance ? formatStockPrice(b.balance, locale) : "—"}
                          </TableCell>
                          <TableCell className="text-end">
                            <div className="flex items-center justify-end gap-1.5">
                              {canRecord && (
                                <>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => openBalancePayment(b, "advance")}
                                  >
                                    {t("wages.piece.advances")}
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="default"
                                    size="sm"
                                    onClick={() => openBalancePayment(b, "payment")}
                                  >
                                    {t("wages.piece.payments")}
                                  </Button>
                                </>
                              )}
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() =>
                                  setSelectedStatementWorker({
                                    id: b.employeeId,
                                    name: b.employeeName,
                                  })
                                }
                              >
                                {t("wages.piece.viewStatement")}
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      )
                    })
                  )}
                </TableBody>
              </Table>
            </Card>
          )}
        </TabsContent>
      </Tabs>

      {/* Edit Draft Dialog */}
      <Dialog open={Boolean(editItem)} onOpenChange={(open) => !open && setEditItem(null)}>
        <DialogContent className="max-w-md">
          <form onSubmit={handleEditDraftSubmit} className="space-y-4">
            <DialogHeader>
              <DialogTitle>{t("wages.labor.editDialog.title")}</DialogTitle>
            </DialogHeader>

            {editError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
              >
                <AlertCircle className="size-4 shrink-0" />
                <span>{editError}</span>
              </div>
            )}

            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="edit-produced">
                  {t("wages.labor.editDialog.qtyProduced")}
                  <span className="text-destructive"> *</span>
                </Label>
                <Input
                  id="edit-produced"
                  value={editQtyProduced}
                  onChange={(e) => setEditQtyProduced(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="edit-accepted">{t("wages.labor.editDialog.qtyAccepted")}</Label>
                <Input
                  id="edit-accepted"
                  value={editQtyAccepted}
                  onChange={(e) => setEditQtyAccepted(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="edit-bonus">{t("wages.labor.editDialog.bonus")}</Label>
                <Input
                  id="edit-bonus"
                  placeholder={t("wages.labor.editDialog.bonusPlaceholder")}
                  value={editBonusDzd}
                  onChange={(e) => setEditBonusDzd(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="edit-notes">{t("wages.labor.editDialog.notes")}</Label>
                <Textarea
                  id="edit-notes"
                  rows={2}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                />
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={editSubmitting}
                onClick={() => setEditItem(null)}
              >
                {t("purchasing.actions.cancel")}
              </Button>
              <Button type="submit" disabled={editSubmitting}>
                {editSubmitting ? "..." : t("wages.labor.editDialog.save")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Cancel Entry Dialog */}
      <Dialog open={Boolean(cancelItem)} onOpenChange={(open) => !open && setCancelItem(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t("wages.labor.cancelDialog.title")}</DialogTitle>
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

          <div className="space-y-2">
            <Label htmlFor="cancel-labor-reason">
              {t("wages.labor.cancelDialog.reason")}
              <span className="text-destructive"> *</span>
            </Label>
            <Textarea
              id="cancel-labor-reason"
              placeholder={t("wages.labor.cancelDialog.reasonPlaceholder")}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              rows={3}
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={cancelSubmitting}
              onClick={() => setCancelItem(null)}
            >
              {t("purchasing.actions.cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={cancelSubmitting}
              onClick={handleCancelSubmit}
            >
              {cancelSubmitting ? "..." : t("wages.labor.cancelDialog.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Manual Entry Dialog */}
      <Dialog
        open={manualOpen}
        onOpenChange={(open) => {
          setManualOpen(open)
          if (open && !manualRequestId) {
            setManualRequestId(crypto.randomUUID())
          }
          if (!open) {
            setManualRequestId("")
            setManualFieldErrors({})
          }
        }}
      >
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <form onSubmit={handleManualSubmit} className="space-y-4">
            <DialogHeader>
              <DialogTitle>{t("wages.labor.manualDialog.title")}</DialogTitle>
              <DialogDescription>{t("wages.labor.manualDialog.description")}</DialogDescription>
            </DialogHeader>

            {(manualError || Object.keys(manualFieldErrors).length > 0) && (
              <div
                role="alert"
                className="space-y-1 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
              >
                {manualError && (
                  <div className="flex items-center gap-2">
                    <AlertCircle className="size-4 shrink-0" />
                    <span>{manualError}</span>
                  </div>
                )}
                {Object.entries(manualFieldErrors).map(([field, errKey]) => (
                  <div key={field} className="text-xs text-destructive ps-6">
                    <span className="font-semibold">{field}: </span>
                    {t(errKey as MessageKey) || errKey}
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Task */}
              <div className="space-y-1.5">
                <Label htmlFor="manual-task">
                  {t("wages.labor.manualDialog.task")}
                  <span className="text-destructive"> *</span>
                </Label>
                <Select
                  value={manualTask}
                  onValueChange={(val) => {
                    setManualTask(val ? String(val) : "")
                    setManualFieldErrors((prev) => ({ ...prev, task: "" }))
                  }}
                >
                  <SelectTrigger id="manual-task">
                    <SelectValue placeholder={t("wages.labor.manualDialog.taskPlaceholder")}>
                      {manualTask ? t(`wages.tasks.${manualTask}` as MessageKey) : undefined}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {WAGE_TASKS.map((task: string) => (
                      <SelectItem key={task} value={task}>
                        {t(`wages.tasks.${task}` as MessageKey)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {manualFieldErrors.task && (
                  <p className="text-xs text-destructive">
                    {t(manualFieldErrors.task as MessageKey) || manualFieldErrors.task}
                  </p>
                )}
              </div>

              {/* Date */}
              <div className="space-y-1.5">
                <Label htmlFor="manual-date">
                  {t("wages.labor.manualDialog.date")}
                  <span className="text-destructive"> *</span>
                </Label>
                <Input
                  id="manual-date"
                  type="date"
                  value={manualDate}
                  onChange={(e) => {
                    setManualDate(e.target.value)
                    setManualFieldErrors((prev) => ({ ...prev, workDate: "" }))
                  }}
                />
                {manualFieldErrors.workDate && (
                  <p className="text-xs text-destructive">
                    {t(manualFieldErrors.workDate as MessageKey) || manualFieldErrors.workDate}
                  </p>
                )}
              </div>

              {/* Mode switch */}
              <div className="space-y-1.5 sm:col-span-2">
                <Label className="block">{t("wages.labor.manualDialog.mode")}</Label>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={manualMode === "team" ? "default" : "outline"}
                    onClick={() => setManualMode("team")}
                  >
                    <Users className="me-1.5 size-4" />
                    {t("wages.labor.manualDialog.modeTeam")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={manualMode === "per_worker" ? "default" : "outline"}
                    onClick={() => setManualMode("per_worker")}
                  >
                    <User className="me-1.5 size-4" />
                    {t("wages.labor.manualDialog.modePerWorker")}
                  </Button>
                </div>
              </div>

              {/* Worker select */}
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="manual-worker-select">
                  {t("wages.labor.manualDialog.selectWorkers")}
                  <span className="text-destructive"> *</span>
                </Label>
                <Select
                  value=""
                  onValueChange={(val) => {
                    if (val) {
                      addManualWorker(val)
                      setManualFieldErrors((prev) => ({ ...prev, employeeIds: "" }))
                    }
                  }}
                >
                  <SelectTrigger id="manual-worker-select">
                    <SelectValue placeholder={t("wages.labor.manualDialog.selectWorkersPlaceholder")} />
                  </SelectTrigger>
                  <SelectContent>
                    {employees
                      .filter((e) => !manualWorkers.includes(e.id))
                      .map((e) => (
                        <SelectItem key={e.id} value={e.id}>
                          {e.name}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
                {manualFieldErrors.employeeIds && (
                  <p className="text-xs text-destructive">
                    {t(manualFieldErrors.employeeIds as MessageKey) || manualFieldErrors.employeeIds}
                  </p>
                )}
              </div>
            </div>

            {/* Team Mode inputs */}
            {manualMode === "team" && manualWorkers.length > 0 && (
              <div className="space-y-3 p-3 bg-muted/20 border rounded-lg">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="manual-team-qty">
                      {t("wages.labor.manualDialog.teamQty")}
                      <span className="text-destructive"> *</span>
                    </Label>
                    <Input
                      id="manual-team-qty"
                      placeholder={t("wages.labor.manualDialog.teamQtyPlaceholder")}
                      value={manualTeamQty}
                      onChange={(e) => {
                        setManualTeamQty(e.target.value)
                        setManualFieldErrors((prev) => ({ ...prev, teamQty: "" }))
                      }}
                    />
                    {manualFieldErrors.teamQty && (
                      <p className="text-xs text-destructive">
                        {t(manualFieldErrors.teamQty as MessageKey) || manualFieldErrors.teamQty}
                      </p>
                    )}
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="manual-team-acc">
                      {t("wages.labor.manualDialog.teamAccepted")}
                    </Label>
                    <Input
                      id="manual-team-acc"
                      placeholder={t("wages.labor.manualDialog.teamAcceptedPlaceholder")}
                      value={manualTeamAccepted}
                      onChange={(e) => {
                        setManualTeamAccepted(e.target.value)
                        setManualFieldErrors((prev) => ({ ...prev, teamAccepted: "" }))
                      }}
                    />
                    {manualFieldErrors.teamAccepted && (
                      <p className="text-xs text-destructive">
                        {t(manualFieldErrors.teamAccepted as MessageKey) || manualFieldErrors.teamAccepted}
                      </p>
                    )}
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="manual-team-bonus">
                      {t("wages.labor.manualDialog.teamBonus")}
                    </Label>
                    <Input
                      id="manual-team-bonus"
                      placeholder={t("wages.labor.manualDialog.teamBonusPlaceholder")}
                      value={manualTeamBonus}
                      onChange={(e) => {
                        setManualTeamBonus(e.target.value)
                        setManualFieldErrors((prev) => ({ ...prev, teamBonus: "", teamBonusDzd: "" }))
                      }}
                    />
                    {(manualFieldErrors.teamBonus || manualFieldErrors.teamBonusDzd) && (
                      <p className="text-xs text-destructive">
                        {t((manualFieldErrors.teamBonus ?? manualFieldErrors.teamBonusDzd) as MessageKey)}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5 pt-1">
                  {manualWorkers.map((id, idx) => {
                    const emp = employees.find((e) => e.id === id)
                    const err = manualFieldErrors[`employeeIds.${idx}`]
                    return (
                      <div key={id} className="flex flex-col gap-0.5">
                        <Badge
                          variant="secondary"
                          className={`gap-1 pe-1 ${err ? "border-destructive text-destructive" : ""}`}
                        >
                          <span>{emp?.name ?? id}</span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="size-4 p-0 hover:bg-transparent"
                            onClick={() => removeManualWorker(id)}
                          >
                            <XCircle className="size-3" />
                          </Button>
                        </Badge>
                        {err && (
                          <span className="text-[10px] text-destructive ps-1">
                            {t(err as MessageKey) || err}
                          </span>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {/* Per Worker Mode inputs */}
            {manualMode === "per_worker" && manualPerWorker.length > 0 && (
              <div className="space-y-2">
                {manualPerWorker.map((w, idx) => {
                  const emp = employees.find((e) => e.id === w.employeeId)
                  const rowErr =
                    manualFieldErrors[`perWorker.${idx}`] ||
                    manualFieldErrors[`perWorker.${idx}.employeeId`]
                  const qtyErr = manualFieldErrors[`perWorker.${idx}.qtyProduced`]
                  const accErr = manualFieldErrors[`perWorker.${idx}.qtyAccepted`]
                  const bonusErr =
                    manualFieldErrors[`perWorker.${idx}.bonusDzd`] ||
                    manualFieldErrors[`perWorker.${idx}.bonus`]
                  return (
                    <div
                      key={w.employeeId}
                      className={`p-3 bg-muted/20 border rounded-lg space-y-2 ${rowErr ? "border-destructive" : ""}`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-sm">{emp?.name ?? w.employeeId}</span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-6 text-muted-foreground hover:text-destructive"
                          onClick={() => removeManualWorker(w.employeeId)}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                      {rowErr && (
                        <p className="text-xs text-destructive">{t(rowErr as MessageKey) || rowErr}</p>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <div className="space-y-1">
                          <Label className="text-xs">
                            {t("wages.labor.manualDialog.workerQty")}
                            <span className="text-destructive"> *</span>
                          </Label>
                          <Input
                            placeholder={t("wages.labor.manualDialog.workerQtyPlaceholder")}
                            value={w.qtyProduced}
                            onChange={(e) => {
                              updateManualPerWorkerLine(w.employeeId, {
                                qtyProduced: e.target.value,
                              })
                              setManualFieldErrors((prev) => ({
                                ...prev,
                                [`perWorker.${idx}.qtyProduced`]: "",
                              }))
                            }}
                          />
                          {qtyErr && (
                            <p className="text-[10px] text-destructive">
                              {t(qtyErr as MessageKey) || qtyErr}
                            </p>
                          )}
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs">
                            {t("wages.labor.manualDialog.workerAccepted")}
                          </Label>
                          <Input
                            placeholder={t("wages.labor.manualDialog.workerAcceptedPlaceholder")}
                            value={w.qtyAccepted}
                            onChange={(e) => {
                              updateManualPerWorkerLine(w.employeeId, {
                                qtyAccepted: e.target.value,
                              })
                              setManualFieldErrors((prev) => ({
                                ...prev,
                                [`perWorker.${idx}.qtyAccepted`]: "",
                              }))
                            }}
                          />
                          {accErr && (
                            <p className="text-[10px] text-destructive">
                              {t(accErr as MessageKey) || accErr}
                            </p>
                          )}
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs">
                            {t("wages.labor.manualDialog.workerBonus")}
                          </Label>
                          <Input
                            placeholder={t("wages.labor.manualDialog.workerBonusPlaceholder")}
                            value={w.bonusDzd}
                            onChange={(e) => {
                              updateManualPerWorkerLine(w.employeeId, {
                                bonusDzd: e.target.value,
                              })
                              setManualFieldErrors((prev) => ({
                                ...prev,
                                [`perWorker.${idx}.bonusDzd`]: "",
                                [`perWorker.${idx}.bonus`]: "",
                              }))
                            }}
                          />
                          {bonusErr && (
                            <p className="text-[10px] text-destructive">
                              {t(bonusErr as MessageKey) || bonusErr}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={manualSubmitting}
                onClick={() => setManualOpen(false)}
              >
                {t("wages.labor.manualDialog.cancel")}
              </Button>
              <Button type="submit" disabled={manualSubmitting}>
                {manualSubmitting ? "..." : t("wages.labor.manualDialog.submit")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Payment Dialog for Balances */}
      <PaymentDialog
        open={paymentDialogOpen}
        onOpenChange={setPaymentDialogOpen}
        prefilledWorkerId={paymentWorkerId}
        prefilledWorkerName={paymentWorkerName}
        prefilledKind={paymentKind}
        prefilledTargetType="piece"
        prefilledPayType="piece"
        prefilledAmountDzd={paymentAmountDzd}
        onSuccess={() => {
          void loadBalances()
        }}
      />
    </div>
  )
}
