import { useCallback, useEffect, useMemo, useState  } from "react"
import type {FormEvent} from "react";
import { Link, useNavigate } from "@tanstack/react-router"
import { ClipboardCheck, Lock, Plus } from "lucide-react"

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
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { callAction, rejectionKey } from "@/lib/call-action"
import {
  getCounts,
  startCountFn
  
  
} from "@/server/stock"
import type {CountSummaryRowDto, StockFormOptions} from "@/server/stock";

export function CountsTable({
  formOptions,
  permissions = [],
}: {
  formOptions?: StockFormOptions
  permissions?: readonly string[]
}) {
  const { t } = useI18n()
  const navigate = useNavigate()

  const canAdjust = permissions.includes("stock.adjust")

  const [rows, setRows] = useState<CountSummaryRowDto[] | null>(null)
  const [loadError, setLoadError] = useState<MessageKey | null>(null)

  // Filters
  const [locationFilter, setLocationFilter] = useState<string>("")
  const [statusFilter, setStatusFilter] = useState<string>("")

  // Start Count Dialog state
  const [dialogOpen, setDialogOpen] = useState<boolean>(false)
  const [selectedLocationId, setSelectedLocationId] = useState<string>("")
  const [countLabel, setCountLabel] = useState<string>("")
  const [dialogSubmitting, setDialogSubmitting] = useState<boolean>(false)
  const [dialogError, setDialogError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await getCounts()
      setRows(res.rows)
      setLoadError(null)
    } catch (failure) {
      setRows([])
      const key = rejectionKey(failure) as MessageKey
      setLoadError(key)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const locationFilterItems = useMemo(() => {
    const list = formOptions?.locations ?? []
    return [
      { value: "", label: t("stock.counts.allLocations") },
      ...list.map((l) => ({ value: l.id, label: l.name })),
    ]
  }, [formOptions?.locations, t])

  const statusFilterItems = useMemo(
    () => [
      { value: "", label: t("stock.counts.allStatuses") },
      { value: "draft", label: t("stock.counts.status.draft") },
      { value: "posted", label: t("stock.counts.status.posted") },
      { value: "cancelled", label: t("stock.counts.status.cancelled") },
    ],
    [t]
  )

  const filteredRows = useMemo(() => {
    if (!rows) return null
    return rows.filter((r) => {
      if (locationFilter) {
        if (r.locationId !== locationFilter) return false
      }
      if (statusFilter) {
        if (r.status !== statusFilter) return false
      }
      return true
    })
  }, [rows, locationFilter, statusFilter])

  const handleStartSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setDialogSubmitting(true)
    setDialogError(null)

    const result = await callAction(() =>
      startCountFn({
        data: {
          locationId: selectedLocationId || null,
          label: countLabel.trim() || null,
        },
      })
    )

    setDialogSubmitting(false)

    if (result.ok) {
      setDialogOpen(false)
      setSelectedLocationId("")
      setCountLabel("")
      void navigate({
        to: "/stock/counts/$id",
        params: { id: result.data.id },
      })
    } else {
      setDialogError(result.error.key)
    }
  }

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

  return (
    <div className="space-y-4">
      {/* Filters & Actions Toolbar */}
      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-4">
            <div className="w-64 space-y-1">
              <Label htmlFor="count-loc-filter" className="text-xs text-muted-foreground">
                {t("stock.counts.filterLocation")}
              </Label>
              <Select
                items={locationFilterItems}
                value={locationFilter}
                onValueChange={(val) => setLocationFilter(val ? String(val) : "")}
              >
                <SelectTrigger id="count-loc-filter" className="w-full">
                  <SelectValue placeholder={t("stock.counts.allLocations")}>
                    {locationFilterItems.find((o) => o.value === locationFilter)?.label ??
                      t("stock.counts.allLocations")}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {locationFilterItems.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="w-56 space-y-1">
              <Label htmlFor="count-status-filter" className="text-xs text-muted-foreground">
                {t("stock.counts.filterStatus")}
              </Label>
              <Select
                items={statusFilterItems}
                value={statusFilter}
                onValueChange={(val) => setStatusFilter(val ? String(val) : "")}
              >
                <SelectTrigger id="count-status-filter" className="w-full">
                  <SelectValue placeholder={t("stock.counts.allStatuses")}>
                    {statusFilterItems.find((o) => o.value === statusFilter)?.label ??
                      t("stock.counts.allStatuses")}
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

          {canAdjust && (
            <Button onClick={() => setDialogOpen(true)} className="self-end">
              <Plus className="me-2 size-4" />
              {t("stock.counts.startCount")}
            </Button>
          )}
        </div>
      </Card>

      {/* Counts Table */}
      <Card>
        <div className="overflow-x-auto p-2">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("stock.columns.label")}</TableHead>
                <TableHead>{t("stock.columns.location")}</TableHead>
                <TableHead>{t("stock.columns.status")}</TableHead>
                <TableHead>{t("stock.columns.startedAt")}</TableHead>
                <TableHead>{t("stock.columns.postedAt")}</TableHead>
                <TableHead className="text-center">{t("stock.columns.lines")}</TableHead>
                <TableHead className="text-center">{t("stock.columns.differences")}</TableHead>
                <TableHead className="text-end">{t("stock.columns.actions")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredRows === null ? (
                <TableRow>
                  <TableCell colSpan={8} className="h-24 animate-pulse text-center">
                    <span className="text-sm text-muted-foreground">...</span>
                  </TableCell>
                </TableRow>
              ) : filteredRows.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={8}
                    className="h-24 text-center text-muted-foreground"
                  >
                    {t("stock.counts.empty")}
                  </TableCell>
                </TableRow>
              ) : (
                filteredRows.map((row) => {
                  const startedFormatted = row.startedAt
                    ? row.startedAt.slice(0, 16).replace("T", " ")
                    : "—"
                  const postedFormatted = row.postedAt
                    ? row.postedAt.slice(0, 16).replace("T", " ")
                    : "—"

                  return (
                    <TableRow key={row.id}>
                      <TableCell className="font-medium">
                        <Link
                          to="/stock/counts/$id"
                          params={{ id: row.id }}
                          className="hover:underline flex items-center gap-2"
                        >
                          <ClipboardCheck className="size-4 text-muted-foreground" />
                          <span>{row.label || t("stock.counts.editorTitle")}</span>
                        </Link>
                      </TableCell>
                      <TableCell>
                        {row.locationName ?? (
                          <Badge variant="outline" className="font-normal text-xs">
                            {t("stock.counts.allLocationsBadge")}
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell>
                        {row.status === "posted" ? (
                          <Badge className="bg-emerald-600 hover:bg-emerald-700 text-white dark:bg-emerald-600 dark:text-white">
                            {t("stock.counts.status.posted")}
                          </Badge>
                        ) : row.status === "cancelled" ? (
                          <Badge variant="outline" className="text-muted-foreground">
                            {t("stock.counts.status.cancelled")}
                          </Badge>
                        ) : (
                          <Badge variant="secondary">
                            {t("stock.counts.status.draft")}
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {startedFormatted}
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {postedFormatted}
                      </TableCell>
                      <TableCell className="text-center font-medium">
                        {row.lineCount}
                      </TableCell>
                      <TableCell className="text-center">
                        {row.differenceCount > 0 ? (
                          <Badge
                            variant="outline"
                            className="border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-400"
                          >
                            {row.differenceCount}
                          </Badge>
                        ) : (
                          <span className="text-sm text-muted-foreground">0</span>
                        )}
                      </TableCell>
                      <TableCell className="text-end">
                        <Link
                          to="/stock/counts/$id"
                          params={{ id: row.id }}
                          className={buttonVariants({ variant: "ghost", size: "sm" })}
                        >
                          {t("stock.counts.viewEdit")}
                        </Link>
                      </TableCell>
                    </TableRow>
                  )
                })
              )}
            </TableBody>
          </Table>
        </div>
      </Card>

      {/* Start Count Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>{t("stock.counts.startCount")}</DialogTitle>
            <DialogDescription>
              {t("stock.counts.startCountDescription")}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleStartSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="start-count-location">
                {t("stock.counts.location")}
              </Label>
              <Select
                items={locationFilterItems}
                value={selectedLocationId}
                onValueChange={(val) => setSelectedLocationId(val ? String(val) : "")}
              >
                <SelectTrigger id="start-count-location" className="w-full">
                  <SelectValue placeholder={t("stock.counts.allLocations")}>
                    {locationFilterItems.find((o) => o.value === selectedLocationId)?.label ??
                      t("stock.counts.allLocations")}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {locationFilterItems.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="start-count-label">
                {t("stock.counts.labelOptional")}
              </Label>
              <Input
                id="start-count-label"
                value={countLabel}
                onChange={(e) => setCountLabel(e.target.value)}
                maxLength={80}
                placeholder={t("stock.counts.labelPlaceholder")}
              />
            </div>

            {dialogError && (
              <p className="text-xs text-destructive font-medium">
                {t(dialogError as MessageKey)}
              </p>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
                disabled={dialogSubmitting}
              >
                {t("stock.actions.cancel")}
              </Button>
              <Button type="submit" disabled={dialogSubmitting}>
                {dialogSubmitting
                  ? t("stock.counts.posting")
                  : t("stock.counts.startAction")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
