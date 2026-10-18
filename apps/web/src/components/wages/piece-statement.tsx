import { useEffect, useState } from "react"
import {
  AlertCircle,
  Calendar,
  ChevronLeft,
  ChevronRight,
  DollarSign,
  History,
  Layers,
} from "lucide-react"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"
import { can, todayInAlgeria  } from "@workspace/domain"
import type {PaymentKind} from "@workspace/domain";
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { formatStockPrice } from "@/components/stock/quantity-format"
import {
  getPieceStatementFn
  
} from "@/server/wages"
import type {PieceStatementDto} from "@/server/wages";
import { PaymentDialog } from "./payment-dialog"
import { formatLaborQuantity } from "./quantity-format"

export type PieceStatementProps = {
  employeeId: string
  employeeName?: string
  permissions?: readonly string[]
  onRefresh?: () => void
}

function daysInMonth(year: number, month: number): number {
  if ([1, 3, 5, 7, 8, 10, 12].includes(month)) return 31
  if ([4, 6, 9, 11].includes(month)) return 30
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
  return isLeap ? 29 : 28
}

function addDaysIso(dateStr: string, days: number): string {
  const parts = dateStr.split("-").map(Number)
  const y = parts[0] ?? 2000
  const m = parts[1] ?? 1
  const d = parts[2] ?? 1
  const utc = new Date(Date.UTC(y, m - 1, d))
  utc.setUTCDate(utc.getUTCDate() + days)
  return utc.toISOString().slice(0, 10)
}

function stepMonthIso(dateStr: string, direction: -1 | 1): string {
  const parts = dateStr.split("-").map(Number)
  const y = parts[0] ?? 2000
  const m = parts[1] ?? 1
  const d = parts[2] ?? 1
  let targetMonth = m + direction
  let targetYear = y
  if (targetMonth < 1) {
    targetMonth = 12
    targetYear -= 1
  } else if (targetMonth > 12) {
    targetMonth = 1
    targetYear += 1
  }
  const maxDay = daysInMonth(targetYear, targetMonth)
  const targetDay = Math.min(d, maxDay)
  return `${targetYear}-${String(targetMonth).padStart(2, "0")}-${String(targetDay).padStart(2, "0")}`
}

