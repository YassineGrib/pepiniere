import { useCallback, useEffect, useMemo, useState  } from "react"
import type {FormEvent} from "react";
import {
  AlertCircle,
  Check,
  Droplets,
  MapPin,
  Package,
  Plus,
  RefreshCw,
  Trash2,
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
import { Textarea } from "@workspace/ui/components/textarea"
import {
  CARE_STEP_TYPES,
  careWageTask,
  todayInAlgeria
  
  
} from "@workspace/domain"
import type {CareStepType, Unit} from "@workspace/domain";
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { LaborSection  } from "@/components/wages/labor-section"
import type {LaborPayload} from "@/components/wages/labor-section";
import { formatStockNumber, getUnitLabel } from "@/components/stock/quantity-format"
import { formatCareDate } from "./format-date"
import {
  getCareFormOptions,
  listCareTasksFn,
  listGrowingBatchesAtLocationFn,
  recordCareFn
  
  
  
} from "@/server/care"
import type {CareFormOptions, CareRecordDetailDto, CareTaskDetailDto} from "@/server/care";

function rekeyArrayErrors(
  fieldErrors: Record<string, string>,
  prefix: string,
  removedIndex: number
): Record<string, string> {
  const next: Record<string, string> = {}
  for (const [k, v] of Object.entries(fieldErrors)) {
    if (k.startsWith(`${prefix}.`)) {
      const parts = k.split(".")
      const idx = Number(parts[1])
      if (idx === removedIndex) {
        continue
      } else if (idx > removedIndex) {
        parts[1] = String(idx - 1)
        next[parts.join(".")] = v
      } else {
        next[k] = v
      }
    } else {
      next[k] = v
    }
  }
  return next
}

export type MaterialLineDraft = {
  id: string
  materialId: string
  locationId: string
  lotId: string // lot UUID or "__fifo__"
  qty: string
  unit: Unit | ""
}

function getDefaultUnit(baseUnit: string): Unit {
  if (baseUnit === "g") return "kg"
  if (baseUnit === "ml") return "l"
  return "unit"
}

function getAllowedUnits(baseUnit: string): Unit[] {
  if (baseUnit === "g") return ["g", "kg", "t"]
  if (baseUnit === "ml") return ["ml", "l"]
  return ["unit"]
}

export function RecordCareDialog({
  open,
  onOpenChange,
  initialTaskId,
  initialBatchId,
  initialType,
  onSuccess,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  initialTaskId?: string
  initialBatchId?: string
  initialType?: CareStepType
  onSuccess?: (record: CareRecordDetailDto) => void
}) {
  const { t, locale } = useI18n()

  const [formOptions, setFormOptions] = useState<CareFormOptions | null>(null)
  const [optionsLoading, setOptionsLoading] = useState(false)
  const [optionsError, setOptionsError] = useState<MessageKey | null>(null)

  // Form state
  const [idempotencyKey, setIdempotencyKey] = useState("")
  const [recordDate, setRecordDate] = useState("")
  const [type, setType] = useState<CareStepType | "">("")
  const [selectedBatchIds, setSelectedBatchIds] = useState<string[]>([])
  const [selectedTaskIds, setSelectedTaskIds] = useState<string[]>([])
  const [waterLitres, setWaterLitres] = useState("")
  const [materials, setMaterials] = useState<MaterialLineDraft[]>([])
  const [labor, setLabor] = useState<LaborPayload | undefined>()
  const [notes, setNotes] = useState("")

  // Available tasks for the selected batches and type
  const [tasksForSelection, setTasksForSelection] = useState<CareTaskDetailDto[]>([])
  const [loadingTasks, setLoadingTasks] = useState(false)
  const [tasksError, setTasksError] = useState<string | null>(null)

  // "Toute la zone" picker dialog
  const [zonePickerOpen, setZonePickerOpen] = useState(false)
  const [selectedZoneLocationId, setSelectedZoneLocationId] = useState("")
  const [zoneLoading, setZoneLoading] = useState(false)
  const [zoneMessage, setZoneMessage] = useState<string | null>(null)

  // Errors & submission
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  // Load options when dialog opens
  const loadOptions = useCallback(async () => {
    setOptionsLoading(true)
    setOptionsError(null)
    try {
      const opts = await getCareFormOptions()
      setFormOptions(opts)
    } catch (err) {
      setOptionsError(err instanceof Error ? (err.message as MessageKey) : "errors.unexpected")
    } finally {
      setOptionsLoading(false)
    }
  }, [])

  useEffect(() => {
    if (open) {
      void loadOptions()
      // Fresh idempotency key per dialog open, preserved across retries
      setIdempotencyKey(crypto.randomUUID())
      setRecordDate(todayInAlgeria())
      setType(initialType ?? "")
      setSelectedBatchIds(initialBatchId ? [initialBatchId] : [])
      setSelectedTaskIds(initialTaskId ? [initialTaskId] : [])
      setWaterLitres("")
      setMaterials([])
      setLabor(undefined)
      setNotes("")
      setFieldErrors({})
      setFormError(null)
      setTasksError(null)
      setZonePickerOpen(false)
      setSelectedZoneLocationId("")
      setZoneMessage(null)
    }
  }, [open, initialType, initialBatchId, initialTaskId, loadOptions])

  // Fetch tasks matching selected batches and type
  useEffect(() => {
    if (!open || !type || selectedBatchIds.length === 0) {
      setTasksForSelection([])
      setTasksError(null)
      return
    }

    let active = true
    setLoadingTasks(true)
    setTasksError(null)

    // Fetch tasks filtered by the selected batches (batchId filter per batch)
    Promise.all(
      selectedBatchIds.map((batchId) =>
        listCareTasksFn({
          data: {
            batchId,
            type,
          },
        })
      )
    )
      .then((results) => {
        if (!active) return
        const batchSet = new Set(selectedBatchIds)
        const taskMap = new Map<string, CareTaskDetailDto>()
        for (const res of results) {
          for (const t of res.tasks) {
            if (
              batchSet.has(t.batchId) &&
              t.type === type &&
              (t.status === "due" || t.status === "postponed")
            ) {
              taskMap.set(t.id, t)
            }
          }
        }
        const relevant = Array.from(taskMap.values())
        setTasksForSelection(relevant)

        // Preselect ONLY the task the dialog was opened from (initialTaskId)
        // plus tasks of the selected batches and type that are due on or before the record date (late or today);
        // never preselect future tasks. Drop selected task ids that no longer match.
        const validTaskIds = new Set(relevant.map((t) => t.id))
        const targetDate = recordDate || todayInAlgeria()

        setSelectedTaskIds((prev) => {
          const next = new Set<string>()
          for (const id of prev) {
            if (validTaskIds.has(id)) {
              next.add(id)
            }
          }
          if (initialTaskId && validTaskIds.has(initialTaskId)) {
            next.add(initialTaskId)
          }
          for (const t of relevant) {
            if (t.dueDate <= targetDate) {
              next.add(t.id)
            }
          }
          return Array.from(next)
        })
      })
      .catch((err) => {
        if (!active) return
        setTasksError(
          err instanceof Error && err.message
            ? err.message
            : "care.recordDialog.tasksLoadError"
        )
      })
      .finally(() => {
        if (active) setLoadingTasks(false)
      })

    return () => {
      active = false
    }
  }, [open, type, selectedBatchIds, initialTaskId, recordDate])

  // Zone selector action
  const handleApplyZone = async () => {
    if (!selectedZoneLocationId) return
    setZoneLoading(true)
    setZoneMessage(null)
    try {
      const res = await listGrowingBatchesAtLocationFn({
        data: { locationId: selectedZoneLocationId },
      })
      if (res.batches.length === 0) {
        setZoneMessage(t("care.recordDialog.noBatchesInZone"))
        return
      }
      const newIds = res.batches.map((b) => b.id)
      setSelectedBatchIds((prev) => {
        const set = new Set([...prev, ...newIds])
        return Array.from(set)
      })
      setZonePickerOpen(false)
      setSelectedZoneLocationId("")
    } catch (err) {
      setZoneMessage(err instanceof Error ? err.message : t("errors.unexpected"))
    } finally {
      setZoneLoading(false)
    }
  }

  // Material lines management
  const addMaterialLine = () => {
    setMaterials((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        materialId: "",
        locationId: "",
        lotId: "",
        qty: "",
        unit: "",
      },
    ])
  }

  const removeMaterialLine = (index: number) => {
    setMaterials((prev) => prev.filter((_, i) => i !== index))
    // Clear and re-key row-level field errors (Lesson 7)
    setFieldErrors((prev) => rekeyArrayErrors(prev, "materials", index))
  }

  const updateMaterialLine = (index: number, patch: Partial<MaterialLineDraft>) => {
    setMaterials((prev) =>
      prev.map((line, i) => {
        if (i !== index) return line
        const updated = { ...line, ...patch }
        // If material changed, set default unit
        if (patch.materialId && patch.materialId !== line.materialId) {
          const mat = formOptions?.materials.find((m) => m.id === patch.materialId)
          if (mat) {
            updated.unit = getDefaultUnit(mat.baseUnit)
            updated.lotId = ""
          }
        }
        return updated
      })
    )
  }

  // Labor section field errors extraction
  const laborFieldErrors = useMemo(() => {
    const res: Record<string, string> = {}
    for (const [k, v] of Object.entries(fieldErrors)) {
      if (k.startsWith("labor")) {
        res[k] = v
        if (k.startsWith("labor.")) {
          res[k.slice(6)] = v
        }
      }
    }
    return res
  }, [fieldErrors])

  const isFieldMappedInline = useCallback(
    (key: string): boolean => {
      if (
        key === "type" ||
        key === "recordDate" ||
        key === "waterLitres" ||
        key === "notes" ||
        key === "batchIds" ||
        key === "taskIds" ||
        key === "materials"
      ) {
        return true
      }
      if (key.startsWith("materials.")) {
        const parts = key.split(".")
        const idx = Number(parts[1])
        return !isNaN(idx) && idx >= 0 && idx < materials.length
      }
      if (key.startsWith("batchIds.")) {
        const parts = key.split(".")
        const idx = Number(parts[1])
        return !isNaN(idx) && idx >= 0 && idx < selectedBatchIds.length
      }
      if (key.startsWith("taskIds.")) {
        const parts = key.split(".")
        const idx = Number(parts[1])
        return !isNaN(idx) && idx >= 0 && idx < selectedTaskIds.length
      }
      if (key.startsWith("labor")) {
        return true
      }
      return false
    },
    [materials.length, selectedBatchIds.length, selectedTaskIds.length]
  )

  const unmappedFieldErrors = useMemo(() => {
    return Object.entries(fieldErrors).filter(([k]) => !isFieldMappedInline(k))
  }, [fieldErrors, isFieldMappedInline])

  // Submit handler
  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setFieldErrors({})
    setFormError(null)
    setPending(true)

    const payload = {
      recordDate,
      type,
      batchIds: selectedBatchIds,
      taskIds: selectedTaskIds,
      waterLitres: waterLitres.trim() !== "" ? waterLitres.trim() : undefined,
      materials: materials.map((m) => ({
        materialId: m.materialId,
        locationId: m.locationId,
        lotId: m.lotId === "__fifo__" || !m.lotId ? null : m.lotId,
        qty: m.qty,
        unit: m.unit,
      })),
      labor: labor ?? null,
      notes: notes.trim() !== "" ? notes.trim() : null,
      idempotencyKey,
    }

    try {
      const result = await recordCareFn({
        data: {
          input: payload,
          idempotencyKey,
        },
      })

      if (!result.ok) {
        if (result.error.fieldErrors) {
          setFieldErrors(result.error.fieldErrors)
        }
        setFormError(result.error.key)
        return
      }

      onOpenChange(false)
      onSuccess?.(result.data)
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "errors.unexpected")
    } finally {
      setPending(false)
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <form onSubmit={handleSubmit} className="space-y-6">
            <DialogHeader>
              <DialogTitle>{t("care.recordDialog.title")}</DialogTitle>
              <DialogDescription>{t("care.recordDialog.description")}</DialogDescription>
            </DialogHeader>

            {/* Error Banner */}
            {(formError || unmappedFieldErrors.length > 0) && (
              <div
                role="alert"
                className="space-y-1.5 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
              >
                <div className="flex items-center gap-2">
                  <AlertCircle className="size-4 shrink-0" />
                  <span>
                    {formError ? t(formError as MessageKey) || formError : t("errors.validation")}
                  </span>
                </div>
                {unmappedFieldErrors.length > 0 && (
                  <ul className="list-disc list-inside ps-6 text-xs space-y-0.5">
                    {unmappedFieldErrors.map(([key, val]) => (
                      <li key={key}>
                        <span className="font-mono">{key}</span>: {t(val as MessageKey) || val}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {optionsError && (
              <div
                role="alert"
                className="flex items-center justify-between rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
              >
                <div className="flex items-center gap-2">
                  <AlertCircle className="size-4 shrink-0" />
                  <span>{t(optionsError)}</span>
                </div>
                <Button size="sm" variant="outline" onClick={loadOptions}>
                  <RefreshCw className="me-1.5 size-3.5" />
                  {t("care.tasks.actions.refresh")}
                </Button>
              </div>
            )}

            {/* Row 1: Type & Date */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="care-type">
                  {t("care.recordDialog.type")}
                  <span className="text-destructive"> *</span>
                </Label>
                <Select
                  value={type}
                  onValueChange={(val) => {
                    const nextType = val ? (val) : ""
                    setType(nextType)
                    setSelectedTaskIds([])
                    setTasksForSelection([])
                    if (fieldErrors.type) {
                      setFieldErrors((prev) => {
                        const n = { ...prev }
                        delete n.type
                        return n
                      })
                    }
                  }}
                >
                  <SelectTrigger id="care-type" aria-invalid={Boolean(fieldErrors.type)}>
                    <SelectValue placeholder={t("care.recordDialog.typePlaceholder")}>
                      {type ? t(`care.types.${type}` as MessageKey) : t("care.recordDialog.typePlaceholder")}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {CARE_STEP_TYPES.map((tVal) => (
                      <SelectItem key={tVal} value={tVal}>
                        {t(`care.types.${tVal}` as MessageKey)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {fieldErrors.type && (
                  <p className="text-xs text-destructive">{t(fieldErrors.type as MessageKey)}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="care-date">
                  {t("care.recordDialog.date")}
                  <span className="text-destructive"> *</span>
                </Label>
                <Input
                  id="care-date"
                  type="date"
                  value={recordDate}
                  onChange={(e) => {
                    setRecordDate(e.target.value)
                    if (fieldErrors.recordDate) {
                      setFieldErrors((prev) => {
                        const n = { ...prev }
                        delete n.recordDate
                        return n
                      })
                    }
                  }}
                  aria-invalid={Boolean(fieldErrors.recordDate)}
                />
                {fieldErrors.recordDate && (
                  <p className="text-xs text-destructive">
                    {t(fieldErrors.recordDate as MessageKey)}
                  </p>
                )}
              </div>
            </div>

            {/* Row 2: Batches Selection + "Toute la zone" button */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>
                  {t("care.recordDialog.batches")}
                  <span className="text-destructive"> *</span>
                </Label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setZonePickerOpen(true)}
                  disabled={optionsLoading || !formOptions}
                >
                  <MapPin className="me-1.5 size-3.5" />
                  {t("care.recordDialog.allZoneButton")}
                </Button>
              </div>

              {/* Batches Selection Box */}
              <Card className="p-3 max-h-44 overflow-y-auto space-y-2">
                {optionsLoading ? (
                  <p className="text-xs text-muted-foreground py-2 text-center">
                    {t("header.searchPlaceholder")}
                  </p>
                ) : !formOptions || formOptions.batches.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-2 text-center">
                    {t("care.recordDialog.noBatchesInZone")}
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {formOptions.batches.map((b) => {
                      const isSelected = selectedBatchIds.includes(b.id)
                      const batchIndex = isSelected ? selectedBatchIds.indexOf(b.id) : -1
                      const batchRowError =
                        batchIndex !== -1 ? fieldErrors[`batchIds.${batchIndex}`] : undefined

                      return (
                        <div key={b.id} className="space-y-1">
                          <button
                            type="button"
                            onClick={() => {
                              if (isSelected) {
                                const removedIdx = selectedBatchIds.indexOf(b.id)
                                setSelectedBatchIds((prev) => prev.filter((id) => id !== b.id))
                                setSelectedTaskIds((prev) => {
                                  const tasksOfBatch = new Set(
                                    tasksForSelection
                                      .filter((tk) => tk.batchId === b.id)
                                      .map((tk) => tk.id)
                                  )
                                  return prev.filter((id) => !tasksOfBatch.has(id))
                                })
                                if (removedIdx !== -1) {
                                  setFieldErrors((prev) =>
                                    rekeyArrayErrors(prev, "batchIds", removedIdx)
                                  )
                                }
                              } else {
                                setSelectedBatchIds((prev) => [...prev, b.id])
                                if (fieldErrors.batchIds) {
                                  setFieldErrors((prev) => {
                                    const n = { ...prev }
                                    delete n.batchIds
                                    return n
                                  })
                                }
                              }
                            }}
                            className={`w-full flex items-center justify-between p-2 rounded-md border text-start transition-colors ${
                              isSelected
                                ? "border-primary bg-primary/5 font-medium"
                                : "border-border hover:bg-muted/50"
                            } ${batchRowError ? "border-destructive/50 bg-destructive/5" : ""}`}
                          >
                            <div className="space-y-0.5 truncate pe-2">
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono text-xs">{b.number}</span>
                                <Badge variant="outline" className="text-[10px] py-0">
                                  {locale === "ar" ? b.speciesNameAr : b.speciesNameFr}
                                </Badge>
                              </div>
                              <span className="text-[11px] text-muted-foreground block truncate">
                                {b.locationName ?? t("care.tasks.noLocation")} •{" "}
                                {formatStockNumber(b.sownSachets, locale)}{" "}
                                {t("care.records.sachets")}
                              </span>
                            </div>
                            <div
                              className={`size-4 rounded border flex items-center justify-center shrink-0 ${
                                isSelected
                                  ? "bg-primary border-primary text-primary-foreground"
                                  : "border-muted-foreground/30"
                              }`}
                            >
                              {isSelected && <Check className="size-3" />}
                            </div>
                          </button>
                          {batchRowError && (
                            <p className="text-xs text-destructive ps-1">
                              {t(batchRowError as MessageKey) || batchRowError}
                            </p>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </Card>
              {fieldErrors.batchIds && (
                <p className="text-xs text-destructive">{t(fieldErrors.batchIds as MessageKey)}</p>
              )}
            </div>

            {/* Row 3: Associated Tasks Checklist */}
            {type && selectedBatchIds.length > 0 && (
              <div className="space-y-2">
                <div>
                  <Label>{t("care.recordDialog.tasks")}</Label>
                  <p className="text-xs text-muted-foreground">
                    {t("care.recordDialog.tasksHelp")}
                  </p>
                </div>

                {tasksError && (
                  <div
                    role="alert"
                    className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-2.5 text-xs text-destructive"
                  >
                    <AlertCircle className="size-4 shrink-0" />
                    <span>{t(tasksError as MessageKey) || tasksError}</span>
                  </div>
                )}

                <Card className="p-3 max-h-36 overflow-y-auto space-y-1.5">
                  {loadingTasks ? (
                    <p className="text-xs text-muted-foreground text-center py-2">
                      {t("care.tasks.actions.refresh")}
                    </p>
                  ) : tasksForSelection.length === 0 ? (
                    <p className="text-xs text-muted-foreground text-center py-2">
                      {t("care.recordDialog.noTasksForBatches")}
                    </p>
                  ) : (
                    tasksForSelection.map((tk) => {
                      const isChecked = selectedTaskIds.includes(tk.id)
                      const taskIndex = isChecked ? selectedTaskIds.indexOf(tk.id) : -1
                      const taskRowError =
                        taskIndex !== -1 ? fieldErrors[`taskIds.${taskIndex}`] : undefined

                      return (
                        <div key={tk.id} className="space-y-1">
                          <label
                            className={`flex items-center justify-between p-2 rounded hover:bg-muted/50 cursor-pointer text-xs ${
                              taskRowError ? "border border-destructive/40 bg-destructive/5" : ""
                            }`}
                          >
                            <div className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setSelectedTaskIds((prev) => [...prev, tk.id])
                                  } else {
                                    const removedIdx = selectedTaskIds.indexOf(tk.id)
                                    setSelectedTaskIds((prev) =>
                                      prev.filter((id) => id !== tk.id)
                                    )
                                    if (removedIdx !== -1) {
                                      setFieldErrors((prev) =>
                                        rekeyArrayErrors(prev, "taskIds", removedIdx)
                                      )
                                    }
                                  }
                                }}
                                className="size-4 rounded border-border"
                              />
                              <span className="font-mono font-medium">{tk.batchNumber}</span>
                              <span className="text-muted-foreground">• {tk.programName}</span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-muted-foreground">
                                {formatCareDate(tk.dueDate, locale)}
                              </span>
                              {tk.isLate && (
                                <Badge variant="destructive" className="text-[10px] py-0">
                                  {t("care.tasks.lateBadge")}
                                </Badge>
                              )}
                            </div>
                          </label>
                          {taskRowError && (
                            <p className="text-xs text-destructive ps-6">
                              {t(taskRowError as MessageKey) || taskRowError}
                            </p>
                          )}
                        </div>
                      )
                    })
                  )}
                </Card>
                {fieldErrors.taskIds && (
                  <p className="text-xs text-destructive">{t(fieldErrors.taskIds as MessageKey)}</p>
                )}
              </div>
            )}

            {/* Row 4: Water Volume (optional) */}
            <div className="space-y-1.5">
              <Label htmlFor="care-water">
                <span className="flex items-center gap-1.5">
                  <Droplets className="size-4 text-sky-500" />
                  {t("care.recordDialog.waterLitres")}
                </span>
              </Label>
              <Input
                id="care-water"
                type="text"
                placeholder={t("care.recordDialog.waterLitresPlaceholder")}
                value={waterLitres}
                onChange={(e) => {
                  setWaterLitres(e.target.value)
                  if (fieldErrors.waterLitres) {
                    setFieldErrors((prev) => {
                      const n = { ...prev }
                      delete n.waterLitres
                      return n
                    })
                  }
                }}
                aria-invalid={Boolean(fieldErrors.waterLitres)}
              />
              {fieldErrors.waterLitres && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.waterLitres as MessageKey)}
                </p>
              )}
            </div>

            {/* Row 5: Materials Consumed (Stock Out) */}
            <div className="space-y-3 border-t pt-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold flex items-center gap-1.5">
                    <Package className="size-4" />
                    {t("care.recordDialog.materials")}
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    {t("care.recordDialog.materialsDescription")}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={addMaterialLine}
                  disabled={optionsLoading || !formOptions}
                >
                  <Plus className="me-1.5 size-3.5" />
                  {t("care.recordDialog.addMaterial")}
                </Button>
              </div>

              {materials.length === 0 ? (
                <p className="text-xs text-muted-foreground italic py-1">
                  {t("care.records.noMaterials")}
                </p>
              ) : (
                <div className="space-y-3">
                  {materials.map((line, idx) => {
                    const selectedMat = formOptions?.materials.find(
                      (m) => m.id === line.materialId
                    )
                    const allowedUnits = selectedMat
                      ? getAllowedUnits(selectedMat.baseUnit)
                      : (["unit"] as Unit[])
                    const filteredLots = formOptions?.lots.filter(
                      (lot) =>
                        lot.materialId === line.materialId &&
                        lot.locationId === line.locationId
                    ) ?? []

                    return (
                      <Card key={line.id} className="p-3 space-y-3 relative bg-card">
                        <div className="flex items-center justify-between border-b pb-2">
                          <span className="text-xs font-semibold">
                            {t("care.recordDialog.material")} #{idx + 1}
                          </span>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="text-destructive hover:bg-destructive/10 size-6"
                            onClick={() => removeMaterialLine(idx)}
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </div>
                        {fieldErrors[`materials.${idx}`] && (
                          <p className="text-xs text-destructive">
                            {t(fieldErrors[`materials.${idx}`] as MessageKey) ||
                              fieldErrors[`materials.${idx}`]}
                          </p>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {/* Material Select */}
                          <div className="space-y-1">
                            <Label className="text-xs">
                              {t("care.recordDialog.material")}
                              <span className="text-destructive"> *</span>
                            </Label>
                            <Select
                              value={line.materialId}
                              onValueChange={(val) => updateMaterialLine(idx, { materialId: val ?? "" })}
                            >
                              <SelectTrigger
                                aria-invalid={Boolean(fieldErrors[`materials.${idx}.materialId`])}
                              >
                                <SelectValue
                                  placeholder={t("care.recordDialog.selectMaterial")}
                                >
                                  {selectedMat?.name ?? t("care.recordDialog.selectMaterial")}
                                </SelectValue>
                              </SelectTrigger>
                              <SelectContent>
                                {formOptions?.materials.map((m) => (
                                  <SelectItem key={m.id} value={m.id}>
                                    {m.name} ({m.baseUnit})
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            {fieldErrors[`materials.${idx}.materialId`] && (
                              <p className="text-xs text-destructive">
                                {t(fieldErrors[`materials.${idx}.materialId`] as MessageKey)}
                              </p>
                            )}
                          </div>

                          {/* Location Select */}
                          <div className="space-y-1">
                            <Label className="text-xs">
                              {t("care.recordDialog.location")}
                              <span className="text-destructive"> *</span>
                            </Label>
                            <Select
                              value={line.locationId}
                              onValueChange={(val) => updateMaterialLine(idx, { locationId: val ?? "" })}
                            >
                              <SelectTrigger
                                aria-invalid={Boolean(fieldErrors[`materials.${idx}.locationId`])}
                              >
                                <SelectValue
                                  placeholder={t("care.recordDialog.selectLocationOption")}
                                >
                                  {formOptions?.locations.find((l) => l.id === line.locationId)
                                    ?.name ?? t("care.recordDialog.selectLocationOption")}
                                </SelectValue>
                              </SelectTrigger>
                              <SelectContent>
                                {formOptions?.locations.map((loc) => (
                                  <SelectItem key={loc.id} value={loc.id}>
                                    {loc.name}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            {fieldErrors[`materials.${idx}.locationId`] && (
                              <p className="text-xs text-destructive">
                                {t(fieldErrors[`materials.${idx}.locationId`] as MessageKey)}
                              </p>
                            )}
                          </div>

                          {/* Lot Select */}
                          <div className="space-y-1">
                            <Label className="text-xs">
                              {t("care.recordDialog.lot")}
                              {selectedMat?.tracksLots && (
                                <span className="text-destructive"> *</span>
                              )}
                            </Label>
                            <Select
                              value={line.lotId}
                              onValueChange={(val) => updateMaterialLine(idx, { lotId: val ?? "" })}
                            >
                              <SelectTrigger
                                aria-invalid={Boolean(fieldErrors[`materials.${idx}.lotId`])}
                              >
                                <SelectValue placeholder={t("care.recordDialog.selectLot")}>
                                  {line.lotId === "__fifo__" && !selectedMat?.tracksLots
                                    ? t("care.recordDialog.fifoLot")
                                    : filteredLots.find((l) => l.id === line.lotId)?.lotCode ??
                                      t("care.recordDialog.selectLot")}
                                </SelectValue>
                              </SelectTrigger>
                              <SelectContent>
                                {!selectedMat?.tracksLots && (
                                  <SelectItem value="__fifo__">
                                    {t("care.recordDialog.fifoLot")}
                                  </SelectItem>
                                )}
                                {filteredLots.map((lot) => (
                                  <SelectItem key={lot.id} value={lot.id}>
                                    {lot.lotCode} (
                                    {t("care.recordDialog.availableInStock", {
                                      qty: `${formatStockNumber(Number(lot.onHand), locale)}`,
                                    })}
                                    )
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            {fieldErrors[`materials.${idx}.lotId`] && (
                              <p className="text-xs text-destructive">
                                {t(fieldErrors[`materials.${idx}.lotId`] as MessageKey)}
                              </p>
                            )}
                          </div>

                          {/* Qty & Unit */}
                          <div className="grid grid-cols-2 gap-2">
                            <div className="space-y-1">
                              <Label className="text-xs">
                                {t("care.recordDialog.qty")}
                                <span className="text-destructive"> *</span>
                              </Label>
                              <Input
                                type="text"
                                value={line.qty}
                                onChange={(e) =>
                                  updateMaterialLine(idx, { qty: e.target.value })
                                }
                                aria-invalid={Boolean(fieldErrors[`materials.${idx}.qty`])}
                              />
                              {fieldErrors[`materials.${idx}.qty`] && (
                                <p className="text-xs text-destructive">
                                  {t(fieldErrors[`materials.${idx}.qty`] as MessageKey)}
                                </p>
                              )}
                            </div>

                            <div className="space-y-1">
                              <Label className="text-xs">
                                {t("care.recordDialog.unit")}
                                <span className="text-destructive"> *</span>
                              </Label>
                              <Select
                                value={line.unit}
                                onValueChange={(val) =>
                                  updateMaterialLine(idx, { unit: val as Unit })
                                }
                              >
                                <SelectTrigger
                                  aria-invalid={Boolean(fieldErrors[`materials.${idx}.unit`])}
                                >
                                  <SelectValue placeholder={t("care.recordDialog.unit")}>
                                    {line.unit ? getUnitLabel(line.unit, locale) : ""}
                                  </SelectValue>
                                </SelectTrigger>
                                <SelectContent>
                                  {allowedUnits.map((u) => (
                                    <SelectItem key={u} value={u}>
                                      {getUnitLabel(u, locale)}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                              {fieldErrors[`materials.${idx}.unit`] && (
                                <p className="text-xs text-destructive">
                                  {t(fieldErrors[`materials.${idx}.unit`] as MessageKey)}
                                </p>
                              )}
                            </div>
                          </div>
                        </div>
                      </Card>
                    )
                  })}
                </div>
              )}
            </div>

            {/* Row 6: Labor Section (Wages Engine) */}
            <div className="border-t pt-4">
              <LaborSection
                task={type ? careWageTask(type) : "irrigation"}
                onChange={setLabor}
                fieldErrors={laborFieldErrors}
              />
            </div>

            {/* Row 7: Notes */}
            <div className="space-y-1.5 border-t pt-4">
              <Label htmlFor="care-notes">{t("care.recordDialog.notes")}</Label>
              <Textarea
                id="care-notes"
                placeholder={t("care.recordDialog.notesPlaceholder")}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={2}
                aria-invalid={Boolean(fieldErrors.notes)}
              />
              {fieldErrors.notes && (
                <p className="text-xs text-destructive">{t(fieldErrors.notes as MessageKey)}</p>
              )}
            </div>

            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={pending}
              >
                {t("care.recordDialog.cancel")}
              </Button>
              <Button type="submit" disabled={pending || optionsLoading}>
                {pending ? t("care.recordDialog.saving") : t("care.recordDialog.submit")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* "Toute la zone" Location Picker Dialog */}
      <Dialog open={zonePickerOpen} onOpenChange={setZonePickerOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t("care.recordDialog.allZoneTitle")}</DialogTitle>
            <DialogDescription>{t("care.recordDialog.selectLocation")}</DialogDescription>
          </DialogHeader>

          {zoneMessage && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive"
            >
              <AlertCircle className="size-4 shrink-0" />
              <span>{zoneMessage}</span>
            </div>
          )}

          <div className="space-y-2 py-2">
            <Label htmlFor="zone-location">{t("care.recordDialog.location")}</Label>
            <Select
              value={selectedZoneLocationId}
              onValueChange={(val) => setSelectedZoneLocationId(val ?? "")}
            >
              <SelectTrigger id="zone-location">
                <SelectValue placeholder={t("care.recordDialog.selectLocationPlaceholder")}>
                  {formOptions?.locations.find((l) => l.id === selectedZoneLocationId)?.name ??
                    t("care.recordDialog.selectLocationPlaceholder")}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {formOptions?.locations.map((loc) => (
                  <SelectItem key={loc.id} value={loc.id}>
                    {loc.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setZonePickerOpen(false)}
              disabled={zoneLoading}
            >
              {t("care.recordDialog.cancel")}
            </Button>
            <Button
              type="button"
              onClick={handleApplyZone}
              disabled={!selectedZoneLocationId || zoneLoading}
            >
              {t("care.recordDialog.applyZone")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
