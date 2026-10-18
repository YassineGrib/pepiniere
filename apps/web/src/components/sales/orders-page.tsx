import { useCallback, useEffect, useState } from "react"
import { Link } from "@tanstack/react-router"
import { AlertCircle, Plus, RotateCcw, Search, ShoppingBag } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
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
import { can, formatDZD, ORDER_STATUSES  } from "@workspace/domain"
import type {OrderStatus} from "@workspace/domain";
import { intlLocale  } from "@workspace/i18n"
import type {MessageKey} from "@workspace/i18n";
import { useI18n } from "@workspace/i18n/react"

import { formatStockNumber } from "@/components/stock/quantity-format"
import { listOrdersFn  } from "@/server/sales"
import type {OrderListRowDto} from "@/server/sales";
import { OrderStatusBadge } from "./order-status-badge"

export function OrdersPage({
  permissions = [],
}: {
  permissions?: readonly string[]
}) {
  const { t, locale } = useI18n()
  const dzdLocale = intlLocale(locale)
  const canSell = can(permissions, "sales.create")

  const [orders, setOrders] = useState<OrderListRowDto[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)

  // Filters
  const [statusFilter, setStatusFilter] = useState<string>("all")
  const [search, setSearch] = useState("")

  const load = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const filter: {
        status?: OrderStatus
      } = {}
      if (statusFilter !== "all") {
        filter.status = statusFilter as OrderStatus
      }

      const data = await listOrdersFn({ data: filter })
      setOrders(data)
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "errors.unexpected")
    } finally {
      setLoading(false)
    }
  }, [statusFilter])

  useEffect(() => {
    void load()
  }, [load])

  // Client-side filtering by customer name or order number
  const filteredOrders = (orders ?? []).filter((o) => {
    if (!search.trim()) return true
    const term = search.trim().toLowerCase()
    return (
      o.number.toLowerCase().includes(term) ||
      o.customerName.toLowerCase().includes(term)
    )
  })

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight">{t("sales.orders.title")}</h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            {t("settings.groups.commerce")}
          </p>
        </div>

        {canSell && (
          <Link
            to="/sales/orders/$id"
            params={{ id: "new" }}
            className="inline-flex items-center justify-center h-9 px-3 rounded-md text-xs font-medium bg-primary text-primary-foreground hover:bg-primary/90"
          >
            <Plus className="me-1.5 size-4" />
            {t("sales.orders.new")}
          </Link>
        )}
      </div>

      {/* Filter Bar */}
      <Card className="p-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          {/* Search */}
          <div className="relative flex-1">
            <Search className="absolute start-2.5 top-2.5 size-4 text-muted-foreground" />
            <Input
              type="search"
              placeholder={t("header.searchPlaceholder")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="ps-9 h-9"
            />
          </div>

          {/* Status Filter */}
          <div className="w-full sm:w-52">
            <Select
              value={statusFilter}
              onValueChange={(val) => setStatusFilter(val ?? "all")}
            >
              <SelectTrigger id="orders-status-filter" className="w-full h-9">
                <SelectValue placeholder={t("sales.orders.status")}>
                  {statusFilter === "all"
                    ? t("nurseryStock.filters.allTypes")
                    : t(`sales.orderStatuses.${statusFilter}` as MessageKey)}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("nurseryStock.filters.allTypes")}</SelectItem>
                {ORDER_STATUSES.map((s) => (
                  <SelectItem key={s} value={s}>
                    {t(`sales.orderStatuses.${s}` as MessageKey)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </Card>

      {/* Error state */}
      {loadError && (
        <Card className="flex flex-col items-center justify-center p-6 text-center space-y-3">
          <div className="flex size-10 items-center justify-center rounded-full bg-destructive/10 text-destructive">
            <AlertCircle className="size-5" />
          </div>
          <p className="text-sm font-medium">{t(loadError as MessageKey) || loadError}</p>
          <Button variant="outline" size="sm" onClick={() => void load()}>
            <RotateCcw className="me-2 size-3.5" />
            {t("stock.actions.retry")}
          </Button>
        </Card>
      )}

      {/* Orders Table */}
      {!loadError && (
        <Card className="overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("sales.orders.number")}</TableHead>
                <TableHead>{t("sales.orders.orderDate")}</TableHead>
                <TableHead>{t("sales.orders.customer")}</TableHead>
                <TableHead className="text-end">{t("sales.orders.total")}</TableHead>
                <TableHead className="text-end">{t("sales.orders.qty")}</TableHead>
                <TableHead className="text-end">{t("sales.orders.dispatched")}</TableHead>
                <TableHead>{t("sales.orders.status")}</TableHead>
                <TableHead className="w-16"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && orders === null ? (
                <TableRow>
                  <TableCell colSpan={8} className="h-32 text-center text-muted-foreground">
                    ...
                  </TableCell>
                </TableRow>
              ) : filteredOrders.length > 0 ? (
                filteredOrders.map((o) => (
                  <TableRow key={o.id} className="hover:bg-muted/50">
                    <TableCell className="font-mono font-medium">
                      <Link
                        to="/sales/orders/$id"
                        params={{ id: o.id }}
                        className="hover:underline flex items-center gap-1.5 text-primary"
                      >
                        <ShoppingBag className="size-3.5 text-muted-foreground shrink-0" />
                        <span>{o.number}</span>
                      </Link>
                    </TableCell>
                    <TableCell className="font-mono text-xs">{o.orderDate}</TableCell>
                    <TableCell className="font-medium">{o.customerName}</TableCell>
                    <TableCell className="text-end font-mono">
                      {formatDZD(BigInt(o.total), dzdLocale)}
                    </TableCell>
                    <TableCell className="text-end font-mono">
                      {formatStockNumber(o.qty, locale)}
                    </TableCell>
                    <TableCell className="text-end font-mono">
                      {formatStockNumber(o.dispatched, locale)}
                    </TableCell>
                    <TableCell>
                      <OrderStatusBadge status={o.status} />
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
              ) : (
                <TableRow>
                  <TableCell colSpan={8} className="h-32 text-center text-muted-foreground">
                    {t("sales.orders.empty")}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </Card>
      )}
    </div>
  )
}
