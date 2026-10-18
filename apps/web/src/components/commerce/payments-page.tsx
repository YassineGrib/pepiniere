import { useCallback, useEffect, useState } from "react"
import {
  AlertCircle,
  Ban,
  CheckCircle2,
  CreditCard,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  X,
} from "lucide-react"

import { Link } from "@tanstack/react-router"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import { Input } from "@workspace/ui/components/input"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"
import { can, formatDZD } from "@workspace/domain"
import { intlLocale  } from "@workspace/i18n"
import type {MessageKey} from "@workspace/i18n";
import { useI18n } from "@workspace/i18n/react"

import {
  getCommerceReferenceDataFn,
  listPaymentsFn
  
} from "@/server/commerce"
import type {CustomerPaymentRowDto} from "@/server/commerce";
import { PaymentDialog } from "./payment-dialog"
import { ReversePaymentDialog } from "./reverse-payment-dialog"

export function PaymentsPage({
  permissions = [],
  initialCustomerId,
  openAddImmediately = false,
}: {
  permissions?: readonly string[]
  initialCustomerId?: string
  openAddImmediately?: boolean
}) {
  const { t, locale } = useI18n()
  const iloc = intlLocale(locale)

  const canManagePayments = can(permissions, "reports.view.finance")

  const [customerId, setCustomerId] = useState(initialCustomerId ?? "")
  const [fromDate, setFromDate] = useState("")
  const [toDate, setToDate] = useState("")
  const [searchQuery, setSearchQuery] = useState("")

  const [payments, setPayments] = useState<CustomerPaymentRowDto[]>([])
  const [customers, setCustomers] = useState<Array<{ id: string; name: string }>>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Dialog states
  const [addOpen, setAddOpen] = useState(openAddImmediately)
  const [reverseOpen, setReverseOpen] = useState(false)
  const [selectedPayment, setSelectedPayment] = useState<CustomerPaymentRowDto | null>(null)

  const fetchPayments = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [data, refData] = await Promise.all([
        listPaymentsFn({
          data: {
            customerId: customerId.trim() || undefined,
            from: fromDate || undefined,
            to: toDate || undefined,
          },
        }),
        getCommerceReferenceDataFn(),
      ])
      setPayments(data)
      setCustomers(refData.customers)
    } catch (err) {
      setError(err instanceof Error ? err.message : "errors.unexpected")
    } finally {
      setLoading(false)
    }
  }, [customerId, fromDate, toDate])

  useEffect(() => {
    void fetchPayments()
  }, [fetchPayments])

  const filtered = payments.filter((p) => {
    if (!searchQuery.trim()) return true
    const q = searchQuery.toLowerCase()
    return (
      p.customerName.toLowerCase().includes(q) ||
      (p.reference && p.reference.toLowerCase().includes(q)) ||
      (p.note && p.note.toLowerCase().includes(q)) ||
      p.allocations.some((a) => a.invoiceNumber.toLowerCase().includes(q))
    )
  })

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            {t("sales.payments.title")}
          </h1>
          <p className="text-sm text-muted-foreground">
            {t("nav.customerPayments")}
          </p>
        </div>

        {canManagePayments && (
          <Button onClick={() => setAddOpen(true)}>
            <Plus className="me-1.5 size-4" />
            {t("sales.payments.add")}
          </Button>
        )}
      </div>

      {/* Filter Toolbar */}
      <Card className="p-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[200px] flex-1">
            <Search className="absolute start-2.5 top-2.5 size-4 text-muted-foreground" />
            <Input
              type="search"
              placeholder={t("header.searchPlaceholder")}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="ps-9"
            />
          </div>

          <div className="flex items-center gap-2">
            <Input
              type="date"
              className="w-36 text-xs"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              placeholder="Du"
            />
            <span className="text-xs text-muted-foreground">—</span>
            <Input
              type="date"
              className="w-36 text-xs"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              placeholder="Au"
            />
          </div>

          {(searchQuery || fromDate || toDate || customerId) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setSearchQuery("")
                setFromDate("")
                setToDate("")
                setCustomerId("")
              }}
            >
              <X className="me-1 size-3.5" />
              Réinitialiser
            </Button>
          )}
        </div>
      </Card>

      {/* Table */}
      {loading ? (
        <div className="flex h-64 items-center justify-center">
          <Loader2 className="size-6 animate-spin text-muted-foreground" />
        </div>
      ) : error ? (
        <Card className="flex flex-col items-center justify-center p-8 text-center space-y-3">
          <AlertCircle className="size-8 text-destructive" />
          <h3 className="text-lg font-semibold">{t(error as MessageKey)}</h3>
          <Button variant="outline" onClick={fetchPayments}>
            <RotateCcw className="me-2 size-4" />
            {t("stock.actions.retry")}
          </Button>
        </Card>
      ) : filtered.length === 0 ? (
        <Card className="flex flex-col items-center justify-center p-8 text-center">
          <CreditCard className="size-10 text-muted-foreground mb-3 opacity-40" />
          <p className="text-sm font-medium text-muted-foreground">
            {t("sales.payments.empty")}
          </p>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("sales.payments.payDate")}</TableHead>
                <TableHead>{t("sales.orders.customer")}</TableHead>
                <TableHead>{t("sales.payments.method")}</TableHead>
                <TableHead className="text-end">{t("sales.payments.amount")}</TableHead>
                <TableHead>{t("sales.payments.allocations")}</TableHead>
                <TableHead className="text-end">{t("sales.payments.unallocated")}</TableHead>
                <TableHead>{t("sales.payments.reference")}</TableHead>
                <TableHead>{t("sales.payments.by")}</TableHead>
                <TableHead>{t("sales.orders.status")}</TableHead>
                {canManagePayments && (
                  <TableHead className="text-end">{t("catalogs.common.actions")}</TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((p) => {
                const isReversal = p.reversesId !== null
                const isReversed = p.reversedById !== null
                const formattedAmount = formatDZD(BigInt(p.amount), iloc)

                return (
                  <TableRow
                    key={p.id}
                    className={isReversed ? "opacity-60 bg-muted/30" : undefined}
                  >
                    <TableCell className={isReversed ? "line-through" : undefined}>
                      {p.payDate}
                    </TableCell>
                    <TableCell className="font-semibold">
                      <Link
                        to="/sales/customers/$id"
                        params={{ id: p.customerId }}
                        className="text-primary hover:underline"
                      >
                        {p.customerName}
                      </Link>
                    </TableCell>
                    <TableCell>
                      {t(`sales.paymentMethods.${p.method}` as MessageKey)}
                    </TableCell>
                    <TableCell
                      className={`text-end font-semibold font-mono ${
                        isReversal ? "text-destructive" : isReversed ? "line-through" : ""
                      }`}
                    >
                      {isReversal ? `-${formattedAmount}` : formattedAmount}
                    </TableCell>
                    <TableCell className="text-xs">
                      {p.allocations.length === 0 ? (
                        <span className="text-muted-foreground">—</span>
                      ) : (
                        <div className="space-y-0.5">
                          {p.allocations.map((a) => (
                            <div key={a.invoiceId} className="flex gap-1.5">
                              <span className="font-medium">{a.invoiceNumber}:</span>
                              <span>{formatDZD(BigInt(a.amount), iloc)}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="text-end font-mono text-xs">
                      {BigInt(p.unallocated) > 0n ? (
                        <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                          {formatDZD(BigInt(p.unallocated), iloc)}
                        </span>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {p.reference || "—"}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                      {p.createdByName ?? "—"}
                    </TableCell>
                    <TableCell>
                      {isReversal ? (
                        <Badge variant="outline" className="text-destructive border-destructive/30">
                          {p.reason ? `${t("sales.payments.reversed")} (${p.reason})` : t("sales.payments.reversed")}
                        </Badge>
                      ) : isReversed ? (
                        <Badge variant="outline" className="line-through opacity-70">
                          {t("sales.payments.reversed")}
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-emerald-700 bg-emerald-50 border-emerald-300">
                          <CheckCircle2 className="me-1 size-3" />
                          {t("catalogs.common.active")}
                        </Badge>
                      )}
                    </TableCell>
                    {canManagePayments && (
                      <TableCell className="text-end">
                        {!isReversal && !isReversed && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-destructive hover:bg-destructive/10"
                            onClick={() => {
                              setSelectedPayment(p)
                              setReverseOpen(true)
                            }}
                          >
                            <Ban className="me-1 size-3.5" />
                            {t("sales.payments.reverse")}
                          </Button>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </Card>
      )}

      {/* Payment Add Dialog */}
      <PaymentDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        initialCustomerId={customerId}
        customers={customers}
        onSuccess={() => void fetchPayments()}
      />

      {/* Reverse Payment Dialog */}
      {selectedPayment && (
        <ReversePaymentDialog
          open={reverseOpen}
          onOpenChange={setReverseOpen}
          paymentId={selectedPayment.id}
          paymentAmountFormatted={formatDZD(BigInt(selectedPayment.amount), iloc)}
          customerName={selectedPayment.customerName}
          onSuccess={() => {
            setSelectedPayment(null)
            void fetchPayments()
          }}
        />
      )}
    </div>
  )
}
