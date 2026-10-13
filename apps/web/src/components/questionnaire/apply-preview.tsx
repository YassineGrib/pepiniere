import { useEffect, useMemo, useState, useTransition } from "react"
import { Link, useRouter } from "@tanstack/react-router"
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Info,
  Loader2,
  Settings,
  Sparkles,
} from "lucide-react"

import { dirOf, formatNumber, type MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@workspace/ui/components/alert-dialog"
import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@workspace/ui/components/card"

import { callAction } from "@/lib/call-action"
import {
  applyFn,
  previewApplyFn,
  type ApplyPlanDto,
  type PlannedWriteDto,
  type PreviewApplyDataDto,
  type QuestionDetailDto,
  type TemplateDetailDto,
} from "@/server/questionnaire"

export type ApplyPreviewProps = {
  template: TemplateDetailDto
  responseId: string
  onBack?: () => void
  onApplied?: (plan: ApplyPlanDto) => void
}

type ToastState = { type: "success" | "error"; message: string } | null

export function ApplyPreview({
  template,
  responseId,
  onBack,
  onApplied,
}: ApplyPreviewProps) {
  const { t, locale } = useI18n()
  const router = useRouter()
  const isRtl = dirOf(locale) === "rtl"

  const [loading, setLoading] = useState(true)
  const [preview, setPreview] = useState<PreviewApplyDataDto | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [toast, setToast] = useState<ToastState>(null)
  const [applying, startApplyTransition] = useTransition()

  // Map question key to question detail
  const questionMap = useMemo(() => {
    const map = new Map<string, QuestionDetailDto>()
    for (const section of template.sections) {
      for (const q of section.questions) {
        map.set(q.key, q)
      }
    }
    return map
  }, [template])

  const areaQuestion = useMemo(() => {
    for (const section of template.sections) {
      for (const q of section.questions) {
        if (q.binding?.target === "tenant" && q.binding.field === "area") {
          return q
        }
      }
    }
    return null
  }, [template])

  const getQuestionLabel = (key: string): string => {
    const q = questionMap.get(key)
    if (!q) return key
    return locale === "ar" ? q.labelAr : q.labelFr
  }

  const getRejectedFieldLabel = (questionKey: string, field: string): string => {
    const q = questionMap.get(questionKey)
    if (!q || !q.columns) return field

    let colKey: string | undefined
    if (q.binding?.target === "catalog" && q.binding.mode === "rows" && q.binding.fieldMap) {
      for (const [cKey, targetField] of Object.entries(q.binding.fieldMap)) {
        if (targetField === field) {
          colKey = cKey
          break
        }
      }
    }
    if (!colKey) {
      colKey = field
    }

    const col = q.columns.find((c) => c.key === colKey)
    if (col) {
      return locale === "ar" ? col.labelAr : col.labelFr
    }

    return field
  }

  const getCatalogSectionLabel = (catalog: string): string => {
    switch (catalog) {
      case "sachet_types":
        return t("settings.sections.sachetTypes")
      case "tree_species":
        return t("settings.sections.species")
      case "seed_profiles":
        return t("settings.sections.seedProfiles")
      case "materials":
      case "raw_materials":
        return t("settings.sections.materials")
      case "wage_rules":
        return t("settings.sections.wageRules")
      case "locations":
        return t("settings.sections.locations")
      case "quality_criteria":
        return t("settings.sections.qualityCriteria")
      case "treatments":
      case "treatment_protocols":
        return t("settings.sections.treatments")
      case "soil_recipes":
        return t("settings.sections.recipes")
      case "care_programs":
        return t("settings.sections.carePrograms")
      case "price_lists":
        return t("settings.sections.priceLists")
      default:
        return catalog
    }
  }

  const getCatalogSectionParam = (
    catalog: string
  ): "sachet-types" | "species" | "seed-profiles" | "materials" | "wage-rules" | "locations" | "quality-criteria" | "treatments" | "recipes" | "care-programs" | "price-lists" | "policies" => {
    switch (catalog) {
      case "sachet_types":
        return "sachet-types"
      case "tree_species":
        return "species"
      case "seed_profiles":
        return "seed-profiles"
      case "materials":
      case "raw_materials":
        return "materials"
      case "wage_rules":
        return "wage-rules"
      case "locations":
        return "locations"
      case "quality_criteria":
        return "quality-criteria"
      case "treatments":
      case "treatment_protocols":
        return "treatments"
      case "soil_recipes":
        return "recipes"
      case "care_programs":
        return "care-programs"
      case "price_lists":
        return "price-lists"
      default:
        return "policies"
    }
  }

  const loadPreview = async () => {
    setLoading(true)
    setLoadError(null)
    const res = await callAction<PreviewApplyDataDto>(() =>
      previewApplyFn({ data: { responseId } })
    )
    setLoading(false)

    if (res.ok) {
      setPreview(res.data)
    } else {
      setLoadError(res.error.key)
    }
  }

  useEffect(() => {
    void loadPreview()
  }, [responseId])

  const handleApplyConfirm = () => {
    setConfirmOpen(false)
    startApplyTransition(async () => {
      const res = await callAction<ApplyPlanDto>(() =>
        applyFn({ data: { responseId } })
      )
      if (res.ok) {
        setToast({
          type: "success",
          message: t("questionnaire.appliedWithCounts", { count: res.data.writes.length }),
        })
        await router.invalidate()
        onApplied?.(res.data)
      } else {
        const msg = res.error.fieldErrors?.answers ?? res.error.key
        setToast({
          type: "error",
          message: msg.startsWith("errors.") ? t(msg as MessageKey) : msg,
        })
      }
    })
  }

  const formatPolicyValue = (key: string, val: unknown): string => {
    if (val === null || val === undefined) return "—"
    if (typeof val === "boolean") {
      const optKey = `settings.policies.${key}.options.${val}` as MessageKey
      try {
        return t(optKey)
      } catch {
        return val ? t("questionnaire.yes") : t("questionnaire.no")
      }
    }
    if (typeof val === "string") {
      const optKey = `settings.policies.${key}.options.${val}` as MessageKey
      try {
        const trans = t(optKey)
        if (trans && trans !== optKey) return trans
      } catch {
        // fallback
      }
      return val
    }
    if (typeof val === "object" && val !== null) {
      if ("method" in val) {
        const m = String((val as { method: unknown }).method)
        const optKey = `settings.policies.${key}.options.${m}` as MessageKey
        const methodLabel = t(optKey)
        if ("samplePct" in val) {
          return `${methodLabel} (${(val as { samplePct: unknown }).samplePct}%)`
        }
        return methodLabel
      }
      return JSON.stringify(val)
    }
    return String(val)
  }

  if (loading) {
    return (
      <Card className="mx-auto w-full max-w-3xl">
        <CardContent className="flex flex-col items-center justify-center py-16 text-center">
          <Loader2 className="size-8 animate-spin text-primary" />
          <p className="mt-4 text-sm text-muted-foreground">{t("questionnaire.preview.description")}</p>
        </CardContent>
      </Card>
    )
  }

  if (loadError || !preview) {
    return (
      <Card className="mx-auto w-full max-w-3xl">
        <CardContent className="py-10 text-center">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
            <AlertCircle className="size-6" />
          </div>
          <h3 className="mt-3 text-base font-semibold text-destructive">
            {loadError && loadError.startsWith("errors.")
              ? t(loadError as MessageKey)
              : t("errors.unexpected")}
          </h3>
          <Button type="button" variant="outline" size="sm" onClick={loadPreview} className="mt-4">
            {t("questionnaire.retry")}
          </Button>
        </CardContent>
      </Card>
    )
  }

  const { plan, missingRequired, currentPolicies } = preview
  const isBlocked = missingRequired.length > 0

  // Group writes
  const catalogWrites = plan.writes.filter(
    (w): w is Extract<PlannedWriteDto, { kind: "catalogCreate" }> => w.kind === "catalogCreate"
  )
  const policyWrites = plan.writes.filter(
    (w): w is Extract<PlannedWriteDto, { kind: "policy" }> => w.kind === "policy"
  )
  const tenantWrites = plan.writes.filter(
    (w): w is Extract<PlannedWriteDto, { kind: "tenant" }> => w.kind === "tenant"
  )

  // Catalog writes grouped by catalog name
  const catalogGroups = new Map<string, typeof catalogWrites>()
  for (const cw of catalogWrites) {
    const list = catalogGroups.get(cw.catalog) ?? []
    list.push(cw)
    catalogGroups.set(cw.catalog, list)
  }

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6">
      {toast && (
        <div
          className={`flex items-center gap-2 rounded-lg p-3 text-xs ${
            toast.type === "success"
              ? "border border-primary/20 bg-primary/10 text-primary"
              : "border border-destructive/20 bg-destructive/10 text-destructive"
          }`}
        >
          {toast.type === "success" ? (
            <CheckCircle2 className="size-4 shrink-0" />
          ) : (
            <AlertCircle className="size-4 shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Sparkles className="size-5 text-primary" />
            <CardTitle className="text-xl font-bold">{t("questionnaire.preview.title")}</CardTitle>
          </div>
          <CardDescription className="text-sm">
            {t("questionnaire.preview.description")}
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-6">
          {/* Missing Required Warning (Blocks Apply) */}
          {isBlocked && (
            <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-xs text-destructive">
              <div className="flex items-center gap-2 font-semibold">
                <AlertTriangle className="size-4 shrink-0" />
                <span>{t("questionnaire.preview.missingRequired")}</span>
              </div>
              <ul className="mt-2 list-inside list-disc space-y-1 ps-2">
                {missingRequired.map((key) => (
                  <li key={key} className="font-medium">
                    {getQuestionLabel(key)} <span className="font-mono text-[10px]">({key})</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Will Be Created: Catalog items */}
          {catalogWrites.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between border-b pb-2">
                <h4 className="text-sm font-semibold text-foreground">
                  {t("questionnaire.preview.willBeCreated")}
                </h4>
                <Badge variant="secondary" className="text-xs">
                  {catalogWrites.length}
                </Badge>
              </div>

              <div className="space-y-3">
                {Array.from(catalogGroups.entries()).map(([catalogName, writes]) => (
                  <div key={catalogName} className="rounded-lg border p-3">
                    <p className="text-xs font-semibold text-primary">
                      {getCatalogSectionLabel(catalogName)}
                    </p>
                    <ul className="mt-2 space-y-1.5 text-xs">
                      {writes.map((w, idx) => {
                        const vals = w.values
                        let labelText = ""
                        if (catalogName === "sachet_types") {
                          labelText = `${vals.code ?? ""} · ${vals.name ?? ""}`
                          if (vals.fillWeightKg) {
                            labelText += ` (${vals.fillWeightKg} kg)`
                          }
                        } else if (catalogName === "tree_species") {
                          labelText = `${vals.nameAr ?? ""} / ${vals.nameFr ?? ""}`
                        } else {
                          labelText = String(vals.name ?? vals.label ?? vals.nameAr ?? Object.values(vals)[0] ?? "")
                        }

                        return (
                          <li
                            key={idx}
                            className="flex items-center justify-between rounded bg-muted/40 px-2 py-1"
                          >
                            <span>{labelText}</span>
                            <span className="text-[10px] text-muted-foreground">
                              {getQuestionLabel(w.questionKey)}
                            </span>
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Policies that Change */}
          {policyWrites.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between border-b pb-2">
                <h4 className="text-sm font-semibold text-foreground">
                  {t("questionnaire.preview.policiesChange")}
                </h4>
                <Badge variant="secondary" className="text-xs">
                  {policyWrites.length}
                </Badge>
              </div>

              <div className="space-y-2">
                {policyWrites.map((pw) => {
                  const policyLabelKey = `settings.policies.${pw.key}.label` as MessageKey
                  let polLabel = pw.key
                  try {
                    const trans = t(policyLabelKey)
                    if (trans && trans !== policyLabelKey) polLabel = trans
                  } catch {
                    // fallback
                  }

                  const oldValue = currentPolicies ? currentPolicies[pw.key] : null
                  const oldFormatted = formatPolicyValue(pw.key, oldValue)
                  const newFormatted = formatPolicyValue(pw.key, pw.value)

                  return (
                    <div
                      key={pw.key}
                      className="flex flex-col gap-1 rounded-lg border p-3 text-xs sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="space-y-0.5">
                        <p className="font-semibold">{polLabel}</p>
                        <p className="font-mono text-[10px] text-muted-foreground">{pw.key}</p>
                      </div>
                      <div className="flex items-center gap-2 font-mono">
                        <span className="text-muted-foreground line-through">{oldFormatted}</span>
                        <span>→</span>
                        <span className="font-semibold text-primary">{newFormatted}</span>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {/* Nursery Name / Area */}
          {tenantWrites.length > 0 && (
            <div className="space-y-3">
              <h4 className="border-b pb-2 text-sm font-semibold text-foreground">
                {t("questionnaire.preview.nurseryDetails")}
              </h4>
              <div className="space-y-2">
                {tenantWrites.map((tw) => {
                  let label = ""
                  let displayValue = ""
                  if (tw.field === "area") {
                    label = t("questionnaire.area")
                    const unit = areaQuestion?.unit || "ha"
                    const valFormatted =
                      typeof tw.value === "number"
                        ? formatNumber(tw.value, locale)
                        : String(tw.value ?? "")
                    displayValue = `${valFormatted} ${unit}`.trim()
                  } else {
                    label = t("auth.register.nurseryName")
                    displayValue = String(tw.value ?? "")
                  }

                  return (
                    <div
                      key={tw.field}
                      className="flex items-center justify-between rounded-lg border p-3 text-xs"
                    >
                      <span className="font-semibold">{label}</span>
                      <span className="font-mono font-medium text-primary">{displayValue}</span>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {/* Rejected Rows */}
          {plan.rejected.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between border-b pb-2">
                <h4 className="text-sm font-semibold text-destructive">
                  {t("questionnaire.preview.rejectedRows")}
                </h4>
                <Badge variant="destructive" className="text-xs">
                  {plan.rejected.length}
                </Badge>
              </div>

              <div className="space-y-2">
                {plan.rejected.map((rej, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg border border-destructive/20 bg-destructive/5 p-3 text-xs"
                  >
                    <div className="flex items-center justify-between font-semibold">
                      <span>{getQuestionLabel(rej.questionKey)}</span>
                      {rej.row !== undefined && (
                        <span className="text-muted-foreground">
                          {t("questionnaire.preview.rowNumber", { number: rej.row + 1 })}
                        </span>
                      )}
                    </div>
                    <ul className="mt-1.5 space-y-1 text-destructive">
                      {Object.entries(rej.errors).map(([field, errKey]) => (
                        <li key={field} className="flex items-center gap-1.5">
                          <span className="font-medium text-[11px]">
                            {getRejectedFieldLabel(rej.questionKey, field)}:
                          </span>
                          <span>
                            {errKey.startsWith("errors.") ? t(errKey as MessageKey) : errKey}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Enter in Settings (Manual items & Needs completion) */}
          {(plan.manual.length > 0 || plan.needsCompletion.length > 0) && (
            <div className="space-y-3">
              <h4 className="border-b pb-2 text-sm font-semibold text-foreground">
                {t("questionnaire.preview.manualSettings")}
              </h4>
              <div className="space-y-2">
                {plan.manual.map((m, idx) => {
                  const targetLabel = getCatalogSectionLabel(m.catalog)
                  const targetParam = getCatalogSectionParam(m.catalog)

                  return (
                    <div
                      key={`manual-${m.catalog}-${idx}`}
                      className="flex flex-col gap-2 rounded-lg border bg-muted/20 p-3 text-xs sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div>
                        <p className="font-semibold">{getQuestionLabel(m.questionKey)}</p>
                        <p className="text-muted-foreground">{targetLabel}</p>
                      </div>
                      <Link
                        to="/settings/$section"
                        params={{ section: targetParam }}
                        className="inline-flex items-center gap-1.5 text-primary hover:underline"
                      >
                        <Settings className="size-3.5" />
                        <span>{t("questionnaire.preview.enterInSettings")}</span>
                        <ExternalLink className="size-3" />
                      </Link>
                    </div>
                  )
                })}

                {plan.needsCompletion.map((nc, idx) => {
                  const targetLabel = getCatalogSectionLabel(nc.catalog)
                  const targetParam = getCatalogSectionParam(nc.catalog)
                  const valStr =
                    typeof nc.value === "object" && nc.value !== null
                      ? JSON.stringify(nc.value)
                      : String(nc.value ?? "")

                  return (
                    <div
                      key={`needs-${nc.catalog}-${nc.questionKey}-${idx}`}
                      className="flex flex-col gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs sm:flex-row sm:items-start sm:justify-between"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <p className="font-semibold">{getQuestionLabel(nc.questionKey)}</p>
                          <Badge variant="outline" className="text-[10px] text-amber-600 border-amber-300">
                            {targetLabel}
                          </Badge>
                        </div>
                        {valStr && (
                          <p className="font-mono text-muted-foreground">{valStr}</p>
                        )}
                        <ul className="space-y-0.5 text-destructive">
                          {Object.entries(nc.errors).map(([field, errKey]) => (
                            <li key={field} className="flex items-center gap-1">
                              <span className="font-mono text-[10px]">{field}:</span>
                              <span>
                                {errKey.startsWith("errors.") ? t(errKey as MessageKey) : errKey}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                      <Link
                        to="/settings/$section"
                        params={{ section: targetParam }}
                        className="inline-flex items-center gap-1.5 text-primary hover:underline shrink-0 pt-1 sm:pt-0"
                      >
                        <Settings className="size-3.5" />
                        <span>{t("questionnaire.preview.enterInSettings")}</span>
                        <ExternalLink className="size-3" />
                      </Link>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {/* Conflicts Bucket */}
          {plan.conflicts.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between border-b pb-2">
                <div className="space-y-0.5">
                  <h4 className="text-sm font-semibold text-destructive">
                    {t("questionnaire.conflicts")}
                  </h4>
                  <p className="text-xs text-muted-foreground">
                    {t("questionnaire.conflictsDescription")}
                  </p>
                </div>
                <Badge variant="destructive" className="text-xs">
                  {plan.conflicts.length}
                </Badge>
              </div>

              <div className="space-y-2">
                {plan.conflicts.map((c) => {
                  const policyLabelKey = `settings.policies.${c.key}.label` as MessageKey
                  let polLabel = c.key
                  try {
                    const trans = t(policyLabelKey)
                    if (trans && trans !== policyLabelKey) polLabel = trans
                  } catch {
                    // fallback
                  }

                  return (
                    <div
                      key={`conflict-${c.key}`}
                      className="rounded-lg border border-destructive/20 bg-destructive/5 p-3 text-xs"
                    >
                      <div className="flex items-center justify-between font-semibold">
                        <span>{polLabel}</span>
                        <span className="font-mono text-[10px] text-muted-foreground">{c.key}</span>
                      </div>
                      <div className="mt-2 space-y-1.5">
                        {c.questionKeys.map((qKey, qIdx) => {
                          const val = c.values[qIdx]
                          const formattedVal = formatPolicyValue(c.key, val)
                          return (
                            <div
                              key={`conflict-row-${c.key}-${qKey}-${qIdx}`}
                              className="flex items-center justify-between rounded bg-background/50 px-2 py-1"
                            >
                              <span className="text-muted-foreground">{getQuestionLabel(qKey)}</span>
                              <span className="font-medium text-destructive">{formattedVal}</span>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {/* Notes (Unbound Answers) */}
          {plan.notes.length > 0 && (
            <div className="space-y-3">
              <h4 className="border-b pb-2 text-sm font-semibold text-foreground">
                {t("questionnaire.preview.notes")}
              </h4>
              <div className="space-y-2">
                {plan.notes.map((note, idx) => (
                  <div key={idx} className="rounded-lg border bg-muted/20 p-3 text-xs">
                    <p className="font-semibold text-muted-foreground">
                      {getQuestionLabel(note.questionKey)}
                    </p>
                    <p className="mt-1 font-medium text-foreground">
                      {typeof note.value === "object"
                        ? JSON.stringify(note.value)
                        : String(note.value)}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Unchanged items count */}
          {plan.unchanged.length > 0 && (
            <div className="flex items-center gap-2 rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
              <Info className="size-4 shrink-0 text-muted-foreground" />
              <span>{t("questionnaire.preview.unchanged", { count: plan.unchanged.length })}</span>
            </div>
          )}
        </CardContent>

        <CardFooter className="flex items-center justify-between border-t pt-4">
          {onBack ? (
            <Button
              type="button"
              variant="outline"
              onClick={onBack}
              disabled={applying}
              className="gap-1 text-xs"
            >
              {isRtl ? <ArrowRight className="size-3.5" /> : <ArrowLeft className="size-3.5" />}
              {t("questionnaire.preview.backToQuestions")}
            </Button>
          ) : <div />}

          <Button
            type="button"
            onClick={() => setConfirmOpen(true)}
            disabled={isBlocked || applying}
            className="gap-1.5 text-xs"
          >
            {applying ? (
              <>
                <Loader2 className="size-3.5 animate-spin" />
                {t("questionnaire.preview.applying")}
              </>
            ) : (
              t("questionnaire.preview.applyButton")
            )}
          </Button>
        </CardFooter>
      </Card>

      {/* Confirmation Dialog */}
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("questionnaire.preview.confirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("questionnaire.preview.confirmBody")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={applying}>{t("platform.actions.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={handleApplyConfirm} disabled={applying}>
              {t("questionnaire.preview.applyButton")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
