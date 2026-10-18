import { useCallback, useEffect, useState  } from "react"
import type {FormEvent} from "react";
import { Link, useNavigate } from "@tanstack/react-router"
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  PackageCheck,
  Printer,
  RotateCcw,
  Sparkles,
  Truck,
  XCircle,
} from "lucide-react"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { Card, CardHeader, CardTitle } from "@workspace/ui/components/card"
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
import { can, formatDZD, todayInAlgeria } from "@workspace/domain"
import { intlLocale  } from "@workspace/i18n"
import type {MessageKey} from "@workspace/i18n";
import { useI18n } from "@workspace/i18n/react"

import { formatStockNumber } from "@/components/stock/quantity-format"
import { callAction } from "@/lib/call-action"
import {
  batchAvailabilityFn,
  createOrderFn,
  getOrderFn,
  listCustomersFn,
  listSpeciesFn,
  reserveOrderFn,
  updateOrderFn
  
  
  
  
} from "@/server/sales"
import type {BatchAvailabilityDto, CustomerRowDto, OrderDetailDto, SpeciesOptionDto} from "@/server/sales";
import { CancelOrderDialog } from "./cancel-order-dialog"
import { CloseShortDialog } from "./close-short-dialog"
import { ConfirmOrderDialog } from "./confirm-order-dialog"
import { FillFromOldestDialog } from "./fill-from-oldest-dialog"
import {
  OrderLinesTable,
  rekeyArrayErrors
  
} from "./order-lines-table"
import type {OrderLineDraft} from "./order-lines-table";
import { OrderStatusBadge } from "./order-status-badge"

