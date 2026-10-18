import { useCallback, useEffect, useMemo, useState  } from "react"
import type {FormEvent} from "react";
import { Link, useNavigate } from "@tanstack/react-router"
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  CreditCard,
  FileSignature,
  History,
  Lock,
  Plus,
  RotateCcw,
  User,
  Wallet,
} from "lucide-react"

import { Badge } from "@workspace/ui/components/badge"
import { Button, buttonVariants } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import { Input } from "@workspace/ui/components/input"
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
import { Textarea } from "@workspace/ui/components/textarea"
import {
  can,
  PAY_TYPES,
  termsOn,
  todayInAlgeria
  
  
} from "@workspace/domain"
import type {PayType, PaymentKind} from "@workspace/domain";
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { formatStockPrice } from "@/components/stock/quantity-format"
import { callAction, rejectionKey } from "@/lib/call-action"
import {
  createEmployeeFn,
  getContracts,
  getEmployeeDetail,
  updateEmployeeFn
  
  
} from "@/server/wages"
import type {ContractListItemDto, EmployeeDetailDto} from "@/server/wages";
import { processActionResultError  } from "./form-errors"
import type {FormErrorState} from "./form-errors";
import { PaymentDialog } from "./payment-dialog"
import { PieceStatement } from "./piece-statement"
import { ReopenDialog } from "./reopen-dialog"
import { ReverseDialog } from "./reverse-dialog"
import { TermsDialog } from "./terms-dialog"

const EMPLOYEE_RENDERED_FIELDS = new Set([
  "name",
  "phone",
  "notes",
  "active",
  "payType",
  "monthlySalaryDzd",
  "monthlySalary",
  "effectiveFrom",
])

