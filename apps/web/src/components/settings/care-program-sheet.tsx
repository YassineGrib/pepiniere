import { useEffect, useMemo, useState  } from "react"
import type {FormEvent} from "react";
import { AlertCircle, Plus, Trash2 } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@workspace/ui/components/select"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@workspace/ui/components/sheet"
import { Switch } from "@workspace/ui/components/switch"
import { Textarea } from "@workspace/ui/components/textarea"
import {
  CARE_METHODS,
  CARE_QUANTITY_UNITS,
  CARE_STEP_TYPES,
  GROWTH_STAGES,
  IRRIGATION_METHODS
  
  
  
  
  
} from "@workspace/domain"
import type {CareMethod, CareQuantityUnit, CareStepType, GrowthStage, IrrigationMethod} from "@workspace/domain";
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { callAction } from "@/lib/call-action"
import {
  saveCareProgram
  
  
} from "@/server/care-programs"
import type {CareProgramDto, ReferenceOption} from "@/server/care-programs";

type StepDraft = {
  id?: string
  type: CareStepType
  startDay: string
  endDay: string
  everyDays: string
  method: CareMethod | ""
  materialId: string
  treatmentProtocolId: string
  quantity: string
  quantityUnit: CareQuantityUnit | ""
  notes: string
}

type CareProgramDraft = {
  name: string
  speciesId: string
  growthStage: GrowthStage
  weatherDependent: boolean
  notes: string
  steps: StepDraft[]
}

const EMPTY: CareProgramDraft = {
  name: "",
  speciesId: "",
  growthStage: "germination",
  weatherDependent: false,
  notes: "",
  steps: [
    {
      type: "irrigation",
      startDay: "0",
      endDay: "",
      everyDays: "",
      method: "",
      materialId: "",
      treatmentProtocolId: "",
      quantity: "",
      quantityUnit: "",
      notes: "",
    },
  ],
}

function formatDecimal(val: number | null | undefined): string {
  if (val === null || val === undefined) return ""
  return String(val).replace(".", ",")
}

function toDraft(row: CareProgramDto): CareProgramDraft {
  const sortedSteps = [...row.steps].sort((a, b) => a.startDay - b.startDay)
  return {
    name: row.name,
    speciesId: row.speciesId ?? "",
    growthStage: row.growthStage,
    weatherDependent: row.weatherDependent,
    notes: row.notes ?? "",
    steps:
      sortedSteps.length > 0
        ? sortedSteps.map((st) => ({
            id: st.id,
            type: st.type,
            startDay: String(st.startDay),
            endDay: st.endDay === null ? "" : String(st.endDay),
            everyDays: st.everyDays === null ? "" : String(st.everyDays),
            method: st.method ?? "",
            materialId: st.materialId ?? "",
            treatmentProtocolId: st.treatmentProtocolId ?? "",
            quantity: formatDecimal(st.quantity),
            quantityUnit: st.quantityUnit ?? "",
            notes: st.notes ?? "",
          }))
        : [
            {
              type: "irrigation",
              startDay: "0",
              endDay: "",
              everyDays: "",
              method: "",
              materialId: "",
              treatmentProtocolId: "",
              quantity: "",
              quantityUnit: "",
              notes: "",
            },
          ],
  }
}

