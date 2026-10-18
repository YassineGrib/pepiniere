import { useCallback, useEffect, useMemo, useRef, useState  } from "react"
import type {FormEvent} from "react";
import { Link, useNavigate } from "@tanstack/react-router"
import {
  AlertCircle,
  Archive,
  ArrowLeft,
  CalendarCheck,
  CheckCircle2,
  Package,
  Plus,
  Trash2,
  XCircle,
} from "lucide-react"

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
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@workspace/ui/components/tabs"
import { Textarea } from "@workspace/ui/components/textarea"
import { can   } from "@workspace/domain"
import type {BatchStatus, LaborStatus} from "@workspace/domain";
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { BatchCareSection } from "@/components/care/batch-care-section"
import { BatchCostsSection } from "@/components/costing/batch-costs-section"
import { BatchGerminationSection } from "@/components/quality/batch-germination-section"
import { BatchQualitySection } from "@/components/quality/batch-quality-section"

import { callAction, rejectionKey } from "@/lib/call-action"
import {
  formatQuantity,
  formatStockNumber,
  formatStockPrice,
} from "@/components/stock/quantity-format"
import {
  cancelBatchFn,
  cancelOperationFn,
  createBatchFn,
  finishProductionFn,
  getBatchDetail,
  getLaborForSource,
  planBatchFn,
  updateBatchFn
  
  
  
  
  
} from "@/server/production"
import type {BatchAvailability, BatchDetailDto, BatchOperationDetailDto, LaborEntryDetailDto, ProductionFormOptions} from "@/server/production";
import { CloseBatchDialog } from "./close-batch-dialog"
import { FillingDialog } from "./filling-dialog"
import { SowingDialog } from "./sowing-dialog"
import { processActionResultError } from "./form-errors"
import { parseNonNegativeInteger } from "./integer-parser"

const BATCH_RENDERED_FIELDS = new Set([
  "speciesId",
  "sachetTypeId",
  "recipeId",
  "locationId",
  "plannedSachets",
  "expectedReadyDate",
  "notes",
])

