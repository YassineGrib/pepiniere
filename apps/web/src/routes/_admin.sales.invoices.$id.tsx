import { createFileRoute, Link, useRouteContext } from "@tanstack/react-router"
import { useCallback, useEffect, useState } from "react"
import {
  AlertCircle,
  Loader2,
  Printer,
  RotateCcw,
  XCircle,
} from "lucide-react"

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
import { can, formatDZD } from "@workspace/domain"
import { intlLocale  } from "@workspace/i18n"
import type {MessageKey} from "@workspace/i18n";
import { useI18n } from "@workspace/i18n/react"

import { CancelInvoiceDialog } from "@/components/commerce/cancel-invoice-dialog"
import { InvoiceStateBadge } from "@/components/commerce/invoice-state-badge"
import { getInvoiceFn  } from "@/server/commerce"
import type {InvoiceViewDto} from "@/server/commerce";

export const Route = createFileRoute("/_admin/sales/invoices/$id")({
  staticData: {
    title: "sales.invoices.invoice",
  },
  component: SalesInvoiceDetailRoute,
})

function SalesInvoiceDetailRoute() {
  const { id } = Route.useParams()
  const { viewer } = useRouteContext({ from: "/_admin" })
  const { t, locale } = useI18n()
  const iloc = intlLocale(locale)
  const isAr = locale === "ar"

  const canRead =
    can(viewer.permissions, "sales.create") ||
    can(viewer.permissions, "delivery.approve") ||
    can(viewer.permissions, "reports.view.sales") ||
    can(viewer.permissions, "reports.view.finance")

  const canCancel = can(viewer.permissions, "reports.view.finance")

  const [invoice, setInvoice] = useState<InvoiceViewDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [cancelOpen, setCancelOpen] = useState(false)

  const loadInvoice = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await getInvoiceFn({ data: { id } })
      setInvoice(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : "errors.unexpected")
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    void loadInvoice()
  }, [loadInvoice])

  if (!canRead) {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <p className="text-sm text-muted-foreground">{t("errors.permission")}</p>
      </div>
    )
  }

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="size-6 animate-spin text-muted-foreground" />
      </div>
    )
  }

  if (error || !invoice) {
    return (
      <Card className="flex flex-col items-center justify-center p-8 text-center space-y-3">
        <AlertCircle className="size-8 text-destructive" />
        <h3 className="text-lg font-semibold">
          {t((error ?? "errors.payment.invoiceNotFound") as MessageKey)}
        </h3>
        <Button variant="outline" onClick={loadInvoice}>
          <RotateCcw className="me-2 size-4" />
          {t("stock.actions.retry")}
        </Button>
      </Card>
    )
  }

  const hasTva = invoice.tvaRateBp > 0
  const hasStamp = BigInt(invoice.stampAmount) > 0n

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight">
              {invoice.number}
            </h1>
            <InvoiceStateBadge state={invoice.state} />
          </div>
          <p className="text-sm text-muted-foreground">
            {t("sales.invoices.invoiceDate")} : {invoice.invoiceDate} | {t("sales.invoices.dueDate")} : {invoice.dueDate}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => window.open(`/print/invoice/${invoice.id}`, "_blank")}
          >
            <Printer className="me-1.5 size-4" />
            {t("sales.invoices.print")}
          </Button>

          {canCancel && invoice.status === "issued" && (
            <Button
              variant="destructive"
              size="sm"
              onClick={() => setCancelOpen(true)}
            >
              <XCircle className="me-1.5 size-4" />
              {t("sales.invoices.cancel")}
            </Button>
          )}
        </div>
      </div>

      {/* Cancellation Notice */}
      {invoice.status === "cancelled" && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
          <p className="font-semibold">{t("sales.invoices.cancel")}</p>
          <p className="mt-1">{invoice.cancelReason}</p>
        </div>
      )}

      {/* Meta Cards Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {/* Customer Card */}
        <Card className="p-4 space-y-2">
          <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider block">
            {t("sales.orders.customer")}
          </span>
          <p className="font-bold text-base">
            <Link
              to="/sales/customers/$id"
              params={{ id: invoice.customer.id }}
              className="text-primary hover:underline"
            >
              {invoice.customer.name}
            </Link>
          </p>
          {invoice.customer.address && (
            <p className="text-xs text-muted-foreground">{invoice.customer.address}</p>
          )}
          {invoice.customer.wilaya && (
            <p className="text-xs text-muted-foreground">{invoice.customer.wilaya}</p>
          )}
          {invoice.customer.taxIds && (
            <p className="text-xs font-mono text-muted-foreground pt-1">
              {invoice.customer.taxIds}
            </p>
          )}
        </Card>

        {/* References Card */}
        <Card className="p-4 space-y-2 text-xs">
          <span className="font-medium text-muted-foreground uppercase tracking-wider block mb-1">
            Références &amp; Conditions
          </span>
          <p>
            <span className="text-muted-foreground">{t("sales.deliveries.deliveryNote")} : </span>
            <Link
              to="/sales/deliveries/$id"
              params={{ id: invoice.delivery.id }}
              className="font-semibold text-primary hover:underline"
            >
              {invoice.delivery.number}
            </Link>
          </p>
          <p>
            <span className="text-muted-foreground">{t("sales.orders.title")} : </span>
            <span className="font-semibold">{invoice.orderNumber}</span>
          </p>
          <p>
            <span className="text-muted-foreground">{t("sales.invoices.paymentTerms")} : </span>
            <span className="font-semibold">
              {t(`sales.paymentTerms.${invoice.paymentTerms}` as MessageKey)}
            </span>
          </p>
          {invoice.headerText && (
            <p className="pt-2 border-t text-muted-foreground whitespace-pre-line text-[11px]">
              {invoice.headerText}
            </p>
          )}
        </Card>
      </div>

      {/* Lines Table */}
      <Card className="p-4 space-y-3">
        <h3 className="font-semibold text-base">
          {t("sales.orders.lines")}
        </h3>
        <div className="rounded-md border overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("sales.orders.batch")}</TableHead>
                <TableHead>{t("sales.orders.species")}</TableHead>
                <TableHead className="text-end">{t("sales.orders.qty")}</TableHead>
                <TableHead className="text-end">{t("sales.orders.unitPrice")}</TableHead>
                <TableHead className="text-end">{t("sales.orders.amount")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {invoice.lines.map((l, idx) => (
                <TableRow key={idx}>
                  <TableCell className="font-medium">{l.batchNumber}</TableCell>
                  <TableCell>
                    {isAr ? l.speciesNameAr || l.speciesNameFr : l.speciesNameFr || l.speciesNameAr}
                  </TableCell>
                  <TableCell className="text-end font-semibold">{l.qty}</TableCell>
                  <TableCell className="text-end font-mono">
                    {formatDZD(BigInt(l.unitPrice), iloc)}
                  </TableCell>
                  <TableCell className="text-end font-semibold font-mono">
                    {formatDZD(BigInt(l.amount), iloc)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>

        {/* Totals Breakdown */}
        <div className="flex justify-end pt-4">
          <div className="w-full sm:w-80 space-y-2 text-xs border rounded-lg p-4 bg-muted/20">
            <div className="flex justify-between py-1 text-muted-foreground">
              <span>{t("sales.invoices.subtotal")} :</span>
              <span className="font-mono text-foreground font-medium">
                {formatDZD(BigInt(invoice.subtotal), iloc)}
              </span>
            </div>

            <div className="flex justify-between py-1 text-muted-foreground">
              <span>
                {hasTva
                  ? `${t("sales.invoices.tva")} (${(invoice.tvaRateBp / 100).toFixed(2)} %)`
                  : t("sales.invoices.tvaExempt")} :
              </span>
              <span className="font-mono text-foreground font-medium">
                {formatDZD(BigInt(invoice.tvaAmount), iloc)}
              </span>
            </div>

            {hasStamp && (
              <div className="flex justify-between py-1 text-muted-foreground">
                <span>{t("sales.invoices.stamp")} :</span>
                <span className="font-mono text-foreground font-medium">
                  {formatDZD(BigInt(invoice.stampAmount), iloc)}
                </span>
              </div>
            )}

            <div className="flex justify-between items-center py-2 border-t text-sm font-bold">
              <span>{t("sales.invoices.total")} :</span>
              <span className="font-mono text-base">
                {formatDZD(BigInt(invoice.total), iloc)}
              </span>
            </div>

            <div className="flex justify-between py-1 border-t text-muted-foreground">
              <span>{t("sales.invoices.allocated")} :</span>
              <span className="font-mono text-emerald-600 dark:text-emerald-400 font-semibold">
                {formatDZD(BigInt(invoice.allocated), iloc)}
              </span>
            </div>

            <div className="flex justify-between items-center py-1 text-xs font-semibold">
              <span className="text-amber-700 dark:text-amber-400">{t("sales.invoices.open")} :</span>
              <span className="font-mono text-sm text-amber-700 dark:text-amber-400">
                {formatDZD(BigInt(invoice.open), iloc)}
              </span>
            </div>
          </div>
        </div>
      </Card>

      {/* Cancel Dialog */}
      <CancelInvoiceDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        invoiceId={invoice.id}
        invoiceNumber={invoice.number}
        onSuccess={(updated) => setInvoice(updated)}
      />
    </div>
  )
}
