import { useCallback, useEffect, useState } from "react"
import { Link } from "@tanstack/react-router"
import { AlertCircle, Edit2, Plus, RotateCcw, Search, Users } from "lucide-react"

import { Badge } from "@workspace/ui/components/badge"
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
import { can, CUSTOMER_SEGMENTS, formatDZD } from "@workspace/domain"
import { intlLocale  } from "@workspace/i18n"
import type {MessageKey} from "@workspace/i18n";
import { useI18n } from "@workspace/i18n/react"

import { listCustomersFn  } from "@/server/sales"
import type {CustomerRowDto} from "@/server/sales";
import { CustomerDialog } from "./customer-dialog"

export function CustomersPage({
  permissions = [],
}: {
  permissions?: readonly string[]
}) {
  const { t, locale } = useI18n()
  const dzdLocale = intlLocale(locale)
  const canSell = can(permissions, "sales.create")

  const [customers, setCustomers] = useState<CustomerRowDto[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)

  // Filters
  const [search, setSearch] = useState("")
  const [segmentFilter, setSegmentFilter] = useState<string>("all")
  const [activeFilter, setActiveFilter] = useState<string>("all")

  // Dialog state
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingCustomer, setEditingCustomer] = useState<CustomerRowDto | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const filter: {
        search?: string
        segment?: string
        active?: boolean
      } = {}
      if (search.trim()) filter.search = search.trim()
      if (segmentFilter !== "all") filter.segment = segmentFilter
      if (activeFilter === "active") filter.active = true
      if (activeFilter === "inactive") filter.active = false

      const data = await listCustomersFn({ data: filter })
      setCustomers(data)
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "errors.unexpected")
    } finally {
      setLoading(false)
    }
  }, [search, segmentFilter, activeFilter])

  useEffect(() => {
    const timer = setTimeout(() => {
      void load()
    }, 200)
    return () => clearTimeout(timer)
  }, [load])

  const segmentFilterPlaceholder = t("sales.customers.segment")

  return (
    <div className="space-y-4">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight">{t("sales.customers.title")}</h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            {t("settings.groups.commerce")}
          </p>
        </div>

        {canSell && (
          <Button
            size="sm"
            onClick={() => {
              setEditingCustomer(null)
              setDialogOpen(true)
            }}
          >
            <Plus className="me-1.5 size-4" />
            {t("sales.customers.add")}
          </Button>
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

          {/* Segment Filter */}
          <div className="w-full sm:w-48">
            <Select
              value={segmentFilter}
              onValueChange={(val) => setSegmentFilter(val ?? "all")}
            >
              <SelectTrigger id="segment-filter" className="w-full h-9">
                <SelectValue placeholder={segmentFilterPlaceholder}>
                  {segmentFilter === "all"
                    ? t("nurseryStock.filters.allTypes")
                    : t(`sales.segments.${segmentFilter}` as MessageKey)}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("nurseryStock.filters.allTypes")}</SelectItem>
                {CUSTOMER_SEGMENTS.map((s) => (
                  <SelectItem key={s} value={s}>
                    {t(`sales.segments.${s}` as MessageKey)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Active Filter */}
          <div className="w-full sm:w-40">
            <Select
              value={activeFilter}
              onValueChange={(val) => setActiveFilter(val ?? "all")}
            >
              <SelectTrigger id="active-filter" className="w-full h-9">
                <SelectValue placeholder={t("sales.customers.active")}>
                  {activeFilter === "all"
                    ? t("nurseryStock.filters.allTypes")
                    : activeFilter === "active"
                      ? t("sales.customers.active")
                      : t("sales.customers.inactive")}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("nurseryStock.filters.allTypes")}</SelectItem>
                <SelectItem value="active">{t("sales.customers.active")}</SelectItem>
                <SelectItem value="inactive">{t("sales.customers.inactive")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </Card>

      {/* Error State */}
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

      {/* Table */}
      {!loadError && (
        <Card className="overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("sales.customers.name")}</TableHead>
                <TableHead>{t("sales.customers.segment")}</TableHead>
                <TableHead>{t("sales.customers.wilaya")}</TableHead>
                <TableHead>{t("sales.customers.phone")}</TableHead>
                <TableHead className="text-end">{t("sales.customers.balance")}</TableHead>
                <TableHead>{t("sales.customers.active")}</TableHead>
                <TableHead className="w-20 text-end">{t("settings.sachetTypes.actions")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && customers === null ? (
                <TableRow>
                  <TableCell colSpan={7} className="h-32 text-center text-muted-foreground">
                    ...
                  </TableCell>
                </TableRow>
              ) : customers && customers.length > 0 ? (
                customers.map((c) => (
                  <TableRow key={c.id} className="hover:bg-muted/50">
                    <TableCell className="font-medium">
                      <Link
                        to="/sales/customers/$id"
                        params={{ id: c.id }}
                        className="hover:underline flex items-center gap-1.5 text-primary"
                      >
                        <Users className="size-3.5 text-muted-foreground shrink-0" />
                        <span>{c.name}</span>
                      </Link>
                    </TableCell>
                    <TableCell>
                      <Badge variant="secondary">
                        {t(`sales.segments.${c.segment}` as MessageKey)}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-muted-foreground text-xs">
                      {c.wilaya ?? "—"}
                    </TableCell>
                    <TableCell className="font-mono text-xs" dir="ltr">
                      {c.phone ?? "—"}
                    </TableCell>
                    <TableCell className="text-end font-mono">
                      {c.balance !== undefined
                        ? formatDZD(BigInt(c.balance), dzdLocale)
                        : "—"}
                    </TableCell>
                    <TableCell>
                      {c.active ? (
                        <Badge className="bg-emerald-600 text-white dark:bg-emerald-600">
                          {t("sales.customers.active")}
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-muted-foreground">
                          {t("sales.customers.inactive")}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-end">
                      {canSell && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="size-7 p-0"
                          onClick={() => {
                            setEditingCustomer(c)
                            setDialogOpen(true)
                          }}
                        >
                          <Edit2 className="size-3.5" />
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))
              ) : (
                <TableRow>
                  <TableCell colSpan={7} className="h-32 text-center text-muted-foreground">
                    {t("sales.customers.empty")}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </Card>
      )}

      {/* Customer Dialog */}
      <CustomerDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        customer={editingCustomer}
        onSuccess={() => void load()}
      />
    </div>
  )
}