export function OrderEditor({
  orderId,
  initialCustomerId,
  permissions = [],
}: {
  orderId: string
  initialCustomerId?: string
  permissions?: readonly string[]
}) {
  const { t, locale } = useI18n()
  const dzdLocale = intlLocale(locale)
  const navigate = useNavigate()

  const isNew = orderId === "new"
  const canSell = can(permissions, "sales.create")
  const canManagePricing = can(permissions, "pricing.manage")
  const canDeliver = can(permissions, "delivery.approve")

  // Data state
  const [order, setOrder] = useState<OrderDetailDto | null>(null)
  const [loading, setLoading] = useState(!isNew)
  const [loadError, setLoadError] = useState<string | null>(null)

  // Options
  const [customers, setCustomers] = useState<CustomerRowDto[]>([])
  const [readyBatches, setReadyBatches] = useState<BatchAvailabilityDto[]>([])
  const [speciesList, setSpeciesList] = useState<SpeciesOptionDto[]>([])

  // Form state
  const [customerId, setCustomerId] = useState(initialCustomerId ?? "")
  const [orderDate, setOrderDate] = useState(todayInAlgeria())
  const [notes, setNotes] = useState("")
  const [lines, setLines] = useState<OrderLineDraft[]>([])

  // UI state
  const [saving, setSaving] = useState(false)
  const [reserving, setReserving] = useState(false)
  const [errorBanner, setErrorBanner] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  // Dialogs
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [cancelOpen, setCancelOpen] = useState(false)
  const [closeShortOpen, setCloseShortOpen] = useState(false)
  const [fillOldestOpen, setFillOldestOpen] = useState(false)

  // Request ID for idempotency per form lifecycle
  const [requestId] = useState(() => crypto.randomUUID())

  // Load options (active customers, ready batches, species)
  const loadOptions = useCallback(async () => {
    try {
      const [custs, batches, species] = await Promise.all([
        listCustomersFn({ data: { active: true } }),
        batchAvailabilityFn(),
        listSpeciesFn(),
      ])
      setCustomers(custs)
      setReadyBatches(batches)
      setSpeciesList(species)
    } catch {
      // Options will be empty or retried
    }
  }, [])

  // Load existing order
  const loadOrder = useCallback(async () => {
    if (isNew) return
    setLoading(true)
    setLoadError(null)
    try {
      const data = await getOrderFn({ data: { id: orderId } })
      setOrder(data)
      setCustomerId(data.customer.id)
      setOrderDate(data.orderDate)
      setNotes(data.notes ?? "")

      // Populate draft lines if draft
      if (data.status === "draft") {
        setLines(
          data.lines.map((l) => ({
            clientId: crypto.randomUUID(),
            batchId: l.batchId,
            batchNumber: l.batchNumber,
            qty: String(l.qty),
            unitPrice: (Number(l.unitPrice) / 100).toFixed(2).replace(".", ","),
            listPrice: l.listPrice,
            priceNote: l.priceNote ?? "",
          }))
        )
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "errors.unexpected")
    } finally {
      setLoading(false)
    }
  }, [isNew, orderId])

  useEffect(() => {
    void loadOptions()
  }, [loadOptions])

  useEffect(() => {
    void loadOrder()
  }, [loadOrder])

  // Clear single field error
  const handleClearFieldError = (field: string) => {
    if (fieldErrors[field]) {
      setFieldErrors((prev) => {
        const next = { ...prev }
        delete next[field]
        return next
      })
    }
  }

  // Handle lines change with rekeying errors if a line was removed
  const handleChangeLines = (nextLines: OrderLineDraft[]) => {
    if (nextLines.length < lines.length) {
      // Find removed index
      const nextClientIds = new Set(nextLines.map((l) => l.clientId))
      const removedIndex = lines.findIndex((l) => !nextClientIds.has(l.clientId))
      if (removedIndex !== -1) {
        setFieldErrors((prev) => rekeyArrayErrors(prev, "lines", removedIndex))
      }
    }
    setLines(nextLines)
  }

  // Apply suggested lines from oldest batches
  const handleApplySuggestedLines = (
    suggested: Array<{ batchId: string; batchNumber: string; qty: number }>
  ) => {
    const newDrafts: OrderLineDraft[] = suggested.map((s) => ({
      clientId: crypto.randomUUID(),
      batchId: s.batchId,
      batchNumber: s.batchNumber,
      qty: String(s.qty),
      unitPrice: "",
      priceNote: "",
    }))

    setLines(newDrafts)
    setFieldErrors({})
  }

  // Submit draft order (create or update)
  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setErrorBanner(null)
    setFieldErrors({})
    setSaving(true)

    const payloadLines = lines.map((l) => {
      const q = parseInt(l.qty.trim(), 10)
      return {
        batchId: l.batchId,
        qty: Number.isNaN(q) ? 0 : q,
        unitPrice: l.unitPrice.trim() ? l.unitPrice.trim() : null,
        priceNote: l.priceNote.trim() ? l.priceNote.trim() : null,
      }
    })

    const payload = {
      customerId,
      orderDate,
      notes: notes.trim() || null,
      lines: payloadLines,
      requestId,
    }

    try {
      if (isNew) {
        const res = await callAction(() =>
          createOrderFn({
            data: payload,
          })
        )

        if (res.ok) {
          void navigate({
            to: "/sales/orders/$id",
            params: { id: res.data.id },
          })
        } else {
          if (res.error.fieldErrors) {
            setFieldErrors(res.error.fieldErrors)
          }
          setErrorBanner(res.error.key)
        }
      } else if (order && order.status === "draft") {
        const res = await callAction(() =>
          updateOrderFn({
            data: {
              id: order.id,
              input: payload,
            },
          })
        )

        if (res.ok) {
          setOrder(res.data)
          setErrorBanner(null)
          setFieldErrors({})
        } else {
          if (res.error.fieldErrors) {
            setFieldErrors(res.error.fieldErrors)
          }
          setErrorBanner(res.error.key)
        }
      }
    } finally {
      setSaving(false)
    }
  }

  // Manual reserve action
  const handleReserve = async () => {
    if (!order) return
    setReserving(true)
    setErrorBanner(null)
    try {
      const res = await callAction(() =>
        reserveOrderFn({
          data: { id: order.id },
        })
      )
      if (res.ok) {
        setOrder(res.data)
      } else {
        const params = res.error.params
        setErrorBanner(
          params?.available !== undefined
            ? t("errors.sales.insufficient", { available: params.available })
            : t(res.error.key as MessageKey) || res.error.key
        )
      }
    } finally {
      setReserving(false)
    }
  }

  if (loading && !order && !isNew) {
    return <div className="h-64 animate-pulse rounded-xl border bg-muted/30" />
  }

  if (loadError && !isNew) {
    return (
      <Card className="flex flex-col items-center justify-center p-8 text-center space-y-3">
        <div className="flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <AlertCircle className="size-6" />
        </div>
        <h3 className="text-lg font-semibold">{t("errors.sales.notFound")}</h3>
        <p className="text-sm text-muted-foreground">{t(loadError as MessageKey) || loadError}</p>
        <Button variant="outline" size="sm" onClick={() => void loadOrder()}>
          <RotateCcw className="me-2 size-3.5" />
          {t("stock.actions.retry")}
        </Button>
      </Card>
    )
  }

  const isDraft = isNew || order?.status === "draft"
  const selectedCustomer = customers.find((c) => c.id === customerId)

  // Needs manual reserve check: if confirmed/partially_delivered and has shortfall / unreserved lines
  const hasShortfall = Boolean(
    order &&
      (order.status === "confirmed" || order.status === "partially_delivered") &&
      order.lines.some((l) => l.qty - l.dispatchedQty - l.reservedQty > 0)
  )

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link
            to="/sales/orders"
            className="inline-flex size-9 items-center justify-center rounded-lg border bg-background hover:bg-muted text-muted-foreground"
          >
            <ArrowLeft className="size-4 rtl:rotate-180" />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold tracking-tight">
                {isNew ? t("sales.orders.new") : order?.number}
              </h1>
              {!isNew && order && <OrderStatusBadge status={order.status} />}
              {order?.closedShort && (
                <Badge variant="outline" className="text-amber-600 border-amber-300">
                  {t("sales.orders.closeShort")}
                </Badge>
              )}
            </div>
            {!isNew && order && (
              <p className="text-xs text-muted-foreground mt-0.5">
                {order.customer.name} • {order.orderDate}
              </p>
            )}
          </div>
        </div>

        {/* Action Buttons based on status & permissions */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Quote print link (for draft orders) */}
          {!isNew && order?.status === "draft" && (
            <a
              href={`/print/quote/${order.id}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center h-8 px-3 rounded-md text-xs font-medium border border-input bg-background hover:bg-muted"
            >
              <Printer className="me-1.5 size-3.5" />
              {t("sales.orders.printQuote")}
            </a>
          )}

          {/* Confirm order button (draft only, with sales.create) */}
          {!isNew && order?.status === "draft" && canSell && (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCancelOpen(true)}
              >
                <XCircle className="me-1.5 size-3.5" />
                {t("sales.orders.cancel")}
              </Button>
              <Button
                size="sm"
                className="bg-sky-600 text-white hover:bg-sky-700 dark:bg-sky-600 dark:hover:bg-sky-700"
                onClick={() => setConfirmOpen(true)}
              >
                <CheckCircle2 className="me-1.5 size-3.5" />
                {t("sales.orders.confirm")}
              </Button>
            </>
          )}

          {/* Confirmed actions: Reserve, New Delivery, Cancel */}
          {!isNew && order?.status === "confirmed" && (
            <>
              {hasShortfall && canSell && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={reserving}
                  onClick={handleReserve}
                >
                  <PackageCheck className="me-1.5 size-3.5" />
                  {reserving ? t("settings.saving") : t("sales.orders.reserve")}
                </Button>
              )}
              {canSell && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCancelOpen(true)}
                >
                  <XCircle className="me-1.5 size-3.5" />
                  {t("sales.orders.cancel")}
                </Button>
              )}
              {(canSell || canDeliver) && (
                <Link
                  to="/sales/deliveries"
                  search={{ orderId: order.id, new: true }}
                  className="inline-flex items-center justify-center h-8 px-3 rounded-md text-xs font-medium bg-primary text-primary-foreground hover:bg-primary/90"
                >
                  <Truck className="me-1.5 size-3.5" />
                  {t("sales.orders.newDelivery")}
                </Link>
              )}
            </>
          )}

          {/* Partially delivered actions: New Delivery, Close Short */}
          {!isNew && order?.status === "partially_delivered" && (
            <>
              {canSell && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCloseShortOpen(true)}
                >
                  <XCircle className="me-1.5 size-3.5" />
                  {t("sales.orders.closeShort")}
                </Button>
              )}
              {(canSell || canDeliver) && (
                <Link
                  to="/sales/deliveries"
                  search={{ orderId: order.id, new: true }}
                  className="inline-flex items-center justify-center h-8 px-3 rounded-md text-xs font-medium bg-primary text-primary-foreground hover:bg-primary/90"
                >
                  <Truck className="me-1.5 size-3.5" />
                  {t("sales.orders.newDelivery")}
                </Link>
              )}
            </>
          )}
        </div>
      </div>

      {/* Error Banner */}
      {errorBanner && (
        <div className="flex items-center gap-2 p-3 text-sm text-destructive bg-destructive/10 border border-destructive/20 rounded-md">
          <AlertCircle className="size-4 shrink-0" />
          <span>{t(errorBanner as MessageKey) || errorBanner}</span>
        </div>
      )}

      {/* Form Card */}
      <form onSubmit={handleSubmit} className="space-y-6">
        <Card className="p-5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Customer Select */}
            <div className="space-y-1.5">
              <Label htmlFor="order-customer">
                {t("sales.orders.customer")}
                <span className="text-destructive"> *</span>
              </Label>
              {isDraft ? (
                <Select
                  value={customerId}
                  disabled={!isDraft}
                  onValueChange={(val) => {
                    setCustomerId(val ?? "")
                    handleClearFieldError("customerId")
                  }}
                >
                  <SelectTrigger
                    id="order-customer"
                    aria-invalid={Boolean(fieldErrors.customerId)}
                  >
                    <SelectValue placeholder={t("sales.orders.customer")}>
                      {selectedCustomer ? selectedCustomer.name : t("sales.orders.customer")}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {customers.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name} ({t(`sales.segments.${c.segment}` as MessageKey)})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <div className="font-medium text-sm pt-1">
                  <Link
                    to="/sales/customers/$id"
                    params={{ id: order?.customer.id ?? "" }}
                    className="hover:underline text-primary"
                  >
                    {order?.customer.name}
                  </Link>
                  <span className="text-xs text-muted-foreground ms-2">
                    ({order && t(`sales.segments.${order.customer.segment}` as MessageKey)})
                  </span>
                </div>
              )}
              {fieldErrors.customerId && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.customerId as MessageKey) || fieldErrors.customerId}
                </p>
              )}
            </div>

            {/* Order Date */}
            <div className="space-y-1.5">
              <Label htmlFor="order-date">
                {t("sales.orders.orderDate")}
                <span className="text-destructive"> *</span>
              </Label>
              {isDraft ? (
                <Input
                  id="order-date"
                  type="date"
                  value={orderDate}
                  onChange={(e) => {
                    setOrderDate(e.target.value)
                    handleClearFieldError("orderDate")
                  }}
                  aria-invalid={Boolean(fieldErrors.orderDate)}
                />
              ) : (
                <div className="font-mono text-sm pt-1">{order?.orderDate}</div>
              )}
              {fieldErrors.orderDate && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.orderDate as MessageKey) || fieldErrors.orderDate}
                </p>
              )}
            </div>

            {/* Notes */}
            <div className="space-y-1.5">
              <Label htmlFor="order-notes">{t("sales.customers.notes")}</Label>
              {isDraft ? (
                <Input
                  id="order-notes"
                  value={notes}
                  maxLength={500}
                  placeholder={t("sales.customers.notes")}
                  onChange={(e) => setNotes(e.target.value)}
                />
              ) : (
                <div className="text-xs text-muted-foreground pt-1">
                  {order?.notes || "—"}
                </div>
              )}
            </div>
          </div>

          {/* Customer Balance info if customer selected */}
          {selectedCustomer && (
            <div className="mt-4 pt-3 border-t text-xs text-muted-foreground flex gap-4">
              <div>
                <span>{t("sales.customers.balance")}: </span>
                <span className="font-mono font-medium text-foreground">
                  {selectedCustomer.balance !== undefined
                    ? formatDZD(BigInt(selectedCustomer.balance), dzdLocale)
                    : "—"}
                </span>
              </div>
              {selectedCustomer.creditLimit !== null && (
                <div>
                  <span>{t("sales.customers.creditLimit")}: </span>
                  <span className="font-mono font-medium text-foreground">
                    {formatDZD(BigInt(selectedCustomer.creditLimit), dzdLocale)}
                  </span>
                </div>
              )}
            </div>
          )}
        </Card>

        {/* Suggest from oldest batches shortcut (draft only) */}
        {isDraft && (
          <div className="flex justify-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setFillOldestOpen(true)}
              className="text-xs"
            >
              <Sparkles className="me-1.5 size-3.5 text-primary" />
              {t("sales.orders.fillFromOldest")}
            </Button>
          </div>
        )}

        {/* Order Lines Table */}
        <OrderLinesTable
          isDraft={isDraft}
          canManagePricing={canManagePricing}
          lines={lines}
          viewLines={order?.lines}
          readyBatches={readyBatches}
          fieldErrors={fieldErrors}
          onChangeLines={handleChangeLines}
          onClearFieldError={handleClearFieldError}
        />

        {/* Submit button for draft */}
        {isDraft && canSell && (
          <div className="flex justify-end pt-2">
            <Button type="submit" disabled={saving || lines.length === 0}>
              {saving
                ? t("settings.saving")
                : isNew
                  ? t("sales.orders.new")
                  : t("settings.sachetTypes.save")}
            </Button>
          </div>
        )}
      </form>

      {/* Deliveries list for existing orders */}
      {!isNew && order && order.deliveries.length > 0 && (
        <Card className="overflow-hidden">
          <CardHeader className="py-3 px-4 border-b">
            <CardTitle className="text-sm font-semibold">
              {t("sales.deliveries.title")} ({order.deliveries.length})
            </CardTitle>
          </CardHeader>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("sales.deliveries.number")}</TableHead>
                <TableHead>{t("sales.deliveries.deliveryDate")}</TableHead>
                <TableHead className="text-end">{t("sales.orders.qty")}</TableHead>
                <TableHead>{t("sales.orders.status")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {order.deliveries.map((d) => (
                <TableRow key={d.id}>
                  <TableCell className="font-mono font-medium">
                    <Link
                      to="/sales/deliveries/$id"
                      params={{ id: d.id }}
                      className="hover:underline text-primary"
                    >
                      {d.number}
                    </Link>
                  </TableCell>
                  <TableCell className="font-mono text-xs">{d.deliveryDate}</TableCell>
                  <TableCell className="text-end font-mono">
                    {formatStockNumber(d.qty, locale)}
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">
                      {t(`sales.deliveryStatuses.${d.status}` as MessageKey)}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      {/* Dialogs */}
      {!isNew && order && (
        <>
          <ConfirmOrderDialog
            open={confirmOpen}
            onOpenChange={setConfirmOpen}
            orderId={order.id}
            orderNumber={order.number}
            onSuccess={(updated) => setOrder(updated)}
          />

          <CancelOrderDialog
            open={cancelOpen}
            onOpenChange={setCancelOpen}
            orderId={order.id}
            orderNumber={order.number}
            onSuccess={(updated) => setOrder(updated)}
          />

          <CloseShortDialog
            open={closeShortOpen}
            onOpenChange={setCloseShortOpen}
            orderId={order.id}
            orderNumber={order.number}
            onSuccess={(updated) => setOrder(updated)}
          />
        </>
      )}

      <FillFromOldestDialog
        open={fillOldestOpen}
        onOpenChange={setFillOldestOpen}
        speciesList={speciesList}
        onApply={handleApplySuggestedLines}
      />
    </div>
  )
}
