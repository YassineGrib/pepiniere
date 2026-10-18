import { useCallback, useEffect, useMemo, useState } from "react"
import { Link } from "@tanstack/react-router"
import { AlertCircle, Plus, RotateCcw, Sprout } from "lucide-react"

import { Badge } from "@workspace/ui/components/badge"
import { Button, buttonVariants } from "@workspace/ui/components/button"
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
import type {BatchStatus} from "@workspace/domain";
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { rejectionKey } from "@/lib/call-action"
import { formatStockNumber } from "@/components/stock/quantity-format"
import {
  getBatches
  
  
} from "@/server/production"
import type {BatchSummaryRowDto, ProductionFormOptions} from "@/server/production";

export function BatchesTable({
  formOptions,
  permissions = [],
}: {
  formOptions?: ProductionFormOptions
  permissions?: readonly string[]
}) {
  const { t, locale } = useI18n()
  const canCreate = can(permissions, "batch.create")

  const [rows, setRows] = useState<BatchSummaryRowDto[] | null>(null)
  const [loadError, setLoadError] = useState<MessageKey | null>(null)
  const [loading, setLoading] = useState(false)

  // Filters
  const [statusFilter, setStatusFilter] = useState<string>("")
  const [speciesFilter, setSpeciesFilter] = useState<string>("")

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await getBatches({
        data: {
          status: (statusFilter || undefined) as BatchStatus | undefined,
          speciesId: speciesFilter || undefined,
        },
      })
      setRows(res.rows)
      setLoadError(null)
    } catch (failure) {
      setRows([])
      const key = rejectionKey(failure) as MessageKey
      setLoadError(key)
    } finally {
      setLoading(false)
    }
  }, [statusFilter, speciesFilter])

  useEffect(() => {
    void load()
  }, [load])

  const statusFilterItems = useMemo(
    () => [
      { value: "", label: t("production.batches.allStatuses") },
      { value: "draft", label: t("production.batches.statuses.draft") },
      { value: "planned", label: t("production.batches.statuses.planned") },
      { value: "in_production", label: t("production.batches.statuses.in_production") },
      { value: "growing", label: t("production.batches.statuses.growing") },
      { value: "cancelled", label: t("production.batches.statuses.cancelled") },
    ],
    [t]
  )

  const speciesFilterItems = useMemo(() => {
    const list = formOptions?.species ?? []
    return [
      { value: "", label: t("production.batches.allSpecies") },
      ...list.map((s) => ({ value: s.id, label: locale === "ar" ? s.nameAr : s.nameFr })),
    ]
  }, [formOptions?.species, locale, t])

  const renderStatusBadge = (status: BatchStatus) => {
    switch (status) {
      case "draft":
        return <Badge variant="secondary">{t("production.batches.statuses.draft")}</Badge>
      case "planned":
        return (
          <Badge className="bg-sky-600 text-white dark:bg-sky-600 dark:text-white">
            {t("production.batches.statuses.planned")}
          </Badge>
        )
      case "in_production":
        return (
          <Badge className="bg-amber-600 text-white dark:bg-amber-600 dark:text-white">
            {t("production.batches.statuses.in_production")}
          </Badge>
        )
      case "growing":
        return (
          <Badge className="bg-emerald-600 text-white dark:bg-emerald-600 dark:text-white">
            {t("production.batches.statuses.growing")}
          </Badge>
        )
      case "cancelled":
        return (
          <Badge variant="outline" className="text-muted-foreground">
            {t("production.batches.statuses.cancelled")}
          </Badge>
        )
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Header and Action */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          {/* Status Filter */}
          <div className="flex items-center gap-2">
            <Label htmlFor="batch-status-filter" className="text-xs text-muted-foreground">
              {t("production.batches.filterStatus")}
            </Label>
            <Select
              items={statusFilterItems}
              value={statusFilter}
              onValueChange={(val) => setStatusFilter(val ? String(val) : "")}
            >
              <SelectTrigger id="batch-status-filter" className="h-8 w-[150px] text-xs">
                <SelectValue placeholder={t("production.batches.allStatuses")}>
                  {statusFilterItems.find((o) => o.value === statusFilter)?.label ??
                    t("production.batches.allStatuses")}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {statusFilterItems.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value} className="text-xs">
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Species Filter */}
          <div className="flex items-center gap-2">
            <Label htmlFor="batch-species-filter" className="text-xs text-muted-foreground">
              {t("production.batches.filterSpecies")}
            </Label>
            <Select
              items={speciesFilterItems}
              value={speciesFilter}
              onValueChange={(val) => setSpeciesFilter(val ? String(val) : "")}
            >
              <SelectTrigger id="batch-species-filter" className="h-8 w-[170px] text-xs">
                <SelectValue placeholder={t("production.batches.allSpecies")}>
                  {speciesFilterItems.find((o) => o.value === speciesFilter)?.label ??
                    t("production.batches.allSpecies")}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {speciesFilterItems.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value} className="text-xs">
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {canCreate && (
          <Link
            to="/production/batches/$id"
            params={{ id: "new" }}
            className={buttonVariants({ size: "sm" })}
          >
            <Plus className="me-1.5 size-4" />
            {t("production.batches.newBatch")}
          </Link>
        )}
      </div>

      {/* Error state */}
      {loadError && (
        <Card className="flex flex-col items-center justify-center p-6 text-center space-y-3">
          <div className="flex size-10 items-center justify-center rounded-full bg-destructive/10 text-destructive">
            <AlertCircle className="size-5" />
          </div>
          <p className="text-sm font-medium">{t(loadError)}</p>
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
                <TableHead>{t("production.batches.fields.number")}</TableHead>
                <TableHead>{t("production.batches.fields.species")}</TableHead>
                <TableHead>{t("production.batches.fields.sachetType")}</TableHead>
                <TableHead className="text-end">{t("production.batches.counts.planned")}</TableHead>
                <TableHead className="text-end">{t("production.batches.counts.filledGood")}</TableHead>
                <TableHead className="text-end">{t("production.batches.counts.sown")}</TableHead>
                <TableHead>{t("production.batches.filterStatus")}</TableHead>
                <TableHead>{t("production.batches.fields.expectedReadyDate")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && rows === null ? (
                <TableRow>
                  <TableCell colSpan={8} className="h-32 text-center text-muted-foreground">
                    ...
                  </TableCell>
                </TableRow>
              ) : rows && rows.length > 0 ? (
                rows.map((row) => (
                  <TableRow key={row.id} className="hover:bg-muted/50 cursor-pointer">
                    <TableCell className="font-mono font-medium">
                      <Link
                        to="/production/batches/$id"
                        params={{ id: row.id }}
                        className="hover:underline flex items-center gap-1.5"
                      >
                        <Sprout className="size-3.5 text-muted-foreground shrink-0" />
                        <span>{row.number}</span>
                      </Link>
                    </TableCell>
                    <TableCell>{row.speciesName}</TableCell>
                    <TableCell className="text-muted-foreground">{row.sachetTypeName}</TableCell>
                    <TableCell className="text-end font-mono">
                      {formatStockNumber(row.planned, locale)}
                    </TableCell>
                    <TableCell className="text-end font-mono">
                      {formatStockNumber(row.filledGood, locale)}
                    </TableCell>
                    <TableCell className="text-end font-mono">
                      {formatStockNumber(row.sown, locale)}
                    </TableCell>
                    <TableCell>{renderStatusBadge(row.status)}</TableCell>
                    <TableCell className="text-muted-foreground text-xs">
                      {row.expectedReadyDate ?? "—"}
                    </TableCell>
                  </TableRow>
                ))
              ) : (
                <TableRow>
                  <TableCell colSpan={8} className="h-32 text-center text-muted-foreground">
                    {t("production.batches.empty")}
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
