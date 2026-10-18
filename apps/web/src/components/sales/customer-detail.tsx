import { useCallback, useEffect, useState } from "react"
import { Link } from "@tanstack/react-router"
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  Edit2,
  MapPin,
  Phone,
  Plus,
  Receipt,
  RotateCcw,
  ShoppingBag,
  Undo2,
  UserCheck,
  UserX,
  Wallet,
} from "lucide-react"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { Card, CardContent, CardHeader, CardTitle } from "@workspace/ui/components/card"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@workspace/ui/components/tabs"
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

import { callAction } from "@/lib/call-action"
import {
  getCustomerFn,
  setCustomerActiveFn
  
} from "@/server/sales"
import type {CustomerDetailDto} from "@/server/sales";
import { CustomerDialog } from "./customer-dialog"
import { OrderStatusBadge } from "./order-status-badge"

export function CustomerDetail({
  customerId,
  permissions = [],
}: {
  customerId: string
  permissions?: readonly string[]
}) {
  const { t, locale } = useI18n()
  const dzdLocale = intlLocale(locale)
  const canSell = can(permissions, "sales.create")

  const [customer, setCustomer] = useState<CustomerDetailDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [editOpen, setEditOpen] = useState(false)
  const [activeTab, setActiveTab] = useState("orders")
  const [togglingActive, setTogglingActive] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const data = await getCustomerFn({ data: { id: customerId } })
      setCustomer(data)
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "errors.unexpected")
    } finally {
      setLoading(false)
    }
  }, [customerId])

  useEffect(() => {
    void load()
  }, [load])

  const handleToggleActive = async () => {
    if (!customer || togglingActive) return
    setTogglingActive(true)
    try {
      const res = await callAction(() =>
        setCustomerActiveFn({
          data: {
            id: customer.id,
            active: !customer.active,
          },
        })
      )
      if (res.ok) {
        setCustomer((prev) => (prev ? { ...prev, active: res.data.active } : null))
      }
    } finally {
      setTogglingActive(false)
    }
  }

  if (loading && !customer) {
    return <div className="h-64 animate-pulse rounded-xl border bg-muted/30" />
  }

  if (loadError || !customer) {
    return (
      <Card className="flex flex-col items-center justify-center p-8 text-center space-y-3">
        <div className="flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <AlertCircle className="size-6" />
        </div>
        <h3 className="text-lg font-semibold">{t("errors.customers.notFound")}</h3>
        <p className="text-sm text-muted-foreground">
          {t((loadError ?? "errors.unexpected") as MessageKey)}
        </p>
        <Button variant="outline" size="sm" onClick={() => void load()}>
          <RotateCcw className="me-2 size-3.5" />
          {t("stock.actions.retry")}
        </Button>
      </Card>
    )
  }

  const renderInvoiceStateBadge = (state: string) => {
    const label = t(`sales.invoiceStates.${state}` as MessageKey) || state
    switch (state) {
      case "paid":
        return <Badge className="bg-emerald-600 text-white dark:bg-emerald-600">{label}</Badge>
      case "partially_paid":
        return <Badge className="bg-amber-600 text-white dark:bg-amber-600">{label}</Badge>
      case "unpaid":
        return <Badge className="bg-sky-600 text-white dark:bg-sky-600">{label}</Badge>
      case "overdue":
        return <Badge variant="destructive">{label}</Badge>
      case "cancelled":
        return <Badge variant="outline" className="text-muted-foreground">{label}</Badge>
      default:
        return <Badge variant="outline">{label}</Badge>
    }
  }

  return (
    <div className="space-y-6">
      {/* Top bar with back and actions */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link
            to="/sales/customers"
            className="inline-flex size-9 items-center justify-center rounded-lg border bg-background hover:bg-muted text-muted-foreground"
          >
            <ArrowLeft className="size-4 rtl:rotate-180" />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold tracking-tight">{customer.name}</h1>
              <Badge variant="secondary">
                {t(`sales.segments.${customer.segment}` as MessageKey)}
              </Badge>
              {customer.active ? (
                <Badge className="bg-emerald-600 text-white dark:bg-emerald-600">
                  {t("sales.customers.active")}
                </Badge>
              ) : (
                <Badge variant="outline" className="text-muted-foreground">
                  {t("sales.customers.inactive")}
                </Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              {customer.wilaya ?? "—"} • {customer.phone ?? "—"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {canSell && (
            <>
              <Button
                variant="outline"
                size="sm"
                disabled={togglingActive}
                onClick={handleToggleActive}
              >
                {customer.active ? (
                  <>
                    <UserX className="me-1.5 size-3.5" />
                    {t("settings.sachetTypes.deactivate")}
                  </>
                ) : (
                  <>
                    <UserCheck className="me-1.5 size-3.5" />
                    {t("settings.sachetTypes.activate")}
                  </>
                )}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setEditOpen(true)}
              >
                <Edit2 className="me-1.5 size-3.5" />
                {t("sales.customers.edit")}
              </Button>
              <Link
                to="/sales/orders/$id"
                params={{ id: "new" }}
                search={{ customerId: customer.id }}
                className="inline-flex items-center justify-center h-8 px-3 rounded-md text-xs font-medium bg-primary text-primary-foreground hover:bg-primary/90"
              >
                <Plus className="me-1.5 size-3.5" />
                {t("sales.orders.new")}
              </Link>
            </>
          )}
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Balance Card */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              {t("sales.customers.balance")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold font-mono">
              {formatDZD(BigInt(customer.balance.balance), dzdLocale)}
            </div>
            <div className="text-xs text-muted-foreground mt-2 space-y-0.5">
              <div className="flex justify-between">
                <span>{t("sales.customers.invoiced")}:</span>
                <span className="font-mono">
                  {formatDZD(BigInt(customer.balance.invoiced), dzdLocale)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>{t("sales.customers.paid")}:</span>
                <span className="font-mono">
                  {formatDZD(BigInt(customer.balance.netPaid), dzdLocale)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>{t("sales.customers.credits")}:</span>
                <span className="font-mono">
                  {formatDZD(BigInt(customer.balance.credits), dzdLocale)}
                </span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Credit Limit Card */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              {t("sales.customers.creditLimit")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold font-mono">
              {customer.creditLimit !== null
                ? formatDZD(BigInt(customer.creditLimit), dzdLocale)
                : "—"}
            </div>
            <p className="text-xs text-muted-foreground mt-2">
              {customer.creditLimit !== null
                ? BigInt(customer.balance.balance) > BigInt(customer.creditLimit)
                  ? t("sales.orders.creditWarning")
                  : ""
                : ""}
            </p>
          </CardContent>
        </Card>

        {/* Contact Info Card */}
        <Card className="lg:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              {t("sales.customers.detail")}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs space-y-1.5">
            <div className="flex items-center gap-2 text-muted-foreground">
              <MapPin className="size-3.5 shrink-0" />
              <span>{customer.address || "—"}</span>
              {customer.wilaya && <span>({customer.wilaya})</span>}
            </div>
            <div className="flex items-center gap-2 text-muted-foreground">
              <Phone className="size-3.5 shrink-0" />
              <span dir="ltr">{customer.phone || "—"}</span>
            </div>
            <div className="flex items-center gap-2 text-muted-foreground">
              <Building2 className="size-3.5 shrink-0" />
              <span>{customer.taxIds || "—"}</span>
            </div>
            {customer.notes && (
              <p className="pt-1 text-muted-foreground border-t italic">
                {customer.notes}
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Controlled Tabs: orders, invoices, payments, returns */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <TabsList>
          <TabsTrigger value="orders">
            <ShoppingBag className="me-1.5 size-3.5" />
            {t("sales.orders.title")} ({customer.orders.length})
          </TabsTrigger>
          <TabsTrigger value="invoices">
            <Receipt className="me-1.5 size-3.5" />
            {t("sales.invoices.title")} ({customer.invoices.length})
          </TabsTrigger>
          <TabsTrigger value="payments">
            <Wallet className="me-1.5 size-3.5" />
            {t("sales.payments.title")} ({customer.payments.length})
          </TabsTrigger>
          <TabsTrigger value="returns">
            <Undo2 className="me-1.5 size-3.5" />
            {t("sales.returns.title")} ({customer.returns.length})
          </TabsTrigger>
        </TabsList>

        {/* Orders Tab */}
        <TabsContent value="orders">
          <Card>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("sales.orders.number")}</TableHead>
                  <TableHead>{t("sales.orders.status")}</TableHead>
                  <TableHead className="text-end">{t("sales.orders.total")}</TableHead>
                  <TableHead className="w-16"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {customer.orders.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="h-24 text-center text-muted-foreground">
                      {t("sales.orders.empty")}
                    </TableCell>
                  </TableRow>
                ) : (
                  customer.orders.map((o) => (
                    <TableRow key={o.id}>
                      <TableCell className="font-mono font-medium">{o.number}</TableCell>
                      <TableCell>
                        <OrderStatusBadge status={o.status} />
                      </TableCell>
                      <TableCell className="text-end font-mono">
                        {formatDZD(BigInt(o.total), dzdLocale)}
                      </TableCell>
                      <TableCell className="text-end">
                        <Link
                          to="/sales/orders/$id"
                          params={{ id: o.id }}
                          className="text-xs text-primary hover:underline"
                        >
                          {t("sales.customers.detail")}
                        </Link>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>

        {/* Invoices Tab */}
        <TabsContent value="invoices">
          <Card>
            <div className="p-3 border-b flex justify-between items-center">
              <span className="text-xs text-muted-foreground">
                {customer.invoices.length} {t("sales.invoices.title")}
              </span>
              <Link
                to="/sales/invoices"
                search={{ customerId: customer.id }}
                className="text-xs text-primary hover:underline"
              >
                {t("nurseryStock.dashboard.viewAll")}
              </Link>
            </div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("sales.invoices.number")}</TableHead>
                  <TableHead>{t("sales.invoices.invoiceDate")}</TableHead>
                  <TableHead>{t("sales.invoices.dueDate")}</TableHead>
                  <TableHead className="text-end">{t("sales.invoices.total")}</TableHead>
                  <TableHead className="text-end">{t("sales.invoices.allocated")}</TableHead>
                  <TableHead>{t("sales.orders.status")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {customer.invoices.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                      {t("sales.invoices.empty")}
                    </TableCell>
                  </TableRow>
                ) : (
                  customer.invoices.map((inv) => (
                    <TableRow key={inv.id}>
                      <TableCell className="font-mono font-medium">
                        <Link
                          to="/sales/invoices/$id"
                          params={{ id: inv.id }}
                          className="hover:underline text-primary"
                        >
                          {inv.number}
                        </Link>
                      </TableCell>
                      <TableCell className="font-mono text-xs">{inv.invoiceDate}</TableCell>
                      <TableCell className="font-mono text-xs">{inv.dueDate}</TableCell>
                      <TableCell className="text-end font-mono">
                        {formatDZD(BigInt(inv.total), dzdLocale)}
                      </TableCell>
                      <TableCell className="text-end font-mono">
                        {formatDZD(BigInt(inv.allocated), dzdLocale)}
                      </TableCell>
                      <TableCell>{renderInvoiceStateBadge(inv.state)}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>

        {/* Payments Tab */}
        <TabsContent value="payments">
          <Card>
            <div className="p-3 border-b flex justify-between items-center">
              <span className="text-xs text-muted-foreground">
                {customer.payments.length} {t("sales.payments.title")}
              </span>
              <Link
                to="/sales/payments"
                search={{ customerId: customer.id, new: true }}
                className="text-xs text-primary hover:underline inline-flex items-center gap-1"
              >
                <Plus className="size-3" />
                {t("sales.payments.add")}
              </Link>
            </div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("sales.payments.payDate")}</TableHead>
                  <TableHead>{t("sales.payments.method")}</TableHead>
                  <TableHead>{t("sales.payments.reference")}</TableHead>
                  <TableHead className="text-end">{t("sales.payments.amount")}</TableHead>
                  <TableHead>{t("sales.orders.status")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {customer.payments.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">
                      {t("sales.payments.empty")}
                    </TableCell>
                  </TableRow>
                ) : (
                  customer.payments.map((p) => {
                    const isStruck = p.reversed || p.isReversal
                    return (
                      <TableRow key={p.id} className={isStruck ? "opacity-60" : ""}>
                        <TableCell className="font-mono text-xs">{p.payDate}</TableCell>
                        <TableCell>
                          {t(`sales.paymentMethods.${p.method}` as MessageKey) || p.method}
                        </TableCell>
                        <TableCell className="font-mono text-xs">{p.reference || "—"}</TableCell>
                        <TableCell
                          className={`text-end font-mono ${isStruck ? "line-through" : ""}`}
                        >
                          {formatDZD(BigInt(p.amount), dzdLocale)}
                        </TableCell>
                        <TableCell>
                          {p.reversed ? (
                            <Badge variant="outline" className="text-muted-foreground">
                              {t("sales.payments.reversed")}
                            </Badge>
                          ) : p.isReversal ? (
                            <Badge variant="outline" className="text-muted-foreground">
                              {t("costs.expenses.reversalRow")}
                            </Badge>
                          ) : (
                            <Badge className="bg-emerald-600 text-white dark:bg-emerald-600">
                              {t("sales.orderStatuses.confirmed")}
                            </Badge>
                          )}
                        </TableCell>
                      </TableRow>
                    )
                  })
                )}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>

        {/* Returns Tab */}
        <TabsContent value="returns">
          <Card>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("sales.returns.returnDate")}</TableHead>
                  <TableHead>{t("sales.deliveries.number")}</TableHead>
                  <TableHead className="text-end">{t("sales.returns.credit")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {customer.returns.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={3} className="h-24 text-center text-muted-foreground">
                      {t("sales.returns.empty")}
                    </TableCell>
                  </TableRow>
                ) : (
                  customer.returns.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="font-mono text-xs">{r.returnDate}</TableCell>
                      <TableCell className="font-mono">{r.deliveryNumber}</TableCell>
                      <TableCell className="text-end font-mono">
                        {formatDZD(BigInt(r.creditAmount), dzdLocale)}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Edit Customer Dialog */}
      <CustomerDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        customer={
          (
            {
                id: customer.id,
                name: customer.name,
                segment: customer.segment,
                phone: customer.phone,
                address: customer.address,
                wilaya: customer.wilaya,
                taxIds: customer.taxIds,
                creditLimit: customer.creditLimit,
                notes: customer.notes,
                active: customer.active,
                createdAt: customer.createdAt,
                balance: customer.balance.balance,
              }
          )
        }
        onSuccess={() => void load()}
      />
    </div>
  )
}