export function CareProgramSheet({
  open,
  editing,
  species,
  materials,
  protocols,
  onOpenChange,
  onSaved,
}: {
  open: boolean
  editing: CareProgramDto | null
  species: ReferenceOption[]
  materials: ReferenceOption[]
  protocols: ReferenceOption[]
  onOpenChange: (open: boolean) => void
  onSaved: () => void
}) {
  const { t, locale } = useI18n()
  const [draft, setDraft] = useState<CareProgramDraft>(EMPTY)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<MessageKey | null>(null)
  const [pending, setPending] = useState(false)

  useEffect(() => {
    if (open) {
      setDraft(editing ? toDraft(editing) : EMPTY)
      setFieldErrors({})
      setFormError(null)
    }
  }, [open, editing])

  const speciesItems = useMemo(() => {
    const allOption = { value: "", label: t("carePrograms.allSpecies") }
    const mapped = species
      .filter((s) => s.active || s.id === editing?.speciesId)
      .map((s) => ({
        value: s.id,
        label: locale === "fr" && s.labelFr ? s.labelFr : s.label,
      }))
    return [allOption, ...mapped]
  }, [species, editing, locale, t])

  const growthStageItems = useMemo(
    () =>
      GROWTH_STAGES.map((stage) => ({
        value: stage,
        label: t(`catalogs.treatment_protocols.options.growthStage.${stage}` as MessageKey),
      })),
    [t]
  )

  const stepTypeItems = useMemo(
    () =>
      CARE_STEP_TYPES.map((type) => ({
        value: type,
        label: t(`carePrograms.stepTypes.${type}` as MessageKey),
      })),
    [t]
  )

  const irrigationMethodItems = useMemo(
    () =>
      IRRIGATION_METHODS.map((method) => ({
        value: method,
        label: t(`carePrograms.methods.${method}` as MessageKey),
      })),
    [t]
  )

  const optionalMethodItems = useMemo(
    () => [
      { value: "", label: "—" },
      ...CARE_METHODS.map((method) => ({
        value: method,
        label: t(`carePrograms.methods.${method}` as MessageKey),
      })),
    ],
    [t]
  )

  const unitItems = useMemo(
    () => [
      { value: "", label: t("catalogs.common.choose") },
      ...CARE_QUANTITY_UNITS.map((unit) => ({
        value: unit,
        label: t(`carePrograms.quantityUnits.${unit}` as MessageKey),
      })),
    ],
    [t]
  )

  const editingMaterialIds = useMemo(
    () =>
      new Set(
        editing?.steps
          .map((st) => st.materialId)
          .filter((id): id is string => Boolean(id)) ?? []
      ),
    [editing]
  )
  const availableMaterials = useMemo(
    () => materials.filter((m) => m.active || editingMaterialIds.has(m.id)),
    [materials, editingMaterialIds]
  )
  const materialItems = useMemo(
    () =>
      availableMaterials.map((m) => ({
        value: m.id,
        label: m.label,
      })),
    [availableMaterials]
  )
  const optionalMaterialItems = useMemo(
    () => [{ value: "", label: t("catalogs.common.choose") }, ...materialItems],
    [materialItems, t]
  )

  const editingProtocolIds = useMemo(
    () =>
      new Set(
        editing?.steps
          .map((st) => st.treatmentProtocolId)
          .filter((id): id is string => Boolean(id)) ?? []
      ),
    [editing]
  )
  const availableProtocols = useMemo(
    () => protocols.filter((p) => p.active || editingProtocolIds.has(p.id)),
    [protocols, editingProtocolIds]
  )
  const protocolItems = useMemo(
    () =>
      availableProtocols.map((p) => ({
        value: p.id,
        label: p.label,
      })),
    [availableProtocols]
  )

  const addStep = () => {
    if (draft.steps.length >= 40) return
    setDraft((d) => ({
      ...d,
      steps: [
        ...d.steps,
        {
          type: "irrigation",
          startDay: "0",
          endDay: "",
          everyDays: "",
          method: "",
          materialId: "",
          treatmentProtocolId: "",
          quantity: "",
          quantityUnit: "",
          notes: "",
        },
      ],
    }))
  }

  const removeStep = (index: number) => {
    setDraft((d) => ({
      ...d,
      steps: d.steps.filter((_, i) => i !== index),
    }))
    // Clear and re-key row-level field errors (Lesson 7)
    setFieldErrors((prev) => {
      const next: Record<string, string> = {}
      for (const [k, v] of Object.entries(prev)) {
        if (k.startsWith("steps.")) {
          const parts = k.split(".")
          const lineIdx = Number(parts[1])
          if (lineIdx === index) {
            continue
          } else if (lineIdx > index) {
            parts[1] = String(lineIdx - 1)
            next[parts.join(".")] = v
          } else {
            next[k] = v
          }
        } else {
          next[k] = v
        }
      }
      return next
    })
  }

  const updateStep = (index: number, patch: Partial<StepDraft>) => {
    setDraft((d) => ({
      ...d,
      steps: d.steps.map((st, i) => {
        if (i !== index) return st
        const updated = { ...st, ...patch }
        if (patch.type && patch.type !== st.type) {
          if (patch.type === "irrigation") {
            if (!IRRIGATION_METHODS.includes(st.method as IrrigationMethod)) {
              updated.method = ""
            }
            updated.materialId = ""
            updated.treatmentProtocolId = ""
          } else if (patch.type === "fertilization") {
            updated.treatmentProtocolId = ""
          } else if (patch.type === "weeding") {
            updated.treatmentProtocolId = ""
          } else if (patch.type === "root_pruning") {
            updated.materialId = ""
            updated.treatmentProtocolId = ""
          }
        }
        return updated
      }),
    }))
  }

  const removedSteps = useMemo(() => {
    if (!editing) return []
    return editing.steps.filter(
      (orig) => orig.id && !draft.steps.some((d) => d.id === orig.id)
    )
  }, [editing, draft.steps])

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setPending(true)
    const payload = {
      name: draft.name,
      speciesId: draft.speciesId || null,
      growthStage: draft.growthStage,
      weatherDependent: draft.weatherDependent,
      notes: draft.notes,
      steps: draft.steps.map((st, i) => ({
        ...(st.id ? { id: st.id } : {}),
        position: i,
        type: st.type,
        startDay: st.startDay,
        endDay: st.endDay || null,
        everyDays: st.everyDays || null,
        method: st.method || null,
        materialId:
          st.type === "fertilization" || st.type === "treatment" || st.type === "weeding"
            ? st.materialId || null
            : null,
        treatmentProtocolId: st.type === "treatment" ? st.treatmentProtocolId || null : null,
        quantity: st.quantity || null,
        quantityUnit: st.quantityUnit || null,
        notes: st.notes || null,
      })),
    }

    const result = await callAction(() =>
      saveCareProgram({
        data: {
          id: editing?.id,
          values: payload,
        },
      })
    )
    setPending(false)

    if (result.ok) {
      onSaved()
      onOpenChange(false)
      return
    }

    const errors = result.error.fieldErrors ?? {}
    setFieldErrors(errors)

    const isStepInUse =
      result.error.key === "errors.carePrograms.stepInUse" ||
      errors.steps === "errors.carePrograms.stepInUse" ||
      Object.values(errors).includes("errors.carePrograms.stepInUse")

    const recognizedKeys = new Set([
      "name",
      "speciesId",
      "growthStage",
      "weatherDependent",
      "notes",
      "steps",
    ])
    const unmatched = Object.keys(errors).some(
      (k) => !recognizedKeys.has(k) && !k.startsWith("steps.")
    )
    setFormError(
      isStepInUse
        ? "errors.carePrograms.stepInUse"
        : !result.error.fieldErrors || unmatched
          ? (result.error.key as MessageKey)
          : null
    )
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex !w-full flex-col sm:!w-[640px] sm:!max-w-[640px]">
        <SheetHeader>
          <SheetTitle>{editing ? t("carePrograms.edit") : t("carePrograms.add")}</SheetTitle>
          <SheetDescription>{t("carePrograms.description")}</SheetDescription>
        </SheetHeader>

        <form id="care-program-form" onSubmit={submit} className="flex-1 space-y-4 overflow-y-auto px-4 pb-4">
          {formError && (
            <p
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
            >
              {t(formError)}
            </p>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="care-program-name">
              {t("carePrograms.fields.name")}
              <span className="text-destructive"> *</span>
            </Label>
            <Input
              id="care-program-name"
              value={draft.name}
              aria-invalid={Boolean(fieldErrors.name)}
              onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
            />
            {fieldErrors.name && (
              <p className="text-xs text-destructive">{t(fieldErrors.name as MessageKey)}</p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="care-program-species">{t("carePrograms.fields.species")}</Label>
              <Select
                items={speciesItems}
                value={draft.speciesId}
                onValueChange={(val) =>
                  setDraft((d) => ({ ...d, speciesId: val ? String(val) : "" }))
                }
              >
                <SelectTrigger
                  id="care-program-species"
                  className="w-full"
                  aria-invalid={Boolean(fieldErrors.speciesId)}
                >
                  <SelectValue placeholder={t("carePrograms.allSpecies")}>
                    {speciesItems.find((o) => o.value === draft.speciesId)?.label ??
                      t("carePrograms.allSpecies")}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {speciesItems.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {fieldErrors.speciesId && (
                <p className="text-xs text-destructive">{t(fieldErrors.speciesId as MessageKey)}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="care-program-growth-stage">
                {t("carePrograms.fields.growthStage")}
                <span className="text-destructive"> *</span>
              </Label>
              <Select
                items={growthStageItems}
                value={draft.growthStage}
                onValueChange={(val) =>
                  val && setDraft((d) => ({ ...d, growthStage: val }))
                }
              >
                <SelectTrigger
                  id="care-program-growth-stage"
                  className="w-full"
                  aria-invalid={Boolean(fieldErrors.growthStage)}
                >
                  <SelectValue>
                    {growthStageItems.find((o) => o.value === draft.growthStage)?.label}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {growthStageItems.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {fieldErrors.growthStage && (
                <p className="text-xs text-destructive">{t(fieldErrors.growthStage as MessageKey)}</p>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between rounded-lg border p-3">
            <div className="space-y-0.5">
              <Label htmlFor="care-program-weather" className="text-sm font-medium">
                {t("carePrograms.fields.weatherDependent")}
              </Label>
              <p className="text-xs text-muted-foreground">{t("carePrograms.weatherDependent")}</p>
            </div>
            <Switch
              id="care-program-weather"
              checked={draft.weatherDependent}
              onCheckedChange={(val) => setDraft((d) => ({ ...d, weatherDependent: val }))}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="care-program-notes">{t("carePrograms.fields.notes")}</Label>
            <Textarea
              id="care-program-notes"
              rows={2}
              value={draft.notes}
              aria-invalid={Boolean(fieldErrors.notes)}
              onChange={(e) => setDraft((d) => ({ ...d, notes: e.target.value }))}
            />
            {fieldErrors.notes && (
              <p className="text-xs text-destructive">{t(fieldErrors.notes as MessageKey)}</p>
            )}
          </div>

          <div className="space-y-3 pt-2">
            <div className="flex items-center justify-between border-b pb-2">
              <Label className="text-sm font-semibold">{t("carePrograms.columns.stepsCount")}</Label>
              <span className="text-xs text-muted-foreground">{draft.steps.length} / 40</span>
            </div>

            {fieldErrors.steps && (
              <p className="text-xs text-destructive">{t(fieldErrors.steps as MessageKey)}</p>
            )}

            {((formError === "errors.carePrograms.stepInUse" ||
              fieldErrors.steps === "errors.carePrograms.stepInUse" ||
              Object.values(fieldErrors).includes("errors.carePrograms.stepInUse")) &&
              removedSteps.length > 0) && (
              <div
                role="alert"
                className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive space-y-1.5"
              >
                <div className="flex items-center gap-2 font-medium">
                  <AlertCircle className="size-4 shrink-0" />
                  <span>{t("errors.carePrograms.stepInUse")}</span>
                </div>
                <div className="ps-6 text-muted-foreground space-y-1">
                  {removedSteps.map((s, idx) => (
                    <div key={s.id ?? idx} className="flex items-center justify-between">
                      <span>
                        {t(`carePrograms.stepTypes.${s.type}` as MessageKey)} — {t("carePrograms.fields.startDay")} {s.startDay}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-3">
              {draft.steps.map((step, index) => {
                const isFertilization = step.type === "fertilization"
                const hasMaterial =
                  isFertilization || step.type === "treatment" || step.type === "weeding"
                const isTreatment = step.type === "treatment"
                const isIrrigation = step.type === "irrigation"

                const stepMethodItems = isIrrigation ? irrigationMethodItems : optionalMethodItems

                const baseMaterialList = isFertilization ? materialItems : optionalMaterialItems
                const rowMaterialItems =
                  step.materialId && !availableMaterials.some((m) => m.id === step.materialId)
                    ? [
                        ...baseMaterialList,
                        {
                          value: step.materialId,
                          label:
                            materials.find((m) => m.id === step.materialId)?.label ??
                            step.materialId,
                        },
                      ]
                    : baseMaterialList

                const rowProtocolItems =
                  step.treatmentProtocolId &&
                  !availableProtocols.some((p) => p.id === step.treatmentProtocolId)
                    ? [
                        ...protocolItems,
                        {
                          value: step.treatmentProtocolId,
                          label:
                            protocols.find((p) => p.id === step.treatmentProtocolId)?.label ??
                            step.treatmentProtocolId,
                        },
                      ]
                    : protocolItems

                return (
                  <div key={index} className="space-y-3 rounded-lg border bg-muted/20 p-3">
                    {fieldErrors[`steps.${index}`] && (
                      <p className="text-xs text-destructive">
                        {t(fieldErrors[`steps.${index}`] as MessageKey) || fieldErrors[`steps.${index}`]}
                      </p>
                    )}
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-muted-foreground">
                        {t("carePrograms.stepTitle", { n: index + 1 })}
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => removeStep(index)}
                        aria-label={t("carePrograms.removeStep")}
                        className="text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="space-y-1">
                        <Label htmlFor={`care-step-type-${index}`}>
                          {t("carePrograms.fields.type")}
                          <span className="text-destructive"> *</span>
                        </Label>
                        <Select
                          items={stepTypeItems}
                          value={step.type}
                          onValueChange={(val) =>
                            val && updateStep(index, { type: val })
                          }
                        >
                          <SelectTrigger
                            id={`care-step-type-${index}`}
                            className="w-full"
                            aria-invalid={Boolean(fieldErrors[`steps.${index}.type`])}
                          >
                            <SelectValue>
                              {stepTypeItems.find((o) => o.value === step.type)?.label}
                            </SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            {stepTypeItems.map((opt) => (
                              <SelectItem key={opt.value} value={opt.value}>
                                {opt.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {fieldErrors[`steps.${index}.type`] && (
                          <p className="text-xs text-destructive">
                            {t(fieldErrors[`steps.${index}.type`] as MessageKey)}
                          </p>
                        )}
                      </div>

                      <div className="space-y-1">
                        <Label htmlFor={`care-step-method-${index}`}>
                          {t("carePrograms.fields.method")}
                          {isIrrigation && <span className="text-destructive"> *</span>}
                        </Label>
                        <Select
                          items={stepMethodItems}
                          value={step.method || null}
                          onValueChange={(val) =>
                            updateStep(index, { method: val || "" })
                          }
                        >
                          <SelectTrigger
                            id={`care-step-method-${index}`}
                            className="w-full"
                            aria-invalid={Boolean(fieldErrors[`steps.${index}.method`])}
                          >
                            <SelectValue placeholder={t("catalogs.common.choose")}>
                              {stepMethodItems.find((o) => o.value === step.method)?.label}
                            </SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            {stepMethodItems.map((opt) => (
                              <SelectItem key={opt.value} value={opt.value}>
                                {opt.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {fieldErrors[`steps.${index}.method`] && (
                          <p className="text-xs text-destructive">
                            {t(fieldErrors[`steps.${index}.method`] as MessageKey)}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div className="space-y-1">
                        <Label htmlFor={`care-step-start-day-${index}`}>
                          {t("carePrograms.fields.startDay")}
                          <span className="text-destructive"> *</span>
                        </Label>
                        <Input
                          id={`care-step-start-day-${index}`}
                          dir="ltr"
                          inputMode="numeric"
                          value={step.startDay}
                          aria-invalid={Boolean(fieldErrors[`steps.${index}.startDay`])}
                          onChange={(e) => updateStep(index, { startDay: e.target.value })}
                        />
                        {fieldErrors[`steps.${index}.startDay`] && (
                          <p className="text-xs text-destructive">
                            {t(fieldErrors[`steps.${index}.startDay`] as MessageKey)}
                          </p>
                        )}
                      </div>

                      <div className="space-y-1">
                        <Label htmlFor={`care-step-end-day-${index}`}>
                          {t("carePrograms.fields.endDay")}
                        </Label>
                        <Input
                          id={`care-step-end-day-${index}`}
                          dir="ltr"
                          inputMode="numeric"
                          value={step.endDay}
                          aria-invalid={Boolean(fieldErrors[`steps.${index}.endDay`])}
                          onChange={(e) => updateStep(index, { endDay: e.target.value })}
                        />
                        {fieldErrors[`steps.${index}.endDay`] && (
                          <p className="text-xs text-destructive">
                            {t(fieldErrors[`steps.${index}.endDay`] as MessageKey)}
                          </p>
                        )}
                      </div>

                      <div className="space-y-1">
                        <Label htmlFor={`care-step-every-days-${index}`}>
                          {t("carePrograms.fields.everyDays")}
                        </Label>
                        <Input
                          id={`care-step-every-days-${index}`}
                          dir="ltr"
                          inputMode="numeric"
                          value={step.everyDays}
                          aria-invalid={Boolean(fieldErrors[`steps.${index}.everyDays`])}
                          onChange={(e) => updateStep(index, { everyDays: e.target.value })}
                        />
                        {fieldErrors[`steps.${index}.everyDays`] && (
                          <p className="text-xs text-destructive">
                            {t(fieldErrors[`steps.${index}.everyDays`] as MessageKey)}
                          </p>
                        )}
                      </div>
                    </div>

                    {(hasMaterial || isTreatment) && (
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        {hasMaterial && (
                          <div className="space-y-1">
                            <Label htmlFor={`care-step-material-${index}`}>
                              {t("carePrograms.fields.material")}
                              {isFertilization && <span className="text-destructive"> *</span>}
                            </Label>
                            <Select
                              items={rowMaterialItems}
                              value={step.materialId || null}
                              onValueChange={(val) =>
                                updateStep(index, { materialId: val ? String(val) : "" })
                              }
                            >
                              <SelectTrigger
                                id={`care-step-material-${index}`}
                                className="w-full"
                                aria-invalid={Boolean(fieldErrors[`steps.${index}.materialId`])}
                              >
                                <SelectValue placeholder={t("catalogs.common.choose")}>
                                  {rowMaterialItems.find((o) => o.value === step.materialId)?.label}
                                </SelectValue>
                              </SelectTrigger>
                              <SelectContent>
                                {rowMaterialItems.map((opt) => (
                                  <SelectItem key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            {fieldErrors[`steps.${index}.materialId`] && (
                              <p className="text-xs text-destructive">
                                {t(fieldErrors[`steps.${index}.materialId`] as MessageKey)}
                              </p>
                            )}
                          </div>
                        )}

                        {isTreatment && (
                          <div className="space-y-1">
                            <Label htmlFor={`care-step-protocol-${index}`}>
                              {t("carePrograms.fields.protocol")}
                              <span className="text-destructive"> *</span>
                            </Label>
                            <Select
                              items={rowProtocolItems}
                              value={step.treatmentProtocolId || null}
                              onValueChange={(val) =>
                                updateStep(index, {
                                  treatmentProtocolId: val ? String(val) : "",
                                })
                              }
                            >
                              <SelectTrigger
                                id={`care-step-protocol-${index}`}
                                className="w-full"
                                aria-invalid={Boolean(
                                  fieldErrors[`steps.${index}.treatmentProtocolId`]
                                )}
                              >
                                <SelectValue placeholder={t("catalogs.common.choose")}>
                                  {
                                    rowProtocolItems.find(
                                      (o) => o.value === step.treatmentProtocolId
                                    )?.label
                                  }
                                </SelectValue>
                              </SelectTrigger>
                              <SelectContent>
                                {rowProtocolItems.map((opt) => (
                                  <SelectItem key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            {fieldErrors[`steps.${index}.treatmentProtocolId`] && (
                              <p className="text-xs text-destructive">
                                {t(
                                  fieldErrors[`steps.${index}.treatmentProtocolId`] as MessageKey
                                )}
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="space-y-1">
                        <Label htmlFor={`care-step-quantity-${index}`}>
                          {t("carePrograms.fields.quantity")}
                        </Label>
                        <Input
                          id={`care-step-quantity-${index}`}
                          dir="ltr"
                          inputMode="decimal"
                          value={step.quantity}
                          aria-invalid={Boolean(fieldErrors[`steps.${index}.quantity`])}
                          onChange={(e) => updateStep(index, { quantity: e.target.value })}
                        />
                        {fieldErrors[`steps.${index}.quantity`] && (
                          <p className="text-xs text-destructive">
                            {t(fieldErrors[`steps.${index}.quantity`] as MessageKey)}
                          </p>
                        )}
                      </div>

                      <div className="space-y-1">
                        <Label htmlFor={`care-step-unit-${index}`}>
                          {t("carePrograms.fields.quantityUnit")}
                        </Label>
                        <Select
                          items={unitItems}
                          value={step.quantityUnit || null}
                          onValueChange={(val) =>
                            updateStep(index, {
                              quantityUnit: val || "",
                            })
                          }
                        >
                          <SelectTrigger
                            id={`care-step-unit-${index}`}
                            className="w-full"
                            aria-invalid={Boolean(fieldErrors[`steps.${index}.quantityUnit`])}
                          >
                            <SelectValue placeholder={t("catalogs.common.choose")}>
                              {unitItems.find((o) => o.value === step.quantityUnit)?.label}
                            </SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            {unitItems.map((opt) => (
                              <SelectItem key={opt.value} value={opt.value}>
                                {opt.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {fieldErrors[`steps.${index}.quantityUnit`] && (
                          <p className="text-xs text-destructive">
                            {t(fieldErrors[`steps.${index}.quantityUnit`] as MessageKey)}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <Label htmlFor={`care-step-notes-${index}`}>
                        {t("carePrograms.fields.notes")}
                      </Label>
                      <Input
                        id={`care-step-notes-${index}`}
                        value={step.notes}
                        aria-invalid={Boolean(fieldErrors[`steps.${index}.notes`])}
                        onChange={(e) => updateStep(index, { notes: e.target.value })}
                      />
                      {fieldErrors[`steps.${index}.notes`] && (
                        <p className="text-xs text-destructive">
                          {t(fieldErrors[`steps.${index}.notes`] as MessageKey)}
                        </p>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>

            <div className="flex items-center justify-between pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={draft.steps.length >= 40}
                onClick={addStep}
              >
                <Plus className="size-4" />
                {t("carePrograms.addStep")}
              </Button>
            </div>
          </div>
        </form>

        <SheetFooter className="flex-row justify-end gap-2 border-t">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t("carePrograms.cancel")}
          </Button>
          <Button type="submit" form="care-program-form" disabled={pending}>
            {t("carePrograms.save")}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}