export function WorkerEditor({
  workerId,
  permissions = [],
}: {
  workerId: string
  permissions?: readonly string[]
}) {
  const { t, locale } = useI18n()
  const navigate = useNavigate()
  const isNew = workerId === "new"
  const canRecord = can(permissions, "wages.record")
  const today = todayInAlgeria()

  const [detail, setDetail] = useState<EmployeeDetailDto | null>(null)
  const [loading, setLoading] = useState(!isNew)
  const [loadError, setLoadError] = useState<MessageKey | null>(null)

  // Personal Info Form State
  const [name, setName] = useState("")
  const [phone, setPhone] = useState("")
  const [notes, setNotes] = useState("")
  const [active, setActive] = useState(true)

  // New Worker Terms Form State
  const [newPayType, setNewPayType] = useState<PayType | "">("")
  const [newSalary, setNewSalary] = useState("")
  const [newEffectiveFrom, setNewEffectiveFrom] = useState(today)

  const [submitting, setSubmitting] = useState(false)
  const [errorState, setErrorState] = useState<FormErrorState>({
    fieldErrors: {},
    bannerError: null,
  })

  // Dialog States
  const [termsDialogOpen, setTermsDialogOpen] = useState(false)
  const [paymentDialogOpen, setPaymentDialogOpen] = useState(false)
  const [paymentDialogKind, setPaymentDialogKind] = useState<PaymentKind>("payment")
  const [paymentDialogMonth, setPaymentDialogMonth] = useState<string | undefined>(undefined)
  const [paymentDialogAmount, setPaymentDialogAmount] = useState<string | undefined>(undefined)

  const [reopenDialogOpen, setReopenDialogOpen] = useState(false)
  const [reopenDialogMonth, setReopenDialogMonth] = useState("")

  const [reverseDialogOpen, setReverseDialogOpen] = useState(false)
  const [reverseDialogPaymentId, setReverseDialogPaymentId] = useState("")

  const [workerContracts, setWorkerContracts] = useState<ContractListItemDto[]>([])
  const [contractsLoading, setContractsLoading] = useState(false)
  const [contractsError, setContractsError] = useState<string | null>(null)

  const currentTerm = useMemo(() => {
    if (!detail || detail.terms.length === 0) return null
    return termsOn(
      detail.terms.map((t) => ({
        payType: t.payType,
        monthlySalaryCentimes: t.monthlySalary ? BigInt(t.monthlySalary) : null,
        effectiveFrom: t.effectiveFrom,
      })),
      today
    )
  }, [detail, today])

  const currentPayType = currentTerm?.payType ?? detail?.terms[detail.terms.length - 1]?.payType

  const fetchWorkerContracts = useCallback(() => {
    if (isNew || !workerId) return
    setContractsLoading(true)
    setContractsError(null)
    getContracts({ data: { employeeId: workerId } })
      .then((cRes) => {
        setWorkerContracts(cRes.rows)
      })
      .catch((err) => {
        setContractsError(err instanceof Error ? err.message : "errors.unexpected")
      })
      .finally(() => {
        setContractsLoading(false)
      })
  }, [workerId, isNew])

  const fetchDetail = useCallback(() => {
    if (isNew) return
    setLoading(true)
    setLoadError(null)

    getEmployeeDetail({ data: { id: workerId } })
      .then((res) => {
        setDetail(res.detail)
        setName(res.detail.name)
        setPhone(res.detail.phone ?? "")
        setNotes(res.detail.notes ?? "")
        setActive(res.detail.active)
        setLoading(false)
        fetchWorkerContracts()
      })
      .catch((err) => {
        setLoadError(rejectionKey(err))
        setLoading(false)
      })
  }, [workerId, isNew, fetchWorkerContracts])

  useEffect(() => {
    fetchDetail()
  }, [fetchDetail])

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    setErrorState({ fieldErrors: {}, bannerError: null })

    const termsInput: Record<string, unknown> = {
      payType: newPayType || undefined,
      effectiveFrom: newEffectiveFrom.trim(),
    }
    if (newPayType === "monthly") {
      termsInput.monthlySalaryDzd = newSalary.trim()
    }

    const result = await callAction(() =>
      createEmployeeFn({
        data: {
          input: {
            name: name.trim(),
            phone: phone.trim() || undefined,
            notes: notes.trim() || undefined,
            active,
            terms: termsInput,
          },
        },
      })
    )

    setSubmitting(false)

    if (result.ok) {
      navigate({ to: "/workers/$id", params: { id: result.data.id } })
    } else {
      setErrorState(
        processActionResultError(
          result.error,
          (f) => EMPLOYEE_RENDERED_FIELDS.has(f),
          (k, p) => t(k, p)
        )
      )
    }
  }

  const handleUpdate = async (e: FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    setErrorState({ fieldErrors: {}, bannerError: null })

    const result = await callAction(() =>
      updateEmployeeFn({
        data: {
          id: workerId,
          input: {
            name: name.trim(),
            phone: phone.trim() || undefined,
            notes: notes.trim() || undefined,
            active,
          },
        },
      })
    )

    setSubmitting(false)

    if (result.ok) {
      setDetail(result.data)
    } else {
      setErrorState(
        processActionResultError(
          result.error,
          (f) => EMPLOYEE_RENDERED_FIELDS.has(f),
          (k, p) => t(k, p)
        )
      )
    }
  }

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

  if (loadError) {
    return (
      <Card className="flex flex-col items-center justify-center p-8 text-center space-y-3">
        <div className="flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <AlertCircle className="size-6" />
        </div>
        <h3 className="text-lg font-semibold">{t("wages.errorTitle")}</h3>
        <p className="text-sm text-muted-foreground">{t(loadError)}</p>
        <Button onClick={fetchDetail} variant="outline" className="gap-2">
          <RotateCcw className="size-4" />
          {t("stock.actions.retry")}
        </Button>
      </Card>
    )
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-10 animate-pulse rounded bg-muted/40 w-1/3" />
        <div className="h-64 animate-pulse rounded bg-muted/40" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link
            to="/workers"
            className={buttonVariants({ variant: "outline", size: "icon" })}
          >
            <ArrowLeft className="size-4 rtl:rotate-180" />
          </Link>
          <div>
            <h2 className="text-2xl font-bold tracking-tight">
              {isNew ? t("wages.workerDetail.newTitle") : detail?.name}
            </h2>
            <p className="text-sm text-muted-foreground">
              {isNew ? t("wages.termsDialog.description") : t("wages.workerDetail.title")}
            </p>
          </div>
        </div>

        {!isNew && detail && (
          <Card className="flex items-center gap-4 px-4 py-2 border-primary/20 bg-primary/5">
            <Wallet className="size-5 text-primary" />
            <div>
              <p className="text-xs text-muted-foreground font-medium">
                {t("wages.workerDetail.balanceOwed")}
              </p>
              <p className="text-lg font-bold font-mono">
                {formatStockPrice(detail.balance, locale)}
              </p>
            </div>
          </Card>
        )}
      </div>

      {errorState.bannerError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
        >
          <AlertCircle className="size-4 shrink-0 mt-0.5" />
          <span>{errorState.bannerError}</span>
        </div>
      )}

      {/* Main Info Card */}
      <Card className="p-6">
        <form onSubmit={isNew ? handleCreate : handleUpdate} className="space-y-4">
          <div className="flex items-center gap-2 border-b pb-3">
            <User className="size-5 text-muted-foreground" />
            <h3 className="font-semibold text-lg">{t("wages.workerDetail.personalInfo")}</h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="name">{t("wages.workerDetail.name")} *</Label>
              <Input
                id="name"
                value={name}
                onChange={(e) => {
                  setName(e.target.value)
                  setErrorState((prev) => ({
                    ...prev,
                    fieldErrors: { ...prev.fieldErrors, name: "" },
                  }))
                }}
                disabled={!canRecord || submitting}
                required
              />
              {errorState.fieldErrors.name && (
                <p className="text-xs text-destructive">{t(errorState.fieldErrors.name as MessageKey)}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="phone">{t("wages.workerDetail.phone")}</Label>
              <Input
                id="phone"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value)
                  setErrorState((prev) => ({
                    ...prev,
                    fieldErrors: { ...prev.fieldErrors, phone: "" },
                  }))
                }}
                disabled={!canRecord || submitting}
                placeholder={t("wages.workerDetail.phonePlaceholder")}
              />
              {errorState.fieldErrors.phone && (
                <p className="text-xs text-destructive">{t(errorState.fieldErrors.phone as MessageKey)}</p>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="notes">{t("wages.workerDetail.notes")}</Label>
            <Textarea
              id="notes"
              rows={2}
              value={notes}
              onChange={(e) => {
                setNotes(e.target.value)
                setErrorState((prev) => ({
                  ...prev,
                  fieldErrors: { ...prev.fieldErrors, notes: "" },
                }))
              }}
              disabled={!canRecord || submitting}
            />
            {errorState.fieldErrors.notes && (
              <p className="text-xs text-destructive">{t(errorState.fieldErrors.notes as MessageKey)}</p>
            )}
          </div>

          <div className="flex items-center justify-between rounded-lg border p-3">
            <div className="space-y-0.5">
              <Label htmlFor="active">{t("wages.workerDetail.activeStatus")}</Label>
              <p className="text-xs text-muted-foreground">
                {t("wages.workerDetail.activeDescription")}
              </p>
            </div>
            <Switch
              id="active"
              checked={active}
              onCheckedChange={setActive}
              disabled={!canRecord || submitting}
            />
          </div>

          {/* Initial pay terms section for NEW workers only */}
          {isNew && (
            <div className="space-y-4 pt-4 border-t">
              <div className="flex items-center gap-2">
                <CreditCard className="size-5 text-muted-foreground" />
                <h3 className="font-semibold text-lg">{t("wages.workerDetail.payTermsTitle")}</h3>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="newPayType">{t("wages.termsDialog.payType")} *</Label>
                  <Select
                    value={newPayType}
                    onValueChange={(val) => {
                      const next = (val ?? "")
                      setNewPayType(next)
                      if (next !== "monthly") setNewSalary("")
                      setErrorState((prev) => ({
                        ...prev,
                        fieldErrors: { ...prev.fieldErrors, payType: "" },
                      }))
                    }}
                  >
                    <SelectTrigger id="newPayType">
                      <SelectValue placeholder={t("wages.termsDialog.selectPlaceholder")}>
                        {newPayType ? t(`wages.payTypes.${newPayType}` as MessageKey) : undefined}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {PAY_TYPES.map((type) => (
                        <SelectItem key={type} value={type}>
                          {t(`wages.payTypes.${type}` as MessageKey)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {errorState.fieldErrors.payType && (
                    <p className="text-xs text-destructive">
                      {t(errorState.fieldErrors.payType as MessageKey)}
                    </p>
                  )}
                </div>

                {newPayType === "monthly" && (
                  <div className="space-y-2">
                    <Label htmlFor="newSalary">{t("wages.termsDialog.salary")} *</Label>
                    <Input
                      id="newSalary"
                      type="text"
                      inputMode="decimal"
                      value={newSalary}
                      onChange={(e) => {
                        setNewSalary(e.target.value)
                        setErrorState((prev) => ({
                          ...prev,
                          fieldErrors: { ...prev.fieldErrors, monthlySalaryDzd: "", monthlySalary: "" },
                        }))
                      }}
                      placeholder={t("wages.termsDialog.salaryPlaceholder")}
                    />
                    {errorState.fieldErrors.monthlySalaryDzd && (
                      <p className="text-xs text-destructive">
                        {t(errorState.fieldErrors.monthlySalaryDzd as MessageKey)}
                      </p>
                    )}
                    {errorState.fieldErrors.monthlySalary && (
                      <p className="text-xs text-destructive">
                        {t(errorState.fieldErrors.monthlySalary as MessageKey)}
                      </p>
                    )}
                  </div>
                )}

                <div className="space-y-2">
                  <Label htmlFor="newEffectiveFrom">{t("wages.termsDialog.effectiveFrom")} *</Label>
                  <Input
                    id="newEffectiveFrom"
                    type="date"
                    value={newEffectiveFrom}
                    onChange={(e) => {
                      setNewEffectiveFrom(e.target.value)
                      setErrorState((prev) => ({
                        ...prev,
                        fieldErrors: { ...prev.fieldErrors, effectiveFrom: "" },
                      }))
                    }}
                  />
                  {errorState.fieldErrors.effectiveFrom && (
                    <p className="text-xs text-destructive">
                      {t(errorState.fieldErrors.effectiveFrom as MessageKey)}
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

          {canRecord && (
            <div className="pt-2">
              <Button type="submit" disabled={submitting}>
                {submitting
                  ? t("wages.workerDetail.saving")
                  : isNew
                    ? t("wages.workerDetail.createWorker")
                    : t("wages.workerDetail.saveInfo")}
              </Button>
            </div>
          )}
        </form>
      </Card>

      {/* Existing Worker History Sections */}
      {!isNew && detail && (
        <>
          {/* Pay Terms History */}
          <Card className="p-6 space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <div className="flex items-center gap-2">
                <CreditCard className="size-5 text-muted-foreground" />
                <h3 className="font-semibold text-lg">{t("wages.workerDetail.payTermsTitle")}</h3>
              </div>
              {canRecord && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setTermsDialogOpen(true)}
                  className="gap-2"
                >
                  <Plus className="size-4" />
                  {t("wages.workerDetail.newTerms")}
                </Button>
              )}
            </div>

            {detail.terms.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("wages.workerDetail.noTerms")}</p>
            ) : (
              <div className="rounded-md border overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("wages.workerDetail.termsColumns.type")}</TableHead>
                      <TableHead className="text-right rtl:text-left">
                        {t("wages.workerDetail.termsColumns.salary")}
                      </TableHead>
                      <TableHead>{t("wages.workerDetail.termsColumns.effectiveFrom")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {detail.terms.map((term) => (
                      <TableRow key={term.id}>
                        <TableCell>
                          <Badge variant="outline">
                            {t(`wages.payTypes.${term.payType}` as MessageKey)}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right rtl:text-left font-mono">
                          {term.payType === "monthly"
                            ? formatStockPrice(term.monthlySalary, locale)
                            : "—"}
                        </TableCell>
                        <TableCell className="text-muted-foreground font-mono">
                          {term.effectiveFrom}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </Card>

          {/* Piece Worker Statement Section */}
          {(currentPayType === "piece" || detail.terms.some((t) => t.payType === "piece")) && (
            <Card className="p-6">
              <PieceStatement
                employeeId={detail.id}
                employeeName={detail.name}
                permissions={permissions}
                onRefresh={fetchDetail}
              />
            </Card>
          )}

          {/* Contract Worker Contracts Section */}
          {(currentPayType === "contract" || workerContracts.length > 0 || contractsError) && (
            <Card className="p-6 space-y-4">
              <div className="flex items-center justify-between border-b pb-3">
                <div className="flex items-center gap-2">
                  <FileSignature className="size-5 text-muted-foreground" />
                  <h3 className="font-semibold text-lg">{t("wages.contracts.title")}</h3>
                </div>
                {canRecord && (
                  <Link
                    to="/workers/contracts/$id"
                    params={{ id: "new" }}
                    className={buttonVariants({ variant: "outline", size: "sm" })}
                  >
                    <Plus className="me-1.5 size-4" />
                    {t("wages.contracts.newContract")}
                  </Link>
                )}
              </div>

              {contractsError ? (
                <div
                  role="alert"
                  className="flex items-center justify-between rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive"
                >
                  <div className="flex items-center gap-2">
                    <AlertCircle className="size-4 shrink-0" />
                    <span>{t(contractsError as MessageKey) || contractsError}</span>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={fetchWorkerContracts}
                    disabled={contractsLoading}
                    className="gap-1.5"
                  >
                    <RotateCcw className="size-3.5" />
                    {t("stock.actions.retry")}
                  </Button>
                </div>
              ) : contractsLoading ? (
                <div className="h-16 animate-pulse rounded bg-muted/40" />
              ) : workerContracts.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("wages.contracts.empty")}</p>
              ) : (
                <div className="rounded-md border overflow-hidden">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t("wages.contracts.columns.description")}</TableHead>
                        <TableHead className="text-right rtl:text-left">{t("wages.contracts.columns.agreed")}</TableHead>
                        <TableHead className="text-right rtl:text-left">{t("wages.contracts.columns.advances")}</TableHead>
                        <TableHead className="text-right rtl:text-left">{t("wages.contracts.columns.paid")}</TableHead>
                        <TableHead className="text-right rtl:text-left">{t("wages.contracts.columns.remaining")}</TableHead>
                        <TableHead>{t("wages.contracts.columns.deadline")}</TableHead>
                        <TableHead>{t("wages.contracts.columns.status")}</TableHead>
                        <TableHead className="text-right rtl:text-left">{t("wages.contracts.columns.actions")}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {workerContracts.map((c) => (
                        <TableRow key={c.id}>
                          <TableCell className="font-medium">{c.description}</TableCell>
                          <TableCell className="text-right rtl:text-left font-mono">
                            {c.agreedAmount ? formatStockPrice(c.agreedAmount, locale) : "—"}
                          </TableCell>
                          <TableCell className="text-right rtl:text-left font-mono">
                            {c.advances ? formatStockPrice(c.advances, locale) : "—"}
                          </TableCell>
                          <TableCell className="text-right rtl:text-left font-mono">
                            {c.paid ? formatStockPrice(c.paid, locale) : "—"}
                          </TableCell>
                          <TableCell className="text-right rtl:text-left font-mono font-bold">
                            {c.remaining ? formatStockPrice(c.remaining, locale) : "—"}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {c.deadline || "—"}
                          </TableCell>
                          <TableCell>
                            <Badge variant={c.status === "open" ? "default" : c.status === "settled" ? "outline" : "secondary"}>
                              {t(`wages.contractStatuses.${c.status}` as MessageKey)}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right rtl:text-left">
                            <Link
                              to="/workers/contracts/$id"
                              params={{ id: c.id }}
                              className={buttonVariants({ variant: "ghost", size: "sm" })}
                            >
                              {t("wages.contracts.actions.view")}
                            </Link>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </Card>
          )}

          {/* Months Summary Table */}
          {(currentPayType === "monthly" || detail.months.length > 0) && (
            <Card className="p-6 space-y-4">
              <div className="flex items-center gap-2 border-b pb-3">
                <Calendar className="size-5 text-muted-foreground" />
                <h3 className="font-semibold text-lg">{t("wages.workerDetail.monthsTitle")}</h3>
              </div>

            {detail.months.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("wages.workerDetail.monthsEmpty")}</p>
            ) : (
              <div className="rounded-md border overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("wages.workerDetail.monthsColumns.month")}</TableHead>
                      <TableHead>{t("wages.workerDetail.monthsColumns.status")}</TableHead>
                      <TableHead className="text-right rtl:text-left">
                        {t("wages.workerDetail.monthsColumns.gross")}
                      </TableHead>
                      <TableHead className="text-right rtl:text-left">
                        {t("wages.workerDetail.monthsColumns.advances")}
                      </TableHead>
                      <TableHead className="text-right rtl:text-left">
                        {t("wages.workerDetail.monthsColumns.net")}
                      </TableHead>
                      <TableHead className="text-right rtl:text-left">
                        {t("wages.workerDetail.monthsColumns.paid")}
                      </TableHead>
                      <TableHead className="text-right rtl:text-left">
                        {t("wages.workerDetail.monthsColumns.remaining")}
                      </TableHead>
                      {canRecord && (
                        <TableHead className="text-right rtl:text-left">
                          {t("wages.workerDetail.monthsColumns.actions")}
                        </TableHead>
                      )}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {detail.months.map((m) => (
                      <TableRow key={m.month}>
                        <TableCell className="font-medium font-mono">{m.month}</TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              m.status === "closed"
                                ? "secondary"
                                : m.status === "reopened"
                                  ? "destructive"
                                  : "outline"
                            }
                          >
                            {t(`wages.payrollStatuses.${m.status}` as MessageKey)}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right rtl:text-left font-mono">
                          {formatStockPrice(m.gross, locale)}
                        </TableCell>
                        <TableCell className="text-right rtl:text-left font-mono">
                          {formatStockPrice(m.advances, locale)}
                        </TableCell>
                        <TableCell className="text-right rtl:text-left font-mono font-medium">
                          {formatStockPrice(m.net, locale)}
                        </TableCell>
                        <TableCell className="text-right rtl:text-left font-mono">
                          {formatStockPrice(m.paid, locale)}
                        </TableCell>
                        <TableCell className="text-right rtl:text-left font-mono font-bold">
                          {formatStockPrice(m.remaining, locale)}
                        </TableCell>
                        {canRecord && (
                          <TableCell className="text-right rtl:text-left space-x-2 rtl:space-x-reverse">
                            {m.status === "closed" && (
                              <>
                                {m.remaining !== null && BigInt(m.remaining) > 0n && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => {
                                      setPaymentDialogKind("payment")
                                      setPaymentDialogMonth(m.month)
                                      if (m.remaining) {
                                        const centimes = BigInt(m.remaining)
                                        const dzdUnits = Number(centimes) / 100
                                        setPaymentDialogAmount(String(dzdUnits))
                                      }
                                      setPaymentDialogOpen(true)
                                    }}
                                  >
                                    {t("wages.workerDetail.payNet")}
                                  </Button>
                                )}
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="text-destructive hover:text-destructive"
                                  onClick={() => {
                                    setReopenDialogMonth(m.month)
                                    setReopenDialogOpen(true)
                                  }}
                                >
                                  {t("wages.workerDetail.reopen")}
                                </Button>
                              </>
                            )}
                          </TableCell>
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </Card>
          )}

          {/* Payments & Advances History */}
          <Card className="p-6 space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <div className="flex items-center gap-2">
                <History className="size-5 text-muted-foreground" />
                <h3 className="font-semibold text-lg">{t("wages.workerDetail.paymentsTitle")}</h3>
              </div>
              {canRecord && (
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setPaymentDialogKind("advance")
                      setPaymentDialogMonth(undefined)
                      setPaymentDialogAmount("")
                      setPaymentDialogOpen(true)
                    }}
                    className="gap-1"
                  >
                    <Plus className="size-4" />
                    {t("wages.payments.newAdvance")}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setPaymentDialogKind("payment")
                      setPaymentDialogMonth(undefined)
                      setPaymentDialogAmount("")
                      setPaymentDialogOpen(true)
                    }}
                    className="gap-1"
                  >
                    <Plus className="size-4" />
                    {t("wages.payments.newPayment")}
                  </Button>
                </div>
              )}
            </div>

            {detail.payments.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("wages.workerDetail.paymentsEmpty")}</p>
            ) : (
              <div className="rounded-md border overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("wages.workerDetail.paymentsColumns.date")}</TableHead>
                      <TableHead>{t("wages.workerDetail.paymentsColumns.kind")}</TableHead>
                      <TableHead className="text-right rtl:text-left">
                        {t("wages.workerDetail.paymentsColumns.amount")}
                      </TableHead>
                      <TableHead>{t("wages.workerDetail.paymentsColumns.method")}</TableHead>
                      <TableHead>{t("wages.workerDetail.paymentsColumns.target")}</TableHead>
                      <TableHead>{t("wages.workerDetail.paymentsColumns.note")}</TableHead>
                      <TableHead>{t("wages.workerDetail.paymentsColumns.status")}</TableHead>
                      {canRecord && (
                        <TableHead className="text-right rtl:text-left">
                          {t("wages.workerDetail.paymentsColumns.actions")}
                        </TableHead>
                      )}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {detail.payments.map((p) => {
                      const isCancelled = p.isReversed
                      const isReversal = Boolean(p.reversesId)
                      const rawCentimes = (() => {
                        if (p.amount === null) {
                          return null
                        }
                        try {
                          const b = BigInt(p.amount)
                          return isReversal && b > 0n ? -b : b
                        } catch {
                          return p.amount
                        }
                      })()
                      return (
                        <TableRow
                          key={p.id}
                          className={isCancelled ? "opacity-60 bg-muted/20" : undefined}
                        >
                          <TableCell className="font-mono text-muted-foreground">
                            {p.payDate}
                          </TableCell>
                          <TableCell>
                            <Badge variant={p.kind === "advance" ? "secondary" : "default"}>
                              {t(`wages.paymentKinds.${p.kind}` as MessageKey)}
                            </Badge>
                          </TableCell>
                          <TableCell
                            className={`text-right rtl:text-left font-mono ${
                              isCancelled ? "line-through text-muted-foreground" : "font-medium"
                            }`}
                          >
                            {rawCentimes !== null ? formatStockPrice(rawCentimes, locale) : "—"}
                          </TableCell>
                          <TableCell>
                            {t(`wages.paymentMethods.${p.method}` as MessageKey)}
                          </TableCell>
                          <TableCell className="font-mono text-xs">
                            {p.targetRef ? `${t(`wages.paymentTargets.${p.targetType}` as MessageKey)}: ${p.targetRef}` : "—"}
                          </TableCell>
                          <TableCell className="max-w-[150px] truncate text-muted-foreground text-xs">
                            {p.note || "—"}
                          </TableCell>
                          <TableCell>
                            {isCancelled ? (
                              <Badge variant="destructive">
                                {t("wages.payments.statuses.reversed")}
                              </Badge>
                            ) : isReversal ? (
                              <Badge variant="outline">
                                {t("wages.payments.statuses.reversal")}
                              </Badge>
                            ) : (
                              <Badge variant="secondary" className="bg-emerald-500/10 text-emerald-600">
                                {t("wages.payments.statuses.valid")}
                              </Badge>
                            )}
                          </TableCell>
                          {canRecord && (
                            <TableCell className="text-right rtl:text-left">
                              {!isCancelled && !isReversal && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="text-destructive hover:text-destructive"
                                  onClick={() => {
                                    setReverseDialogPaymentId(p.id)
                                    setReverseDialogOpen(true)
                                  }}
                                >
                                  {t("wages.workerDetail.reverse")}
                                </Button>
                              )}
                            </TableCell>
                          )}
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </Card>
        </>
      )}

      {/* Subdialogs */}
      {!isNew && (
        <>
          <TermsDialog
            open={termsDialogOpen}
            onOpenChange={setTermsDialogOpen}
            employeeId={workerId}
            onSuccess={() => fetchDetail()}
          />

          <PaymentDialog
            open={paymentDialogOpen}
            onOpenChange={setPaymentDialogOpen}
            prefilledWorkerId={workerId}
            prefilledWorkerName={detail?.name}
            prefilledKind={paymentDialogKind}
            prefilledMonth={paymentDialogMonth}
            prefilledPayType={currentPayType ?? undefined}
            prefilledAmountDzd={paymentDialogAmount}
            onSuccess={() => fetchDetail()}
          />

          <ReopenDialog
            open={reopenDialogOpen}
            onOpenChange={setReopenDialogOpen}
            employeeId={workerId}
            employeeName={detail?.name ?? ""}
            month={reopenDialogMonth}
            onSuccess={() => fetchDetail()}
          />

          <ReverseDialog
            open={reverseDialogOpen}
            onOpenChange={setReverseDialogOpen}
            paymentId={reverseDialogPaymentId}
            onSuccess={() => fetchDetail()}
          />
        </>
      )}
    </div>
  )
}
