import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react"
import { Link, useNavigate } from "@tanstack/react-router"
import {
  AlertCircle,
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
import { Textarea } from "@workspace/ui/components/textarea"
import { can, type BatchStatus } from "@workspace/domain"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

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
  planBatchFn,
  updateBatchFn,
  type BatchAvailability,
  type BatchDetailDto,
  type BatchOperationDetailDto,
  type ProductionFormOptions,
} from "@/server/production"
import { FillingDialog } from "./filling-dialog"
import { SowingDialog } from "./sowing-dialog"

export function BatchEditor({
  batchId,
  permissions = [],
  formOptions,
}: {
  batchId: string
  permissions?: readonly string[]
  formOptions?: ProductionFormOptions
}) {
  const { t, locale } = useI18n()
  const navigate = useNavigate()
  const isNew = batchId === "new"

  const canCreate = can(permissions, "batch.create")
  const canApprove = can(permissions, "batch.approve")

  const [batch, setBatch] = useState<BatchDetailDto | null>(null)
  const [loading, setLoading] = useState(!isNew)
  const [loadError, setLoadError] = useState<MessageKey | null>(null)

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

  // Availability table (from planBatch or state)
  const [availability, setAvailability] = useState<BatchAvailability | null>(null)

  // Dialog states
  const [fillingDialogOpen, setFillingDialogOpen] = useState(false)
  const [sowingDialogOpen, setSowingDialogOpen] = useState(false)

  // Finish production dialog
  const [finishDialogOpen, setFinishDialogOpen] = useState(false)
  const [finishDate, setFinishDate] = useState("")

  // Cancel batch dialog
  const [cancelBatchDialogOpen, setCancelBatchDialogOpen] = useState(false)
  const [cancelBatchReason, setCancelBatchReason] = useState("")

  // Cancel operation dialog
  const [cancelOpTarget, setCancelOpTarget] = useState<BatchOperationDetailDto | null>(null)
  const [cancelOpReason, setCancelOpReason] = useState("")

  const loadBatch = useCallback(async () => {
    if (isNew) return
    setLoading(true)
    try {
      const res = await getBatchDetail({ data: { id: batchId } })
      const det = res.detail
      setBatch(det)
      setSpeciesId(det.speciesId)
      setSachetTypeId(det.sachetTypeId)
      setRecipeId(det.recipeId ?? "")
      setLocationId(det.locationId ?? "")
      setPlannedSachets(String(det.plannedSachets))
      setExpectedReadyDate(det.expectedReadyDate ?? "")
      setNotes(det.notes ?? "")
      setLoadError(null)
    } catch (err) {
      setLoadError(rejectionKey(err) as MessageKey)
    } finally {
      setLoading(false)
    }
  }, [batchId, isNew])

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

    const payload = {
      speciesId: speciesId || undefined,
      sachetTypeId: sachetTypeId || undefined,
      recipeId: recipeId || undefined,
      locationId: locationId || undefined,
      plannedSachets: plannedSachets.trim() !== "" ? Number(plannedSachets) : undefined,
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
      if (res.error.fieldErrors) setFieldErrors(res.error.fieldErrors)
      if (!res.error.fieldErrors || Object.keys(res.error.fieldErrors).length === 0) {
        setFormError(t(res.error.key as MessageKey))
      }
    }
  }

  const handleUpdate = async (e: FormEvent) => {
    e.preventDefault()
    if (!batch) return
    setPendingAction("update")
    setFieldErrors({})
    setFormError(null)

    const payload = {
      speciesId: speciesId || undefined,
      sachetTypeId: sachetTypeId || undefined,
      recipeId: recipeId || undefined,
      locationId: locationId || undefined,
      plannedSachets: plannedSachets.trim() !== "" ? Number(plannedSachets) : undefined,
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
      if (res.error.fieldErrors) setFieldErrors(res.error.fieldErrors)
      if (!res.error.fieldErrors || Object.keys(res.error.fieldErrors).length === 0) {
        setFormError(t(res.error.key as MessageKey))
      }
    }
  }

  const handlePlan = async () => {
    if (!batch) return
    setPendingAction("plan")
    setFormError(null)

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
      setFormError(t(res.error.key as MessageKey))
    }
  }

  const handleOpenFinishDialog = () => {
    // Prefill ready date
    const lastSowing = sowings.find((s) => s.status === "posted")
    const profile = formOptions?.seedProfiles?.find((p) => p.speciesId === batch?.speciesId)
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
    setFormError(null)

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
      setFormError(t(res.error.key as MessageKey))
    }
  }

  const handleCancelBatch = async (e: FormEvent) => {
    e.preventDefault()
    if (!batch) return
    setPendingAction("cancelBatch")
    setFormError(null)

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
      void loadBatch()
    } else {
      setFormError(t(res.error.key as MessageKey))
    }
  }

  const handleCancelOperation = async (e: FormEvent) => {
    e.preventDefault()
    if (!cancelOpTarget) return
    setPendingAction("cancelOp")
    setFormError(null)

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
      void loadBatch()
    } else {
      setFormError(t(res.error.key as MessageKey))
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
      case "cancelled":
        return (
          <Badge variant="outline" className="text-muted-foreground">
            {t("production.batches.statuses.cancelled")}
          </Badge>
        )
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
                      {speciesList.find((s) => s.id === speciesId)
                        ? (locale === "ar"
                            ? speciesList.find((s) => s.id === speciesId)!.nameAr
                            : speciesList.find((s) => s.id === speciesId)!.nameFr)
                        : t("production.batches.fields.selectSpecies")}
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
                  <p className="text-xs text-destructive">{t(fieldErrors.speciesId as MessageKey)}</p>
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
                  <p className="text-xs text-destructive">{t(fieldErrors.sachetTypeId as MessageKey)}</p>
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
                  <p className="text-xs text-destructive">{t(fieldErrors.recipeId as MessageKey)}</p>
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
                  <p className="text-xs text-destructive">{t(fieldErrors.locationId as MessageKey)}</p>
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
                  type="number"
                  min="1"
                  step="1"
                  value={plannedSachets}
                  onChange={(e) => setPlannedSachets(e.target.value)}
                  aria-invalid={Boolean(fieldErrors.plannedSachets)}
                />
                {fieldErrors.plannedSachets && (
                  <p className="text-xs text-destructive">
                    {t(fieldErrors.plannedSachets as MessageKey)}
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
                    {t(fieldErrors.expectedReadyDate as MessageKey)}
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

          {canCancel && (
            <Button
              size="sm"
              variant="destructive"
              onClick={() => setCancelBatchDialogOpen(true)}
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
                  <SelectTrigger id="edit-species">
                    <SelectValue>
                      {speciesList.find((s) => s.id === speciesId)
                        ? (locale === "ar"
                            ? speciesList.find((s) => s.id === speciesId)!.nameAr
                            : speciesList.find((s) => s.id === speciesId)!.nameFr)
                        : batch.speciesName}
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
                  <SelectTrigger id="edit-sachet-type">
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
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="edit-planned-sachets">
                  {t("production.batches.fields.plannedSachets")}
                  <span className="text-destructive"> *</span>
                </Label>
                <Input
                  id="edit-planned-sachets"
                  type="number"
                  min="1"
                  step="1"
                  value={plannedSachets}
                  onChange={(e) => setPlannedSachets(e.target.value)}
                />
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
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="edit-notes">{t("production.batches.fields.notes")}</Label>
                <Textarea
                  id="edit-notes"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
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
                {new Intl.NumberFormat(locale === "ar" ? "ar-DZ" : "fr-DZ").format(batch.plannedSachets)}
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

      {/* Production Progress Counts */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card className="p-4">
          <span className="text-xs text-muted-foreground block">
            {t("production.batches.counts.filledGood")}
          </span>
          <span className="text-xl font-bold font-mono">
            {new Intl.NumberFormat(locale === "ar" ? "ar-DZ" : "fr-DZ").format(filledGood)}
          </span>
          <span className="text-xs text-muted-foreground block pt-1">
            {t("production.batches.counts.ofPlanned", {
              count: new Intl.NumberFormat(locale === "ar" ? "ar-DZ" : "fr-DZ").format(batch.plannedSachets),
            })}
          </span>
        </Card>

        <Card className="p-4">
          <span className="text-xs text-muted-foreground block">
            {t("production.batches.counts.filledDamaged")}
          </span>
          <span className="text-xl font-bold font-mono text-muted-foreground">
            {new Intl.NumberFormat(locale === "ar" ? "ar-DZ" : "fr-DZ").format(batch.counts.filledDamaged)}
          </span>
        </Card>

        <Card className="p-4">
          <span className="text-xs text-muted-foreground block">
            {t("production.batches.counts.sown")}
          </span>
          <span className="text-xl font-bold font-mono text-emerald-600">
            {new Intl.NumberFormat(locale === "ar" ? "ar-DZ" : "fr-DZ").format(sown)}
          </span>
          <span className="text-xs text-muted-foreground block pt-1">
            {t("production.batches.counts.remainingToSow", {
              count: new Intl.NumberFormat(locale === "ar" ? "ar-DZ" : "fr-DZ").format(remainingToSow),
            })}
          </span>
        </Card>

        <Card className="p-4">
          <span className="text-xs text-muted-foreground block">
            {t("production.batches.counts.resown")}
          </span>
          <span className="text-xl font-bold font-mono text-amber-600">
            {new Intl.NumberFormat(locale === "ar" ? "ar-DZ" : "fr-DZ").format(batch.counts.resown)}
          </span>
        </Card>
      </div>

      {/* Fillings Section */}
      <Card className="p-5 space-y-4">
        <div className="flex items-center justify-between border-b pb-3">
          <h2 className="text-base font-semibold">
            {t("production.batches.fillings.title")} ({fillings.length})
          </h2>
          {canCreate && !isCancelled && !isGrowing && (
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
                    {new Intl.NumberFormat(locale === "ar" ? "ar-DZ" : "fr-DZ").format(op.goodSachets ?? 0)}
                  </TableCell>
                  <TableCell className="text-end font-mono text-muted-foreground">
                    {new Intl.NumberFormat(locale === "ar" ? "ar-DZ" : "fr-DZ").format(op.damagedSachets ?? 0)}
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
                    {op.status === "posted" && canCreate && !isCancelled && (
                      <Button
                        size="icon"
                        variant="ghost"
                        className="text-destructive hover:bg-destructive/10 size-7"
                        onClick={() => {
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
          {canCreate && !isCancelled && !isGrowing && (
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
                    {new Intl.NumberFormat(locale === "ar" ? "ar-DZ" : "fr-DZ").format(op.sachetsSown ?? 0)}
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
                    {op.status === "posted" && canCreate && !isCancelled && (
                      <Button
                        size="icon"
                        variant="ghost"
                        className="text-destructive hover:bg-destructive/10 size-7"
                        onClick={() => {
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

      {/* Filling Dialog */}
      <FillingDialog
        open={fillingDialogOpen}
        onOpenChange={setFillingDialogOpen}
        batchId={batch.id}
        fillWeightG={currentSachetType?.fillWeightG ?? null}
        formOptions={formOptions}
        onSuccess={() => void loadBatch()}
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
        onSuccess={() => void loadBatch()}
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

            <div className="space-y-1.5">
              <Label htmlFor="finish-ready-date">
                {t("production.batches.finishDialog.expectedReadyDate")}
              </Label>
              <Input
                id="finish-ready-date"
                type="date"
                value={finishDate}
                onChange={(e) => setFinishDate(e.target.value)}
              />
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
                              count: new Intl.NumberFormat(locale === "ar" ? "ar-DZ" : "fr-DZ").format(o.goodSachets ?? 0),
                            })
                          : t("production.batches.cancelDialog.sowingItem", {
                              date: o.opDate,
                              count: new Intl.NumberFormat(locale === "ar" ? "ar-DZ" : "fr-DZ").format(o.sachetsSown ?? 0),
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
              />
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
              />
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
    </div>
  )
}
