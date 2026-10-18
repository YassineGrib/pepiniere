import { useCallback, useEffect, useState  } from "react"
import type {FormEvent} from "react";
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  Loader2,
  Printer,
  RotateCcw,
  Send,
  Truck,
  Undo2,
  XCircle,
} from "lucide-react"

import { Link } from "@tanstack/react-router"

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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"
import { can, formatDZD  } from "@workspace/domain"
import type {DeliveryStatus} from "@workspace/domain";
import { intlLocale  } from "@workspace/i18n"
import type {MessageKey} from "@workspace/i18n";
import { useI18n } from "@workspace/i18n/react"

import { callAction } from "@/lib/call-action"
import {
  getDeliveryFn,
  getOrderMarginFn,
  markDeliveredFn,
  prepareDeliveryFn
  
  
} from "@/server/commerce"
import type {DeliveryDetailDto, OrderMarginResultDto} from "@/server/commerce";
import { CancelDeliveryDialog } from "./cancel-delivery-dialog"
import { DispatchDialog } from "./dispatch-dialog"
import { IssueInvoiceDialog } from "./issue-invoice-dialog"
import { ReturnDialog } from "./return-dialog"

export function DeliveryEditor({
  deliveryId,
  permissions = [],
}: {
  deliveryId: string
  permissions?: readonly string[]
}) {
  const { t, locale } = useI18n()
  const iloc = intlLocale(locale)

  const [delivery, setDelivery] = useState<DeliveryDetailDto | null>(null)
  const [margin, setMargin] = useState<OrderMarginResultDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Dialog states
  const [dispatchOpen, setDispatchOpen] = useState(false)
  const [cancelOpen, setCancelOpen] = useState(false)
  const [invoiceOpen, setInvoiceOpen] = useState(false)
  const [returnOpen, setReturnOpen] = useState(false)
  const [receivedOpen, setReceivedOpen] = useState(false)
  const [receivedByName, setReceivedByName] = useState("")
  const [pendingAction, setPendingAction] = useState(false)

  // Permissions
  const canPrepare =
    can(permissions, "sales.create") || can(permissions, "delivery.approve")
  const canDispatch = can(permissions, "delivery.approve")
  const canIssueInvoice =
    can(permissions, "sales.create") || can(permissions, "reports.view.finance")
  const canSeeFinance = can(permissions, "reports.view.finance")

  const loadData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const del = await getDeliveryFn({ data: { id: deliveryId } })
      setDelivery(del)

      if (canSeeFinance && del.order.id) {
        try {
          const m = await getOrderMarginFn({ data: { orderId: del.order.id } })
          setMargin(m)
        } catch {
          // Margin might not be available or order not dispatched
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "errors.unexpected")
    } finally {
      setLoading(false)
    }
  }, [deliveryId, canSeeFinance])

  const refreshMargin = useCallback(
    async (orderId?: string) => {
      const oid = orderId ?? delivery?.order.id
      if (!canSeeFinance || !oid) return
      try {
        const m = await getOrderMarginFn({ data: { orderId: oid } })
        setMargin(m)
      } catch {
        // Margin might not be available or order not dispatched
      }
    },
    [delivery?.order.id, canSeeFinance]
  )

  useEffect(() => {
    void loadData()
  }, [loadData])

  const handlePrepare = async () => {
    if (!delivery) return
    setPendingAction(true)
    try {
      const res = await callAction(() =>
        prepareDeliveryFn({ data: { id: delivery.id } })
      )
      if (res.ok) {
        setDelivery(res.data)
      } else {
        setError(res.error.key)
      }
    } finally {
      setPendingAction(false)
    }
  }

  const handleMarkDelivered = async (e: FormEvent) => {
    e.preventDefault()
    if (!delivery) return
    setPendingAction(true)
    try {
      const res = await callAction(() =>
        markDeliveredFn({
          data: {
            id: delivery.id,
            receivedByName: receivedByName.trim() || undefined,
          },
        })
      )
      if (res.ok) {
        setDelivery(res.data)
        setReceivedOpen(false)
      } else {
        setError(res.error.key)
      }
    } finally {
      setPendingAction(false)
    }
  }

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="size-6 animate-spin text-muted-foreground" />
      </div>
    )
  }

  if (error || !delivery) {
    return (
      <Card className="flex flex-col items-center justify-center p-8 text-center space-y-3">
        <AlertCircle className="size-8 text-destructive" />
        <h3 className="text-lg font-semibold">{t((error ?? "errors.delivery.notFound") as MessageKey)}</h3>
        <Button variant="outline" onClick={loadData}>
          <RotateCcw className="me-2 size-4" />
          {t("stock.actions.retry")}
        </Button>
      </Card>
    )
  }

  const statusColors: Record<DeliveryStatus, { variant: "default" | "secondary" | "destructive" | "outline"; extra?: string }> = {
    draft: { variant: "secondary" },
    prepared: { variant: "outline", extra: "border-sky-300 bg-sky-50 text-sky-800 dark:bg-sky-950/40 dark:text-sky-300" },
    dispatched: { variant: "outline", extra: "border-amber-300 bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300" },
    delivered: { variant: "outline", extra: "border-emerald-300 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300" },
    cancelled: { variant: "outline", extra: "text-muted-foreground line-through opacity-70" },
  }

  const hasCostSnapshot = delivery.items.some(
    (it) => it.unitCostSnapshot !== undefined && it.unitCostSnapshot !== null
  )

  return (
    <div className="space-y-6">
      {/* Top Header Card */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight">
              {delivery.number}
            </h1>
            <Badge
              variant={statusColors[delivery.status].variant}
              className={statusColors[delivery.status].extra}
            >
              {t(`sales.deliveryStatuses.${delivery.status}` as MessageKey)}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            {t("sales.deliveries.deliveryDate")} : {delivery.deliveryDate}
          </p>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Draft actions */}
          {delivery.status === "draft" && (
            <>
              {canPrepare && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handlePrepare}
                  disabled={pendingAction}
                >
                  <Truck className="me-1.5 size-4" />
                  {t("sales.deliveries.prepare")}
                </Button>
              )}
              {canDispatch && (
                <Button
                  size="sm"
                  onClick={() => setDispatchOpen(true)}
                  disabled={pendingAction}
                >
                  <Send className="me-1.5 size-4" />
                  {t("sales.deliveries.dispatch")}
                </Button>
              )}
              {canDispatch && (
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => setCancelOpen(true)}
                  disabled={pendingAction}
                >
                  <XCircle className="me-1.5 size-4" />
                  {t("sales.deliveries.cancel")}
                </Button>
              )}
            </>
          )}

          {/* Prepared actions */}
          {delivery.status === "prepared" && (
            <>
              {canDispatch && (
                <Button
                  size="sm"
                  onClick={() => setDispatchOpen(true)}
                  disabled={pendingAction}
                >
                  <Send className="me-1.5 size-4" />
                  {t("sales.deliveries.dispatch")}
                </Button>
              )}
              {canDispatch && (
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => setCancelOpen(true)}
                  disabled={pendingAction}
                >
                  <XCircle className="me-1.5 size-4" />
                  {t("sales.deliveries.cancel")}
                </Button>
              )}
            </>
          )}

          {/* Dispatched actions */}
          {delivery.status === "dispatched" && (
            <>
              {canDispatch && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setReceivedOpen(true)}
                  disabled={pendingAction}
                >
                  <CheckCircle2 className="me-1.5 size-4 text-emerald-600" />
                  {t("sales.deliveries.markDelivered")}
                </Button>
              )}
              {canIssueInvoice && !delivery.invoice && (
                <Button size="sm" onClick={() => setInvoiceOpen(true)}>
                  <FileText className="me-1.5 size-4" />
                  {t("sales.invoices.issue")}
                </Button>
              )}
              {delivery.invoice && (
                <Link
                  to="/sales/invoices/$id"
                  params={{ id: delivery.invoice.id }}
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  <FileText className="me-1.5 size-4" />
                  {delivery.invoice.number}
                </Link>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={() => window.open(`/print/delivery/${delivery.id}`, "_blank")}
              >
                <Printer className="me-1.5 size-4" />
                {t("sales.deliveries.printNote")}
              </Button>
              {canDispatch && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setReturnOpen(true)}
                >
                  <Undo2 className="me-1.5 size-4" />
                  {t("sales.returns.add")}
                </Button>
              )}
            </>
          )}

          {/* Delivered actions */}
          {delivery.status === "delivered" && (
            <>
              {canIssueInvoice && !delivery.invoice && (
                <Button size="sm" onClick={() => setInvoiceOpen(true)}>
                  <FileText className="me-1.5 size-4" />
                  {t("sales.invoices.issue")}
                </Button>
              )}
              {delivery.invoice && (
                <Link
                  to="/sales/invoices/$id"
                  params={{ id: delivery.invoice.id }}
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  <FileText className="me-1.5 size-4" />
                  {delivery.invoice.number}
                </Link>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={() => window.open(`/print/delivery/${delivery.id}`, "_blank")}
              >
                <Printer className="me-1.5 size-4" />
                {t("sales.deliveries.printNote")}
              </Button>
              {canDispatch && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setReturnOpen(true)}
                >
                  <Undo2 className="me-1.5 size-4" />
                  {t("sales.returns.add")}
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Cancellation Notice */}
      {delivery.status === "cancelled" && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
          <p className="font-semibold">{t("sales.deliveries.cancel")}</p>
          <p className="mt-1">{delivery.cancelReason}</p>
          {delivery.cancelledAt && (
            <p className="mt-1 text-xs opacity-80">{delivery.cancelledAt}</p>
          )}
        </div>
      )}

      {/* Meta Cards Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {/* Customer Card */}
        <Card className="p-4 space-y-2">
          <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
            {t("sales.orders.customer")}
          </span>
          <p className="font-semibold text-base">
            <Link
              to="/sales/customers/$id"
              params={{ id: delivery.customer.id }}
              className="text-primary hover:underline"
            >
              {delivery.customer.name}
            </Link>
          </p>
        </Card>

        {/* Order Card */}
        <Card className="p-4 space-y-2">
          <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
            {t("sales.orders.title")}
          </span>
          <div className="flex items-center gap-2">
            <Link
              to="/sales/orders/$id"
              params={{ id: delivery.order.id }}
              className="font-semibold text-base text-primary hover:underline"
            >
              {delivery.order.number}
            </Link>
            <Badge variant="outline" className="text-xs">
              {t(`sales.orderStatuses.${delivery.order.status}` as MessageKey)}
            </Badge>
          </div>
        </Card>

        {/* Logistics Card */}
        <Card className="p-4 space-y-1.5 text-xs">
          <span className="font-medium text-muted-foreground uppercase tracking-wider block mb-1">
            {t("sales.deliveries.logistics")}
          </span>
          {delivery.recipient && (
            <p>
              <span className="text-muted-foreground">{t("sales.deliveries.recipient")}: </span>
              <span className="font-medium">{delivery.recipient}</span>
            </p>
          )}
          {delivery.vehicle && (
            <p>
              <span className="text-muted-foreground">{t("sales.deliveries.vehicle")}: </span>
              <span className="font-medium">{delivery.vehicle}</span>
            </p>
          )}
          {delivery.driver && (
            <p>
              <span className="text-muted-foreground">{t("sales.deliveries.driver")}: </span>
              <span className="font-medium">{delivery.driver}</span>
            </p>
          )}
          {delivery.dispatchedAt && (
            <p>
              <span className="text-muted-foreground">{t("sales.deliveries.dispatchDate")}: </span>
              <span className="font-medium">{delivery.dispatchedAt.slice(0, 10)}</span>
            </p>
          )}
          {delivery.dispatchedByName && (
            <p>
              <span className="text-muted-foreground">{t("sales.deliveries.dispatchedBy")}: </span>
              <span className="font-medium">{delivery.dispatchedByName}</span>
            </p>
          )}
          {delivery.receivedByName && (
            <p>
              <span className="text-muted-foreground">{t("sales.deliveries.receivedBy")}: </span>
              <span className="font-medium">{delivery.receivedByName}</span>
            </p>
          )}
          {delivery.notes && (
            <p className="pt-1 border-t text-muted-foreground italic">
              {delivery.notes}
            </p>
          )}
        </Card>
      </div>

      {/* Items Table */}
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
                <TableHead>{t("sales.deliveries.location")}</TableHead>
                <TableHead className="text-end">{t("sales.orders.qty")}</TableHead>
                <TableHead className="text-end">{t("sales.orders.returned")}</TableHead>
                {hasCostSnapshot && (
                  <TableHead className="text-end">{t("sales.deliveries.unitCost")}</TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {delivery.items.map((it) => (
                <TableRow key={it.id}>
                  <TableCell className="font-medium">{it.batchNumber}</TableCell>
                  <TableCell>
                    {locale.startsWith("ar") ? it.speciesNameAr || it.speciesNameFr : it.speciesNameFr || it.speciesNameAr}
                  </TableCell>
                  <TableCell>{it.locationName}</TableCell>
                  <TableCell className="text-end font-semibold">{it.qty}</TableCell>
                  <TableCell className="text-end">{it.returnedQty > 0 ? it.returnedQty : "—"}</TableCell>
                  {hasCostSnapshot && (
                    <TableCell className="text-end font-mono">
                      {it.unitCostSnapshot ? formatDZD(BigInt(it.unitCostSnapshot), iloc) : "—"}
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Card>

      {/* Finance Margin Card (only if permission allows and data loaded) */}
      {canSeeFinance && margin && (
        <Card className="p-4 space-y-3 border-emerald-200/60 bg-emerald-50/20 dark:border-emerald-800/40 dark:bg-emerald-950/10">
          <h3 className="font-semibold text-base flex items-center gap-2">
            <span>{t("sales.margin.margin")}</span>
            <Badge variant="outline" className="text-xs">
              {delivery.order.number}
            </Badge>
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
            <div className="p-3 rounded-lg border bg-background">
              <span className="text-xs text-muted-foreground block">
                {t("sales.margin.revenue")}
              </span>
              <span className="font-bold text-base">
                {formatDZD(BigInt(margin.revenue), iloc)}
              </span>
            </div>
            <div className="p-3 rounded-lg border bg-background">
              <span className="text-xs text-muted-foreground block">
                {t("sales.margin.costOfSales")}
              </span>
              <span className="font-bold text-base">
                {formatDZD(BigInt(margin.costOfSales), iloc)}
              </span>
            </div>
            <div className="p-3 rounded-lg border bg-background">
              <span className="text-xs text-muted-foreground block">
                {t("sales.margin.margin")}
              </span>
              <span className="font-bold text-base text-emerald-600 dark:text-emerald-400">
                {formatDZD(BigInt(margin.margin), iloc)}
              </span>
            </div>
          </div>
        </Card>
      )}

      {/* Dialogs */}
      <DispatchDialog
        open={dispatchOpen}
        onOpenChange={setDispatchOpen}
        deliveryId={delivery.id}
        deliveryNumber={delivery.number}
        onSuccess={(updated) => {
          setDelivery(updated)
          void refreshMargin(updated.order.id)
        }}
      />

      <CancelDeliveryDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        deliveryId={delivery.id}
        deliveryNumber={delivery.number}
        onSuccess={(updated) => setDelivery(updated)}
      />

      <IssueInvoiceDialog
        open={invoiceOpen}
        onOpenChange={setInvoiceOpen}
        deliveryId={delivery.id}
        deliveryNumber={delivery.number}
        onSuccess={(inv) => {
          setDelivery((prev) =>
            prev ? { ...prev, invoice: { id: inv.id, number: inv.number } } : null
          )
          void refreshMargin(delivery.order.id)
        }}
      />

      <ReturnDialog
        open={returnOpen}
        onOpenChange={setReturnOpen}
        initialDeliveryId={delivery.id}
        deliveries={[{ id: delivery.id, number: delivery.number, customerName: delivery.customer.name }]}
        locations={[]}
        onSuccess={() => void loadData()}
      />

      {/* Mark Delivered Dialog */}
      <Dialog open={receivedOpen} onOpenChange={setReceivedOpen}>
        <DialogContent className="max-w-md">
          <form onSubmit={handleMarkDelivered} className="space-y-4">
            <DialogHeader>
              <DialogTitle>{t("sales.deliveries.markDelivered")}</DialogTitle>
              <DialogDescription>
                {delivery.number}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-1.5">
              <Label htmlFor="mark-received-by">
                {t("sales.deliveries.receivedBy")}
              </Label>
              <Input
                id="mark-received-by"
                type="text"
                placeholder="Ex : M. Benali"
                value={receivedByName}
                maxLength={120}
                onChange={(e) => setReceivedByName(e.target.value)}
              />
            </div>

            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => setReceivedOpen(false)}
                disabled={pendingAction}
              >
                {t("catalogs.common.cancel")}
              </Button>
              <Button type="submit" disabled={pendingAction}>
                {pendingAction && <Loader2 className="me-2 size-4 animate-spin" />}
                {t("sales.deliveries.markDelivered")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
