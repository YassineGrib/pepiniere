import { useCallback, useEffect, useMemo, useState } from "react"
import { Link } from "@tanstack/react-router"
import { AlertCircle, Lock, Plus, RotateCcw, Search, User, Users } from "lucide-react"

import { Badge } from "@workspace/ui/components/badge"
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
import { can, PAY_TYPES  } from "@workspace/domain"
import type {PayType} from "@workspace/domain";
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { formatStockPrice } from "@/components/stock/quantity-format"
import { rejectionKey } from "@/lib/call-action"
import { getEmployees  } from "@/server/wages"
import type {EmployeeListItemDto} from "@/server/wages";

export function WorkersList({
  permissions = [],
}: {
  permissions?: readonly string[]
}) {
  const { t, locale } = useI18n()
  const canRecord = can(permissions, "wages.record")

  const [workers, setWorkers] = useState<EmployeeListItemDto[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<MessageKey | null>(null)

  const [search, setSearch] = useState("")
  const [activeFilter, setActiveFilter] = useState<"all" | "active" | "inactive">("all")
  const [payTypeFilter, setPayTypeFilter] = useState<string>("all")

  const fetchWorkers = useCallback(() => {
    setLoading(true)
    setLoadError(null)

    const filterObj: { active?: boolean; payType?: PayType } = {}
    if (activeFilter === "active") filterObj.active = true
    if (activeFilter === "inactive") filterObj.active = false
    if (payTypeFilter !== "all" && PAY_TYPES.includes(payTypeFilter as PayType)) {
      filterObj.payType = payTypeFilter as PayType
    }

    getEmployees({ data: filterObj })
      .then((res) => {
        setWorkers(res.rows)
        setLoading(false)
      })
      .catch((err) => {
        setLoadError(rejectionKey(err))
        setLoading(false)
      })
  }, [activeFilter, payTypeFilter])

  useEffect(() => {
    fetchWorkers()
  }, [fetchWorkers])

  const filteredWorkers = useMemo(() => {
    if (!search.trim()) return workers
    const query = search.trim().toLowerCase()
    return workers.filter(
      (w) =>
        w.name.toLowerCase().includes(query) ||
        (w.phone && w.phone.toLowerCase().includes(query))
    )
  }, [workers, search])

  if (loadError === "errors.permission") {
    return (
      <Card className="flex flex-col items-center justify-center p-8 text-center space-y-3">
        <div className="flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <Lock className="size-6" />
        </div>
        <h3 className="text-lg font-semibold">{t("stock.noAccess")}</h3>
        <p className="text-sm text-muted-foreground max-w-md">
          {t("stock.noAccessDescription")}
        </p>
      </Card>
    )
  }

  if (loadError) {
    return (
      <Card className="flex flex-col items-center justify-center p-8 text-center space-y-3">
        <div className="flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <AlertCircle className="size-6" />
        </div>
        <h3 className="text-lg font-semibold">{t("wages.errorTitle")}</h3>
        <p className="text-sm text-muted-foreground">{t(loadError)}</p>
        <Button onClick={fetchWorkers} variant="outline" className="gap-2">
          <RotateCcw className="size-4" />
          {t("stock.actions.retry")}
        </Button>
      </Card>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">{t("wages.workers.title")}</h2>
          <p className="text-sm text-muted-foreground">{t("wages.workers.subtitle")}</p>
        </div>
        {canRecord && (
          <Link
            to="/workers/$id"
            params={{ id: "new" }}
            className={buttonVariants({ variant: "default", className: "gap-2" })}
          >
            <Plus className="size-4" />
            {t("wages.workers.newWorker")}
          </Link>
        )}
      </div>

      <Card className="p-4 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="relative">
            <Search className="absolute left-3 top-2.5 size-4 text-muted-foreground rtl:left-auto rtl:right-3" />
            <Input
              type="text"
              placeholder={t("wages.workers.searchPlaceholder")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 rtl:pl-3 rtl:pr-9"
            />
          </div>

          <Select
            value={activeFilter}
            onValueChange={(val) => setActiveFilter((val ?? "all"))}
          >
            <SelectTrigger>
              <SelectValue>
                {activeFilter === "active"
                  ? t("wages.workers.filterActive")
                  : activeFilter === "inactive"
                    ? t("wages.workers.filterInactive")
                    : t("wages.workers.filterAll")}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("wages.workers.filterAll")}</SelectItem>
              <SelectItem value="active">{t("wages.workers.filterActive")}</SelectItem>
              <SelectItem value="inactive">{t("wages.workers.filterInactive")}</SelectItem>
            </SelectContent>
          </Select>

          <Select value={payTypeFilter} onValueChange={(val) => setPayTypeFilter(val ?? "all")}>
            <SelectTrigger>
              <SelectValue>
                {payTypeFilter === "all"
                  ? t("wages.workers.filterAllPayTypes")
                  : t(`wages.payTypes.${payTypeFilter}` as MessageKey)}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("wages.workers.filterAllPayTypes")}</SelectItem>
              {PAY_TYPES.map((type) => (
                <SelectItem key={type} value={type}>
                  {t(`wages.payTypes.${type}` as MessageKey)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {loading ? (
          <div className="space-y-2 py-4">
            <div className="h-10 animate-pulse rounded bg-muted/40" />
            <div className="h-10 animate-pulse rounded bg-muted/40" />
            <div className="h-10 animate-pulse rounded bg-muted/40" />
          </div>
        ) : filteredWorkers.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-8 text-center space-y-2">
            <Users className="size-8 text-muted-foreground/50" />
            <p className="text-sm text-muted-foreground">
              {search ? t("wages.workers.noResults") : t("wages.workers.empty")}
            </p>
          </div>
        ) : (
          <div className="rounded-md border overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("wages.workers.columns.name")}</TableHead>
                  <TableHead>{t("wages.workers.columns.phone")}</TableHead>
                  <TableHead>{t("wages.workers.columns.payType")}</TableHead>
                  <TableHead className="text-right rtl:text-left">
                    {t("wages.workers.columns.salary")}
                  </TableHead>
                  <TableHead className="text-right rtl:text-left">
                    {t("wages.workers.columns.balance")}
                  </TableHead>
                  <TableHead>{t("wages.workers.columns.status")}</TableHead>
                  <TableHead className="text-right rtl:text-left">
                    {t("wages.workers.columns.actions")}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredWorkers.map((worker) => (
                  <TableRow key={worker.id} className="hover:bg-muted/50">
                    <TableCell className="font-medium">
                      <Link
                        to="/workers/$id"
                        params={{ id: worker.id }}
                        className="hover:underline flex items-center gap-2"
                      >
                        <User className="size-4 text-muted-foreground" />
                        <span>{worker.name}</span>
                      </Link>
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {worker.phone || "—"}
                    </TableCell>
                    <TableCell>
                      {worker.payType ? (
                        <Badge variant="outline">
                          {t(`wages.payTypes.${worker.payType}` as MessageKey)}
                        </Badge>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell className="text-right rtl:text-left font-mono">
                      {worker.payType === "monthly"
                        ? formatStockPrice(worker.monthlySalary, locale)
                        : "—"}
                    </TableCell>
                    <TableCell className="text-right rtl:text-left font-mono">
                      {formatStockPrice(worker.balance, locale)}
                    </TableCell>
                    <TableCell>
                      {worker.active ? (
                        <Badge variant="secondary" className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20">
                          {t("wages.workers.active")}
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-muted-foreground">
                          {t("wages.workers.inactive")}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right rtl:text-left">
                      <Link
                        to="/workers/$id"
                        params={{ id: worker.id }}
                        className={buttonVariants({ variant: "ghost", size: "sm" })}
                      >
                        {t("production.runs.actions.view")}
                      </Link>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Card>
    </div>
  )
}