export function BatchEditor({
  batchId,
  permissions = [],
  formOptions,
  refetchOptions,
}: {
  batchId: string
  permissions?: readonly string[]
  formOptions?: ProductionFormOptions
  refetchOptions?: () => void
}) {
  const { t, locale } = useI18n()
  const navigate = useNavigate()
  const isNew = batchId === "new"

  const canCreate = can(permissions, "batch.create")
  const canApprove = can(permissions, "batch.approve")
  const canViewCosts =
    can(permissions, "stock.receive") || can(permissions, "reports.view.finance")

  const [batch, setBatch] = useState<BatchDetailDto | null>(null)
  const [laborEntries, setLaborEntries] = useState<LaborEntryDetailDto[]>([])
  const [loading, setLoading] = useState(!isNew)
  const [loadError, setLoadError] = useState<MessageKey | null>(null)
  const [activeTab, setActiveTab] = useState("operations")

  const batchLoadedRef = useRef(false)

  // Creation / editing state
  const [speciesId, setSpeciesId] = useState("")
  const [sachetTypeId, setSachetTypeId] = useState("")
  const [recipeId, setRecipeId] = useState("")
  const [locationId, setLocationId] = useState("")
  const [plannedSachets, setPlannedSachets] = useState("")
  const [expectedReadyDate, setExpectedReadyDate] = useState("")
  const [notes, setNotes] = useState("")

  const [isEditing, setIsEditing] = useState(false)
  const [pendingAction, setPendingAction] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [errorParams, setErrorParams] = useState<Record<string, string | number> | undefined>()

  // Availability table (from planBatch or state)
  const [availability, setAvailability] = useState<BatchAvailability | null>(null)

  // Dialog states
  const [fillingDialogOpen, setFillingDialogOpen] = useState(false)
  const [sowingDialogOpen, setSowingDialogOpen] = useState(false)
  const [closeBatchDialogOpen, setCloseBatchDialogOpen] = useState(false)

  // Finish production dialog
  const [finishDialogOpen, setFinishDialogOpen] = useState(false)
  const [finishDate, setFinishDate] = useState("")
  const [finishError, setFinishError] = useState<string | null>(null)
  const [finishFieldErrors, setFinishFieldErrors] = useState<Record<string, string>>({})
  const [finishErrorParams, setFinishErrorParams] = useState<Record<string, string | number> | undefined>()

  // Cancel batch dialog
  const [cancelBatchDialogOpen, setCancelBatchDialogOpen] = useState(false)
  const [cancelBatchReason, setCancelBatchReason] = useState("")
  const [cancelBatchError, setCancelBatchError] = useState<string | null>(null)
  const [cancelBatchFieldErrors, setCancelBatchFieldErrors] = useState<Record<string, string>>({})
  const [cancelBatchErrorParams, setCancelBatchErrorParams] = useState<Record<string, string | number> | undefined>()

  // Cancel operation dialog
  const [cancelOpTarget, setCancelOpTarget] = useState<BatchOperationDetailDto | null>(null)
  const [cancelOpReason, setCancelOpReason] = useState("")
  const [cancelOpError, setCancelOpError] = useState<string | null>(null)
  const [cancelOpFieldErrors, setCancelOpFieldErrors] = useState<Record<string, string>>({})
  const [cancelOpErrorParams, setCancelOpErrorParams] = useState<Record<string, string | number> | undefined>()

  const loadBatch = useCallback(async () => {
    if (isNew) return
    if (!batchLoadedRef.current) {
      setLoading(true)
    }
    try {
      const res = await getBatchDetail({ data: { id: batchId } })
      const det = res.detail
      batchLoadedRef.current = true
      setBatch(det)
      setSpeciesId(det.speciesId)
      setSachetTypeId(det.sachetTypeId)
      setRecipeId(det.recipeId ?? "")
      setLocationId(det.locationId ?? "")
      setPlannedSachets(String(det.plannedSachets))
      setExpectedReadyDate(det.expectedReadyDate ?? "")
      setNotes(det.notes ?? "")
      setLoadError(null)

      let entries: LaborEntryDetailDto[] = []
      try {
        const opPromises = det.operations.map((op) =>
          getLaborForSource({ data: { sourceType: "operation", sourceId: op.id } }).catch(
            () => ({ rows: [] as LaborEntryDetailDto[] })
          )
        )
        const batchPromise = getLaborForSource({
          data: { sourceType: "batch", sourceId: det.id },
        }).catch(() => ({ rows: [] as LaborEntryDetailDto[] }))
        const results = await Promise.all([...opPromises, batchPromise])
        const seen = new Set<string>()
        for (const r of results) {
          for (const row of r.rows) {
            if (!seen.has(row.id)) {
              seen.add(row.id)
              entries.push(row)
            }
          }
        }
      } catch {
        entries = []
      }
      setLaborEntries(entries)
    } catch (err) {
      setLoadError(rejectionKey(err))
    } finally {
      setLoading(false)
    }
  }, [batchId, isNew])

  useEffect(() => {
    batchLoadedRef.current = false
  }, [batchId])

  useEffect(() => {
    void loadBatch()
  }, [loadBatch])

  // Species & sachet type lists
  const speciesList = useMemo(() => formOptions?.species ?? [], [formOptions?.species])
  const sachetTypesList = useMemo(() => formOptions?.sachetTypes ?? [], [formOptions?.sachetTypes])
  const recipesList = useMemo(() => formOptions?.recipes ?? [], [formOptions?.recipes])
  const locationsList = useMemo(() => formOptions?.locations ?? [], [formOptions?.locations])

  const currentSachetType = useMemo(() => {
    return sachetTypesList.find((st) => st.id === (batch?.sachetTypeId ?? sachetTypeId))
  }, [sachetTypesList, batch?.sachetTypeId, sachetTypeId])

  // Sachet count helpers
  const filledGood = batch?.counts.filledGood ?? 0
  const sown = batch?.counts.sown ?? 0
  const remainingToSow = Math.max(0, filledGood - sown)

  const fillings = useMemo(() => {
    return (batch?.operations ?? []).filter((op) => op.type === "filling")
  }, [batch?.operations])

  const sowings = useMemo(() => {
    return (batch?.operations ?? []).filter((op) => op.type === "sowing")
  }, [batch?.operations])

  // ---------------------------------------------------------------------------
  // Action Handlers
  // ---------------------------------------------------------------------------

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault()
    setPendingAction("create")
    setFieldErrors({})
    setFormError(null)
    setErrorParams(undefined)

    const parsedPlanned = parseNonNegativeInteger(plannedSachets, {
      required: true,
      min: 1,
    })
    if (!parsedPlanned.ok) {
      setFieldErrors({ plannedSachets: parsedPlanned.errorKey })
      setErrorParams(parsedPlanned.errorParams)
      setPendingAction(null)
      return
    }

    const payload = {
      speciesId: speciesId || undefined,
      sachetTypeId: sachetTypeId || undefined,
      recipeId: recipeId || undefined,
      locationId: locationId || undefined,
      plannedSachets: Number(parsedPlanned.value),
      expectedReadyDate: expectedReadyDate.trim() || undefined,
      notes: notes.trim() || undefined,
    }

    const res = await callAction(() =>
      createBatchFn({
        data: { input: payload },
      })
    )

    setPendingAction(null)
    if (res.ok) {
      void navigate({
        to: "/production/batches/$id",
        params: { id: res.data.id },
      })
    } else {
      const state = processActionResultError(
        res.error,
        (field) => BATCH_RENDERED_FIELDS.has(field),
        t
      )
      setFieldErrors(state.fieldErrors)
      setFormError(state.bannerError)
      setErrorParams(state.errorParams)
    }
  }

  const handleUpdate = async (e: FormEvent) => {
    e.preventDefault()
    if (!batch) return
    setPendingAction("update")
    setFieldErrors({})
    setFormError(null)
    setErrorParams(undefined)

    const parsedPlanned = parseNonNegativeInteger(plannedSachets, {
      required: true,
      min: 1,
    })
    if (!parsedPlanned.ok) {
      setFieldErrors({ plannedSachets: parsedPlanned.errorKey })
      setErrorParams(parsedPlanned.errorParams)
      setPendingAction(null)
      return
    }

    const payload = {
      speciesId: speciesId || undefined,
      sachetTypeId: sachetTypeId || undefined,
      recipeId: recipeId || undefined,
      locationId: locationId || undefined,
      plannedSachets: Number(parsedPlanned.value),
      expectedReadyDate: expectedReadyDate.trim() || undefined,
      notes: notes.trim() || undefined,
    }

    const res = await callAction(() =>
      updateBatchFn({
        data: { id: batch.id, input: payload },
      })
    )

    setPendingAction(null)
    if (res.ok) {
      setIsEditing(false)
      void loadBatch()
    } else {
      const state = processActionResultError(
        res.error,
        (field) => BATCH_RENDERED_FIELDS.has(field),
        t
      )
      setFieldErrors(state.fieldErrors)
      setFormError(state.bannerError)
      setErrorParams(state.errorParams)
    }
  }

  const handlePlan = async () => {
    if (!batch) return
    setPendingAction("plan")
    setFormError(null)
    setErrorParams(undefined)

    const res = await callAction(() =>
      planBatchFn({
        data: { id: batch.id },
      })
    )

    setPendingAction(null)
    if (res.ok) {
      setAvailability(res.data.availability)
      void loadBatch()
    } else {
      const state = processActionResultError(res.error, () => false, t)
      setFormError(state.bannerError)
      setErrorParams(state.errorParams)
    }
  }

  const handleOpenFinishDialog = () => {
    setFinishError(null)
    setFinishFieldErrors({})
    setFinishErrorParams(undefined)

    // Prefill ready date
    const lastSowing = sowings.find((s) => s.status === "posted")
    const profile = formOptions?.seedProfiles.find((p) => p.speciesId === batch?.speciesId)
    let defaultDate = batch?.expectedReadyDate ?? ""

    if (lastSowing?.opDate && profile?.germinationDays && profile.germinationDays > 0) {
      const parts = lastSowing.opDate.split("-").map(Number)
      const y = parts[0] ?? 0
      const m = (parts[1] ?? 1) - 1
      const d = parts[2] ?? 1
      const dateObj = new Date(Date.UTC(y, m, d))
      dateObj.setUTCDate(dateObj.getUTCDate() + profile.germinationDays)
      defaultDate = dateObj.toISOString().slice(0, 10)
    }

    setFinishDate(defaultDate)
    setFinishDialogOpen(true)
  }

  const handleFinishProduction = async (e: FormEvent) => {
    e.preventDefault()
    if (!batch) return
    setPendingAction("finish")
    setFinishError(null)
    setFinishFieldErrors({})
    setFinishErrorParams(undefined)

    const res = await callAction(() =>
      finishProductionFn({
        data: {
          id: batch.id,
          input: { expectedReadyDate: finishDate.trim() || undefined },
        },
      })
    )

    setPendingAction(null)
    if (res.ok) {
      setFinishDialogOpen(false)
      void loadBatch()
    } else {
      const state = processActionResultError(
        res.error,
        (field) => field === "expectedReadyDate",
        t
      )
      setFinishFieldErrors(state.fieldErrors)
      setFinishError(state.bannerError)
      setFinishErrorParams(state.errorParams)
    }
  }

  const handleCancelBatch = async (e: FormEvent) => {
    e.preventDefault()
    if (!batch) return
    setPendingAction("cancelBatch")
    setCancelBatchError(null)
    setCancelBatchFieldErrors({})
    setCancelBatchErrorParams(undefined)

    const res = await callAction(() =>
      cancelBatchFn({
        data: {
          id: batch.id,
          reason: cancelBatchReason.trim(),
        },
      })
    )

    setPendingAction(null)
    if (res.ok) {
      setCancelBatchDialogOpen(false)
      setCancelBatchReason("")
      refetchOptions?.()
      void loadBatch()
    } else {
      const state = processActionResultError(
        res.error,
        (field) => field === "reason",
        t
      )
      setCancelBatchFieldErrors(state.fieldErrors)
      setCancelBatchError(state.bannerError)
      setCancelBatchErrorParams(state.errorParams)
    }
  }

  const handleCancelOperation = async (e: FormEvent) => {
    e.preventDefault()
    if (!cancelOpTarget) return
    setPendingAction("cancelOp")
    setCancelOpError(null)
    setCancelOpFieldErrors({})
    setCancelOpErrorParams(undefined)

    const res = await callAction(() =>
      cancelOperationFn({
        data: {
          operationId: cancelOpTarget.id,
          reason: cancelOpReason.trim(),
        },
      })
    )

    setPendingAction(null)
    if (res.ok) {
      setCancelOpTarget(null)
      setCancelOpReason("")
      refetchOptions?.()
      void loadBatch()
    } else {
      const state = processActionResultError(
        res.error,
        (field) => field === "reason",
        t
      )
      setCancelOpFieldErrors(state.fieldErrors)
      setCancelOpError(state.bannerError)
      setCancelOpErrorParams(state.errorParams)
    }
  }

  // ---------------------------------------------------------------------------
  // Status Badge Rendering
  // ---------------------------------------------------------------------------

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
      case "quality_review":
        return (
          <Badge className="bg-purple-600 text-white dark:bg-purple-600 dark:text-white">
            {t("production.batches.statuses.quality_review")}
          </Badge>
        )
      case "ready":
        return (
          <Badge className="bg-teal-600 text-white dark:bg-teal-600 dark:text-white">
            {t("production.batches.statuses.ready")}
          </Badge>
        )
      case "closed":
        return (
          <Badge variant="outline" className="text-muted-foreground">
            {t("production.batches.statuses.closed")}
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

  const batchApprovedLaborCount = useMemo(() => {
    if (!batch) return 0
    const postedOpIds = new Set(
      batch.operations.filter((o) => o.status === "posted").map((o) => o.id)
    )
    return laborEntries.filter(
      (e) =>
        e.status === "approved" &&
        ((e.sourceType === "batch" && e.sourceId === batch.id) ||
          (e.sourceType === "operation" && e.sourceId !== null && postedOpIds.has(e.sourceId)))
    ).length
  }, [batch, laborEntries])

  const opApprovedLaborCount = useMemo(() => {
    if (!cancelOpTarget) return 0
    return laborEntries.filter(
      (e) =>
        e.sourceType === "operation" &&
        e.sourceId === cancelOpTarget.id &&
        e.status === "approved"
    ).length
  }, [cancelOpTarget, laborEntries])

  const renderLaborStatusBadge = (status: LaborStatus) => {
    switch (status) {
      case "draft":
        return <Badge variant="secondary">{t("wages.laborStatuses.draft")}</Badge>
      case "approved":
        return (
          <Badge
            variant="outline"
            className="border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
          >
            {t("wages.laborStatuses.approved")}
          </Badge>
        )
      case "cancelled":
        return (
          <Badge variant="outline" className="text-muted-foreground">
            {t("wages.laborStatuses.cancelled")}
          </Badge>
        )
      default:
        return <Badge variant="outline">{status}</Badge>
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center p-12">
        <span className="text-sm text-muted-foreground animate-pulse">...</span>
      </div>
    )
  }

  if (loadError) {
    return (
      <Card className="flex flex-col items-center justify-center p-8 text-center space-y-3">
        <div className="flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <AlertCircle className="size-6" />
        </div>
        <h3 className="text-lg font-semibold">{t(loadError)}</h3>
        <Link to="/production/batches" className={buttonVariants({ variant: "outline" })}>
          <ArrowLeft className="me-2 size-4" />
          {t("production.batches.actions.backToList")}
        </Link>
      </Card>
    )
  }

  // ---------------------------------------------------------------------------
  // CREATE FORM (id === "new")
  // ---------------------------------------------------------------------------

  if (isNew) {
    return (
      <div className="space-y-6">
        <div className="flex items-center gap-4">
          <Link
            to="/production/batches"
            className={buttonVariants({ variant: "ghost", size: "icon" })}
          >
            <ArrowLeft className="size-4" />
          </Link>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">
              {t("production.batches.createTitle")}
            </h1>
            <p className="text-sm text-muted-foreground">{t("production.batches.subtitle")}</p>
          </div>
        </div>

        {formError && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
          >
            <AlertCircle className="size-4 shrink-0" />
            <span>{formError}</span>
          </div>
        )}

        <Card className="p-6">
          <form onSubmit={handleCreate} className="space-y-4 max-w-2xl">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Species */}
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="create-species">
                  {t("production.batches.fields.species")}
                  <span className="text-destructive"> *</span>
                </Label>
                <Select value={speciesId} onValueChange={(val) => setSpeciesId(val ? String(val) : "")}>
                  <SelectTrigger id="create-species" aria-invalid={Boolean(fieldErrors.speciesId)}>
                    <SelectValue placeholder={t("production.batches.fields.selectSpecies")}>
                      {(() => {
                        const s = speciesList.find((sp) => sp.id === speciesId)
                        if (!s) return t("production.batches.fields.selectSpecies")
                        return locale === "ar" ? s.nameAr : s.nameFr
                      })()}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {speciesList.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {locale === "ar" ? `${s.nameAr} (${s.nameFr})` : `${s.nameFr} (${s.nameAr})`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {fieldErrors.speciesId && (
                  <p className="text-xs text-destructive">{t(fieldErrors.speciesId as MessageKey, errorParams)}</p>
                )}
              </div>

              {/* Sachet Type */}
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="create-sachet-type">
                  {t("production.batches.fields.sachetType")}
                  <span className="text-destructive"> *</span>
                </Label>
                <Select
                  value={sachetTypeId}
                  onValueChange={(val) => setSachetTypeId(val ? String(val) : "")}
                >
                  <SelectTrigger id="create-sachet-type" aria-invalid={Boolean(fieldErrors.sachetTypeId)}>
                    <SelectValue placeholder={t("production.batches.fields.selectSachetType")}>
                      {sachetTypesList.find((st) => st.id === sachetTypeId)?.name ??
                        t("production.batches.fields.selectSachetType")}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {sachetTypesList.map((st) => (
                      <SelectItem key={st.id} value={st.id}>
                        {st.name} ({st.code}) - {st.fillWeightG ? `${st.fillWeightG} g` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {fieldErrors.sachetTypeId && (
                  <p className="text-xs text-destructive">{t(fieldErrors.sachetTypeId as MessageKey, errorParams)}</p>
                )}
              </div>

              {/* Recipe (optional) */}
              <div className="space-y-1.5">
                <Label htmlFor="create-recipe">{t("production.batches.fields.recipe")}</Label>
                <Select value={recipeId} onValueChange={(val) => setRecipeId(val ? String(val) : "")}>
                  <SelectTrigger id="create-recipe" aria-invalid={Boolean(fieldErrors.recipeId)}>
                    <SelectValue placeholder={t("production.batches.fields.selectRecipe")}>
                      {recipesList.find((r) => r.id === recipeId)?.name ??
                        t("production.batches.fields.selectRecipe")}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {recipesList.map((r) => (
                      <SelectItem key={r.id} value={r.id}>
                        {r.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {fieldErrors.recipeId && (
                  <p className="text-xs text-destructive">{t(fieldErrors.recipeId as MessageKey, errorParams)}</p>
                )}
              </div>

              {/* Location (optional) */}
              <div className="space-y-1.5">
                <Label htmlFor="create-location">{t("production.batches.fields.location")}</Label>
                <Select value={locationId} onValueChange={(val) => setLocationId(val ? String(val) : "")}>
                  <SelectTrigger id="create-location" aria-invalid={Boolean(fieldErrors.locationId)}>
                    <SelectValue placeholder={t("production.batches.fields.selectLocation")}>
                      {locationsList.find((l) => l.id === locationId)?.name ??
                        t("production.batches.fields.selectLocation")}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {locationsList.map((l) => (
                      <SelectItem key={l.id} value={l.id}>
                        {l.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {fieldErrors.locationId && (
                  <p className="text-xs text-destructive">{t(fieldErrors.locationId as MessageKey, errorParams)}</p>
                )}
              </div>

              {/* Planned Sachets */}
              <div className="space-y-1.5">
                <Label htmlFor="create-planned-sachets">
                  {t("production.batches.fields.plannedSachets")}
                  <span className="text-destructive"> *</span>
                </Label>
                <Input
                  id="create-planned-sachets"
                  type="text"
                  inputMode="numeric"
                  value={plannedSachets}
                  onChange={(e) => {
                    setPlannedSachets(e.target.value)
                    if (fieldErrors.plannedSachets) {
                      setFieldErrors((prev) => {
                        const next = { ...prev }
                        delete next.plannedSachets
                        return next
                      })
                    }
                  }}
                  aria-invalid={Boolean(fieldErrors.plannedSachets)}
                />
                {fieldErrors.plannedSachets && (
                  <p className="text-xs text-destructive">
                    {t(fieldErrors.plannedSachets as MessageKey, errorParams)}
                  </p>
                )}
              </div>

              {/* Expected Ready Date */}
              <div className="space-y-1.5">
                <Label htmlFor="create-ready-date">
                  {t("production.batches.fields.expectedReadyDate")}
                </Label>
                <Input
                  id="create-ready-date"
                  type="date"
                  value={expectedReadyDate}
                  onChange={(e) => setExpectedReadyDate(e.target.value)}
                  aria-invalid={Boolean(fieldErrors.expectedReadyDate)}
                />
                {fieldErrors.expectedReadyDate && (
                  <p className="text-xs text-destructive">
                    {t(fieldErrors.expectedReadyDate as MessageKey, errorParams)}
                  </p>
                )}
              </div>

              {/* Notes */}
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="create-notes">{t("production.batches.fields.notes")}</Label>
                <Textarea
                  id="create-notes"
                  rows={2}
                  placeholder={t("production.batches.fields.notesPlaceholder")}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-4">
              <Link to="/production/batches" className={buttonVariants({ variant: "outline" })}>
                {t("purchasing.actions.cancel")}
              </Link>
              <Button type="submit" disabled={pendingAction === "create"}>
                {pendingAction === "create" ? "..." : t("production.batches.actions.save")}
              </Button>
            </div>
          </form>
        </Card>
      </div>
    )
  }

  // ---------------------------------------------------------------------------
  // BATCH DETAIL PAGE
  // ---------------------------------------------------------------------------

  if (!batch) return null

  const isDraft = batch.status === "draft"
  const isPlanned = batch.status === "planned"
  const isInProduction = batch.status === "in_production"
  const isGrowing = batch.status === "growing"
  const isCancelled = batch.status === "cancelled"
  const canEdit = (isDraft || isPlanned) && canCreate
  const canPlan = isDraft && canCreate
  const canFinish = isInProduction && canCreate && sowings.some((s) => s.status === "posted")
  const canCancel =
    (isDraft || isPlanned)
      ? canCreate
      : (isInProduction || isGrowing)
        ? canApprove
        : false

  return (
    <div className="space-y-6">
      {/* Header & Status Actions */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b pb-4">
        <div className="flex items-center gap-3">
          <Link
            to="/production/batches"
            className={buttonVariants({ variant: "ghost", size: "icon" })}
          >
            <ArrowLeft className="size-4" />
          </Link>
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-bold tracking-tight font-mono">{batch.number}</h1>
              {renderStatusBadge(batch.status)}
            </div>
            <p className="text-sm text-muted-foreground">
              {batch.speciesName} &bull; {batch.sachetTypeName}
            </p>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          {canEdit && !isEditing && (
            <Button variant="outline" size="sm" onClick={() => setIsEditing(true)}>
              {t("production.batches.actions.edit")}
            </Button>
          )}

          {canPlan && (
            <Button
              size="sm"
              disabled={pendingAction === "plan"}
              onClick={() => void handlePlan()}
            >
              <CalendarCheck className="me-1.5 size-4" />
              {pendingAction === "plan" ? "..." : t("production.batches.actions.plan")}
            </Button>
          )}

          {canFinish && (
            <Button size="sm" variant="default" onClick={handleOpenFinishDialog}>
              <CheckCircle2 className="me-1.5 size-4" />
              {t("production.batches.actions.finish")}
            </Button>
          )}

          {batch.status === "ready" && canApprove && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setCloseBatchDialogOpen(true)}
            >
              <Archive className="me-1.5 size-4" />
              {t("production.batches.actions.close")}
            </Button>
          )}

          {canCancel && (
            <Button
              size="sm"
              variant="destructive"
              onClick={() => {
                setCancelBatchError(null)
                setCancelBatchFieldErrors({})
                setCancelBatchErrorParams(undefined)
                setCancelBatchReason("")
                setCancelBatchDialogOpen(true)
              }}
            >
              <XCircle className="me-1.5 size-4" />
              {t("production.batches.actions.cancel")}
            </Button>
          )}
        </div>
      </div>

      {formError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
        >
          <AlertCircle className="size-4 shrink-0" />
          <span>{formError}</span>
        </div>
      )}

      {/* Main Details (Editable when isEditing, else display) */}
      <Card className="p-5">
        {isEditing ? (
          <form onSubmit={handleUpdate} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="edit-species">
                  {t("production.batches.fields.species")}
                  <span className="text-destructive"> *</span>
                </Label>
                <Select value={speciesId} onValueChange={(val) => setSpeciesId(val ? String(val) : "")}>
                  <SelectTrigger id="edit-species" aria-invalid={Boolean(fieldErrors.speciesId)}>
                    <SelectValue>
                      {(() => {
                        const s = speciesList.find((sp) => sp.id === speciesId)
                        if (!s) return batch.speciesName
                        return locale === "ar" ? s.nameAr : s.nameFr
                      })()}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {speciesList.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {locale === "ar" ? `${s.nameAr} (${s.nameFr})` : `${s.nameFr} (${s.nameAr})`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {fieldErrors.speciesId && (
                  <p className="text-xs text-destructive">{t(fieldErrors.speciesId as MessageKey, errorParams)}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="edit-sachet-type">
                  {t("production.batches.fields.sachetType")}
                  <span className="text-destructive"> *</span>
                </Label>
                <Select
                  value={sachetTypeId}
                  onValueChange={(val) => setSachetTypeId(val ? String(val) : "")}
                >
                  <SelectTrigger id="edit-sachet-type" aria-invalid={Boolean(fieldErrors.sachetTypeId)}>
                    <SelectValue>
                      {sachetTypesList.find((st) => st.id === sachetTypeId)?.name ??
                        batch.sachetTypeName}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {sachetTypesList.map((st) => (
                      <SelectItem key={st.id} value={st.id}>
                        {st.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {fieldErrors.sachetTypeId && (
                  <p className="text-xs text-destructive">{t(fieldErrors.sachetTypeId as MessageKey, errorParams)}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="edit-planned-sachets">
                  {t("production.batches.fields.plannedSachets")}
                  <span className="text-destructive"> *</span>
                </Label>
                <Input
                  id="edit-planned-sachets"
                  type="text"
                  inputMode="numeric"
                  value={plannedSachets}
                  onChange={(e) => {
                    setPlannedSachets(e.target.value)
                    if (fieldErrors.plannedSachets) {
                      setFieldErrors((prev) => {
                        const next = { ...prev }
                        delete next.plannedSachets
                        return next
                      })
                    }
                  }}
                  aria-invalid={Boolean(fieldErrors.plannedSachets)}
                />
                {fieldErrors.plannedSachets && (
                  <p className="text-xs text-destructive">
                    {t(fieldErrors.plannedSachets as MessageKey, errorParams)}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="edit-ready-date">
                  {t("production.batches.fields.expectedReadyDate")}
                </Label>
                <Input
                  id="edit-ready-date"
                  type="date"
                  value={expectedReadyDate}
                  onChange={(e) => setExpectedReadyDate(e.target.value)}
                  aria-invalid={Boolean(fieldErrors.expectedReadyDate)}
                />
                {fieldErrors.expectedReadyDate && (
                  <p className="text-xs text-destructive">
                    {t(fieldErrors.expectedReadyDate as MessageKey, errorParams)}
                  </p>
                )}
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="edit-notes">{t("production.batches.fields.notes")}</Label>
                <Textarea
                  id="edit-notes"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  aria-invalid={Boolean(fieldErrors.notes)}
                />
                {fieldErrors.notes && (
                  <p className="text-xs text-destructive">
                    {t(fieldErrors.notes as MessageKey, errorParams)}
                  </p>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsEditing(false)}
              >
                {t("purchasing.actions.cancel")}
              </Button>
              <Button type="submit" size="sm" disabled={pendingAction === "update"}>
                {pendingAction === "update" ? "..." : t("production.batches.actions.save")}
              </Button>
            </div>
          </form>
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-6 text-sm">
            <div>
              <span className="text-xs text-muted-foreground block">
                {t("production.batches.fields.species")}
              </span>
              <span className="font-semibold">{batch.speciesName}</span>
            </div>
            <div>
              <span className="text-xs text-muted-foreground block">
                {t("production.batches.fields.sachetType")}
              </span>
              <span className="font-medium">{batch.sachetTypeName}</span>
            </div>
            <div>
              <span className="text-xs text-muted-foreground block">
                {t("production.batches.fields.recipe")}
              </span>
              <span className="font-medium">{batch.recipeName ?? "—"}</span>
            </div>
            <div>
              <span className="text-xs text-muted-foreground block">
                {t("production.batches.fields.location")}
              </span>
              <span className="font-medium">{batch.locationName ?? "—"}</span>
            </div>
            <div>
              <span className="text-xs text-muted-foreground block">
                {t("production.batches.fields.plannedSachets")}
              </span>
              <span className="font-mono font-medium">
                {formatStockNumber(batch.plannedSachets, locale)}
              </span>
            </div>
            <div>
              <span className="text-xs text-muted-foreground block">
                {t("production.batches.fields.expectedReadyDate")}
              </span>
              <span className="font-mono text-muted-foreground">
                {batch.expectedReadyDate ?? "—"}
              </span>
            </div>
            {batch.notes && (
              <div className="col-span-2 sm:col-span-4 lg:col-span-6 pt-1 border-t text-xs">
                <span className="text-muted-foreground">{t("production.batches.fields.notes")} : </span>
                <span>{batch.notes}</span>
              </div>
            )}
            {isCancelled && batch.cancelReason && (
              <div className="col-span-2 sm:col-span-4 lg:col-span-6 pt-2 border-t text-xs text-destructive">
                <span className="font-semibold">
                  {t("production.batches.cancelDialog.reason")} :{" "}
                </span>
                <span>{batch.cancelReason}</span>
              </div>
            )}
          </div>
        )}
      </Card>

      {/* Availability Table (When planned or returned from planning) */}
      {(isPlanned || availability) && (
        <Card className="p-5 space-y-3 border-sky-300 dark:border-sky-900 bg-sky-50/20">
          <div className="flex items-center justify-between border-b pb-2">
            <h2 className="text-sm font-semibold flex items-center gap-1.5">
              <Package className="size-4 text-sky-600" />
              <span>{t("production.batches.availability.title")}</span>
            </h2>
          </div>
          {availability ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("production.batches.availability.resource")}</TableHead>
                  <TableHead className="text-end">
                    {t("production.batches.availability.needed")}
                  </TableHead>
                  <TableHead className="text-end">
                    {t("production.batches.availability.available")}
                  </TableHead>
                  <TableHead className="text-end">
                    {t("production.batches.availability.shortage")}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {/* Substrate */}
                <TableRow>
                  <TableCell className="font-medium">
                    {t("production.batches.availability.substrate")}
                  </TableCell>
                  <TableCell className="text-end font-mono">
                    {formatQuantity(availability.substrate.needed, "g", locale, "kg")}
                  </TableCell>
                  <TableCell className="text-end font-mono">
                    {formatQuantity(availability.substrate.available, "g", locale, "kg")}
                  </TableCell>
                  <TableCell className="text-end font-mono">
                    {Number(availability.substrate.short) > 0 ? (
                      <span className="text-destructive font-semibold">
                        {t("production.batches.availability.short", {
                          qty: formatQuantity(availability.substrate.short, "g", locale, "kg"),
                        })}
                      </span>
                    ) : (
                      <Badge variant="outline" className="text-emerald-600 border-emerald-300">
                        {t("production.batches.availability.ok")}
                      </Badge>
                    )}
                  </TableCell>
                </TableRow>
                {/* Sachets */}
                <TableRow>
                  <TableCell className="font-medium">
                    {t("production.batches.availability.sachets")}
                  </TableCell>
                  <TableCell className="text-end font-mono">
                    {formatQuantity(availability.sachets.needed, "unit", locale)}
                  </TableCell>
                  <TableCell className="text-end font-mono">
                    {formatQuantity(availability.sachets.available, "unit", locale)}
                  </TableCell>
                  <TableCell className="text-end font-mono">
                    {Number(availability.sachets.short) > 0 ? (
                      <span className="text-destructive font-semibold">
                        {t("production.batches.availability.short", {
                          qty: formatQuantity(availability.sachets.short, "unit", locale),
                        })}
                      </span>
                    ) : (
                      <Badge variant="outline" className="text-emerald-600 border-emerald-300">
                        {t("production.batches.availability.ok")}
                      </Badge>
                    )}
                  </TableCell>
                </TableRow>
                {/* Seeds */}
                <TableRow>
                  <TableCell className="font-medium">
                    {t("production.batches.availability.seeds")}
                  </TableCell>
                  <TableCell className="text-end font-mono">
                    {formatQuantity(availability.seeds.needed, "g", locale, "kg")}
                  </TableCell>
                  <TableCell className="text-end font-mono">
                    {formatQuantity(availability.seeds.available, "g", locale, "kg")}
                  </TableCell>
                  <TableCell className="text-end font-mono">
                    {Number(availability.seeds.short) > 0 ? (
                      <span className="text-destructive font-semibold">
                        {t("production.batches.availability.short", {
                          qty: formatQuantity(availability.seeds.short, "g", locale, "kg"),
                        })}
                      </span>
                    ) : (
                      <Badge variant="outline" className="text-emerald-600 border-emerald-300">
                        {t("production.batches.availability.ok")}
                      </Badge>
                    )}
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          ) : (
            <div className="flex items-center justify-between text-xs text-muted-foreground py-2">
              <span>{t("production.batches.availability.title")}</span>
              <Button variant="outline" size="sm" onClick={() => void handlePlan()}>
                {t("production.batches.actions.plan")}
              </Button>
            </div>
          )}
        </Card>
      )}

      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full space-y-4">
        <TabsList>
          <TabsTrigger value="operations">{t("production.batches.tabs.operations")}</TabsTrigger>
          <TabsTrigger value="care">{t("production.batches.tabs.care")}</TabsTrigger>
          <TabsTrigger value="germination">{t("production.batches.tabs.germination")}</TabsTrigger>
          <TabsTrigger value="quality">{t("production.batches.tabs.quality")}</TabsTrigger>
          {canViewCosts && (
            <TabsTrigger value="costs">{t("production.batches.tabs.costs")}</TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="operations" className="space-y-4">
          {/* Production Progress Counts */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card className="p-4">
          <span className="text-xs text-muted-foreground block">
            {t("production.batches.counts.filledGood")}
          </span>
          <span className="text-xl font-bold font-mono">
            {formatStockNumber(filledGood, locale)}
          </span>
          <span className="text-xs text-muted-foreground block pt-1">
            {t("production.batches.counts.ofPlanned", {
              count: formatStockNumber(batch.plannedSachets, locale),
            })}
          </span>
        </Card>

        <Card className="p-4">
          <span className="text-xs text-muted-foreground block">
            {t("production.batches.counts.filledDamaged")}
          </span>
          <span className="text-xl font-bold font-mono text-muted-foreground">
            {formatStockNumber(batch.counts.filledDamaged, locale)}
          </span>
        </Card>

        <Card className="p-4">
          <span className="text-xs text-muted-foreground block">
            {t("production.batches.counts.sown")}
          </span>
          <span className="text-xl font-bold font-mono text-emerald-600">
            {formatStockNumber(sown, locale)}
          </span>
          <span className="text-xs text-muted-foreground block pt-1">
            {t("production.batches.counts.remainingToSow", {
              count: formatStockNumber(remainingToSow, locale),
            })}
          </span>
        </Card>

        <Card className="p-4">
          <span className="text-xs text-muted-foreground block">
            {t("production.batches.counts.resown")}
          </span>
          <span className="text-xl font-bold font-mono text-amber-600">
            {formatStockNumber(batch.counts.resown, locale)}
          </span>
        </Card>
      </div>

      {/* Fillings Section */}
      <Card className="p-5 space-y-4">
        <div className="flex items-center justify-between border-b pb-3">
          <h2 className="text-base font-semibold">
            {t("production.batches.fillings.title")} ({fillings.length})
          </h2>
          {canCreate && (isDraft || isPlanned || isInProduction) && (
            <Button size="sm" variant="outline" onClick={() => setFillingDialogOpen(true)}>
              <Plus className="me-1.5 size-4" />
              {t("production.batches.actions.addFilling")}
            </Button>
          )}
        </div>

        {fillings.length === 0 ? (
          <p className="text-sm text-muted-foreground py-4 text-center">
            {t("production.batches.fillings.empty")}
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("production.batches.fillings.date")}</TableHead>
                <TableHead className="text-end">{t("production.batches.fillings.good")}</TableHead>
                <TableHead className="text-end">{t("production.batches.fillings.damaged")}</TableHead>
                <TableHead>{t("production.batches.fillings.substrateQty")}</TableHead>
                <TableHead>{t("production.batches.fillings.consumedMaterials")}</TableHead>
                <TableHead>{t("production.batches.fillings.status")}</TableHead>
                <TableHead className="text-end"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {fillings.map((op) => (
                <TableRow key={op.id} className={op.status === "cancelled" ? "opacity-60" : ""}>
                  <TableCell className="font-mono text-xs">{op.opDate}</TableCell>
                  <TableCell className="text-end font-mono">
                    {formatStockNumber(op.goodSachets ?? 0, locale)}
                  </TableCell>
                  <TableCell className="text-end font-mono text-muted-foreground">
                    {formatStockNumber(op.damagedSachets ?? 0, locale)}
                  </TableCell>
                  <TableCell className="font-mono text-xs">
                    {op.substrateQty
                      ? formatQuantity(op.substrateQty, "g", locale, "kg")
                      : "—"}
                  </TableCell>
                  <TableCell className="text-xs">
                    {op.consumedMaterials.length > 0 ? (
                      <div className="space-y-1">
                        {op.consumedMaterials.map((cm, idx) => (
                          <div key={idx} className="flex items-center gap-2">
                            <span>{cm.materialName} ({cm.lotCode}) :</span>
                            <span className="font-mono">
                              {formatQuantity(cm.qty, cm.baseUnit, locale)}
                            </span>
                            {cm.value && (
                              <span className="text-muted-foreground">
                                ({formatStockPrice(cm.value, locale)})
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell>
                    {op.status === "posted" ? (
                      <Badge variant="outline" className="text-emerald-600 border-emerald-300">
                        {t("production.operations.statuses.posted")}
                      </Badge>
                    ) : (
                      <div className="space-y-1">
                        <Badge variant="outline" className="text-muted-foreground">
                          {t("production.operations.statuses.cancelled")}
                        </Badge>
                        {op.cancelReason && (
                          <p className="text-[10px] text-muted-foreground">{op.cancelReason}</p>
                        )}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="text-end">
                    {op.status === "posted" &&
                      canCreate &&
                      !["quality_review", "ready", "closed", "cancelled"].includes(batch.status) && (
                      <Button
                        size="icon"
                        variant="ghost"
                        className="text-destructive hover:bg-destructive/10 size-7"
                        onClick={() => {
                          setCancelOpError(null)
                          setCancelOpFieldErrors({})
                          setCancelOpErrorParams(undefined)
                          setCancelOpTarget(op)
                          setCancelOpReason("")
                        }}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>

      {/* Sowings Section */}
      <Card className="p-5 space-y-4">
        <div className="flex items-center justify-between border-b pb-3">
          <h2 className="text-base font-semibold">
            {t("production.batches.sowings.title")} ({sowings.length})
          </h2>
          {canCreate && (isDraft || isPlanned || isInProduction) && (
            <Button size="sm" variant="outline" onClick={() => setSowingDialogOpen(true)}>
              <Plus className="me-1.5 size-4" />
              {t("production.batches.actions.addSowing")}
            </Button>
          )}
        </div>

        {sowings.length === 0 ? (
          <p className="text-sm text-muted-foreground py-4 text-center">
            {t("production.batches.sowings.empty")}
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("production.batches.sowings.date")}</TableHead>
                <TableHead>{t("production.batches.sowings.type")}</TableHead>
                <TableHead className="text-end">
                  {t("production.batches.sowings.sachetsSown")}
                </TableHead>
                <TableHead className="text-end">
                  {t("production.batches.sowings.seedsPerSachet")}
                </TableHead>
                <TableHead className="text-end">
                  {t("production.batches.sowings.seedQty")}
                </TableHead>
                <TableHead>{t("production.batches.sowings.consumedMaterials")}</TableHead>
                <TableHead>{t("production.batches.sowings.status")}</TableHead>
                <TableHead className="text-end"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sowings.map((op) => (
                <TableRow key={op.id} className={op.status === "cancelled" ? "opacity-60" : ""}>
                  <TableCell className="font-mono text-xs">{op.opDate}</TableCell>
                  <TableCell>
                    {op.resowing ? (
                      <Badge className="bg-amber-600 text-white dark:bg-amber-600 dark:text-white text-xs">
                        {t("production.batches.sowings.resowing")}
                      </Badge>
                    ) : (
                      <Badge variant="secondary" className="text-xs">
                        {t("production.batches.sowings.sowing")}
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-end font-mono">
                    {formatStockNumber(op.sachetsSown ?? 0, locale)}
                  </TableCell>
                  <TableCell className="text-end font-mono text-muted-foreground">
                    {op.seedsPerSachet ?? 1}
                  </TableCell>
                  <TableCell className="text-end font-mono text-xs">
                    {op.seedQty ? `${formatStockNumber(Number(op.seedQty), locale)} g` : "—"}
                  </TableCell>
                  <TableCell className="text-xs">
                    {op.consumedMaterials.length > 0 ? (
                      <div className="space-y-1">
                        {op.consumedMaterials.map((cm, idx) => (
                          <div key={idx} className="flex items-center gap-2">
                            <span>{cm.materialName} ({cm.lotCode}) :</span>
                            <span className="font-mono">
                              {formatQuantity(cm.qty, cm.baseUnit, locale)}
                            </span>
                            {cm.value && (
                              <span className="text-muted-foreground">
                                ({formatStockPrice(cm.value, locale)})
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell>
                    {op.status === "posted" ? (
                      <Badge variant="outline" className="text-emerald-600 border-emerald-300">
                        {t("production.operations.statuses.posted")}
                      </Badge>
                    ) : (
                      <div className="space-y-1">
                        <Badge variant="outline" className="text-muted-foreground">
                          {t("production.operations.statuses.cancelled")}
                        </Badge>
                        {op.cancelReason && (
                          <p className="text-[10px] text-muted-foreground">{op.cancelReason}</p>
                        )}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="text-end">
                    {op.status === "posted" &&
                      canCreate &&
                      !["quality_review", "ready", "closed", "cancelled"].includes(batch.status) && (
                      <Button
                        size="icon"
                        variant="ghost"
                        className="text-destructive hover:bg-destructive/10 size-7"
                        onClick={() => {
                          setCancelOpError(null)
                          setCancelOpFieldErrors({})
                          setCancelOpErrorParams(undefined)
                          setCancelOpTarget(op)
                          setCancelOpReason("")
                        }}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>

      {/* Linked Labor Table */}
      <Card className="space-y-3 p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">
            {t("production.batches.labor.title")}
          </h2>
          {laborEntries.length > 0 && (
            <span className="text-xs text-muted-foreground font-mono">
              {t("production.runs.detail.laborCount", { count: laborEntries.length })}
            </span>
          )}
        </div>
        {laborEntries.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t("production.batches.labor.empty")}
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("wages.labor.columns.worker")}</TableHead>
                <TableHead>{t("wages.labor.columns.task")}</TableHead>
                <TableHead>{t("wages.labor.columns.produced")}</TableHead>
                <TableHead>{t("wages.labor.columns.accepted")}</TableHead>
                <TableHead>{t("wages.labor.columns.amount")}</TableHead>
                <TableHead className="text-end">{t("wages.labor.columns.status")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {laborEntries.map((entry) => (
                <TableRow key={entry.id}>
                  <TableCell className="font-medium">{entry.employeeName}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {t(`wages.tasks.${entry.task}` as MessageKey) || entry.task}
                  </TableCell>
                  <TableCell className="font-mono text-xs">
                    {formatStockNumber(Number(entry.qtyProduced), locale)}
                  </TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">
                    {entry.qtyAccepted !== null
                      ? formatStockNumber(Number(entry.qtyAccepted), locale)
                      : "—"}
                  </TableCell>
                  <TableCell className="font-medium">
                    {entry.amount !== null
                      ? formatStockPrice(entry.amount, locale)
                      : "—"}
                  </TableCell>
                  <TableCell className="text-end">
                    {renderLaborStatusBadge(entry.status)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
        </TabsContent>

        <TabsContent value="care" className="space-y-4">
          <BatchCareSection
            batchId={batch.id}
            batchNumber={batch.number}
            status={batch.status}
            permissions={permissions}
          />
        </TabsContent>

        <TabsContent value="germination" className="space-y-4">
          <BatchGerminationSection
            batchId={batch.id}
            batchNumber={batch.number}
            status={batch.status}
            permissions={permissions}
            onMutated={() => void loadBatch()}
          />
        </TabsContent>

        <TabsContent value="quality" className="space-y-4">
          <BatchQualitySection
            batchId={batch.id}
            batchNumber={batch.number}
            status={batch.status}
            permissions={permissions}
            onMutated={() => void loadBatch()}
          />
        </TabsContent>

        {canViewCosts && (
          <TabsContent value="costs" className="space-y-4">
            <BatchCostsSection batchId={batch.id} status={batch.status} />
          </TabsContent>
        )}
      </Tabs>

      {/* Filling Dialog */}
      <FillingDialog
        open={fillingDialogOpen}
        onOpenChange={setFillingDialogOpen}
        batchId={batch.id}
        fillWeightG={currentSachetType?.fillWeightG ?? null}
        formOptions={formOptions}
        onSuccess={() => {
          refetchOptions?.()
          void loadBatch()
        }}
      />

      {/* Sowing Dialog */}
      <SowingDialog
        open={sowingDialogOpen}
        onOpenChange={setSowingDialogOpen}
        batchId={batch.id}
        speciesId={batch.speciesId}
        filledGood={filledGood}
        sown={sown}
        formOptions={formOptions}
        onSuccess={() => {
          refetchOptions?.()
          void loadBatch()
        }}
      />

      {/* Finish Production Dialog */}
      <Dialog open={finishDialogOpen} onOpenChange={setFinishDialogOpen}>
        <DialogContent className="max-w-md">
          <form onSubmit={handleFinishProduction} className="space-y-4">
            <DialogHeader>
              <DialogTitle>{t("production.batches.finishDialog.title")}</DialogTitle>
              <DialogDescription>
                {t("production.batches.finishDialog.description")}
              </DialogDescription>
            </DialogHeader>

            {finishError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
              >
                <AlertCircle className="size-4 shrink-0" />
                <span>{finishError}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="finish-ready-date">
                {t("production.batches.finishDialog.expectedReadyDate")}
              </Label>
              <Input
                id="finish-ready-date"
                type="date"
                value={finishDate}
                onChange={(e) => setFinishDate(e.target.value)}
                aria-invalid={Boolean(finishFieldErrors.expectedReadyDate)}
              />
              {finishFieldErrors.expectedReadyDate && (
                <p className="text-xs text-destructive">
                  {t(finishFieldErrors.expectedReadyDate as MessageKey, finishErrorParams)}
                </p>
              )}
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={pendingAction === "finish"}
                onClick={() => setFinishDialogOpen(false)}
              >
                {t("production.batches.finishDialog.cancel")}
              </Button>
              <Button type="submit" disabled={pendingAction === "finish"}>
                {pendingAction === "finish" ? "..." : t("production.batches.finishDialog.confirm")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Cancel Batch Dialog */}
      <Dialog open={cancelBatchDialogOpen} onOpenChange={setCancelBatchDialogOpen}>
        <DialogContent className="max-w-md">
          <form onSubmit={handleCancelBatch} className="space-y-4">
            <DialogHeader>
              <DialogTitle>{t("production.batches.cancelDialog.title")}</DialogTitle>
              <DialogDescription>
                {t("production.batches.cancelDialog.description")}
              </DialogDescription>
            </DialogHeader>

            {batchApprovedLaborCount > 0 && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-300"
              >
                <AlertCircle className="size-4 shrink-0" />
                <span>
                  {t("production.batches.cancelDialog.approvedLaborWarning", {
                    count: batchApprovedLaborCount,
                  })}
                </span>
              </div>
            )}

            {cancelBatchError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
              >
                <AlertCircle className="size-4 shrink-0" />
                <span>{cancelBatchError}</span>
              </div>
            )}

            {(isInProduction || isGrowing) && (
              <div className="rounded-lg border bg-muted/40 p-3 text-xs space-y-2">
                <span className="font-semibold text-foreground">
                  {t("production.batches.cancelDialog.operationsToReverse")}
                </span>
                <ul className="list-disc list-inside space-y-1 text-muted-foreground">
                  {batch.operations
                    .filter((o) => o.status === "posted")
                    .map((o) => (
                      <li key={o.id}>
                        {o.type === "filling"
                          ? t("production.batches.cancelDialog.fillingItem", {
                              date: o.opDate,
                              count: formatStockNumber(o.goodSachets ?? 0, locale),
                            })
                          : t("production.batches.cancelDialog.sowingItem", {
                              date: o.opDate,
                              count: formatStockNumber(o.sachetsSown ?? 0, locale),
                            })}
                      </li>
                    ))}
                </ul>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="cancel-batch-reason">
                {t("production.batches.cancelDialog.reason")}
                <span className="text-destructive"> *</span>
              </Label>
              <Textarea
                id="cancel-batch-reason"
                rows={3}
                required
                maxLength={200}
                placeholder={t("production.batches.cancelDialog.reasonPlaceholder")}
                value={cancelBatchReason}
                onChange={(e) => setCancelBatchReason(e.target.value)}
                aria-invalid={Boolean(cancelBatchFieldErrors.reason)}
              />
              {cancelBatchFieldErrors.reason && (
                <p className="text-xs text-destructive">
                  {t(cancelBatchFieldErrors.reason as MessageKey, cancelBatchErrorParams)}
                </p>
              )}
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={pendingAction === "cancelBatch"}
                onClick={() => setCancelBatchDialogOpen(false)}
              >
                {t("production.batches.cancelDialog.cancel")}
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={pendingAction === "cancelBatch" || !cancelBatchReason.trim()}
              >
                {pendingAction === "cancelBatch" ? "..." : t("production.batches.cancelDialog.confirm")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Cancel Operation Dialog */}
      <Dialog
        open={Boolean(cancelOpTarget)}
        onOpenChange={(op) => !op && setCancelOpTarget(null)}
      >
        <DialogContent className="max-w-md">
          <form onSubmit={handleCancelOperation} className="space-y-4">
            <DialogHeader>
              <DialogTitle>{t("production.batches.cancelOpDialog.title")}</DialogTitle>
              <DialogDescription>
                {t("production.batches.cancelOpDialog.description")}
              </DialogDescription>
            </DialogHeader>

            {opApprovedLaborCount > 0 && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-300"
              >
                <AlertCircle className="size-4 shrink-0" />
                <span>
                  {t("production.batches.cancelOpDialog.approvedLaborWarning", {
                    count: opApprovedLaborCount,
                  })}
                </span>
              </div>
            )}

            {cancelOpError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
              >
                <AlertCircle className="size-4 shrink-0" />
                <span>{cancelOpError}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="cancel-op-reason">
                {t("production.batches.cancelOpDialog.reason")}
                <span className="text-destructive"> *</span>
              </Label>
              <Textarea
                id="cancel-op-reason"
                rows={3}
                required
                maxLength={200}
                placeholder={t("production.batches.cancelOpDialog.reasonPlaceholder")}
                value={cancelOpReason}
                onChange={(e) => setCancelOpReason(e.target.value)}
                aria-invalid={Boolean(cancelOpFieldErrors.reason)}
              />
              {cancelOpFieldErrors.reason && (
                <p className="text-xs text-destructive">
                  {t(cancelOpFieldErrors.reason as MessageKey, cancelOpErrorParams)}
                </p>
              )}
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={pendingAction === "cancelOp"}
                onClick={() => setCancelOpTarget(null)}
              >
                {t("production.batches.cancelOpDialog.cancel")}
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={pendingAction === "cancelOp" || !cancelOpReason.trim()}
              >
                {pendingAction === "cancelOp" ? "..." : t("production.batches.cancelOpDialog.confirm")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Close Batch Dialog */}
      <CloseBatchDialog
        open={closeBatchDialogOpen}
        onOpenChange={setCloseBatchDialogOpen}
        batchId={batch.id}
        batchNumber={batch.number}
        onSuccess={() => {
          refetchOptions?.()
          void loadBatch()
        }}
      />
    </div>
  )
}
