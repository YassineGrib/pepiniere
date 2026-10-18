import { useCallback, useMemo, useState } from "react"
import { Link, createFileRoute } from "@tanstack/react-router"
import {
  AlertTriangleIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckCircle2Icon,
  ChevronDownIcon,
  ChevronUpIcon,
  Edit3Icon,
  LockIcon,
  PlusIcon,
  SendIcon,
  Trash2Icon,
} from "lucide-react"

import { dirOf  } from "@workspace/i18n"
import type {MessageKey} from "@workspace/i18n";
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
import { Button, buttonVariants } from "@workspace/ui/components/button"

import { QuestionSheet } from "@/components/platform/question-sheet"
import { SectionDialog } from "@/components/platform/section-dialog"
import { TitlesDialog } from "@/components/platform/titles-dialog"
import { callAction } from "@/lib/call-action"
import {
  deleteQuestionFn,
  deleteSectionFn,
  getTemplateFn,
  moveQuestionFn,
  moveSectionFn,
  publishTemplateFn
  
  
  
} from "@/server/questionnaire-admin"
import type {QuestionDetail, SectionDetail, TemplateDetail} from "@/server/questionnaire-admin";

export const Route = createFileRoute("/platform/questionnaire/$id")({
  loader: async ({ params }) => {
    const template = await getTemplateFn({ data: { id: params.id } })
    return { template }
  },
  component: QuestionnaireBuilderPage,
})

type ToastState = { type: "success" | "error"; message: string } | null

type BannerItem = {
  id: string
  sectionId?: string
  questionId?: string
  field?: string
  messageKey: string
}

