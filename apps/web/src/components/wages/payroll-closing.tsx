import { useCallback, useEffect, useMemo, useState } from "react"
import {
  AlertCircle,
  Calculator,
  CheckCircle2,
  Lock,
  RotateCcw,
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"
import { can } from "@workspace/domain"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { formatStockNumber, formatStockPrice } from "@/components/stock/quantity-format"
import { callAction, rejectionKey } from "@/lib/call-action"
import {
  closeMonthFn,
  getPayrollPreview,
  type PayrollMonthPreviewItemDto,
} from "@/server/wages"
import { PaymentDialog } from "./payment-dialog"
import { ReopenDialog } from "./reopen-dialog"

export function PayrollClosing({
  permissions = [],
}: {
  permissions?: readonly string[]
}) {
  const { t, locale } = useI18n()
  const canRecord = can(permissions, "wages.record")
  const currentMonth = new Date().toISOString().slice(0, 7)

  const [month, setMonth] = useState(currentMonth)
  const [rows, setRows] = useState<PayrollMonthPreviewItemDto[]>([])
  const [overrideDays, setOverrideDays] = useState<Record<string, number>>({})
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<MessageKey | null>(null)

  // Confirm close dialog state
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [closing, setClosing] = useState(false)
  const [closeError, setCloseError] = useState<string | null>(null)
  const [closeSuccess, setCloseSuccess] = useState(false)

  // Subdialog states
  const [paymentDialogOpen, setPaymentDialogOpen] = useState(false)
  const [paymentWorkerId, setPaymentWorkerId] = useState("")
  const [paymentWorkerName, setPaymentWorkerName] = useState("")
  const [paymentAmount, setPaymentAmount] = useState<string | undefined>(undefined)

  const [reopenDialogOpen, setReopenDialogOpen] = useState(false)
  const [reopenWorkerId, setReopenWorkerId] = useState("")
  const [reopenWorkerName, setReopenWorkerName] = useState("")

  const fetchPreview = useCallback((targetMonth: string) => {
    setLoading(true)
    setLoadError(null)
    setCloseSuccess(false)
    setCloseError(null)

    getPayrollPreview({ data: { month: targetMonth } })
      .then((res) => {
        setRows(res.rows)
        const initialOverrides: Record<string, number> = {}
        for (const r of res.rows) {
          initialOverrides[r.employeeId] = r.absentHalfDays / 2
        }
        setOverrideDays(initialOverrides)
        setLoading(false)
      })
      .catch((err) => {
        setLoadError(rejectionKey(err) as MessageKey)
        setLoading(false)
      })
  }, [])

  useEffect(() => {
    fetchPreview(month)
  }, [month, fetchPreview])

  const handleOverrideChange = (employeeId: string, value: string) => {
    const num = parseFloat(value.replace(",", "."))
    const valid = !isNaN(num) && num >= 0 ? num : 0
    setOverrideDays((prev) => ({ ...prev, [employeeId]: valid }))
  }

  const displayedRows = useMemo(() => {
    const seen = new Set<string>()
    return rows.filter((r) => {
      if (seen.has(r.employeeId)) return false
      seen.add(r.employeeId)
      return true
    })
  }, [rows])

  const openOrReopenedRows = useMemo(
    () => displayedRows.filter((r) => r.status !== "closed"),
    [displayedRows]
  )
  const canClose = canRecord && openOrReopenedRows.length > 0

  const handleConfirmClose = async () => {
    setClosing(true)
    setCloseError(null)

    const payloadRows = openOrReopenedRows.map((r) => {
      const days = overrideDays[r.employeeId] ?? r.absentHalfDays / 2
      const absentHalfDays = Math.round(days * 2)
      return {
        employeeId: r.employeeId,
        absentHalfDays,
      }
    })

    const result = await callAction(() =>
      closeMonthFn({
        data: {
          month,
          rows: payloadRows,
        },
      })
    )

    setClosing(false)

    if (result.ok) {
      setConfirmOpen(false)
      setCloseSuccess(true)
      fetchPreview(month)
    } else {
      setCloseError(t(result.error.key as MessageKey, result.error.params))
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
        <Button onClick={() => fetchPreview(month)} variant="outline" className="gap-2">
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
          <h2 className="text-2xl font-bold tracking-tight">{t("wages.payroll.title")}</h2>
          <p className="text-sm text-muted-foreground">{t("wages.payroll.subtitle")}</p>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <Label htmlFor="payrollMonth" className="text-sm shrink-0">
              {t("wages.payroll.month")}:
            </Label>
            <Input
              id="payrollMonth"
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="w-auto"
            />
          </div>

          {canClose && (
            <Button
              onClick={() => setConfirmOpen(true)}
              disabled={loading || closing}
              className="gap-2 shrink-0"
            >
              <Calculator className="size-4" />
              {t("wages.payroll.closeMonth")}
            </Button>
          )}
        </div>
      </div>

      {closeSuccess && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-400"
        >
          <CheckCircle2 className="size-4 shrink-0" />
          <span>{t("wages.attendance.saved")}</span>
        </div>
      )}

      {closeError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
        >
          <AlertCircle className="size-4 shrink-0 mt-0.5" />
          <span>{closeError}</span>
        </div>
      )}

      <Card className="p-4 space-y-4">
        {loading ? (
          <div className="space-y-2 py-4">
            <div className="h-12 animate-pulse rounded bg-muted/40" />
            <div className="h-12 animate-pulse rounded bg-muted/40" />
            <div className="h-12 animate-pulse rounded bg-muted/40" />
          </div>
        ) : displayedRows.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-8 text-center space-y-2">
            <Users className="size-8 text-muted-foreground/50" />
            <p className="text-sm text-muted-foreground">{t("wages.payroll.empty")}</p>
          </div>
        ) : (
          <div className="rounded-md border overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("wages.attendance.worker")}</TableHead>
                  <TableHead className="text-center">{t("wages.payroll.absentDays")}</TableHead>
                  <TableHead className="text-center">{t("wages.payroll.overrideDays")}</TableHead>
                  <TableHead className="text-right rtl:text-left">{t("wages.payroll.salary")}</TableHead>
                  <TableHead className="text-right rtl:text-left">{t("wages.payroll.gross")}</TableHead>
                  <TableHead className="text-right rtl:text-left">{t("wages.payroll.advances")}</TableHead>
                  <TableHead className="text-right rtl:text-left">{t("wages.payroll.net")}</TableHead>
                  <TableHead className="text-right rtl:text-left">{t("wages.payroll.paid")}</TableHead>
                  <TableHead className="text-right rtl:text-left">{t("wages.payroll.remaining")}</TableHead>
                  <TableHead>{t("wages.payroll.status")}</TableHead>
                  {canRecord && (
                    <TableHead className="text-right rtl:text-left">
                      {t("wages.workers.columns.actions")}
                    </TableHead>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {displayedRows.map((row) => {
                  const isClosed = row.status === "closed"
                  const daysVal = overrideDays[row.employeeId] ?? row.absentHalfDays / 2
                  const centimes = row.remaining ? BigInt(row.remaining) : 0n
                  const hasRemaining = centimes > 0n

                  return (
                    <TableRow key={row.employeeId}>
                      <TableCell className="font-medium whitespace-nowrap">
                        {row.employeeName}
                      </TableCell>

                      <TableCell className="text-center font-mono text-muted-foreground">
                        {t("wages.payroll.days", {
                          days: formatStockNumber(row.absentHalfDays / 2, locale),
                        })}
                      </TableCell>

                      <TableCell className="text-center w-28">
                        {isClosed ? (
                          <span className="font-mono">
                            {t("wages.payroll.days", {
                              days: formatStockNumber(daysVal, locale),
                            })}
                          </span>
                        ) : (
                          <Input
                            type="number"
                            step="0.5"
                            min="0"
                            value={daysVal}
                            onChange={(e) => handleOverrideChange(row.employeeId, e.target.value)}
                            disabled={!canRecord}
                            className="w-20 mx-auto text-center font-mono h-8"
                          />
                        )}
                      </TableCell>

                      <TableCell className="text-right rtl:text-left font-mono">
                        {formatStockPrice(row.monthlySalary, locale)}
                      </TableCell>

                      <TableCell className="text-right rtl:text-left font-mono">
                        {formatStockPrice(row.gross, locale)}
                      </TableCell>

                      <TableCell className="text-right rtl:text-left font-mono">
                        {formatStockPrice(row.advances, locale)}
                      </TableCell>

                      <TableCell className="text-right rtl:text-left font-mono font-medium">
                        {formatStockPrice(row.net, locale)}
                      </TableCell>

                      <TableCell className="text-right rtl:text-left font-mono">
                        {formatStockPrice(row.paid, locale)}
                      </TableCell>

                      <TableCell className="text-right rtl:text-left font-mono font-bold">
                        {formatStockPrice(row.remaining, locale)}
                      </TableCell>

                      <TableCell>
                        <Badge
                          variant={
                            isClosed
                              ? "secondary"
                              : row.status === "reopened"
                                ? "destructive"
                                : "outline"
                          }
                        >
                          {t(`wages.payrollStatuses.${row.status}` as MessageKey)}
                        </Badge>
                      </TableCell>

                      {canRecord && (
                        <TableCell className="text-right rtl:text-left whitespace-nowrap space-x-2 rtl:space-x-reverse">
                          {isClosed ? (
                            <>
                              {hasRemaining && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    setPaymentWorkerId(row.employeeId)
                                    setPaymentWorkerName(row.employeeName)
                                    setPaymentAmount(String(Number(centimes) / 100))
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
                                  setReopenWorkerId(row.employeeId)
                                  setReopenWorkerName(row.employeeName)
                                  setReopenDialogOpen(true)
                                }}
                              >
                                {t("wages.workerDetail.reopen")}
                              </Button>
                            </>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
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

      {/* Confirmation Dialog for Closing Month */}
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {t("wages.payroll.confirmCloseTitle", { month })}
            </DialogTitle>
            <DialogDescription>
              {t("wages.payroll.confirmCloseDescription")}
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-60 overflow-y-auto rounded-md border p-3 space-y-2">
            {openOrReopenedRows.map((row) => {
              const days = overrideDays[row.employeeId] ?? row.absentHalfDays / 2
              return (
                <div
                  key={row.employeeId}
                  className="flex items-center justify-between text-sm py-1 border-b last:border-b-0"
                >
                  <span className="font-medium">{row.employeeName}</span>
                  <div className="text-right font-mono">
                    <span className="text-xs text-muted-foreground mr-2 rtl:mr-0 rtl:ml-2">
                      ({t("wages.payroll.days", { days: formatStockNumber(days, locale) })})
                    </span>
                    <span>{formatStockPrice(row.net, locale)}</span>
                  </div>
                </div>
              )
            })}
          </div>

          <DialogFooter className="gap-2 sm:gap-0 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmOpen(false)}
              disabled={closing}
            >
              {t("wages.termsDialog.cancel")}
            </Button>
            <Button onClick={handleConfirmClose} disabled={closing}>
              {closing ? t("wages.payroll.closing") : t("wages.payroll.closeMonth")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Subdialogs */}
      <PaymentDialog
        open={paymentDialogOpen}
        onOpenChange={setPaymentDialogOpen}
        prefilledWorkerId={paymentWorkerId}
        prefilledWorkerName={paymentWorkerName}
        prefilledKind="payment"
        prefilledMonth={month}
        prefilledAmountDzd={paymentAmount}
        onSuccess={() => fetchPreview(month)}
      />

      <ReopenDialog
        open={reopenDialogOpen}
        onOpenChange={setReopenDialogOpen}
        employeeId={reopenWorkerId}
        employeeName={reopenWorkerName}
        month={month}
        onSuccess={() => fetchPreview(month)}
      />
    </div>
  )
}
