import { useEffect, useState  } from "react"
import type {FormEvent} from "react";
import { Link, useNavigate } from "@tanstack/react-router"
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  DollarSign,
  History,
  Save,
  XCircle,
} from "lucide-react"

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
import { Textarea } from "@workspace/ui/components/textarea"
import {
  can,
  todayInAlgeria
  
  
} from "@workspace/domain"
import type {ContractStatus, PaymentKind} from "@workspace/domain";
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { formatStockPrice } from "@/components/stock/quantity-format"
import { callAction } from "@/lib/call-action"
import {
  cancelContractFn,
  completeContractFn,
  createContractFn,
  getContractFn,
  getEmployees,
  updateContractFn
  
  
} from "@/server/wages"
import type {ContractDetailDto, EmployeeListItemDto} from "@/server/wages";
import { processActionResultError  } from "./form-errors"
import type {FormErrorState} from "./form-errors";
import { PaymentDialog } from "./payment-dialog"

const CONTRACT_RENDERED_FIELDS = new Set([
  "employeeId",
  "description",
  "agreedAmountDzd",
  "agreedAmount",
  "startDate",
  "deadline",
  "targetType",
  "targetId",
  "notes",
])

export function ContractEditor({
  contractId,
  permissions = [],
}: {
  contractId: string
  permissions?: readonly string[]
}) {
  const { t, locale } = useI18n()
  const navigate = useNavigate()
  const isNew = contractId === "new"
  const canRecord = can(permissions, "wages.record")
  const today = todayInAlgeria()

  const [idempotencyKey] = useState(() => crypto.randomUUID())
  const [contract, setContract] = useState<ContractDetailDto | null>(null)
  const [contractWorkers, setContractWorkers] = useState<EmployeeListItemDto[]>([])
  const [loading, setLoading] = useState(!isNew)
  const [loadError, setLoadError] = useState<string | null>(null)

  // Form Fields
  const [employeeId, setEmployeeId] = useState("")
  const [description, setDescription] = useState("")
  const [agreedAmountDzd, setAgreedAmountDzd] = useState("")
  const [startDate, setStartDate] = useState(today)
  const [deadline, setDeadline] = useState("")
  const [targetType, setTargetType] = useState<"none" | "run" | "batch">("none")
  const [targetId, setTargetId] = useState("")
  const [notes, setNotes] = useState("")

  const [submitting, setSubmitting] = useState(false)
  const [errorState, setErrorState] = useState<FormErrorState>({
    fieldErrors: {},
    bannerError: null,
  })

  // Cancel dialog
  const [cancelOpen, setCancelOpen] = useState(false)
  const [cancelReason, setCancelReason] = useState("")
  const [cancelling, setCancelling] = useState(false)
  const [cancelError, setCancelError] = useState<string | null>(null)

  // Payment dialog
  const [paymentDialogOpen, setPaymentDialogOpen] = useState(false)
  const [paymentKind, setPaymentKind] = useState<PaymentKind>("payment")
  const [paymentAmountDzd, setPaymentAmountDzd] = useState<string | undefined>(undefined)

  const loadData = async () => {
    try {
      const workersRes = await getEmployees({ data: { payType: "contract" } })
      setContractWorkers(workersRes.rows)

      if (!isNew) {
        const detailRes = await getContractFn({ data: { id: contractId } })
        {
          const detail = detailRes.detail
          setContract(detail)
          setEmployeeId(detail.employeeId)
          setDescription(detail.description)
          // Agreed amount in DZD for editable input
          const agreedDzd = detail.agreedAmount
            ? (Number(detail.agreedAmount) / 100).toString()
            : ""
          setAgreedAmountDzd(agreedDzd)
          setStartDate(detail.startDate)
          setDeadline(detail.deadline)
          setTargetType(
            detail.runId ? "run" : detail.batchId ? "batch" : "none"
          )
          setTargetId(detail.runId ?? detail.batchId ?? "")
          setNotes(detail.notes ?? "")
        }
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "errors.server")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadData()
  }, [contractId, isNew])

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    setErrorState({ fieldErrors: {}, bannerError: null })

    const isFieldRendered = (field: string) => CONTRACT_RENDERED_FIELDS.has(field)

    if (isNew) {
      const payload = {
        employeeId: employeeId || undefined,
        description: description.trim() || undefined,
        agreedAmountDzd: agreedAmountDzd.trim() || undefined,
        startDate: startDate.trim() || undefined,
        deadline: deadline.trim() || undefined,
        targetType: targetType !== "none" ? targetType : undefined,
        targetId: targetId.trim() || undefined,
        notes: notes.trim() || undefined,
      }

      const res = await callAction(() =>
        createContractFn({
          data: {
            input: payload,
            idempotencyKey,
          },
        })
      )

      setSubmitting(false)
      if (res.ok) {
        void navigate({
          to: "/workers/contracts/$id",
          params: { id: res.data.id },
        })
      } else {
        const state = processActionResultError(res.error, isFieldRendered, t)
        setErrorState(state)
      }
    } else {
      const patch = {
        description: description.trim() || undefined,
        agreedAmountDzd: agreedAmountDzd.trim() || undefined,
        startDate: startDate.trim() || undefined,
        deadline: deadline.trim() || undefined,
        targetType: targetType !== "none" ? targetType : undefined,
        targetId: targetId.trim() || undefined,
        notes: notes.trim() || undefined,
      }

      const res = await callAction(() =>
        updateContractFn({
          data: {
            id: contractId,
            patch,
          },
        })
      )

      setSubmitting(false)
      if (res.ok) {
        setContract(res.data)
      } else {
        const state = processActionResultError(res.error, isFieldRendered, t)
        setErrorState(state)
      }
    }
  }

  const handleComplete = async () => {
    setSubmitting(true)
    const res = await callAction(() => completeContractFn({ data: { id: contractId } }))
    setSubmitting(false)
    if (res.ok) {
      setContract(res.data)
    } else {
      setErrorState({
        fieldErrors: {},
        bannerError: t(res.error.key as MessageKey),
      })
    }
  }

  const handleCancelConfirm = async () => {
    if (!cancelReason.trim()) {
      setCancelError(t("errors.field.required"))
      return
    }
    setCancelling(true)
    setCancelError(null)

    const res = await callAction(() =>
      cancelContractFn({
        data: {
          id: contractId,
          reason: cancelReason.trim(),
        },
      })
    )

    setCancelling(false)
    if (res.ok) {
      setCancelOpen(false)
      setCancelReason("")
      setContract(res.data)
    } else {
      setCancelError(t(res.error.key as MessageKey))
    }
  }

  const openPayment = (kind: PaymentKind) => {
    setPaymentKind(kind)
    if (kind === "payment" && contract?.remaining) {
      const remCentimes = BigInt(contract.remaining)
      const dzd = (Number(remCentimes) / 100).toString()
      setPaymentAmountDzd(dzd)
    } else {
      setPaymentAmountDzd(undefined)
    }
    setPaymentDialogOpen(true)
  }

  const isClosed = contract?.status === "settled" || contract?.status === "cancelled"
  const isOpen = contract?.status === "open"

  const getStatusBadge = (status: ContractStatus) => {
    switch (status) {
      case "open":
        return <Badge variant="outline" className="border-blue-500/40 text-blue-600 dark:text-blue-400">{t("wages.contractStatuses.open")}</Badge>
      case "completed":
        return <Badge variant="secondary">{t("wages.contractStatuses.completed")}</Badge>
      case "settled":
        return <Badge variant="outline" className="border-emerald-500/40 text-emerald-600 dark:text-emerald-400">{t("wages.contractStatuses.settled")}</Badge>
      case "cancelled":
        return <Badge variant="destructive">{t("wages.contractStatuses.cancelled")}</Badge>
      default:
        return <Badge variant="outline">{status}</Badge>
    }
  }

  if (loading) {
    return <div className="p-8 text-center text-muted-foreground">...</div>
  }

  if (!isNew && !contract) {
    return (
      <div className="space-y-4">
        <Link to="/workers/contracts" className={buttonVariants({ variant: "ghost", size: "sm" })}>
          <ArrowLeft className="me-2 size-4" />
          {t("wages.contracts.backToList")}
        </Link>
        <Card className="p-8 text-center text-muted-foreground">
          {loadError ? t(loadError as MessageKey) : t("errors.notFound")}
        </Card>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link
            to="/workers/contracts"
            className={buttonVariants({ variant: "ghost", size: "icon" })}
          >
            <ArrowLeft className="size-4" />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight">
                {isNew ? t("wages.contracts.newContract") : contract?.employeeName}
              </h1>
              {contract && getStatusBadge(contract.status)}
              {contract?.overdue && (
                <Badge variant="destructive">{t("wages.contracts.overdue")}</Badge>
              )}
            </div>
            <p className="text-sm text-muted-foreground">
              {isNew
                ? t("wages.contracts.newContractSubtitle")
                : contract?.description}
            </p>
          </div>
        </div>

        {/* Action buttons */}
        {!isNew && contract && canRecord && (
          <div className="flex items-center gap-2 flex-wrap">
            {isOpen && (
              <Button
                type="button"
                variant="outline"
                onClick={handleComplete}
                disabled={submitting}
              >
                <CheckCircle2 className="me-2 size-4 text-primary" />
                {t("wages.contracts.actions.markComplete")}
              </Button>
            )}

            {!isClosed && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => openPayment("advance")}
                  disabled={submitting}
                >
                  <DollarSign className="me-2 size-4" />
                  {t("wages.contracts.actions.recordAdvance")}
                </Button>

                <Button
                  type="button"
                  variant="default"
                  onClick={() => openPayment("payment")}
                  disabled={submitting}
                >
                  <DollarSign className="me-2 size-4" />
                  {t("wages.contracts.actions.payRemaining")}
                </Button>

                <Button
                  type="button"
                  variant="destructive"
                  onClick={() => {
                    setCancelReason("")
                    setCancelError(null)
                    setCancelOpen(true)
                  }}
                  disabled={submitting}
                >
                  <XCircle className="me-2 size-4" />
                  {t("wages.contracts.actions.cancelContract")}
                </Button>
              </>
            )}
          </div>
        )}
      </div>

      {errorState.bannerError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
        >
          <AlertCircle className="size-4 shrink-0" />
          <span>{errorState.bannerError}</span>
        </div>
      )}

      {/* Settlement Summary Cards (for existing contracts) */}
      {!isNew && contract && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <Card className="p-4 space-y-1">
            <span className="text-xs text-muted-foreground block">
              {t("wages.contracts.settlement.agreed")}
            </span>
            <span className="text-lg font-bold font-mono">
              {contract.agreedAmount ? formatStockPrice(contract.agreedAmount, locale) : "—"}
            </span>
          </Card>

          <Card className="p-4 space-y-1">
            <span className="text-xs text-muted-foreground block">
              {t("wages.contracts.settlement.advances")}
            </span>
            <span className="text-lg font-bold font-mono text-amber-600 dark:text-amber-400">
              {contract.advances ? formatStockPrice(contract.advances, locale) : "—"}
            </span>
          </Card>

          <Card className="p-4 space-y-1">
            <span className="text-xs text-muted-foreground block">
              {t("wages.contracts.settlement.net")}
            </span>
            <span className="text-lg font-bold font-mono">
              {contract.net ? formatStockPrice(contract.net, locale) : "—"}
            </span>
          </Card>

          <Card className="p-4 space-y-1">
            <span className="text-xs text-muted-foreground block">
              {t("wages.contracts.settlement.paid")}
            </span>
            <span className="text-lg font-bold font-mono text-emerald-600 dark:text-emerald-400">
              {contract.paid ? formatStockPrice(contract.paid, locale) : "—"}
            </span>
          </Card>

          <Card className="p-4 space-y-1 col-span-2 sm:col-span-1">
            <span className="text-xs text-muted-foreground block">
              {t("wages.contracts.settlement.remaining")}
            </span>
            <span className="text-lg font-bold font-mono text-primary">
              {contract.remaining ? formatStockPrice(contract.remaining, locale) : "—"}
            </span>
          </Card>
        </div>
      )}

      {/* Contract Form */}
      <Card className="p-5">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Worker select */}
            <div className="space-y-1.5">
              <Label htmlFor="contract-worker">
                {t("wages.contracts.worker")}
                <span className="text-destructive"> *</span>
              </Label>
              {isNew ? (
                <Select
                  value={employeeId}
                  onValueChange={(val) => setEmployeeId(val ? String(val) : "")}
                  disabled={!canRecord}
                >
                  <SelectTrigger id="contract-worker">
                    <SelectValue placeholder={t("wages.contracts.selectWorkerPlaceholder")}>
                      {contractWorkers.find((w) => w.id === employeeId)?.name}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {contractWorkers.map((w) => (
                      <SelectItem key={w.id} value={w.id}>
                        {w.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Input id="contract-worker" value={contract?.employeeName ?? ""} disabled />
              )}
              {errorState.fieldErrors.employeeId && (
                <p className="text-xs text-destructive">
                  {t(errorState.fieldErrors.employeeId as MessageKey)}
                </p>
              )}
            </div>

            {/* Description */}
            <div className="space-y-1.5">
              <Label htmlFor="contract-desc">
                {t("wages.contracts.description")}
                <span className="text-destructive"> *</span>
              </Label>
              <Input
                id="contract-desc"
                placeholder={t("wages.contracts.descriptionPlaceholder")}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                disabled={!canRecord || isClosed}
                aria-invalid={Boolean(errorState.fieldErrors.description)}
              />
              {errorState.fieldErrors.description && (
                <p className="text-xs text-destructive">
                  {t(errorState.fieldErrors.description as MessageKey)}
                </p>
              )}
            </div>

            {/* Agreed Amount */}
            <div className="space-y-1.5">
              <Label htmlFor="contract-agreed">
                {t("wages.contracts.agreedAmount")} (DA)
                <span className="text-destructive"> *</span>
              </Label>
              <Input
                id="contract-agreed"
                placeholder={t("wages.contracts.agreedAmountPlaceholder")}
                value={agreedAmountDzd}
                onChange={(e) => setAgreedAmountDzd(e.target.value)}
                disabled={!canRecord || isClosed}
                aria-invalid={Boolean(errorState.fieldErrors.agreedAmountDzd || errorState.fieldErrors.agreedAmount)}
              />
              {(errorState.fieldErrors.agreedAmountDzd || errorState.fieldErrors.agreedAmount) && (
                <p className="text-xs text-destructive">
                  {t((errorState.fieldErrors.agreedAmountDzd ?? errorState.fieldErrors.agreedAmount) as MessageKey)}
                </p>
              )}
            </div>

            {/* Start Date */}
            <div className="space-y-1.5">
              <Label htmlFor="contract-start">
                {t("wages.contracts.startDate")}
                <span className="text-destructive"> *</span>
              </Label>
              <Input
                id="contract-start"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                disabled={!canRecord || isClosed}
                aria-invalid={Boolean(errorState.fieldErrors.startDate)}
              />
              {errorState.fieldErrors.startDate && (
                <p className="text-xs text-destructive">
                  {t(errorState.fieldErrors.startDate as MessageKey)}
                </p>
              )}
            </div>

            {/* Deadline */}
            <div className="space-y-1.5">
              <Label htmlFor="contract-deadline">{t("wages.contracts.deadline")}</Label>
              <Input
                id="contract-deadline"
                type="date"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                disabled={!canRecord || isClosed}
              />
              {errorState.fieldErrors.deadline && (
                <p className="text-xs text-destructive">
                  {t(errorState.fieldErrors.deadline as MessageKey)}
                </p>
              )}
            </div>

            {/* Link target type */}
            <div className="space-y-1.5">
              <Label htmlFor="contract-target-type">{t("wages.contracts.linkType")}</Label>
              <Select
                value={targetType}
                onValueChange={(val) => setTargetType((val ?? "none"))}
                disabled={!canRecord || isClosed}
              >
                <SelectTrigger id="contract-target-type">
                  <SelectValue placeholder={t("wages.contracts.noneLink")}>
                    {targetType === "run"
                      ? t("wages.contracts.linkRun")
                      : targetType === "batch"
                        ? t("wages.contracts.linkBatch")
                        : t("wages.contracts.noneLink")}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{t("wages.contracts.noneLink")}</SelectItem>
                  <SelectItem value="run">{t("wages.contracts.linkRun")}</SelectItem>
                  <SelectItem value="batch">{t("wages.contracts.linkBatch")}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Link target ID */}
            {targetType !== "none" && (
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="contract-target-id">{t("wages.contracts.linkId")}</Label>
                <Input
                  id="contract-target-id"
                  placeholder={t("wages.contracts.linkIdPlaceholder")}
                  value={targetId}
                  onChange={(e) => setTargetId(e.target.value)}
                  disabled={!canRecord || isClosed}
                />
              </div>
            )}

            {/* Notes */}
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="contract-notes">{t("wages.contracts.notes")}</Label>
              <Textarea
                id="contract-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                disabled={!canRecord || isClosed}
              />
            </div>
          </div>

          {canRecord && !isClosed && (
            <div className="flex justify-end gap-3 pt-2">
              <Link to="/workers/contracts" className={buttonVariants({ variant: "outline" })}>
                {t("purchasing.actions.cancel")}
              </Link>
              <Button type="submit" disabled={submitting}>
                <Save className="me-2 size-4" />
                {isNew ? t("wages.contracts.create") : t("wages.contracts.save")}
              </Button>
            </div>
          )}
        </form>
      </Card>

      {/* History of Advances and Payments */}
      {!isNew && contract && (
        <Card className="p-5 space-y-4">
          <h2 className="text-base font-semibold flex items-center gap-2 border-b pb-3">
            <History className="size-4 text-primary" />
            {t("wages.contracts.historyTitle")}
          </h2>

          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("wages.payments.columns.date")}</TableHead>
                <TableHead>{t("wages.payments.columns.kind")}</TableHead>
                <TableHead>{t("wages.payments.columns.method")}</TableHead>
                <TableHead className="text-end">{t("wages.payments.columns.amount")}</TableHead>
                <TableHead>{t("wages.payments.columns.note")}</TableHead>
                <TableHead>{t("wages.payments.columns.status")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {contract.paymentList.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center py-6 text-muted-foreground">
                    {t("wages.contracts.noPayments")}
                  </TableCell>
                </TableRow>
              ) : (
                contract.paymentList.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell>{p.payDate}</TableCell>
                    <TableCell>
                      <Badge variant={p.kind === "advance" ? "secondary" : "default"}>
                        {t(`wages.paymentKinds.${p.kind}` as MessageKey)}
                      </Badge>
                    </TableCell>
                    <TableCell>{t(`wages.paymentMethods.${p.method}` as MessageKey)}</TableCell>
                    <TableCell className="text-end font-mono font-medium">
                      {p.amount ? formatStockPrice(p.amount, locale) : "—"}
                    </TableCell>
                    <TableCell className="max-w-[200px] truncate">{p.note ?? "—"}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className="border-emerald-500/40 text-emerald-600 dark:text-emerald-400">
                        {t("wages.payments.recorded")}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </Card>
      )}

      {/* Cancel Dialog */}
      <Dialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t("wages.contracts.cancelDialog.title")}</DialogTitle>
            <DialogDescription>
              {t("wages.contracts.cancelDialog.description")}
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

          <div className="space-y-2">
            <Label htmlFor="cancel-contract-reason">
              {t("wages.contracts.cancelDialog.reason")}
              <span className="text-destructive"> *</span>
            </Label>
            <Textarea
              id="cancel-contract-reason"
              placeholder={t("wages.contracts.cancelDialog.reasonPlaceholder")}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              rows={3}
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={cancelling}
              onClick={() => setCancelOpen(false)}
            >
              {t("purchasing.actions.cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={cancelling}
              onClick={handleCancelConfirm}
            >
              {cancelling ? "..." : t("wages.contracts.cancelDialog.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Payment Dialog */}
      {contract && (
        <PaymentDialog
          open={paymentDialogOpen}
          onOpenChange={setPaymentDialogOpen}
          prefilledWorkerId={contract.employeeId}
          prefilledWorkerName={contract.employeeName}
          prefilledKind={paymentKind}
          prefilledTargetType="contract"
          prefilledTargetRef={contract.id}
          prefilledPayType="contract"
          prefilledAmountDzd={paymentAmountDzd}
          onSuccess={() => {
            void loadData()
          }}
        />
      )}
    </div>
  )
}