function QuestionnaireBuilderPage() {
  const { template: initialTemplate } = Route.useLoaderData()
  const { t, locale } = useI18n()
  const isRtl = dirOf(locale) === "rtl"

  const [template, setTemplate] = useState<TemplateDetail>(initialTemplate)
  const isDraft = template.status === "draft"

  const [selectedSectionId, setSelectedSectionId] = useState<string>(
    template.sections[0]?.id ?? ""
  )
  const [sectionErrors, setSectionErrors] = useState<Record<string, Record<string, string> | undefined>>({})
  const [questionErrors, setQuestionErrors] = useState<Record<string, Record<string, string> | undefined>>({})
  const [bannerItems, setBannerItems] = useState<BannerItem[]>([])
  const [toast, setToast] = useState<ToastState>(null)
  const [publishing, setPublishing] = useState(false)

  // Dialog states
  const [titlesOpen, setTitlesOpen] = useState(false)
  const [sectionDialogOpen, setSectionDialogOpen] = useState(false)
  const [editingSection, setEditingSection] = useState<SectionDetail | null>(null)
  const [deletingSection, setDeletingSection] = useState<SectionDetail | null>(null)

  const [questionSheetOpen, setQuestionSheetOpen] = useState(false)
  const [editingQuestion, setEditingQuestion] = useState<QuestionDetail | null>(null)
  const [deletingQuestion, setDeletingQuestion] = useState<QuestionDetail | null>(null)

  const clearAllPublishErrors = useCallback(() => {
    setSectionErrors({})
    setQuestionErrors({})
    setBannerItems([])
  }, [])

  const showToast = useCallback((type: "success" | "error", message: string) => {
    setToast({ type, message })
    const timer = setTimeout(() => {
      setToast((curr) => (curr?.message === message ? null : curr))
    }, 4000)
    return () => clearTimeout(timer)
  }, [])

  const reload = useCallback(async () => {
    const updated = await getTemplateFn({ data: { id: template.id } })
    setTemplate(updated)
  }, [template.id])

  const handleSectionSaved = useCallback(async () => {
    if (!editingSection) {
      clearAllPublishErrors()
    }
    await reload()
  }, [editingSection, clearAllPublishErrors, reload])

  const handleQuestionSaved = useCallback(async () => {
    if (!editingQuestion) {
      clearAllPublishErrors()
    } else {
      const qId = editingQuestion.id
      setQuestionErrors((prev) => {
        const next = { ...prev }
        delete next[qId]
        return next
      })
      setBannerItems((prev) => prev.filter((item) => item.questionId !== qId))
    }
    await reload()
  }, [editingQuestion, clearAllPublishErrors, reload])

  const selectedSectionIndex = useMemo(() => {
    const idx = template.sections.findIndex((s) => s.id === selectedSectionId)
    return idx >= 0 ? idx : 0
  }, [template.sections, selectedSectionId])

  const selectedSection = template.sections.at(selectedSectionIndex) ?? template.sections.at(0)
  const currentSecErrors = selectedSection ? sectionErrors[selectedSection.id] : undefined

  const handlePublish = async () => {
    setPublishing(true)
    const result = await callAction(() =>
      publishTemplateFn({ data: { id: template.id } })
    )
    setPublishing(false)

    if (result.ok) {
      clearAllPublishErrors()
      showToast("success", t("platform.toasts.published"))
      await reload()
    } else {
      if (result.error.fieldErrors) {
        const newSecErrors: Record<string, Record<string, string> | undefined> = {}
        const newQErrors: Record<string, Record<string, string> | undefined> = {}
        const newBanner: BannerItem[] = []

        for (const [rawKey, errVal] of Object.entries(result.error.fieldErrors)) {
          const matchQuestion = rawKey.match(/^sections\.(\d+)\.questions\.(\d+)\.(.+)$/)
          const matchSection = rawKey.match(/^sections\.(\d+)\.(.+)$/)

          if (matchQuestion) {
            const secIdx = Number(matchQuestion[1])
            const qIdx = Number(matchQuestion[2])
            const field = matchQuestion[3]
            const sec = template.sections.at(secIdx)
            const q = sec?.questions.at(qIdx)

            if (sec && q) {
              const qMap = newQErrors[q.id]
              if (!qMap) newQErrors[q.id] = { [field]: errVal }; else qMap[field] = errVal
              newBanner.push({
                id: rawKey,
                sectionId: sec.id,
                questionId: q.id,
                field,
                messageKey: errVal,
              })
              continue
            }
          }

          if (matchSection) {
            const secIdx = Number(matchSection[1])
            const field = matchSection[2]
            const sec = template.sections.at(secIdx)

            if (sec) {
              const sMap = newSecErrors[sec.id]
              if (!sMap) newSecErrors[sec.id] = { [field]: errVal }; else sMap[field] = errVal
              newBanner.push({
                id: rawKey,
                sectionId: sec.id,
                field,
                messageKey: errVal,
              })
              continue
            }
          }

          newBanner.push({
            id: rawKey,
            field: rawKey,
            messageKey: errVal,
          })
        }

        setSectionErrors(newSecErrors)
        setQuestionErrors(newQErrors)
        setBannerItems(newBanner)
        showToast("error", t("platform.questionnaire.publishErrors"))
      } else {
        showToast("error", t(result.error.key as MessageKey))
      }
    }
  }

  const handleMoveSection = async (id: string, direction: "up" | "down") => {
    clearAllPublishErrors()
    const result = await callAction(() =>
      moveSectionFn({ data: { id, direction } })
    )
    if (result.ok) {
      await reload()
    } else {
      showToast("error", t(result.error.key as MessageKey))
    }
  }

  const handleDeleteSectionConfirm = async () => {
    if (!deletingSection) return
    clearAllPublishErrors()
    const targetId = deletingSection.id
    setDeletingSection(null)

    const result = await callAction(() =>
      deleteSectionFn({ data: { id: targetId } })
    )
    if (result.ok) {
      showToast("success", t("platform.toasts.sectionDeleted"))
      await reload()
      if (selectedSectionId === targetId) {
        const remaining = template.sections.filter((s) => s.id !== targetId)
        setSelectedSectionId(remaining[0]?.id ?? "")
      }
    } else {
      showToast("error", t(result.error.key as MessageKey))
    }
  }

  const handleMoveQuestion = async (id: string, direction: "up" | "down") => {
    clearAllPublishErrors()
    const result = await callAction(() =>
      moveQuestionFn({ data: { id, direction } })
    )
    if (result.ok) {
      await reload()
    } else {
      showToast("error", t(result.error.key as MessageKey))
    }
  }

  const handleDeleteQuestionConfirm = async () => {
    if (!deletingQuestion) return
    clearAllPublishErrors()
    const targetId = deletingQuestion.id
    setDeletingQuestion(null)

    const result = await callAction(() =>
      deleteQuestionFn({ data: { id: targetId } })
    )
    if (result.ok) {
      showToast("success", t("platform.toasts.questionDeleted"))
      await reload()
    } else {
      showToast("error", t(result.error.key as MessageKey))
    }
  }

  return (
    <div className="space-y-6">
      {/* Toast Alert */}
      {toast && (
        <div
          role="status"
          className={`flex items-center gap-2 rounded-lg p-3 text-sm transition-all ${
            toast.type === "success"
              ? "border border-primary/30 bg-primary/10 text-primary"
              : "border border-destructive/30 bg-destructive/10 text-destructive"
          }`}
        >
          {toast.type === "success" ? (
            <CheckCircle2Icon className="size-4 shrink-0" />
          ) : (
            <AlertTriangleIcon className="size-4 shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Top Banner for Read-Only versions */}
      {!isDraft && (
        <div className="flex items-center gap-2.5 rounded-lg border border-muted bg-muted/40 p-3.5 text-sm text-muted-foreground">
          <LockIcon className="size-4 shrink-0 text-muted-foreground" />
          <span>{t("platform.questionnaire.readOnlyNotice")}</span>
        </div>
      )}

      {/* Header bar */}
      <div className="flex flex-col gap-4 border-b pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Link
              to="/platform/questionnaire"
              className={buttonVariants({
                variant: "ghost",
                size: "xs",
                className: "gap-1 text-muted-foreground",
              })}
            >
              {isRtl ? <ArrowRightIcon className="size-3" /> : <ArrowLeftIcon className="size-3" />}
              <span>{t("platform.questionnaire.backToList")}</span>
            </Link>
          </div>

          <div className="flex items-center gap-3">
            <h1 className="text-xl font-bold tracking-tight">
              {template.titleAr}
              <span className="mx-2 font-normal text-muted-foreground">/</span>
              <span className="font-medium text-muted-foreground">{template.titleFr}</span>
            </h1>

            <div className="flex items-center gap-2">
              <Badge variant={isDraft ? "secondary" : "default"} className="font-mono">
                v{template.version} · {t(`platform.status.${template.status}` as MessageKey)}
              </Badge>

              {isDraft && (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  onClick={() => setTitlesOpen(true)}
                  title={t("platform.questionnaire.editTitles")}
                >
                  <Edit3Icon className="size-3.5" />
                </Button>
              )}
            </div>
          </div>
        </div>

        {isDraft && (
          <div>
            <Button
              onClick={handlePublish}
              disabled={publishing}
              className="gap-1.5"
            >
              <SendIcon className="size-4" />
              <span>
                {publishing
                  ? t("platform.actions.publish") + "..."
                  : t("platform.actions.publish")}
              </span>
            </Button>
          </div>
        )}
      </div>

      {/* Top Template Validation Error Banner */}
      {bannerItems.length > 0 && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangleIcon className="size-4" />
            <span>{t("platform.questionnaire.publishErrors")}</span>
          </div>
          <ul className="mt-2 list-disc list-inside space-y-1 text-xs">
            {bannerItems.map((item) => {
              const sec = item.sectionId
                ? template.sections.find((s) => s.id === item.sectionId)
                : undefined
              const q = sec && item.questionId
                ? sec.questions.find((qu) => qu.id === item.questionId)
                : undefined

              const msg = t(item.messageKey as MessageKey)

              let text = msg
              if (sec && q) {
                const secTitle =
                  locale === "ar"
                    ? sec.titleAr || sec.titleFr
                    : sec.titleFr || sec.titleAr
                const qLabel =
                  locale === "ar"
                    ? q.labelAr || q.labelFr || q.key
                    : q.labelFr || q.labelAr || q.key
                text = `${secTitle} → ${qLabel}: ${msg}`
              } else if (sec) {
                const secTitle =
                  locale === "ar"
                    ? sec.titleAr || sec.titleFr
                    : sec.titleFr || sec.titleAr
                text = `${secTitle}: ${msg}`
              }

              return <li key={item.id}>{text}</li>
            })}
          </ul>
        </div>
      )}

      {/* 2-Column Builder Layout */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Column: Sections list */}
        <div className="lg:col-span-4 space-y-3">
          <div className="flex items-center justify-between border-b pb-2">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-sm">
                {t("platform.questionnaire.sections")}
              </span>
              <Badge variant="outline" className="font-mono text-xs">
                {template.sections.length}
              </Badge>
            </div>

            {isDraft && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setEditingSection(null)
                  setSectionDialogOpen(true)
                }}
                className="gap-1 h-7 text-xs"
              >
                <PlusIcon className="size-3" />
                <span>{t("platform.actions.addSection")}</span>
              </Button>
            )}
          </div>

          <div className="space-y-1.5 max-h-[calc(100vh-280px)] overflow-y-auto pe-1">
            {template.sections.length === 0 ? (
              <p className="text-sm text-muted-foreground p-4 text-center">
                {t("platform.questionnaire.empty")}
              </p>
            ) : (
              template.sections.map((sec, secIdx) => {
                const isSelected = sec.id === selectedSection?.id
                const sErr = sectionErrors[sec.id]
                const hasSecError = Boolean((sErr && Object.keys(sErr).length > 0) || sec.questions.some((q) => { const qErr = questionErrors[q.id]; return Boolean(qErr && Object.keys(qErr).length > 0) }))



                return (
                  <div
                    key={sec.id}
                    onClick={() => setSelectedSectionId(sec.id)}
                    className={`group relative flex flex-col gap-1 rounded-lg border p-3 cursor-pointer transition-all ${
                      isSelected
                        ? "border-primary bg-primary/5 shadow-xs"
                        : "border-border hover:bg-muted/50"
                    } ${hasSecError ? "border-destructive/60 bg-destructive/5" : ""}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 truncate">
                        <span className="font-mono text-xs text-muted-foreground">
                          #{secIdx + 1}
                        </span>
                        <span className="font-medium text-sm truncate">
                          {sec.titleAr}
                        </span>
                        {hasSecError && (
                          <AlertTriangleIcon className="size-3.5 text-destructive shrink-0" />
                        )}
                      </div>

                      {isDraft && (
                        <div
                          className="flex items-center gap-0.5 opacity-80 group-hover:opacity-100"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            disabled={secIdx === 0}
                            onClick={() => handleMoveSection(sec.id, "up")}
                            title={t("platform.actions.moveUp")}
                          >
                            <ChevronUpIcon className="size-3" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            disabled={secIdx === template.sections.length - 1}
                            onClick={() => handleMoveSection(sec.id, "down")}
                            title={t("platform.actions.moveDown")}
                          >
                            <ChevronDownIcon className="size-3" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            onClick={() => {
                              setEditingSection(sec)
                              setSectionDialogOpen(true)
                            }}
                            title={t("platform.actions.editSection")}
                          >
                            <Edit3Icon className="size-3" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            className="text-destructive hover:bg-destructive/10"
                            onClick={() => setDeletingSection(sec)}
                            title={t("platform.actions.delete")}
                          >
                            <Trash2Icon className="size-3" />
                          </Button>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span className="truncate">{sec.titleFr}</span>
                      <span className="font-mono text-xs shrink-0">
                        {sec.questions.length} q.
                      </span>
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </div>

        {/* Right Column: Questions for selected section */}
        <div className="lg:col-span-8 space-y-4">
          {selectedSection ? (
            <>
              {/* Selected Section Header */}
              <div className="rounded-lg border bg-card p-4 space-y-2">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="text-lg font-semibold tracking-tight">
                      {selectedSection.titleAr}
                      <span className="mx-2 font-normal text-muted-foreground">/</span>
                      <span className="font-medium text-muted-foreground">
                        {selectedSection.titleFr}
                      </span>
                    </h2>
                    {(selectedSection.descriptionAr || selectedSection.descriptionFr) && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        {selectedSection.descriptionAr ?? selectedSection.descriptionFr}
                      </p>
                    )}
                  </div>

                  {isDraft && (
                    <Button
                      onClick={() => {
                        setEditingQuestion(null)
                        setQuestionSheetOpen(true)
                      }}
                      size="sm"
                      className="gap-1.5 shrink-0"
                    >
                      <PlusIcon className="size-4" />
                      <span>{t("platform.actions.addQuestion")}</span>
                    </Button>
                  )}
                </div>

                {/* Section-level errors (e.g. no questions, invalid titles) */}
                {currentSecErrors && Object.keys(currentSecErrors).length > 0 && (

                    <div className="rounded border border-destructive/40 bg-destructive/10 p-2.5 text-xs text-destructive space-y-1">
                      {Object.entries(currentSecErrors).map(
                        ([fieldName, errVal]) => (
                          <div key={fieldName} className="flex items-center gap-1.5">
                            <AlertTriangleIcon className="size-3.5 shrink-0" />
                            <span className="font-mono font-semibold">[{fieldName}]</span>
                            <span>{t(errVal as MessageKey)}</span>
                          </div>
                        )
                      )}
                    </div>
                  )}
              </div>

              {/* Questions list */}
              <div className="space-y-3">
                {selectedSection.questions.length === 0 ? (
                  <div className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">
                    <p className="text-sm">
                      {t("platform.questionnaire.noQuestions")}
                    </p>
                  </div>
                ) : (
                  selectedSection.questions.map((q, qIdx) => {
                    const qErrors = questionErrors[q.id] ?? {}
                    const qErrorEntries = Object.entries(qErrors)

                    return (
                      <div
                        key={q.id}
                        className={`rounded-lg border bg-card p-4 space-y-3 transition-all ${
                          qErrorEntries.length > 0
                            ? "border-destructive bg-destructive/5 shadow-xs"
                            : "border-border"
                        }`}
                      >
                        {/* Question Header: Key, Type, Actions */}
                        <div className="flex items-center justify-between gap-3 border-b pb-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono text-xs font-semibold text-muted-foreground">
                              #{qIdx + 1}
                            </span>
                            <Badge variant="outline" className="font-mono text-xs font-semibold">
                              {q.key}
                            </Badge>
                            <Badge variant="secondary" className="text-xs">
                              {t(`platform.questionTypes.${q.type}` as MessageKey)}
                            </Badge>
                            {q.required && (
                              <Badge variant="destructive" className="text-[10px] px-1.5 py-0">
                                {t("platform.questionSheet.required")}
                              </Badge>
                            )}
                            {q.unit && (
                              <span className="text-xs text-muted-foreground font-mono">
                                [{q.unit}]
                              </span>
                            )}
                          </div>

                          {isDraft && (
                            <div className="flex items-center gap-1">
                              <Button
                                variant="ghost"
                                size="icon-xs"
                                disabled={qIdx === 0}
                                onClick={() => handleMoveQuestion(q.id, "up")}
                                title={t("platform.actions.moveUp")}
                              >
                                <ChevronUpIcon className="size-3.5" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon-xs"
                                disabled={qIdx === selectedSection.questions.length - 1}
                                onClick={() => handleMoveQuestion(q.id, "down")}
                                title={t("platform.actions.moveDown")}
                              >
                                <ChevronDownIcon className="size-3.5" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon-xs"
                                onClick={() => {
                                  setEditingQuestion(q)
                                  setQuestionSheetOpen(true)
                                }}
                                title={t("platform.actions.editQuestion")}
                              >
                                <Edit3Icon className="size-3.5" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon-xs"
                                className="text-destructive hover:bg-destructive/10"
                                onClick={() => setDeletingQuestion(q)}
                                title={t("platform.actions.delete")}
                              >
                                <Trash2Icon className="size-3.5" />
                              </Button>
                            </div>
                          )}
                        </div>

                        {/* Labels */}
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-sm">
                          <div dir="rtl" className="font-medium">
                            {q.labelAr}
                          </div>
                          <div dir="ltr" className="text-muted-foreground">
                            {q.labelFr}
                          </div>
                        </div>

                        {/* Help text */}
                        {(q.helpAr || q.helpFr) && (
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs text-muted-foreground bg-muted/20 p-2 rounded">
                            <div dir="rtl">{q.helpAr}</div>
                            <div dir="ltr">{q.helpFr}</div>
                          </div>
                        )}

                        {/* Options summary */}
                        {q.options && q.options.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {q.options.map((opt) => (
                              <span
                                key={opt.value}
                                className="inline-flex items-center rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground font-mono"
                              >
                                {opt.value}: {opt.labelAr} / {opt.labelFr}
                              </span>
                            ))}
                          </div>
                        )}

                        {/* Columns summary */}
                        {q.columns && q.columns.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {q.columns.map((col) => (
                              <span
                                key={col.key}
                                className="inline-flex items-center rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground font-mono"
                              >
                                {col.key} ({col.type}): {col.labelAr} / {col.labelFr}
                              </span>
                            ))}
                          </div>
                        )}

                        {/* Binding Info */}
                        {q.binding && (
                          <div className="rounded border border-primary/20 bg-primary/5 p-2 text-xs flex items-center gap-2">
                            <span className="font-semibold text-primary">
                              {t("platform.questionSheet.binding")}:
                            </span>
                            <span className="font-mono">
                              {q.binding.target === "policy" && `policy → ${q.binding.key}`}
                              {q.binding.target === "catalog" &&
                                q.binding.mode === "values" &&
                                `catalog → ${q.binding.catalog} (field: ${q.binding.field})`}
                              {q.binding.target === "catalog" &&
                                q.binding.mode === "rows" &&
                                `catalog → ${q.binding.catalog} (rows: ${Object.entries(
                                  q.binding.fieldMap
                                )
                                  .map(([k, v]) => `${k}→${v}`)
                                  .join(", ")})`}
                              {q.binding.target === "tenant" &&
                                `tenant → ${q.binding.field}`}
                            </span>
                          </div>
                        )}

                        {/* Validation Errors for this specific question */}
                        {qErrorEntries.length > 0 && (
                          <div className="rounded border border-destructive/40 bg-destructive/10 p-2.5 text-xs text-destructive space-y-1">
                            {qErrorEntries.map(([fieldName, errVal]) => {
                              return (
                                <div key={fieldName} className="flex items-center gap-1.5">
                                  <AlertTriangleIcon className="size-3.5 shrink-0" />
                                  <span className="font-mono font-semibold">[{fieldName}]</span>
                                  <span>{t(errVal as MessageKey)}</span>
                                </div>
                              )
                            })}
                          </div>
                        )}
                      </div>
                    )
                  })
                )}
              </div>
            </>
          ) : (
            <div className="rounded-lg border border-dashed p-12 text-center text-muted-foreground">
              <p>{t("platform.questionnaire.selectSection")}</p>
            </div>
          )}
        </div>
      </div>

      {/* Titles Dialog */}
      <TitlesDialog
        open={titlesOpen}
        templateId={template.id}
        initialTitleAr={template.titleAr}
        initialTitleFr={template.titleFr}
        onOpenChange={setTitlesOpen}
        onSaved={reload}
      />

      {/* Section Dialog */}
      <SectionDialog
        open={sectionDialogOpen}
        templateId={template.id}
        editing={editingSection}
        onOpenChange={setSectionDialogOpen}
        onSaved={handleSectionSaved}
      />

      {/* Question Sheet */}
      {selectedSection && (
        <QuestionSheet
          open={questionSheetOpen}
          sectionId={selectedSection.id}
          editing={editingQuestion}
          onOpenChange={setQuestionSheetOpen}
          onSaved={handleQuestionSaved}
        />
      )}

      {/* Delete Section Confirm Dialog */}
      <AlertDialog
        open={Boolean(deletingSection)}
        onOpenChange={(open) => !open && setDeletingSection(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("platform.actions.delete")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("platform.questionnaire.deleteSectionConfirm")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("platform.actions.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={handleDeleteSectionConfirm}
            >
              {t("platform.actions.delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Question Confirm Dialog */}
      <AlertDialog
        open={Boolean(deletingQuestion)}
        onOpenChange={(open) => !open && setDeletingQuestion(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("platform.actions.delete")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("platform.questionnaire.deleteQuestionConfirm")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("platform.actions.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={handleDeleteQuestionConfirm}
            >
              {t("platform.actions.delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
