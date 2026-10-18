import { useCallback, useEffect, useMemo, useState } from "react"
import { Link } from "@tanstack/react-router"
import { Lock, Plus, ShoppingCart } from "lucide-react"

import { Badge } from "@workspace/ui/components/badge"
import { buttonVariants } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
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
import { can  } from "@workspace/domain"
import type {PurchaseStatus} from "@workspace/domain";
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { rejectionKey } from "@/lib/call-action"
import { formatStockPrice } from "@/components/stock/quantity-format"
import {
  getPurchases
  
  
} from "@/server/purchasing"
import type {PurchaseFormOptions, PurchaseSummaryRowDto} from "@/server/purchasing";

export function PurchasesTable({
  formOptions,
  permissions = [],
}: {
  formOptions?: PurchaseFormOptions
  permissions?: readonly string[]
}) {
  const { t, locale } = useI18n()
  const canReceive = can(permissions, "stock.receive")

  const [rows, setRows] = useState<PurchaseSummaryRowDto[] | null>(null)
  const [loadError, setLoadError] = useState<MessageKey | null>(null)

  // Filters
  const [supplierFilter, setSupplierFilter] = useState<string>("")
  const [statusFilter, setStatusFilter] = useState<string>("")

  const load = useCallback(async () => {
    try {
      const res = await getPurchases({
        data: {
          supplierId: supplierFilter || undefined,
          status: (statusFilter || undefined) as PurchaseStatus | undefined,
        },
      })
      setRows(res.rows)
      setLoadError(null)
    } catch (failure) {
      setRows([])
      const key = rejectionKey(failure) as MessageKey
      setLoadError(key)
    }
  }, [supplierFilter, statusFilter])

  useEffect(() => {
    void load()
  }, [load])

  const supplierFilterItems = useMemo(() => {
    const list = formOptions?.suppliers ?? []
    return [
      { value: "", label: t("purchasing.allSuppliers") },
      ...list.map((s) => ({ value: s.id, label: s.name })),
    ]
  }, [formOptions?.suppliers, t])

  const statusFilterItems = useMemo(
    () => [
      { value: "", label: t("purchasing.allStatuses") },
      { value: "draft", label: t("purchasing.statuses.draft") },
      { value: "ordered", label: t("purchasing.statuses.ordered") },
      { value: "partially_received", label: t("purchasing.statuses.partially_received") },
      { value: "received", label: t("purchasing.statuses.received") },
      { value: "cancelled", label: t("purchasing.statuses.cancelled") },
    ],
    [t]
  )

  const renderStatusBadge = (status: PurchaseStatus, closedShort: boolean) => {
    let badge: React.ReactNode = null
    switch (status) {
      case "draft":
        badge = <Badge variant="secondary">{t("purchasing.statuses.draft")}</Badge>
        break
      case "ordered":
        badge = (
          <Badge className="bg-blue-600 hover:bg-blue-700 text-white dark:bg-blue-600 dark:text-white">
            {t("purchasing.statuses.ordered")}
          </Badge>
        )
        break
      case "partially_received":
        badge = (
          <Badge className="bg-amber-600 hover:bg-amber-700 text-white dark:bg-amber-600 dark:text-white">
            {t("purchasing.statuses.partially_received")}
          </Badge>
        )
        break
      case "received":
        badge = (
          <Badge className="bg-emerald-600 hover:bg-emerald-700 text-white dark:bg-emerald-600 dark:text-white">
            {t("purchasing.statuses.received")}
          </Badge>
        )
        break
      case "cancelled":
        badge = (
          <Badge variant="outline" className="text-muted-foreground">
            {t("purchasing.statuses.cancelled")}
          </Badge>
        )
        break
    }

    if (closedShort) {
      return (
        <div className="flex flex-wrap items-center gap-1.5">
          {badge}
          <Badge
            variant="outline"
            className="border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-400 text-xs"
          >
            {t("purchasing.closedShort")}
          </Badge>
        </div>
      )
    }

    return badge
  }

  if (loadError === "errors.permission") {
    return (
      <Card className="flex flex-col items-center justify-center p-8 text-center space-y-3">
        <div className="flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <Lock className="size-6" />
        </div>
        <h3 className="text-lg font-semibold">{t("purchasing.noAccess")}</h3>
        <p className="text-sm text-muted-foreground max-w-md">
          {t("purchasing.noAccessDescription")}
        </p>
      </Card>
    )
  }

  return (
    <div className="space-y-4">
      {/* Filters & Actions Toolbar */}
      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-4">
            <div className="w-64 space-y-1">
              <Label htmlFor="purchase-supplier-filter" className="text-xs text-muted-foreground">
                {t("purchasing.filterSupplier")}
              </Label>
              <Select
                items={supplierFilterItems}
                value={supplierFilter}
                onValueChange={(val) => setSupplierFilter(val ? String(val) : "")}
              >
                <SelectTrigger id="purchase-supplier-filter" className="w-full">
                  <SelectValue placeholder={t("purchasing.allSuppliers")}>
                    {supplierFilterItems.find((o) => o.value === supplierFilter)?.label ??
                      t("purchasing.allSuppliers")}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {supplierFilterItems.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="w-56 space-y-1">
              <Label htmlFor="purchase-status-filter" className="text-xs text-muted-foreground">
                {t("purchasing.filterStatus")}
              </Label>
              <Select
                items={statusFilterItems}
                value={statusFilter}
                onValueChange={(val) => setStatusFilter(val ? String(val) : "")}
              >
                <SelectTrigger id="purchase-status-filter" className="w-full">
                  <SelectValue placeholder={t("purchasing.allStatuses")}>
                    {statusFilterItems.find((o) => o.value === statusFilter)?.label ??
                      t("purchasing.allStatuses")}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {statusFilterItems.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {canReceive && (
            <Link
              to="/stock/purchases/$id"
              params={{ id: "new" }}
              className={`${buttonVariants({ size: "default" })} self-end`}
            >
              <Plus className="me-2 size-4" />
              {t("purchasing.newPurchase")}
            </Link>
          )}
        </div>
      </Card>

      {/* Purchases Table */}
      <Card>
        <div className="overflow-x-auto p-2">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("purchasing.columns.number")}</TableHead>
                <TableHead>{t("purchasing.columns.supplier")}</TableHead>
                <TableHead>{t("purchasing.columns.date")}</TableHead>
                <TableHead>{t("purchasing.columns.status")}</TableHead>
                <TableHead className="text-center">{t("purchasing.columns.itemsCount")}</TableHead>
                <TableHead>{t("purchasing.columns.receivedPct")}</TableHead>
                <TableHead className="text-end">{t("purchasing.columns.total")}</TableHead>
                <TableHead className="text-end">{t("purchasing.columns.actions")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows === null ? (
                <TableRow>
                  <TableCell colSpan={8} className="h-24 animate-pulse text-center">
                    <span className="text-sm text-muted-foreground">...</span>
                  </TableCell>
                </TableRow>
              ) : rows.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={8}
                    className="h-24 text-center text-muted-foreground"
                  >
                    {t("purchasing.empty")}
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="font-medium">
                      <Link
                        to="/stock/purchases/$id"
                        params={{ id: row.id }}
                        className="hover:underline flex items-center gap-2 font-mono text-xs sm:text-sm"
                      >
                        <ShoppingCart className="size-4 text-muted-foreground shrink-0" />
                        <span>{row.number}</span>
                      </Link>
                    </TableCell>
                    <TableCell className="font-medium">
                      {row.supplierName}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {row.orderedAt}
                    </TableCell>
                    <TableCell>
                      {renderStatusBadge(row.status, row.closedShort)}
                    </TableCell>
                    <TableCell className="text-center font-medium">
                      {row.itemCount}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <div className="h-2 w-16 overflow-hidden rounded-full bg-muted shrink-0">
                          <div
                            className="h-full bg-primary transition-all"
                            style={{
                              width: `${Math.min(100, Math.max(0, row.receivedPct))}%`,
                            }}
                          />
                        </div>
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {row.receivedPct}%
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="text-end font-mono text-sm">
                      {row.total !== null ? formatStockPrice(row.total, locale) : "—"}
                    </TableCell>
                    <TableCell className="text-end">
                      <Link
                        to="/stock/purchases/$id"
                        params={{ id: row.id }}
                        className={buttonVariants({ variant: "ghost", size: "sm" })}
                      >
                        {row.status === "draft"
                          ? t("purchasing.actions.edit")
                          : t("purchasing.actions.view")}
                      </Link>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </Card>
    </div>
  )
}
