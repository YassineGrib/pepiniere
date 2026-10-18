import { useCallback, useEffect, useState  } from "react"
import type {FormEvent} from "react";
import {
  AlertCircle,
  Check,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  Truck,
  X,
} from "lucide-react"

import { Link, useNavigate } from "@tanstack/react-router"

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
import { Textarea } from "@workspace/ui/components/textarea"
import { can, todayInAlgeria  } from "@workspace/domain"
import type {DeliveryStatus} from "@workspace/domain";
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { callAction } from "@/lib/call-action"
import {
  createDeliveryFn,
  getOrderForDeliveryFn,
  listDeliveriesFn
  
  
} from "@/server/commerce"
import type {DeliveryListItemDto, OrderForDeliveryDto} from "@/server/commerce";
import { listOrdersFn } from "@/server/sales"

const DELIVERY_STATUSES: DeliveryStatus[] = [
  "draft",
  "prepared",
  "dispatched",
  "delivered",
  "cancelled",
]

type CreateDeliveryItemDraft = {
  itemId: string
  locationId: string
  qty: string
}

export function DeliveriesPage({
  permissions = [],
  initialOrderId,
  openCreateImmediately = false,
}: {
  permissions?: readonly string[]
  initialOrderId?: string
  openCreateImmediately?: boolean
}) {
  const { t } = useI18n()
  const navigate = useNavigate()

  const canCreate =
    can(permissions, "sales.create") || can(permissions, "delivery.approve")

  // Filter states
  const [statusFilter, setStatusFilter] = useState<DeliveryStatus | "all">("all")
  const [searchQuery, setSearchQuery] = useState("")
  const [fromDate, setFromDate] = useState("")
  const [toDate, setToDate] = useState("")

  const [deliveries, setDeliveries] = useState<DeliveryListItemDto[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Create Dialog state
  const [createOpen, setCreateOpen] = useState(openCreateImmediately)
  const [createOrderId, setCreateOrderId] = useState(initialOrderId ?? "")
  const [eligibleOrders, setEligibleOrders] = useState<
    Array<{ id: string; number: string; customerName: string }>
  >([])
  const [ordersLoading, setOrdersLoading] = useState(false)
  const [orderData, setOrderData] = useState<OrderForDeliveryDto | null>(null)
  const [orderLoading, setOrderLoading] = useState(false)
  const [deliveryDate, setDeliveryDate] = useState<string>(() => todayInAlgeria())
  const [recipient, setRecipient] = useState("")
  const [vehicle, setVehicle] = useState("")
  const [driver, setDriver] = useState("")
  const [notes, setNotes] = useState("")
  const [createItems, setCreateItems] = useState<CreateDeliveryItemDraft[]>([])
  const [createPending, setCreatePending] = useState(false)
  const [createFormError, setCreateFormError] = useState<string | null>(null)

  const fetchDeliveries = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await listDeliveriesFn({
        data: {
          status: statusFilter === "all" ? undefined : statusFilter,
          from: fromDate || undefined,
          to: toDate || undefined,
        },
      })
      setDeliveries(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : "errors.unexpected")
    } finally {
      setLoading(false)
    }
  }, [statusFilter, fromDate, toDate])

  useEffect(() => {
    void fetchDeliveries()
  }, [fetchDeliveries])

  // Load order data when create dialog opens with an orderId
  const loadOrderData = useCallback(async (oId: string) => {
    if (!oId.trim()) {
      setOrderData(null)
      setCreateItems([])
      return
    }
    setOrderLoading(true)
    setCreateFormError(null)
    try {
      const ord = await getOrderForDeliveryFn({ data: { orderId: oId.trim() } })
      setOrderData(ord)
      // Initialize items from order lines that have remaining > 0
      const drafts: CreateDeliveryItemDraft[] = []
      for (const line of ord.lines) {
        if (line.remaining > 0) {
          // pick first available pickOption for this line
          const firstOpt = ord.pickOptions.find((p) => p.itemId === line.id)
          drafts.push({
            itemId: line.id,
            locationId: firstOpt ? firstOpt.locationId : "",
            qty: String(line.remaining),
          })
        }
      }
      setCreateItems(drafts)
    } catch (err) {
      setCreateFormError(err instanceof Error ? err.message : "errors.sales.notFound")
    } finally {
      setOrderLoading(false)
    }
  }, [])

  useEffect(() => {
    if (initialOrderId) {
      setCreateOrderId(initialOrderId)
    }
  }, [initialOrderId])

  useEffect(() => {
    if (createOpen) {
      if (initialOrderId) {
        setCreateOrderId(initialOrderId)
        void loadOrderData(initialOrderId)
      } else {
        setOrdersLoading(true)
        listOrdersFn({ data: {} })
          .then((ords) => {
            const eligible = ords
              .filter(
                (o) => o.status === "confirmed" || o.status === "partially_delivered"
              )
              .map((o) => ({ id: o.id, number: o.number, customerName: o.customerName }))
            setEligibleOrders(eligible)
          })
          .catch((err) => {
            setCreateFormError(err instanceof Error ? err.message : "errors.unexpected")
          })
          .finally(() => {
            setOrdersLoading(false)
          })
      }
    }
  }, [createOpen, initialOrderId, loadOrderData])

  const handleCreateSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setCreateFormError(null)
    setCreatePending(true)

    try {
      const validItems = createItems
        .filter((it) => it.locationId && Number(it.qty) > 0)
        .map((it) => ({
          itemId: it.itemId,
          locationId: it.locationId,
          qty: Number(it.qty),
        }))

      if (validItems.length === 0) {
        setCreateFormError("errors.field.required")
        return
      }

      const payload = {
        orderId: createOrderId.trim(),
        deliveryDate,
        recipient: recipient.trim() || null,
        vehicle: vehicle.trim() || null,
        driver: driver.trim() || null,
        notes: notes.trim() || null,
        items: validItems,
      }

      const res = await callAction(() =>
        createDeliveryFn({
          data: {
            input: payload,
            requestId: crypto.randomUUID(),
          },
        })
      )

      if (!res.ok) {
        setCreateFormError(res.error.key)
        return
      }

      setCreateOpen(false)
      void navigate({ to: "/sales/deliveries/$id", params: { id: res.data.id } })
    } finally {
      setCreatePending(false)
    }
  }

  // Filter deliveries by text search (number, order, customer)
  const filtered = deliveries.filter((d) => {
    if (!searchQuery.trim()) return true
    const q = searchQuery.toLowerCase()
    return (
      d.number.toLowerCase().includes(q) ||
      d.orderNumber.toLowerCase().includes(q) ||
      d.customerName.toLowerCase().includes(q)
    )
  })

  const statusColors: Record<DeliveryStatus, { variant: "default" | "secondary" | "destructive" | "outline"; extra?: string }> = {
    draft: { variant: "secondary" },
    prepared: { variant: "outline", extra: "border-sky-300 bg-sky-50 text-sky-800 dark:bg-sky-950/40 dark:text-sky-300" },
    dispatched: { variant: "outline", extra: "border-amber-300 bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300" },
    delivered: { variant: "outline", extra: "border-emerald-300 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300" },
    cancelled: { variant: "outline", extra: "text-muted-foreground line-through opacity-70" },
  }

  return (
    <div className="space-y-4">
      {/* Header and Controls */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            {t("sales.deliveries.title")}
          </h1>
          <p className="text-sm text-muted-foreground">
            {t("nav.deliveries")}
          </p>
        </div>

        {canCreate && (
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="me-1.5 size-4" />
            {t("sales.deliveries.create")}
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

          <div className="w-44">
            <Select
              value={statusFilter}
              onValueChange={(val) => setStatusFilter(val as DeliveryStatus | "all")}
            >
              <SelectTrigger>
                <SelectValue placeholder={t("sales.orders.status")}>
                  {statusFilter === "all"
                    ? "Tous les statuts"
                    : t(`sales.deliveryStatuses.${statusFilter}` as MessageKey)}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tous les statuts</SelectItem>
                {DELIVERY_STATUSES.map((st) => (
                  <SelectItem key={st} value={st}>
                    {t(`sales.deliveryStatuses.${st}` as MessageKey)}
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

          {(statusFilter !== "all" || searchQuery || fromDate || toDate) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setStatusFilter("all")
                setSearchQuery("")
                setFromDate("")
                setToDate("")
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
          <Button variant="outline" onClick={fetchDeliveries}>
            <RotateCcw className="me-2 size-4" />
            {t("stock.actions.retry")}
          </Button>
        </Card>
      ) : filtered.length === 0 ? (
        <Card className="flex flex-col items-center justify-center p-8 text-center">
          <Truck className="size-10 text-muted-foreground mb-3 opacity-40" />
          <p className="text-sm font-medium text-muted-foreground">
            {t("sales.deliveries.empty")}
          </p>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("sales.deliveries.number")}</TableHead>
                <TableHead>{t("sales.deliveries.deliveryDate")}</TableHead>
                <TableHead>{t("sales.orders.title")}</TableHead>
                <TableHead>{t("sales.orders.customer")}</TableHead>
                <TableHead className="text-end">{t("sales.orders.qty")}</TableHead>
                <TableHead>{t("sales.orders.status")}</TableHead>
                <TableHead className="text-center">{t("sales.invoices.title")}</TableHead>
                <TableHead className="text-end">{t("catalogs.common.actions")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((d) => (
                <TableRow key={d.id}>
                  <TableCell className="font-semibold">
                    <Link
                      to="/sales/deliveries/$id"
                      params={{ id: d.id }}
                      className="text-primary hover:underline"
                    >
                      {d.number}
                    </Link>
                  </TableCell>
                  <TableCell>{d.deliveryDate}</TableCell>
                  <TableCell>{d.orderNumber}</TableCell>
                  <TableCell>{d.customerName}</TableCell>
                  <TableCell className="text-end font-semibold">{d.qty}</TableCell>
                  <TableCell>
                    <Badge
                      variant={statusColors[d.status].variant}
                      className={statusColors[d.status].extra}
                    >
                      {t(`sales.deliveryStatuses.${d.status}` as MessageKey)}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-center">
                    {d.invoiced ? (
                      <Badge variant="outline" className="text-xs border-emerald-300 text-emerald-700 bg-emerald-50">
                        <Check className="me-1 size-3" />
                        Facturé
                      </Badge>
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell className="text-end">
                    <Link
                      to="/sales/deliveries/$id"
                      params={{ id: d.id }}
                      className={buttonVariants({ variant: "ghost", size: "sm" })}
                    >
                      {t("catalogs.common.edit")}
                    </Link>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      {/* Create Delivery Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <form onSubmit={handleCreateSubmit} className="space-y-4">
            <DialogHeader>
              <DialogTitle>{t("sales.deliveries.title")}</DialogTitle>
              <DialogDescription>
                {t("sales.deliveries.deliveryNote")}
              </DialogDescription>
            </DialogHeader>

            {/* Error Banner */}
            {createFormError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
              >
                <AlertCircle className="size-4 shrink-0" />
                <span>{t(createFormError as MessageKey)}</span>
              </div>
            )}

            {/* When opened from an order, order is known: hide. When from list: show SELECT */}
            {!initialOrderId && (
              <div className="space-y-1.5">
                <Label htmlFor="create-order-id">
                  {t("sales.orders.number")}
                  <span className="text-destructive"> *</span>
                </Label>
                <Select
                  value={createOrderId}
                  onValueChange={(val) => {
                    const id = val ?? ""
                    setCreateOrderId(id)
                    void loadOrderData(id)
                  }}
                  disabled={ordersLoading}
                >
                  <SelectTrigger id="create-order-id">
                    <SelectValue placeholder={t("catalogs.common.choose")}>
                      {(() => {
                        const found = eligibleOrders.find((o) => o.id === createOrderId)
                        return found
                          ? `${found.number} — ${found.customerName}`
                          : t("catalogs.common.choose")
                      })()}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {eligibleOrders.map((o) => (
                      <SelectItem key={o.id} value={o.id}>
                        {o.number} — {o.customerName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {orderLoading && (
              <div className="flex items-center justify-center p-6 text-sm text-muted-foreground">
                <Loader2 className="me-2 size-4 animate-spin" />
                {t("catalogs.common.loading")}
              </div>
            )}

            {orderData && (
              <div className="p-3 bg-muted/40 rounded-lg space-y-3">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-semibold">{orderData.number}</span>
                  <span className="text-muted-foreground">{orderData.customer.name}</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="new-deliv-date" className="text-xs">
                      {t("sales.deliveries.deliveryDate")}
                    </Label>
                    <Input
                      id="new-deliv-date"
                      type="date"
                      value={deliveryDate}
                      onChange={(e) => setDeliveryDate(e.target.value)}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="new-recipient" className="text-xs">
                      {t("sales.deliveries.recipient")}
                    </Label>
                    <Input
                      id="new-recipient"
                      type="text"
                      value={recipient}
                      onChange={(e) => setRecipient(e.target.value)}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="new-vehicle" className="text-xs">
                      {t("sales.deliveries.vehicle")}
                    </Label>
                    <Input
                      id="new-vehicle"
                      type="text"
                      value={vehicle}
                      onChange={(e) => setVehicle(e.target.value)}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="new-driver" className="text-xs">
                      {t("sales.deliveries.driver")}
                    </Label>
                    <Input
                      id="new-driver"
                      type="text"
                      value={driver}
                      onChange={(e) => setDriver(e.target.value)}
                      className="h-8 text-xs"
                    />
                  </div>
                </div>

                {/* Items selection */}
                <div className="space-y-2 pt-2 border-t">
                  <Label className="text-xs font-semibold">
                    {t("sales.orders.lines")}
                  </Label>
                  <div className="space-y-2">
                    {orderData.lines.map((line) => {
                      const linePickOpts = orderData.pickOptions.filter(
                        (p) => p.itemId === line.id
                      )
                      const itemDraft = createItems.find((it) => it.itemId === line.id)
                      const selectedLoc = linePickOpts.find(
                        (p) => p.locationId === itemDraft?.locationId
                      )

                      return (
                        <div
                          key={line.id}
                          className="p-2 border rounded bg-card text-xs space-y-1.5"
                        >
                          <div className="flex justify-between">
                            <span className="font-medium">
                              {line.batchNumber} ({line.speciesNameFr || line.speciesNameAr})
                            </span>
                            <span className="text-muted-foreground">
                              {t("sales.orders.remaining")}: {line.remaining}
                            </span>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <div>
                              <Select
                                value={itemDraft?.locationId ?? ""}
                                onValueChange={(val) => {
                                  setCreateItems((prev) =>
                                    prev.map((it) =>
                                      it.itemId === line.id
                                        ? { ...it, locationId: val ?? "" }
                                        : it
                                    )
                                  )
                                }}
                              >
                                <SelectTrigger className="h-7 text-xs">
                                  <SelectValue placeholder={t("catalogs.common.choose")}>
                                    {selectedLoc
                                      ? `${selectedLoc.locationName} (${selectedLoc.pickable})`
                                      : t("catalogs.common.choose")}
                                  </SelectValue>
                                </SelectTrigger>
                                <SelectContent>
                                  {linePickOpts.map((opt) => (
                                    <SelectItem
                                      key={opt.locationId}
                                      value={opt.locationId}
                                    >
                                      {opt.locationName} (dispo: {opt.pickable})
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>
                            <div>
                              <Input
                                type="number"
                                min={0}
                                max={line.remaining}
                                value={itemDraft?.qty ?? "0"}
                                onChange={(e) => {
                                  const val = e.target.value
                                  setCreateItems((prev) =>
                                    prev.map((it) =>
                                      it.itemId === line.id
                                        ? { ...it, qty: val }
                                        : it
                                    )
                                  )
                                }}
                                className="h-7 text-xs"
                              />
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>

                <div className="space-y-1">
                  <Label htmlFor="new-deliv-notes" className="text-xs">
                    {t("sales.customers.notes")}
                  </Label>
                  <Textarea
                    id="new-deliv-notes"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    rows={2}
                    maxLength={500}
                    className="text-xs"
                  />
                </div>
              </div>
            )}

            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateOpen(false)}
                disabled={createPending}
              >
                {t("catalogs.common.cancel")}
              </Button>
              <Button
                type="submit"
                disabled={createPending || !orderData || createItems.length === 0}
              >
                {createPending && <Loader2 className="me-2 size-4 animate-spin" />}
                {t("sales.deliveries.create")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
