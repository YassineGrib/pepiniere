import { useCallback, useEffect, useMemo, useState  } from "react"
import type {FormEvent} from "react";
import {
  AlertCircle,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Filter,
  MapPin,
  RefreshCw,
  XCircle,
} from "lucide-react"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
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
import { useRouteContext } from "@tanstack/react-router"
import {
  can,
  CARE_STEP_TYPES,
  todayInAlgeria
  
  
} from "@workspace/domain"
import type {CareStepType, CareTaskStatus} from "@workspace/domain";
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { formatCareDate } from "./format-date"

import {
  listCareTasksFn,
  postponeCareTaskFn,
  skipCareTaskFn
  
} from "@/server/care"
import type {CareTaskDetailDto} from "@/server/care";

export function TaskList({
  view = "all",
  batchId,
  locationId: propLocationId,
  type: propType,
  permissions: propPermissions,
  onOpenRecord,
}: {
  view?: "today" | "late" | "upcoming" | "all"
  batchId?: string
  locationId?: string
  type?: CareStepType
  permissions?: readonly string[]
  onOpenRecord?: (task: CareTaskDetailDto) => void
}) {
  const { t, locale } = useI18n()
  const routeContext = useRouteContext({ strict: false })
  const viewer = routeContext.viewer
  const effectivePermissions =
    propPermissions ??
    (viewer?.status === "ready" ? viewer.permissions : [])

  const canRecord = can(effectivePermissions, "care.record")
  const canSchedule = can(effectivePermissions, "care.schedule")

  const [tasks, setTasks] = useState<CareTaskDetailDto[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<MessageKey | null>(null)

  // Filters
  const [filterType, setFilterType] = useState<string>(propType ?? "all")
  const [filterLocation, setFilterLocation] = useState<string>(propLocationId ?? "all")
  const [filterBatch, setFilterBatch] = useState<string>(batchId ?? "all")

  // Postpone Dialog state
  const [postponeTask, setPostponeTask] = useState<CareTaskDetailDto | null>(null)
  const [postponeDate, setPostponeDate] = useState("")
  const [postponePending, setPostponePending] = useState(false)
  const [postponeError, setPostponeError] = useState<string | null>(null)

  // Skip Dialog state
  const [skipTask, setSkipTask] = useState<CareTaskDetailDto | null>(null)
  const [skipReason, setSkipReason] = useState("")
  const [skipPending, setSkipPending] = useState(false)
  const [skipError, setSkipError] = useState<string | null>(null)

  const loadTasks = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await listCareTasksFn({
        data: {
          view: view === "all" ? undefined : view,
          batchId: batchId || (filterBatch !== "all" ? filterBatch : undefined),
          locationId: propLocationId || (filterLocation !== "all" ? filterLocation : undefined),
          type: (filterType !== "all" ? (filterType as CareStepType) : undefined),
        },
      })
      setTasks(res.tasks)
    } catch (err) {
      setError(err instanceof Error ? (err.message as MessageKey) : "errors.unexpected")
    } finally {
      setLoading(false)
    }
  }, [view, batchId, propLocationId, filterType, filterLocation, filterBatch])

  useEffect(() => {
    void loadTasks()
  }, [loadTasks])

  // Distinct filter options extracted from tasks
  const locationOptions = useMemo(() => {
    const map = new Map<string, string>()
    for (const tk of tasks) {
      if (tk.locationId && tk.locationName) {
        map.set(tk.locationId, tk.locationName)
      }
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }))
  }, [tasks])

  const batchOptions = useMemo(() => {
    const map = new Map<string, { number: string; species: string }>()
    for (const tk of tasks) {
      map.set(tk.batchId, {
        number: tk.batchNumber,
        species: locale === "ar" ? tk.speciesNameAr : tk.speciesNameFr,
      })
    }
    return Array.from(map.entries()).map(([id, info]) => ({
      id,
      number: info.number,
      species: info.species,
    }))
  }, [tasks, locale])

  // Grouped tasks: Map<LocationName, Map<BatchKey, CareTaskDetailDto[]>>
  const groupedTasks = useMemo(() => {
    const locationMap = new Map<string, Map<string, { batch: CareTaskDetailDto; tasks: CareTaskDetailDto[] }>>()

    for (const task of tasks) {
      const locKey = task.locationName ?? t("care.tasks.noLocation")
      let batchMap = locationMap.get(locKey)
      if (!batchMap) {
        batchMap = new Map()
        locationMap.set(locKey, batchMap)
      }

      const batchKey = task.batchId
      let batchEntry = batchMap.get(batchKey)
      if (!batchEntry) {
        batchEntry = { batch: task, tasks: [] }
        batchMap.set(batchKey, batchEntry)
      }
      batchEntry.tasks.push(task)
    }

    return locationMap
  }, [tasks, t])

  // Postpone action submit
  const handlePostponeSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!postponeTask || !postponeDate) return
    setPostponePending(true)
    setPostponeError(null)

    try {
      const res = await postponeCareTaskFn({
        data: {
          id: postponeTask.id,
          newDate: postponeDate,
        },
      })

      if (!res.ok) {
        const fieldErr = res.error.fieldErrors?.newDate ?? res.error.fieldErrors?.dueDate
        setPostponeError(fieldErr ?? res.error.key)
        return
      }

      setPostponeTask(null)
      setPostponeDate("")
      void loadTasks()
    } catch (err) {
      setPostponeError(err instanceof Error ? err.message : "errors.unexpected")
    } finally {
      setPostponePending(false)
    }
  }

  // Skip action submit
  const handleSkipSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!skipTask || !skipReason.trim()) return
    setSkipPending(true)
    setSkipError(null)

    try {
      const res = await skipCareTaskFn({
        data: {
          id: skipTask.id,
          reason: skipReason.trim(),
        },
      })

      if (!res.ok) {
        const fieldErr = res.error.fieldErrors?.reason
        setSkipError(fieldErr ?? res.error.key)
        return
      }

      setSkipTask(null)
      setSkipReason("")
      void loadTasks()
    } catch (err) {
      setSkipError(err instanceof Error ? err.message : "errors.unexpected")
    } finally {
      setSkipPending(false)
    }
  }

  const renderStatusBadge = (status: CareTaskStatus, task: CareTaskDetailDto) => {
    switch (status) {
      case "due":
        return (
          <Badge variant="outline" className="border-sky-300 text-sky-700 dark:text-sky-400">
            {t("care.tasks.statuses.due")}
          </Badge>
        )
      case "postponed":
        return (
          <Badge variant="outline" className="border-amber-400 text-amber-700 dark:text-amber-400">
            {t("care.tasks.statuses.postponed")}{" "}
            {task.postponedTo && (
              <span className="font-mono text-[10px] ms-1">
                ({formatCareDate(task.postponedTo, locale)})
              </span>
            )}
          </Badge>
        )
      case "done":
        return (
          <Badge variant="outline" className="border-emerald-300 text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="size-3 me-1" />
            {t("care.tasks.statuses.done")}
          </Badge>
        )
      case "skipped":
        return (
          <Badge variant="outline" className="text-muted-foreground">
            {t("care.tasks.statuses.skipped")}
          </Badge>
        )
      case "cancelled":
        return (
          <Badge variant="outline" className="text-muted-foreground opacity-60">
            {t("care.tasks.statuses.cancelled")}
          </Badge>
        )
    }
  }

  return (
    <div className="space-y-4">
      {/* Filters Bar */}
      <Card className="p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Filter className="size-3.5" />
            <span>{t("care.tasks.actions.filterType")} :</span>
          </div>

          {/* Type Filter */}
          {!propType && (
            <Select value={filterType} onValueChange={(val) => setFilterType(val ?? "all")}>
              <SelectTrigger className="w-[180px] h-8 text-xs">
                <SelectValue placeholder={t("care.tasks.actions.allTypes")}>
                  {filterType === "all"
                    ? t("care.tasks.actions.allTypes")
                    : t(`care.types.${filterType}` as MessageKey)}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("care.tasks.actions.allTypes")}</SelectItem>
                {CARE_STEP_TYPES.map((st) => (
                  <SelectItem key={st} value={st}>
                    {t(`care.types.${st}` as MessageKey)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          {/* Location Filter */}
          {!propLocationId && locationOptions.length > 0 && (
            <Select value={filterLocation} onValueChange={(val) => setFilterLocation(val ?? "all")}>
              <SelectTrigger className="w-[180px] h-8 text-xs">
                <SelectValue placeholder={t("care.tasks.actions.allLocations")}>
                  {filterLocation === "all"
                    ? t("care.tasks.actions.allLocations")
                    : (locationOptions.find((loc) => loc.id === filterLocation)?.name ??
                      t("care.tasks.actions.allLocations"))}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("care.tasks.actions.allLocations")}</SelectItem>
                {locationOptions.map((loc) => (
                  <SelectItem key={loc.id} value={loc.id}>
                    {loc.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          {/* Batch Filter */}
          {!batchId && batchOptions.length > 0 && (
            <Select value={filterBatch} onValueChange={(val) => setFilterBatch(val ?? "all")}>
              <SelectTrigger className="w-[200px] h-8 text-xs">
                <SelectValue placeholder={t("care.tasks.actions.allBatches")}>
                  {filterBatch === "all"
                    ? t("care.tasks.actions.allBatches")
                    : (() => {
                        const b = batchOptions.find((opt) => opt.id === filterBatch)
                        return b ? `${b.number} — ${b.species}` : t("care.tasks.actions.allBatches")
                      })()}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("care.tasks.actions.allBatches")}</SelectItem>
                {batchOptions.map((b) => (
                  <SelectItem key={b.id} value={b.id}>
                    {b.number} — {b.species}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 ms-auto text-xs"
            onClick={() => void loadTasks()}
            disabled={loading}
          >
            <RefreshCw className={`me-1.5 size-3.5 ${loading ? "animate-spin" : ""}`} />
            {t("care.tasks.actions.refresh")}
          </Button>
        </div>
      </Card>

      {/* Error Notice */}
      {error && (
        <Card className="p-4 border-destructive/30 bg-destructive/10 text-destructive flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm">
            <AlertCircle className="size-4 shrink-0" />
            <span>{t(error)}</span>
          </div>
          <Button variant="outline" size="sm" onClick={() => void loadTasks()}>
            {t("care.tasks.actions.refresh")}
          </Button>
        </Card>
      )}

      {/* Loading state */}
      {loading && tasks.length === 0 && (
        <Card className="p-12 text-center text-sm text-muted-foreground">
          <RefreshCw className="size-5 animate-spin mx-auto mb-2 opacity-50" />
          <span>{t("care.tasks.actions.refresh")}...</span>
        </Card>
      )}

      {/* Empty state */}
      {!loading && tasks.length === 0 && !error && (
        <Card className="p-12 text-center text-sm text-muted-foreground space-y-2">
          <Calendar className="size-8 mx-auto opacity-30" />
          <p className="font-medium">{t("care.tasks.empty")}</p>
        </Card>
      )}

      {/* Grouped Task List by Location then Batch */}
      {!loading && tasks.length > 0 && (
        <div className="space-y-6">
          {Array.from(groupedTasks.entries()).map(([locName, batchMap]) => (
            <div key={locName} className="space-y-3">
              {/* Location Header */}
              <div className="flex items-center gap-2 border-b pb-2 text-sm font-semibold text-foreground">
                <MapPin className="size-4 text-primary" />
                <span>{locName}</span>
                <span className="text-xs text-muted-foreground font-normal">
                  ({(() => {
                    const count = Array.from(batchMap.values()).reduce(
                      (acc, curr) => acc + curr.tasks.length,
                      0
                    )
                    return count === 1
                      ? t("care.tasks.taskCountOne", { count: 1 })
                      : t("care.tasks.taskCountOther", { count })
                  })()})
                </span>
              </div>

              {/* Batches within Location */}
              <div className="space-y-3 ps-2">
                {Array.from(batchMap.entries()).map(([bId, { batch: sampleTask, tasks: batchTasks }]) => (
                  <Card key={bId} className="p-4 space-y-3">
                    {/* Batch Subheader */}
                    <div className="flex items-center justify-between border-b pb-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-sm text-primary">
                          {sampleTask.batchNumber}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {locale === "ar" ? sampleTask.speciesNameAr : sampleTask.speciesNameFr}
                        </span>
                      </div>
                      <Badge variant="outline" className="text-xs">
                        {batchTasks.length === 1
                          ? t("care.tasks.taskCountOne", { count: 1 })
                          : t("care.tasks.taskCountOther", { count: batchTasks.length })}
                      </Badge>
                    </div>

                    {/* Tasks Table */}
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="w-[140px]">{t("care.tasks.columns.type")}</TableHead>
                          <TableHead>{t("care.tasks.columns.program")}</TableHead>
                          <TableHead className="w-[140px]">{t("care.tasks.columns.dueDate")}</TableHead>
                          <TableHead className="w-[120px]">{t("care.tasks.columns.status")}</TableHead>
                          <TableHead className="text-end w-[220px]">{t("care.tasks.columns.actions")}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {batchTasks.map((task) => {
                          const canAct = task.status === "due" || task.status === "postponed"
                          return (
                            <TableRow key={task.id} className={task.isLate ? "bg-destructive/5" : ""}>
                              {/* Type */}
                              <TableCell className="font-medium text-xs">
                                <Badge variant="secondary">
                                  {t(`care.types.${task.type}` as MessageKey)}
                                </Badge>
                              </TableCell>

                              {/* Program Name */}
                              <TableCell className="text-xs">
                                <div className="space-y-0.5">
                                  <span className="font-medium">{task.programName}</span>
                                  {task.resowing && (
                                    <span className="text-[10px] text-amber-600 block">
                                      {t("production.batches.sowings.resowing")}
                                    </span>
                                  )}
                                  {task.skipReason && (
                                    <span className="text-[10px] text-muted-foreground block italic">
                                      {task.skipReason}
                                    </span>
                                  )}
                                </div>
                              </TableCell>

                              {/* Due Date & Late Badge */}
                              <TableCell className="text-xs font-mono">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span>{formatCareDate(task.dueDate, locale)}</span>
                                  {task.isLate && (
                                    <Badge variant="destructive" className="text-[10px] py-0 px-1">
                                      {t("care.tasks.lateBadge")}
                                    </Badge>
                                  )}
                                </div>
                              </TableCell>

                              {/* Status */}
                              <TableCell className="text-xs">
                                {renderStatusBadge(task.status, task)}
                              </TableCell>

                              {/* Quick Actions */}
                              <TableCell className="text-end">
                                {canAct && ((canRecord && Boolean(onOpenRecord)) || canSchedule) ? (
                                  <div className="flex items-center justify-end gap-1.5">
                                    {canRecord && onOpenRecord && (
                                      <Button
                                        size="sm"
                                        variant="default"
                                        className="h-7 text-xs px-2.5 bg-emerald-600 hover:bg-emerald-700 text-white"
                                        onClick={() => onOpenRecord(task)}
                                      >
                                        <Check className="size-3 me-1" />
                                        {t("care.tasks.actions.done")}
                                      </Button>
                                    )}

                                    {canSchedule && (
                                      <>
                                        <Button
                                          size="sm"
                                          variant="outline"
                                          className="h-7 text-xs px-2"
                                          onClick={() => {
                                            setPostponeTask(task)
                                            setPostponeDate(todayInAlgeria())
                                            setPostponeError(null)
                                          }}
                                        >
                                          <Clock className="size-3 me-1" />
                                          {t("care.tasks.actions.postpone")}
                                        </Button>

                                        <Button
                                          size="sm"
                                          variant="ghost"
                                          className="h-7 text-xs px-2 text-muted-foreground hover:text-destructive"
                                          onClick={() => {
                                            setSkipTask(task)
                                            setSkipReason("")
                                            setSkipError(null)
                                          }}
                                        >
                                          <XCircle className="size-3 me-1" />
                                          {t("care.tasks.actions.skip")}
                                        </Button>
                                      </>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-xs text-muted-foreground">—</span>
                                )}
                              </TableCell>
                            </TableRow>
                          )
                        })}
                      </TableBody>
                    </Table>
                  </Card>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Postpone Dialog */}
      <Dialog
        open={Boolean(postponeTask)}
        onOpenChange={(open) => {
          if (!open) setPostponeTask(null)
        }}
      >
        <DialogContent className="max-w-md">
          <form onSubmit={handlePostponeSubmit} className="space-y-4">
            <DialogHeader>
              <DialogTitle>{t("care.postponeDialog.title")}</DialogTitle>
              <DialogDescription>{t("care.postponeDialog.description")}</DialogDescription>
            </DialogHeader>

            {postponeError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive"
              >
                <AlertCircle className="size-4 shrink-0" />
                <span>{t(postponeError as MessageKey) || postponeError}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="postpone-date">{t("care.postponeDialog.newDate")}</Label>
              <Input
                id="postpone-date"
                type="date"
                min={todayInAlgeria()}
                value={postponeDate}
                onChange={(e) => setPostponeDate(e.target.value)}
                required
              />
            </div>

            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setPostponeTask(null)}
                disabled={postponePending}
              >
                {t("care.postponeDialog.cancel")}
              </Button>
              <Button type="submit" disabled={postponePending || !postponeDate}>
                {postponePending ? t("care.recordDialog.saving") : t("care.postponeDialog.submit")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Skip Dialog */}
      <Dialog
        open={Boolean(skipTask)}
        onOpenChange={(open) => {
          if (!open) setSkipTask(null)
        }}
      >
        <DialogContent className="max-w-md">
          <form onSubmit={handleSkipSubmit} className="space-y-4">
            <DialogHeader>
              <DialogTitle>{t("care.skipDialog.title")}</DialogTitle>
              <DialogDescription>{t("care.skipDialog.description")}</DialogDescription>
            </DialogHeader>

            {skipError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive"
              >
                <AlertCircle className="size-4 shrink-0" />
                <span>{t(skipError as MessageKey) || skipError}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="skip-reason">{t("care.skipDialog.reason")}</Label>
              <Textarea
                id="skip-reason"
                placeholder={t("care.skipDialog.reasonPlaceholder")}
                value={skipReason}
                onChange={(e) => setSkipReason(e.target.value)}
                rows={3}
                required
              />
            </div>

            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setSkipTask(null)}
                disabled={skipPending}
              >
                {t("care.skipDialog.cancel")}
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={skipPending || !skipReason.trim()}
              >
                {skipPending ? t("care.recordDialog.saving") : t("care.skipDialog.submit")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
