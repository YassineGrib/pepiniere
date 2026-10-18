import { useCallback, useEffect, useRef, useState } from "react"
import { AlertCircle, Download, Plus } from "lucide-react"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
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
import { can, currentMonthInAlgeria, formatDZD } from "@workspace/domain"
import { intlLocale  } from "@workspace/i18n"
import type {MessageKey} from "@workspace/i18n";
import { useI18n } from "@workspace/i18n/react"

import { callAction } from "@/lib/call-action"
import {
  allocateOverheadFn,
  getOverheadMonthFn,
  importPayrollExpenseFn,
  listExpensesFn,
  previewOverheadFn
  
  
  
} from "@/server/costing"
import type {AllocationLineDto, ExpenseRowDto, OverheadMonthDto} from "@/server/costing";
import { AllocationTable } from "./allocation-table"
import { ExpenseDialog } from "./expense-dialog"
import { OverheadMonthCard } from "./overhead-month-card"
import { ReopenMonthDialog } from "./reopen-month-dialog"
import { ReverseExpenseDialog } from "./reverse-expense-dialog"

const MONTH_ISO = /^\d{4}-(0[1-9]|1[0-2])$/

export function ExpensesPage({
  permissions = [],
}: {
  permissions?: readonly string[]
}) {
  const { t, locale } = useI18n()
  const iloc = intlLocale(locale)

  const canViewCosts =
    can(permissions, "stock.receive") || can(permissions, "reports.view.finance")
  const canManage = can(permissions, "pricing.manage") && canViewCosts

  const [month, setMonth] = useState<string>(() => currentMonthInAlgeria())
  const [expenses, setExpenses] = useState<ExpenseRowDto[]>([])
  const [overhead, setOverhead] = useState<OverheadMonthDto | null>(null)
  const [previewLines, setPreviewLines] = useState<AllocationLineDto[]>([])
  const [previewError, setPreviewError] = useState<string | null>(null)

  const [loading, setLoading] = useState(true)
  const [pageError, setPageError] = useState<string | null>(null)

  // Dialogs
  const [addDialogOpen, setAddDialogOpen] = useState(false)
  const [reverseTarget, setReverseTarget] = useState<ExpenseRowDto | null>(null)
  const [reopenDialogOpen, setReopenDialogOpen] = useState(false)

  // Action pending states
  const [importingPayroll, setImportingPayroll] = useState(false)
  const [allocating, setAllocating] = useState(false)

  const requestCounterRef = useRef(0)

  const loadData = useCallback(async (targetMonth: string) => {
    if (!targetMonth || !MONTH_ISO.test(targetMonth)) {
      setPageError("errors.field.month")
      setLoading(false)
      return
    }

    const currentReq = ++requestCounterRef.current
    setLoading(true)
    setPageError(null)

    try {
      const [expRes, ovhRes] = await Promise.all([
        listExpensesFn({ data: { month: targetMonth } }),
        getOverheadMonthFn({ data: { month: targetMonth } }),
      ])

      if (currentReq !== requestCounterRef.current) return

      setExpenses(expRes)
      setOverhead(ovhRes)

      if (ovhRes.status === "open") {
        const prevRes = await callAction(() =>
          previewOverheadFn({ data: { month: targetMonth } })
        )
        if (currentReq !== requestCounterRef.current) return

        if (prevRes.ok) {
          setPreviewLines(prevRes.data)
          setPreviewError(null)
        } else {
          setPreviewLines([])
          setPreviewError(prevRes.error.key)
        }
      } else {
        setPreviewLines([])
        setPreviewError(null)
      }
    } catch (err) {
      if (currentReq !== requestCounterRef.current) return
      setPageError(err instanceof Error ? err.message : "errors.unexpected")
    } finally {
      if (currentReq === requestCounterRef.current) {
        setLoading(false)
      }
    }
  }, [])

  useEffect(() => {
    void loadData(month)
  }, [month, loadData])

  const handleImportPayroll = async () => {
    setImportingPayroll(true)
    setPageError(null)
    try {
      const res = await callAction(() =>
        importPayrollExpenseFn({
          data: {
            month,
            requestId: crypto.randomUUID(),
          },
        })
      )

      if (!res.ok) {
        setPageError(res.error.key)
        return
      }

      await loadData(month)
    } finally {
      setImportingPayroll(false)
    }
  }

  const handleAllocate = async () => {
    setAllocating(true)
    setPageError(null)
    try {
      const res = await callAction(() =>
        allocateOverheadFn({
          data: {
            month,
            requestId: crypto.randomUUID(),
          },
        })
      )

      if (!res.ok) {
        setPageError(res.error.key)
        return
      }

      await loadData(month)
    } finally {
      setAllocating(false)
    }
  }

  const isOpen = overhead?.status === "open"
  const nowAlgeria = currentMonthInAlgeria()

  return (
    <div className="flex flex-1 flex-col gap-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t("costs.expenses.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("costs.overhead.title")}</p>
        </div>

        {/* Month selector & Primary Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 bg-background border rounded-md px-2.5 py-1">
            <Label htmlFor="costs-month-selector" className="text-xs text-muted-foreground shrink-0">
              {t("costs.expenses.month")} :
            </Label>
            <Input
              id="costs-month-selector"
              type="month"
              value={month}
              max={nowAlgeria}
              onChange={(e) => {
                const next = e.target.value
                if (!next) return
                setMonth(next)
              }}
              className="h-7 w-auto border-0 p-0 text-sm focus-visible:ring-0 shadow-none font-mono"
            />
          </div>

          {canManage && isOpen && (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={handleImportPayroll}
                disabled={loading || importingPayroll}
                className="gap-1.5"
              >
                <Download className="size-4" />
                {importingPayroll ? "..." : t("costs.expenses.importPayroll")}
              </Button>

              <Button
                size="sm"
                onClick={() => setAddDialogOpen(true)}
                disabled={loading}
                className="gap-1.5"
              >
                <Plus className="size-4" />
                {t("costs.expenses.add")}
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Error Banner */}
      {pageError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
        >
          <AlertCircle className="size-4 shrink-0" />
          <span>{t(pageError as MessageKey)}</span>
        </div>
      )}

      {/* Month Card */}
      <OverheadMonthCard overhead={overhead} loading={loading} />

      {/* Expenses Table */}
      <Card className="p-5 space-y-4">
        <div className="flex items-center justify-between border-b pb-3">
          <div>
            <h2 className="text-base font-semibold">{t("costs.expenses.title")}</h2>
            <p className="text-xs text-muted-foreground">
              {month} · {t("costs.expenses.recordCount", { count: expenses.length })}
            </p>
          </div>
        </div>

        {loading ? (
          <div className="space-y-2 py-4">
            <div className="h-8 animate-pulse rounded bg-muted/40" />
            <div className="h-8 animate-pulse rounded bg-muted/40" />
            <div className="h-8 animate-pulse rounded bg-muted/40" />
          </div>
        ) : expenses.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted-foreground">
            {t("costs.expenses.empty")}
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("stock.columns.date")}</TableHead>
                <TableHead>{t("costs.expenses.category")}</TableHead>
                <TableHead>{t("costs.expenses.label")}</TableHead>
                <TableHead className="text-end">{t("costs.expenses.amount")}</TableHead>
                <TableHead>{t("costs.expenses.source")}</TableHead>
                <TableHead>{t("costs.expenses.by")}</TableHead>
                <TableHead>{t("stock.columns.actions")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {expenses.map((exp) => {
                const isReversed = exp.reversedById !== null
                const isReversal = exp.reversesId !== null
                const canReverse = !isReversed && !isReversal && canManage && isOpen

                return (
                  <TableRow
                    key={exp.id}
                    className={isReversed ? "line-through text-muted-foreground opacity-60 bg-muted/20" : undefined}
                  >
                    <TableCell className="font-mono text-xs whitespace-nowrap">
                      {exp.createdAt.slice(0, 10)}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="font-normal text-xs">
                        {t(`costs.categories.${exp.category}` as MessageKey)}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <div className="space-y-0.5">
                        <span className="font-medium">{exp.label}</span>
                        {exp.notes && (
                          <p className="text-xs text-muted-foreground no-underline">{exp.notes}</p>
                        )}
                        {exp.reason && (
                          <p className="text-xs text-amber-600 dark:text-amber-400 no-underline font-medium">
                            {t("costs.expenses.reason")} : {exp.reason}
                          </p>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-end font-mono font-medium whitespace-nowrap">
                      {isReversal ? (
                        <span className="text-destructive font-mono">
                          -{formatDZD(BigInt(exp.amount), iloc)}
                        </span>
                      ) : (
                        formatDZD(BigInt(exp.amount), iloc)
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1.5">
                        <Badge variant="secondary" className="text-[11px] font-normal">
                          {t(`costs.sources.${exp.source}` as MessageKey)}
                        </Badge>
                        {isReversed && (
                          <Badge variant="destructive" className="text-[10px] no-underline">
                            {t("costs.expenses.reversed")}
                          </Badge>
                        )}
                        {isReversal && (
                          <Badge variant="outline" className="text-[10px] text-amber-600 border-amber-300">
                            {t("costs.expenses.reversalRow")}
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                      {exp.createdByName ?? "—"}
                    </TableCell>
                    <TableCell className="text-end">
                      {canReverse && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 text-xs text-destructive hover:bg-destructive/10"
                          onClick={() => setReverseTarget(exp)}
                        >
                          {t("costs.expenses.reverse")}
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
      </Card>

      {/* Allocation Table / Preview */}
      <AllocationTable
        month={month}
        status={overhead?.status ?? "open"}
        lines={overhead?.status === "allocated" ? overhead.lines : previewLines}
        loading={loading}
        error={overhead?.status === "open" ? previewError : null}
        canManage={canManage}
        onAllocate={handleAllocate}
        allocating={allocating}
        onOpenReopenDialog={() => setReopenDialogOpen(true)}
      />

      {/* Add Expense Dialog */}
      <ExpenseDialog
        open={addDialogOpen}
        onOpenChange={setAddDialogOpen}
        defaultMonth={month}
        onSuccess={() => void loadData(month)}
      />

      {/* Reverse Expense Dialog */}
      <ReverseExpenseDialog
        open={Boolean(reverseTarget)}
        onOpenChange={(op) => {
          if (!op) setReverseTarget(null)
        }}
        expense={reverseTarget}
        onSuccess={() => void loadData(month)}
      />

      {/* Reopen Month Dialog */}
      <ReopenMonthDialog
        open={reopenDialogOpen}
        onOpenChange={setReopenDialogOpen}
        month={month}
        onSuccess={() => void loadData(month)}
      />
    </div>
  )
}
