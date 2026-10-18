import { useCallback, useEffect, useState } from "react"
import {
  AlertCircle,
  FileText,
  Loader2,
  Printer,
  RotateCcw,
  Search,
  X,
} from "lucide-react"

import { Link } from "@tanstack/react-router"

import { Button, buttonVariants } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import { Input } from "@workspace/ui/components/input"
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
import { formatDZD  } from "@workspace/domain"
import type {InvoicePayState} from "@workspace/domain";
import { intlLocale  } from "@workspace/i18n"
import type {MessageKey} from "@workspace/i18n";
import { useI18n } from "@workspace/i18n/react"

import { listInvoicesFn  } from "@/server/commerce"
import type {InvoiceViewDto} from "@/server/commerce";
import { InvoiceStateBadge } from "./invoice-state-badge"

const INVOICE_STATES: InvoicePayState[] = [
  "unpaid",
  "partially_paid",
  "paid",
  "overdue",
  "cancelled",
]

export function InvoicesPage({
  initialCustomerId,
}: {
  permissions?: readonly string[]
  initialCustomerId?: string
}) {
  const { t, locale } = useI18n()
  const iloc = intlLocale(locale)

  const [customerId, setCustomerId] = useState(initialCustomerId ?? "")
  const [stateFilter, setStateFilter] = useState<InvoicePayState | "all">("all")
  const [searchQuery, setSearchQuery] = useState("")
  const [fromDate, setFromDate] = useState("")
  const [toDate, setToDate] = useState("")

  const [invoices, setInvoices] = useState<InvoiceViewDto[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const fetchInvoices = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await listInvoicesFn({
        data: {
          customerId: customerId.trim() || undefined,
          state: stateFilter === "all" ? undefined : stateFilter,
          from: fromDate || undefined,
          to: toDate || undefined,
        },
      })
      setInvoices(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : "errors.unexpected")
    } finally {
      setLoading(false)
    }
  }, [customerId, stateFilter, fromDate, toDate])

  useEffect(() => {
    void fetchInvoices()
  }, [fetchInvoices])

  const filtered = invoices.filter((inv) => {
    if (!searchQuery.trim()) return true
    const q = searchQuery.toLowerCase()
    return (
      inv.number.toLowerCase().includes(q) ||
      inv.customer.name.toLowerCase().includes(q) ||
      inv.delivery.number.toLowerCase().includes(q) ||
      inv.orderNumber.toLowerCase().includes(q)
    )
  })

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            {t("sales.invoices.title")}
          </h1>
          <p className="text-sm text-muted-foreground">
            {t("nav.invoices")}
          </p>
        </div>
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

          <div className="w-44">
            <Select
              value={stateFilter}
              onValueChange={(val) => setStateFilter(val as InvoicePayState | "all")}
            >
              <SelectTrigger>
                <SelectValue placeholder={t("sales.orders.status")}>
                  {stateFilter === "all"
                    ? "Tous les statuts"
                    : t(`sales.invoiceStates.${stateFilter}` as MessageKey)}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tous les statuts</SelectItem>
                {INVOICE_STATES.map((st) => (
                  <SelectItem key={st} value={st}>
                    {t(`sales.invoiceStates.${st}` as MessageKey)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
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

          {(stateFilter !== "all" || searchQuery || fromDate || toDate || customerId) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setStateFilter("all")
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
          <Button variant="outline" onClick={fetchInvoices}>
            <RotateCcw className="me-2 size-4" />
            {t("stock.actions.retry")}
          </Button>
        </Card>
      ) : filtered.length === 0 ? (
        <Card className="flex flex-col items-center justify-center p-8 text-center">
          <FileText className="size-10 text-muted-foreground mb-3 opacity-40" />
          <p className="text-sm font-medium text-muted-foreground">
            {t("sales.invoices.empty")}
          </p>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("sales.invoices.number")}</TableHead>
                <TableHead>{t("sales.invoices.invoiceDate")}</TableHead>
                <TableHead>{t("sales.invoices.dueDate")}</TableHead>
                <TableHead>{t("sales.orders.customer")}</TableHead>
                <TableHead>{t("sales.invoices.paymentTerms")}</TableHead>
                <TableHead className="text-end">{t("sales.invoices.total")}</TableHead>
                <TableHead className="text-end">{t("sales.invoices.open")}</TableHead>
                <TableHead className="text-center">{t("sales.orders.status")}</TableHead>
                <TableHead className="text-end">{t("catalogs.common.actions")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((inv) => (
                <TableRow key={inv.id}>
                  <TableCell className="font-semibold">
                    <Link
                      to="/sales/invoices/$id"
                      params={{ id: inv.id }}
                      className="text-primary hover:underline"
                    >
                      {inv.number}
                    </Link>
                  </TableCell>
                  <TableCell>{inv.invoiceDate}</TableCell>
                  <TableCell>{inv.dueDate}</TableCell>
                  <TableCell>{inv.customer.name}</TableCell>
                  <TableCell>
                    {t(`sales.paymentTerms.${inv.paymentTerms}` as MessageKey)}
                  </TableCell>
                  <TableCell className="text-end font-semibold">
                    {formatDZD(BigInt(inv.total), iloc)}
                  </TableCell>
                  <TableCell className="text-end font-semibold text-amber-600 dark:text-amber-400">
                    {formatDZD(BigInt(inv.open), iloc)}
                  </TableCell>
                  <TableCell className="text-center">
                    <InvoiceStateBadge state={inv.state} />
                  </TableCell>
                  <TableCell className="text-end">
                    <div className="flex items-center justify-end gap-1">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => window.open(`/print/invoice/${inv.id}`, "_blank")}
                        title={t("sales.invoices.print")}
                      >
                        <Printer className="size-4" />
                      </Button>
                      <Link
                        to="/sales/invoices/$id"
                        params={{ id: inv.id }}
                        className={buttonVariants({ variant: "ghost", size: "sm" })}
                      >
                        {t("catalogs.common.edit")}
                      </Link>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </div>
  )
}