export function PieceStatement({
  employeeId,
  employeeName,
  permissions = [],
  onRefresh,
}: PieceStatementProps) {
  const { t, locale } = useI18n()
  const canRecord = can(permissions, "wages.record")
  const today = todayInAlgeria()

  const [currentDate, setCurrentDate] = useState(today)
  const [statement, setStatement] = useState<PieceStatementDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Payment dialog state
  const [paymentDialogOpen, setPaymentDialogOpen] = useState(false)
  const [paymentKind, setPaymentKind] = useState<PaymentKind>("payment")
  const [paymentAmountDzd, setPaymentAmountDzd] = useState<string | undefined>(undefined)

  const loadStatement = async (date: string) => {
    setLoading(true)
    setError(null)
    try {
      const res = await getPieceStatementFn({
        data: {
          employeeId,
          date,
        },
      })
      setStatement(res.statement)
    } catch (err) {
      setError(err instanceof Error ? err.message : "errors.server")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadStatement(currentDate)
  }, [employeeId, currentDate])

  const stepPeriod = (direction: -1 | 1) => {
    if (!statement) return
    const policy = statement.period.policy

    let nextDate: string
    if (policy === "daily") {
      nextDate = addDaysIso(currentDate, direction)
    } else if (policy === "weekly") {
      nextDate = addDaysIso(currentDate, direction * 7)
    } else {
      nextDate = stepMonthIso(currentDate, direction)
      // fallback
      void 0
    }

    setCurrentDate(nextDate)
  }

  const openPayment = (kind: PaymentKind) => {
    setPaymentKind(kind)
    if (kind === "payment" && statement?.balance) {
      const balCentimes = BigInt(statement.balance)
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

  return (
    <div className="space-y-6">
      {/* Period navigation & actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="size-8"
            onClick={() => stepPeriod(-1)}
          >
            <ChevronLeft className="size-4" />
          </Button>

          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border bg-card text-sm font-medium">
            <Calendar className="size-4 text-muted-foreground" />
            {statement ? (
              <span>
                {statement.period.from} &rarr; {statement.period.to}
              </span>
            ) : (
              <span>{currentDate}</span>
            )}
            {statement?.period.policy && (
              <Badge variant="secondary" className="text-[10px] px-1.5 py-0 h-4">
                {statement.period.policy}
              </Badge>
            )}
          </div>

          <Button
            type="button"
            variant="outline"
            size="icon"
            className="size-8"
            onClick={() => stepPeriod(1)}
          >
            <ChevronRight className="size-4" />
          </Button>
        </div>

        {canRecord && (
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => openPayment("advance")}
            >
              <DollarSign className="me-1.5 size-4" />
              {t("wages.piece.recordAdvance")}
            </Button>
            <Button
              type="button"
              variant="default"
              size="sm"
              onClick={() => openPayment("payment")}
            >
              <DollarSign className="me-1.5 size-4" />
              {t("wages.piece.recordPayment")}
            </Button>
          </div>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
        >
          <AlertCircle className="size-4 shrink-0" />
          <span>{t(error as MessageKey)}</span>
        </div>
      )}

      {/* Summary Cards */}
      {statement && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <Card className="p-3.5 space-y-1">
            <span className="text-xs text-muted-foreground block truncate">
              {t("wages.piece.carriedBalance")}
            </span>
            <span className="text-base font-bold font-mono">
              {statement.carriedBalance ? formatStockPrice(statement.carriedBalance, locale) : "—"}
            </span>
          </Card>

          <Card className="p-3.5 space-y-1">
            <span className="text-xs text-muted-foreground block truncate">
              {t("wages.piece.earnings")}
            </span>
            <span className="text-base font-bold font-mono">
              {statement.earnings ? formatStockPrice(statement.earnings, locale) : "—"}
            </span>
          </Card>

          <Card className="p-3.5 space-y-1">
            <span className="text-xs text-muted-foreground block truncate">
              {t("wages.piece.topUps")}
            </span>
            <span className="text-base font-bold font-mono text-purple-600 dark:text-purple-400">
              {statement.topUps ? formatStockPrice(statement.topUps, locale) : "—"}
            </span>
          </Card>

          <Card className="p-3.5 space-y-1">
            <span className="text-xs text-muted-foreground block truncate">
              {t("wages.piece.advances")}
            </span>
            <span className="text-base font-bold font-mono text-amber-600 dark:text-amber-400">
              {statement.advances ? formatStockPrice(statement.advances, locale) : "—"}
            </span>
          </Card>

          <Card className="p-3.5 space-y-1">
            <span className="text-xs text-muted-foreground block truncate">
              {t("wages.piece.payments")}
            </span>
            <span className="text-base font-bold font-mono text-emerald-600 dark:text-emerald-400">
              {statement.payments ? formatStockPrice(statement.payments, locale) : "—"}
            </span>
          </Card>

          <Card className="p-3.5 space-y-1 col-span-2 sm:col-span-1 border-primary/40 bg-primary/5">
            <span className="text-xs text-primary font-medium block truncate">
              {t("wages.piece.netBalance")}
            </span>
            <span className="text-base font-bold font-mono text-primary">
              {statement.balance ? formatStockPrice(statement.balance, locale) : "—"}
            </span>
          </Card>
        </div>
      )}

      {/* Days Breakdown */}
      <div className="space-y-4">
        <h2 className="text-base font-semibold flex items-center gap-2">
          <Layers className="size-4 text-primary" />
          {t("wages.piece.daysTitle")}
        </h2>

        {loading ? (
          <div className="p-8 text-center text-muted-foreground">...</div>
        ) : !statement || statement.days.length === 0 ? (
          <Card className="p-8 text-center text-muted-foreground">
            {t("wages.piece.noDays")}
          </Card>
        ) : (
          <div className="space-y-3">
            {statement.days.map((day) => (
              <Card key={day.workDate} className="overflow-hidden">
                <div className="p-3.5 bg-muted/40 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-sm font-medium">
                  <span className="font-semibold">{t("wages.piece.dayHeader", { date: day.workDate })}</span>
                  <span className="text-xs text-muted-foreground font-mono">
                    {t("wages.piece.dayTotal", {
                      earned: day.earned ? formatStockPrice(day.earned, locale) : "0 DA",
                      topUp: day.topUp ? formatStockPrice(day.topUp, locale) : "0 DA",
                    })}
                  </span>
                </div>

                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("wages.labor.columns.task")}</TableHead>
                      <TableHead>{t("wages.labor.columns.source")}</TableHead>
                      <TableHead className="text-end">{t("wages.labor.columns.produced")}</TableHead>
                      <TableHead className="text-end">{t("wages.labor.columns.accepted")}</TableHead>
                      <TableHead className="text-end">{t("wages.labor.columns.rate")}</TableHead>
                      <TableHead className="text-end">{t("wages.labor.columns.bonus")}</TableHead>
                      <TableHead className="text-end">{t("wages.labor.columns.amount")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {day.entries.map((entry) => (
                      <TableRow key={entry.id}>
                        <TableCell className="font-medium">
                          {t(`wages.tasks.${entry.task}` as MessageKey)}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {entry.sourceType}
                        </TableCell>
                        <TableCell className="text-end font-mono">
                          {formatLaborQuantity(entry.qtyProduced, undefined, entry.task, locale)}
                        </TableCell>
                        <TableCell className="text-end font-mono">
                          {entry.qtyAccepted !== null
                            ? formatLaborQuantity(entry.qtyAccepted, undefined, entry.task, locale)
                            : "—"}
                        </TableCell>
                        <TableCell className="text-end font-mono">
                          {entry.rate ? formatStockPrice(entry.rate, locale) : "—"}
                        </TableCell>
                        <TableCell className="text-end font-mono">
                          {entry.bonus ? formatStockPrice(entry.bonus, locale) : "—"}
                        </TableCell>
                        <TableCell className="text-end font-mono font-semibold">
                          {entry.amount ? formatStockPrice(entry.amount, locale) : "—"}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Card>
            ))}
          </div>
        )}
      </div>

      {/* Payments within the period */}
      {statement && statement.paymentsList.length > 0 && (
        <Card className="p-5 space-y-3">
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
              </TableRow>
            </TableHeader>
            <TableBody>
              {statement.paymentsList.map((p) => (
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
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      {/* Payment Dialog */}
      <PaymentDialog
        open={paymentDialogOpen}
        onOpenChange={setPaymentDialogOpen}
        prefilledWorkerId={employeeId}
        prefilledWorkerName={statement?.employeeName ?? employeeName}
        prefilledKind={paymentKind}
        prefilledTargetType="piece"
        prefilledPayType="piece"
        prefilledAmountDzd={paymentAmountDzd}
        onSuccess={() => {
          void loadStatement(currentDate)
          onRefresh?.()
        }}
      />
    </div>
  )
}
