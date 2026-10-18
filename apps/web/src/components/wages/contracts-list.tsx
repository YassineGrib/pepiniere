import { useEffect, useState } from "react"
import { Link, useRouteContext } from "@tanstack/react-router"
import { AlertCircle, FileSignature, Plus } from "lucide-react"

import { Badge } from "@workspace/ui/components/badge"
import { buttonVariants } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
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
import { can, CONTRACT_STATUSES  } from "@workspace/domain"
import type {ContractStatus} from "@workspace/domain";
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { formatStockPrice } from "@/components/stock/quantity-format"
import {
  getContracts,
  getEmployees
  
  
} from "@/server/wages"
import type {ContractListItemDto, EmployeeListItemDto} from "@/server/wages";

export function ContractsList({
  permissions,
}: {
  permissions?: readonly string[]
}) {
  const { t, locale } = useI18n()
  const routeContext = useRouteContext({ strict: false })
  const viewer = routeContext.viewer
  const effectivePermissions =
    permissions ??
    (viewer?.status === "ready" ? viewer.permissions : [])
  const canRecord = can(effectivePermissions, "wages.record")

  const [contracts, setContracts] = useState<ContractListItemDto[]>([])
  const [employees, setEmployees] = useState<EmployeeListItemDto[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  // Filters
  const [statusFilter, setStatusFilter] = useState<string>("all")
  const [workerFilter, setWorkerFilter] = useState<string>("all")
  const [overdueOnly, setOverdueOnly] = useState<string>("all")

  const loadData = async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const [contractsRes, empRes] = await Promise.all([
        getContracts({
          data: {
            status: statusFilter !== "all" ? (statusFilter as ContractStatus) : undefined,
            employeeId: workerFilter !== "all" ? workerFilter : undefined,
            overdueOnly: overdueOnly === "overdue" ? true : undefined,
          },
        }),
        getEmployees({ data: { payType: "contract" } }),
      ])
      setContracts(contractsRes.rows)
      setEmployees(empRes.rows)
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "errors.server")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadData()
  }, [statusFilter, workerFilter, overdueOnly])

  const getStatusBadge = (status: ContractStatus) => {
    switch (status) {
      case "open":
        return <Badge variant="outline" className="border-blue-500/40 text-blue-600 dark:text-blue-400">{t("wages.contractStatuses.open")}</Badge>
      case "completed":
        return <Badge variant="secondary">{t("wages.contractStatuses.completed")}</Badge>
      case "settled":
        return <Badge variant="outline" className="border-emerald-500/40 text-emerald-600 dark:text-emerald-400">{t("wages.contractStatuses.settled")}</Badge>
      case "cancelled":
        return <Badge variant="destructive">{t("wages.contractStatuses.cancelled")}</Badge>
      default:
        return <Badge variant="outline">{status}</Badge>
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <FileSignature className="size-6 text-primary" />
            {t("wages.contracts.title")}
          </h1>
          <p className="text-sm text-muted-foreground">{t("wages.contracts.subtitle")}</p>
        </div>

        {canRecord && (
          <Link
            to="/workers/contracts/$id"
            params={{ id: "new" }}
            className={buttonVariants({ variant: "default" })}
          >
            <Plus className="me-2 size-4" />
            {t("wages.contracts.newContract")}
          </Link>
        )}
      </div>

      {loadError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
        >
          <AlertCircle className="size-4 shrink-0" />
          <span>{t(loadError as MessageKey)}</span>
        </div>
      )}

      {/* Filters */}
      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
          {/* Status Filter */}
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">
              {t("wages.contracts.filterStatus")}
            </label>
            <Select value={statusFilter} onValueChange={(val) => setStatusFilter(val ?? "all")}>
              <SelectTrigger>
                <SelectValue placeholder={t("wages.contracts.filterStatus")}>
                  {statusFilter === "all"
                    ? t("wages.contracts.filterStatus")
                    : t(`wages.contractStatuses.${statusFilter}` as MessageKey)}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("wages.contracts.filterStatus")}</SelectItem>
                {CONTRACT_STATUSES.map((s) => (
                  <SelectItem key={s} value={s}>
                    {t(`wages.contractStatuses.${s}` as MessageKey)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Worker Filter */}
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">
              {t("wages.contracts.filterWorker")}
            </label>
            <Select value={workerFilter} onValueChange={(val) => setWorkerFilter(val ?? "all")}>
              <SelectTrigger>
                <SelectValue placeholder={t("wages.contracts.filterWorker")}>
                  {workerFilter === "all"
                    ? t("wages.contracts.filterWorker")
                    : employees.find((e) => e.id === workerFilter)?.name ?? workerFilter}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("wages.contracts.filterWorker")}</SelectItem>
                {employees.map((e) => (
                  <SelectItem key={e.id} value={e.id}>
                    {e.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Overdue Filter */}
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">
              {t("wages.contracts.overdue")}
            </label>
            <Select value={overdueOnly} onValueChange={(val) => setOverdueOnly(val ?? "all")}>
              <SelectTrigger>
                <SelectValue placeholder={t("wages.contracts.filterOverdue")}>
                  {overdueOnly === "overdue"
                    ? t("wages.contracts.overdueOnly")
                    : t("wages.contracts.filterAllOverdue")}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("wages.contracts.filterOverdue")}</SelectItem>
                <SelectItem value="overdue">{t("wages.contracts.overdueOnly")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </Card>

      {/* Table */}
      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("wages.contracts.columns.worker")}</TableHead>
              <TableHead>{t("wages.contracts.columns.description")}</TableHead>
              <TableHead className="text-end">{t("wages.contracts.columns.agreed")}</TableHead>
              <TableHead className="text-end">{t("wages.contracts.columns.advances")}</TableHead>
              <TableHead className="text-end">{t("wages.contracts.columns.paid")}</TableHead>
              <TableHead className="text-end">{t("wages.contracts.columns.remaining")}</TableHead>
              <TableHead>{t("wages.contracts.columns.deadline")}</TableHead>
              <TableHead>{t("wages.contracts.columns.status")}</TableHead>
              <TableHead className="text-end">{t("wages.contracts.columns.actions")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={9} className="text-center py-8 text-muted-foreground">
                  ...
                </TableCell>
              </TableRow>
            ) : contracts.length === 0 ? (
              <TableRow>
                <TableCell colSpan={9} className="text-center py-8 text-muted-foreground">
                  {t("wages.contracts.empty")}
                </TableCell>
              </TableRow>
            ) : (
              contracts.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-medium">
                    <Link
                      to="/workers/contracts/$id"
                      params={{ id: c.id }}
                      className="hover:underline font-semibold text-primary"
                    >
                      {c.employeeName}
                    </Link>
                  </TableCell>
                  <TableCell className="max-w-[200px] truncate" title={c.description}>
                    {c.description}
                  </TableCell>
                  <TableCell className="text-end font-mono">
                    {c.agreedAmount ? formatStockPrice(c.agreedAmount, locale) : "—"}
                  </TableCell>
                  <TableCell className="text-end font-mono">
                    {c.advances ? formatStockPrice(c.advances, locale) : "—"}
                  </TableCell>
                  <TableCell className="text-end font-mono">
                    {c.paid ? formatStockPrice(c.paid, locale) : "—"}
                  </TableCell>
                  <TableCell className="text-end font-mono font-semibold">
                    {c.remaining ? formatStockPrice(c.remaining, locale) : "—"}
                  </TableCell>
                  <TableCell>
                    {c.deadline ? (
                      <span className="text-xs text-muted-foreground">{c.deadline}</span>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {getStatusBadge(c.status)}
                      {c.overdue && (
                        <Badge variant="destructive" className="text-[10px] px-1.5 py-0 h-4">
                          {t("wages.contracts.overdue")}
                        </Badge>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-end">
                    <Link
                      to="/workers/contracts/$id"
                      params={{ id: c.id }}
                      className={buttonVariants({ variant: "outline", size: "sm" })}
                    >
                      {t("wages.contracts.actions.view")}
                    </Link>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Card>
    </div>
  )
}
