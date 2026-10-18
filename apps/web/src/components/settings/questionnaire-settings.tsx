import { useEffect, useState } from "react"
import { Link, useNavigate, useRouteContext } from "@tanstack/react-router"
import {
  Calendar,
  CheckCircle2,
  Clock,
  Edit,
  ExternalLink,
  HelpCircle,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Sparkles,
} from "lucide-react"

import type { QuestionOption, RepeaterColumn } from "@workspace/domain"
import { formatDate, formatNumber  } from "@workspace/i18n"
import type {MessageKey} from "@workspace/i18n";
import { useI18n } from "@workspace/i18n/react"
import { Badge } from "@workspace/ui/components/badge"
import { Button, buttonVariants } from "@workspace/ui/components/button"
import { cn } from "cn"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"

import { ApplyPreview } from "@/components/questionnaire/apply-preview"
import {
  getQuestionnaireFn,
  saveSectionAnswersFn
  
  
  
} from "@/server/questionnaire"
import type {Json, QuestionDetailDto, QuestionnaireData} from "@/server/questionnaire";

function isValueEmpty(val: unknown): boolean {
  if (val === null || val === undefined) return true
  if (typeof val === "string") return val.trim().length === 0
  if (Array.isArray(val)) return val.length === 0
  return false
}

export function QuestionnaireSettings() {
  const { t, locale } = useI18n()
  const navigate = useNavigate()
  const { viewer } = useRouteContext({ from: "/_admin" })
  const canManage = viewer.permissions.includes("settings.manage")

  const [loading, setLoading] = useState(true)
  const [data, setData] = useState<QuestionnaireData | null>(null)
  const [errorKey, setErrorKey] = useState<string | null>(null)
  const [reapplyOpen, setReapplyOpen] = useState(false)
  const [upgrading, setUpgrading] = useState(false)
  const [toast, setToast] = useState<{ type: "success" | "error"; message: string } | null>(null)

  const loadData = async () => {
    if (!canManage) {
      setLoading(false)
      return
    }
    setLoading(true)
    setErrorKey(null)
    try {
      const res = await getQuestionnaireFn()
      setData(res)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setErrorKey(msg)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadData()
  }, [canManage])

  if (!canManage) {
    return (
      <Card>
        <CardContent className="py-12 text-center">
          <ShieldAlert className="mx-auto size-10 text-muted-foreground" />
          <h3 className="mt-3 text-base font-semibold">{t("questionnaire.noAccess")}</h3>
          <p className="mt-1 text-xs text-muted-foreground">{t("questionnaire.noAccessDescription")}</p>
        </CardContent>
      </Card>
    )
  }

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="size-8 animate-spin text-primary" />
      </div>
    )
  }

  if (errorKey || !data) {
    return (
      <Card>
        <CardContent className="py-12 text-center">
          <HelpCircle className="mx-auto size-10 text-muted-foreground" />
          <h3 className="mt-3 text-base font-semibold">
            {errorKey && errorKey.startsWith("errors.")
              ? t(errorKey as MessageKey)
              : t("errors.questionnaire.noPublished")}
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">{t("questionnaire.subtitle")}</p>
        </CardContent>
      </Card>
    )
  }

  const { template, response } = data
  const answers = response.answers
  const hasAnswers = Object.keys(answers).length > 0
  const hasResponse = Boolean(response.id)
  const isApplied = response.status === "applied" && Boolean(response.appliedAt)
  const isNewerAvailable =
    data.latestPublishedVersion > data.responseTemplateVersion && Boolean(data.latestTemplate)

  const handleAnswerNewQuestions = async () => {
    if (!data.latestTemplate) return
    setUpgrading(true)
    try {
      const newKeys = new Set(
        data.latestTemplate.sections.flatMap((s) => s.questions.map((q) => q.key))
      )
      const prefilledAnswers: Record<string, Json> = {}
      for (const [k, v] of Object.entries(answers)) {
        if (newKeys.has(k)) {
          prefilledAnswers[k] = v
        }
      }
      await saveSectionAnswersFn({
        data: {
          templateId: data.latestTemplate.id,
          answers: prefilledAnswers,
        },
      })
      void navigate({ to: "/onboarding/questionnaire" })
    } catch (err) {
      console.error("[questionnaire-settings] failed to start newer template response:", err)
    } finally {
      setUpgrading(false)
    }
  }

  const renderAnswerValue = (q: QuestionDetailDto) => {
    const val = answers[q.key]
    if (isValueEmpty(val)) {
      return (
        <span className="text-xs italic text-muted-foreground">
          {t("questionnaire.notAnswered")}
        </span>
      )
    }

    if (q.type === "boolean") {
      return (
        <Badge variant={val ? "default" : "outline"} className="text-xs">
          {val ? t("questionnaire.yes") : t("questionnaire.no")}
        </Badge>
      )
    }

    if (q.type === "choice") {
      const opt = (q.options ?? []).find((o) => o.value === val)
      const optLabel = opt ? (locale === "ar" ? opt.labelAr : opt.labelFr) : String(val)
      return <span className="font-medium">{optLabel}</span>
    }

    if (q.type === "multi_choice" && Array.isArray(val)) {
      return (
        <div className="flex flex-wrap gap-1">
          {val.map((itemVal) => {
            const opt = (q.options ?? []).find((o) => o.value === itemVal)
            const optLabel = opt ? (locale === "ar" ? opt.labelAr : opt.labelFr) : String(itemVal)
            return (
              <Badge key={String(itemVal)} variant="secondary" className="text-xs">
                {optLabel}
              </Badge>
            )
          })}
        </div>
      )
    }

    if (q.type === "number") {
      const numVal = typeof val === "number" ? val : Number(val)
      const formatted = Number.isNaN(numVal) ? String(val) : formatNumber(numVal, locale)
      return (
        <span className="font-mono font-medium">
          {formatted} {q.unit && <span className="text-xs text-muted-foreground">{q.unit}</span>}
        </span>
      )
    }

    if (q.type === "repeater" && Array.isArray(val)) {
      const rows = val as Record<string, Json>[]
      const cols: RepeaterColumn[] = q.columns ?? []

      if (rows.length === 0) {
        return (
          <span className="text-xs italic text-muted-foreground">
            {t("questionnaire.notAnswered")}
          </span>
        )
      }

      return (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10 text-center text-xs">#</TableHead>
                {cols.map((col) => (
                  <TableHead key={col.key} className="text-xs">
                    {locale === "ar" ? col.labelAr : col.labelFr}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row, rIdx) => (
                <TableRow key={rIdx}>
                  <TableCell className="text-center text-xs text-muted-foreground">
                    {rIdx + 1}
                  </TableCell>
                  {cols.map((col) => {
                    const cVal: Json | undefined = row[col.key]
                    let cellDisplay = "—"
                    if (col.type === "boolean") {
                      if (cVal === true) {
                        cellDisplay = t("questionnaire.yes")
                      } else if (cVal === false) {
                        cellDisplay = t("questionnaire.no")
                      } else {
                        cellDisplay = t("questionnaire.notAnswered")
                      }
                    } else if (col.type === "number") {
                      if (cVal !== null && cVal !== "") {
                        const num = typeof cVal === "number" ? cVal : Number(cVal)
                        cellDisplay = Number.isNaN(num) ? String(cVal) : formatNumber(num, locale)
                      }
                    } else if (col.type === "choice") {
                      const opt = (col.options ?? []).find((o: QuestionOption) => o.value === cVal)
                      cellDisplay = opt ? (locale === "ar" ? opt.labelAr : opt.labelFr) : String(cVal ?? "—")
                    } else if (cVal !== null && cVal !== "") {
                      cellDisplay = String(cVal)
                    }
                    return (
                      <TableCell key={col.key} className="text-xs">
                        {cellDisplay}
                      </TableCell>
                    )
                  })}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )
    }

    if (q.type === "file") {
      return (
        <span className="text-xs italic text-muted-foreground">
          {t("questionnaire.fileComingSoon")}
        </span>
      )
    }

    return <span className="text-xs">{String(val)}</span>
  }

  return (
    <div className="space-y-6">
      {/* Toast Alert */}
      {toast && (
        <div
          role="status"
          className={cn(
            "flex items-center justify-between rounded-lg border p-4 text-sm",
            toast.type === "success"
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              : "border-destructive/30 bg-destructive/10 text-destructive"
          )}
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="size-4 shrink-0" />
            <span>{toast.message}</span>
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="h-auto p-1 text-xs"
            onClick={() => setToast(null)}
          >
            ×
          </Button>
        </div>
      )}

      {/* Newer Version Available Card */}
      {isNewerAvailable && (
        <Card className="border-primary/30 bg-primary/5">
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between py-4">
            <div className="flex items-center gap-3">
              <Sparkles className="size-5 text-primary shrink-0" />
              <div>
                <p className="text-sm font-semibold">
                  {t("questionnaire.newerVersionAvailable", {
                    version: data.latestPublishedVersion,
                  })}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t("questionnaire.answerNewQuestions")}
                </p>
              </div>
            </div>
            <Button
              size="sm"
              disabled={upgrading}
              onClick={() => void handleAnswerNewQuestions()}
              className="gap-1.5 shrink-0"
            >
              {upgrading ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Sparkles className="size-3.5" />
              )}
              <span>{t("questionnaire.answerNewQuestions")}</span>
            </Button>
          </CardHeader>
        </Card>
      )}

      {/* Overview Card */}
      <Card>
        <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Sparkles className="size-4 text-primary" />
              <CardTitle className="text-lg font-bold">
                {locale === "ar" ? template.titleAr : template.titleFr}
              </CardTitle>
            </div>
            <CardDescription className="text-xs">
              {t("questionnaire.subtitle")}
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Status Badge */}
            {isApplied && response.appliedAt ? (
              <Badge variant="default" className="gap-1.5 bg-emerald-600 text-xs text-white">
                <CheckCircle2 className="size-3.5" />
                <span>
                  {t("questionnaire.status.applied", {
                    date: formatDate(new Date(response.appliedAt), locale),
                  })}
                </span>
              </Badge>
            ) : hasAnswers ? (
              <Badge variant="secondary" className="gap-1.5 text-xs">
                <Clock className="size-3.5" />
                <span>{t("questionnaire.status.inProgress")}</span>
              </Badge>
            ) : (
              <Badge variant="outline" className="gap-1.5 text-xs text-muted-foreground">
                <Calendar className="size-3.5" />
                <span>{t("questionnaire.status.notStarted")}</span>
              </Badge>
            )}

            <Link
              to="/onboarding/questionnaire"
              className={cn(
                buttonVariants({ variant: "outline", size: "sm" }),
                "gap-1 text-xs"
              )}
            >
              <span>{t("questionnaire.continueAnswering")}</span>
              <ExternalLink className="size-3" />
            </Link>

            {hasResponse && (
              <Button
                size="sm"
                onClick={() => setReapplyOpen(true)}
                className="gap-1.5 text-xs"
              >
                <RefreshCw className="size-3.5" />
                <span>{t("questionnaire.reapply")}</span>
              </Button>
            )}
          </div>
        </CardHeader>
      </Card>

      {/* Answers Grouped by Section */}
      <div className="space-y-4">
        {template.sections.map((section, sIdx) => {
          const sTitle = locale === "ar" ? section.titleAr : section.titleFr
          const sDesc = locale === "ar" ? section.descriptionAr : section.descriptionFr

          return (
            <Card key={section.id}>
              <CardHeader className="flex flex-row items-center justify-between pb-3">
                <div className="space-y-0.5">
                  <CardTitle className="text-base font-semibold">{sTitle}</CardTitle>
                  {sDesc && <CardDescription className="text-xs">{sDesc}</CardDescription>}
                </div>
                <Link
                  to="/onboarding/questionnaire"
                  search={{ step: sIdx }}
                  className={cn(
                    buttonVariants({ variant: "ghost", size: "sm" }),
                    "gap-1 text-xs text-primary"
                  )}
                >
                  <Edit className="size-3.5" />
                  <span>{t("questionnaire.editSection")}</span>
                </Link>
              </CardHeader>

              <CardContent className="divide-y pt-0">
                {section.questions.length === 0 ? (
                  <p className="py-4 text-center text-xs text-muted-foreground">
                    {t("platform.questionnaire.noQuestions")}
                  </p>
                ) : (
                  section.questions.map((q) => {
                    const qLabel = locale === "ar" ? q.labelAr : q.labelFr
                    return (
                      <div
                        key={q.id}
                        className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between"
                      >
                        <div className="space-y-0.5 sm:max-w-sm">
                          <p className="text-xs font-semibold text-foreground">
                            {qLabel}
                            {q.required && q.type !== "file" && (
                              <span className="text-destructive font-bold"> *</span>
                            )}
                          </p>
                          {(q.helpAr || q.helpFr) && (
                            <p className="text-[11px] text-muted-foreground">
                              {locale === "ar" ? q.helpAr : q.helpFr}
                            </p>
                          )}
                        </div>

                        <div className="pt-1 text-end sm:pt-0">{renderAnswerValue(q)}</div>
                      </div>
                    )
                  })
                )}
              </CardContent>
            </Card>
          )
        })}
      </div>

      {/* Re-apply Dialog */}
      <Dialog open={reapplyOpen} onOpenChange={setReapplyOpen}>
        <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("questionnaire.preview.title")}</DialogTitle>
          </DialogHeader>
          <ApplyPreview
            template={template}
            responseId={response.id ?? ""}
            onBack={() => setReapplyOpen(false)}
            onApplied={(plan) => {
              setReapplyOpen(false)
              setToast({
                type: "success",
                message: t("questionnaire.appliedWithCounts", { count: plan.writes.length }),
              })
              void loadData()
            }}
          />
        </DialogContent>
      </Dialog>
    </div>
  )
}
