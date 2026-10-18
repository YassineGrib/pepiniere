import { useCallback, useEffect, useState } from "react"
import { AlertCircle, Lock, Plus, RotateCcw, Wallet } from "lucide-react"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"
import { can, PAYMENT_KINDS  } from "@workspace/domain"
import type {PaymentKind} from "@workspace/domain";
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { formatStockPrice } from "@/components/stock/quantity-format"
import { rejectionKey } from "@/lib/call-action"
import {
  getEmployees,
  getWagePayments
  
  
} from "@/server/wages"
import type {EmployeeListItemDto, WagePaymentDetailDto} from "@/server/wages";
import { PaymentDialog } from "./payment-dialog"
import { ReverseDialog } from "./reverse-dialog"

export function PaymentsList({
  permissions = [],
}: {
  permissions?: readonly string[]
}) {
  const { t, locale } = useI18n()
  const canRecord = can(permissions, "wages.record")

  const [payments, setPayments] = useState<WagePaymentDetailDto[]>([])
  const [employees, setEmployees] = useState<EmployeeListItemDto[]>([])
  const [employeesError, setEmployeesError] = useState<MessageKey | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<MessageKey | null>(null)

  // Filters
  const [employeeIdFilter, setEmployeeIdFilter] = useState<string>("all")
  const [kindFilter, setKindFilter] = useState<string>("all")
  const [fromDate, setFromDate] = useState("")
  const [toDate, setToDate] = useState("")

  // Dialogs
  const [paymentDialogOpen, setPaymentDialogOpen] = useState(false)
  const [paymentDialogKind, setPaymentDialogKind] = useState<PaymentKind>("advance")

  const [reverseDialogOpen, setReverseDialogOpen] = useState(false)
  const [reversePaymentId, setReversePaymentId] = useState("")

  const fetchEmployees = useCallback(() => {
    setEmployeesError(null)
    getEmployees()
      .then((res) => {
        setEmployees(res.rows)
      })
      .catch((err) => {
        setEmployeesError(rejectionKey(err))
      })
  }, [])

  useEffect(() => {
    fetchEmployees()
  }, [fetchEmployees])

  const fetchPayments = useCallback(() => {
    setLoading(true)
    setLoadError(null)

    const filterObj: {
      employeeId?: string
      from?: string
      to?: string
      kind?: PaymentKind
    } = {}

    if (employeeIdFilter !== "all") filterObj.employeeId = employeeIdFilter
    if (kindFilter !== "all" && PAYMENT_KINDS.includes(kindFilter as PaymentKind)) {
      filterObj.kind = kindFilter as PaymentKind
    }
    if (fromDate.trim()) filterObj.from = fromDate.trim()
    if (toDate.trim()) filterObj.to = toDate.trim()

    getWagePayments({ data: filterObj })
      .then((res) => {
        setPayments(res.rows)
        setLoading(false)
      })
      .catch((err) => {
        setLoadError(rejectionKey(err))
        setLoading(false)
      })
  }, [employeeIdFilter, kindFilter, fromDate, toDate])

  useEffect(() => {
    fetchPayments()
  }, [fetchPayments])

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
        <Button onClick={fetchPayments} variant="outline" className="gap-2">
          <RotateCcw className="size-4" />
          {t("stock.actions.retry")}
        </Button>
      </Card>
    )
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">{t("wages.payments.title")}</h2>
          <p className="text-sm text-muted-foreground">{t("wages.payments.subtitle")}</p>
        </div>

        {canRecord && (
          <div className="flex items-center gap-2">
            <Button
              onClick={() => {
                setPaymentDialogKind("advance")
                setPaymentDialogOpen(true)
              }}
              variant="outline"
              className="gap-2"
            >
              <Plus className="size-4" />
              {t("wages.payments.newAdvance")}
            </Button>

            <Button
              onClick={() => {
                setPaymentDialogKind("payment")
                setPaymentDialogOpen(true)
              }}
              className="gap-2"
            >
              <Plus className="size-4" />
              {t("wages.payments.newPayment")}
            </Button>
          </div>
        )}
      </div>

      {/* Filter Bar */}
      <Card className="p-4 space-y-4">
        {employeesError && (
          <div
            role="alert"
            className="flex items-center justify-between rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="size-4 shrink-0" />
              <span>{t(employeesError)}</span>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={fetchEmployees}
              className="gap-2 shrink-0 border-destructive/30 hover:bg-destructive/10"
            >
              <RotateCcw className="size-3.5" />
              {t("stock.actions.retry")}
            </Button>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <Select value={employeeIdFilter} onValueChange={(val) => setEmployeeIdFilter(val ?? "all")}>
            <SelectTrigger>
              <SelectValue placeholder={t("wages.payments.filterWorker")}>
                {employeeIdFilter === "all"
                  ? t("wages.payments.filterWorker")
                  : (employees.find((emp) => emp.id === employeeIdFilter)?.name ?? employeeIdFilter)}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("wages.payments.filterWorker")}</SelectItem>
              {employees.map((emp) => (
                <SelectItem key={emp.id} value={emp.id}>
                  {emp.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={kindFilter} onValueChange={(val) => setKindFilter(val ?? "all")}>
            <SelectTrigger>
              <SelectValue placeholder={t("wages.payments.filterKind")}>
                {kindFilter === "all"
                  ? t("wages.payments.filterKind")
                  : t(`wages.paymentKinds.${kindFilter}` as MessageKey)}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("wages.payments.filterKind")}</SelectItem>
              {PAYMENT_KINDS.map((k) => (
                <SelectItem key={k} value={k}>
                  {t(`wages.paymentKinds.${k}` as MessageKey)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div className="flex items-center gap-2">
            <Label htmlFor="fromDate" className="text-xs shrink-0 text-muted-foreground">
              {t("wages.payments.filterFrom")}:
            </Label>
            <Input
              id="fromDate"
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="h-9"
            />
          </div>

          <div className="flex items-center gap-2">
            <Label htmlFor="toDate" className="text-xs shrink-0 text-muted-foreground">
              {t("wages.payments.filterTo")}:
            </Label>
            <Input
              id="toDate"
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="h-9"
            />
          </div>
        </div>

        {loading ? (
          <div className="space-y-2 py-4">
            <div className="h-10 animate-pulse rounded bg-muted/40" />
            <div className="h-10 animate-pulse rounded bg-muted/40" />
            <div className="h-10 animate-pulse rounded bg-muted/40" />
          </div>
        ) : payments.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-8 text-center space-y-2">
            <Wallet className="size-8 text-muted-foreground/50" />
            <p className="text-sm text-muted-foreground">{t("wages.payments.empty")}</p>
          </div>
        ) : (
          <div className="rounded-md border overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("wages.payments.date")}</TableHead>
                  <TableHead>{t("wages.payments.worker")}</TableHead>
                  <TableHead>{t("wages.payments.kind")}</TableHead>
                  <TableHead className="text-right rtl:text-left">
                    {t("wages.payments.amount")}
                  </TableHead>
                  <TableHead>{t("wages.payments.method")}</TableHead>
                  <TableHead>{t("wages.payments.target")}</TableHead>
                  <TableHead>{t("wages.payments.note")}</TableHead>
                  <TableHead>{t("wages.payments.status")}</TableHead>
                  {canRecord && (
                    <TableHead className="text-right rtl:text-left">
                      {t("wages.payments.actions")}
                    </TableHead>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {payments.map((p) => {
                  const isCancelled = p.isReversed
                  const isReversal = p.isReversal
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
                      <TableCell className="font-mono text-muted-foreground whitespace-nowrap">
                        {p.payDate}
                      </TableCell>

                      <TableCell className="font-medium whitespace-nowrap">
                        {p.employeeName}
                      </TableCell>

                      <TableCell>
                        <Badge variant={p.kind === "advance" ? "secondary" : "default"}>
                          {t(`wages.paymentKinds.${p.kind}` as MessageKey)}
                        </Badge>
                      </TableCell>

                      <TableCell
                        className={`text-right rtl:text-left font-mono whitespace-nowrap ${
                          isCancelled ? "line-through text-muted-foreground" : "font-semibold"
                        }`}
                      >
                        {rawCentimes !== null ? formatStockPrice(rawCentimes, locale) : "—"}
                      </TableCell>

                      <TableCell className="whitespace-nowrap">
                        {t(`wages.paymentMethods.${p.method}` as MessageKey)}
                      </TableCell>

                      <TableCell className="font-mono text-xs whitespace-nowrap">
                        {p.targetRef
                          ? `${t(`wages.paymentTargets.${p.targetType}` as MessageKey)}: ${p.targetRef}`
                          : "—"}
                      </TableCell>

                      <TableCell className="max-w-[180px] truncate text-muted-foreground text-xs">
                        {p.note || "—"}
                      </TableCell>

                      <TableCell className="whitespace-nowrap">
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
                        <TableCell className="text-right rtl:text-left whitespace-nowrap">
                          {!isCancelled && !isReversal && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-destructive hover:text-destructive"
                              onClick={() => {
                                setReversePaymentId(p.id)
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

      {/* Subdialogs */}
      <PaymentDialog
        open={paymentDialogOpen}
        onOpenChange={setPaymentDialogOpen}
        prefilledKind={paymentDialogKind}
        onSuccess={() => fetchPayments()}
      />

      <ReverseDialog
        open={reverseDialogOpen}
        onOpenChange={setReverseDialogOpen}
        paymentId={reversePaymentId}
        onSuccess={() => fetchPayments()}
      />
    </div>
  )
}
