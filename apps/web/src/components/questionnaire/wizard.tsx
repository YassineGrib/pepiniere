import { useState, useTransition } from "react"
import { useNavigate } from "@tanstack/react-router"
import { ArrowLeft, ArrowRight, CheckCircle2, Loader2 } from "lucide-react"

import { valuesEqual } from "@workspace/domain"
import { dirOf  } from "@workspace/i18n"
import type {MessageKey} from "@workspace/i18n";
import { useI18n } from "@workspace/i18n/react"
import { Button } from "@workspace/ui/components/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@workspace/ui/components/card"

import { callAction } from "@/lib/call-action"
import {
  saveSectionAnswersFn
  
  
  
} from "@/server/questionnaire"
import type {Json, QuestionnaireResponseDto, TemplateDetailDto} from "@/server/questionnaire";
import { QuestionField } from "./question-field"

export type WizardProps = {
  template: TemplateDetailDto
  initialResponse: QuestionnaireResponseDto
  initialSectionIndex?: number
  onComplete?: (finalAnswers: Record<string, Json>) => void
  onDoItLater?: () => void
  onResponseUpdated?: (response: QuestionnaireResponseDto) => void
}

function isAnswered(val: unknown): boolean {
  if (val === null || val === undefined) return false
  if (typeof val === "string") return val.trim().length > 0
  if (Array.isArray(val)) return val.length > 0
  return true
}

function findStartingSection(
  template: TemplateDetailDto,
  answers: Record<string, Json>,
  initialIndex?: number
): number {
  if (
    initialIndex !== undefined &&
    initialIndex >= 0 &&
    initialIndex < template.sections.length
  ) {
    return initialIndex
  }

  // 1. Open first section with an unanswered required question
  for (let sIdx = 0; sIdx < template.sections.length; sIdx++) {
    const section = template.sections.at(sIdx)
    if (!section) continue
    for (const q of section.questions) {
      if (!q.required || q.type === "file") continue
      if (!isAnswered(answers[q.key])) {
        return sIdx
      }
    }
  }

  // 2. When no required question is unanswered, open the first section with no answers at all
  for (let sIdx = 0; sIdx < template.sections.length; sIdx++) {
    const section = template.sections.at(sIdx)
    if (!section || section.questions.length === 0) continue
    const hasAnyAnswer = section.questions.some((q) => isAnswered(answers[q.key]))
    if (!hasAnyAnswer) {
      return sIdx
    }
  }

  // 3. Fallback to section 0
  return 0
}

export function QuestionnaireWizard({
  template,
  initialResponse,
  initialSectionIndex,
  onComplete,
  onDoItLater,
  onResponseUpdated,
}: WizardProps) {
  const { t, locale } = useI18n()
  const navigate = useNavigate()
  const isRtl = dirOf(locale) === "rtl"

  const [currentSectionIndex, setCurrentSectionIndex] = useState<number>(() =>
    findStartingSection(template, initialResponse.answers, initialSectionIndex)
  )
  const [answers, setAnswers] = useState<Record<string, Json>>(initialResponse.answers)
  const [savedAnswers, setSavedAnswers] = useState<Record<string, Json>>(initialResponse.answers)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [generalError, setGeneralError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const sections = template.sections
  const currentSection = sections.at(currentSectionIndex) ?? sections.at(0)
  if (!currentSection) return null

  const isLastSection = currentSectionIndex === sections.length - 1

  const isSectionDirty = (secIndex: number = currentSectionIndex): boolean => {
    const sec = sections.at(secIndex)
    if (!sec) return false
    return sec.questions.some((q) => !valuesEqual(answers[q.key], savedAnswers[q.key]))
  }

  const handleFieldChange = (key: string, val: Json) => {
    setAnswers((prev) => ({ ...prev, [key]: val }))
    if (fieldErrors[`answers.${key}`]) {
      setFieldErrors((prev) => {
        const next = { ...prev }
        delete next[`answers.${key}`]
        return next
      })
    }
  }

  const saveCurrentSectionAndProceed = (
    onSuccess: (updatedAnswers: Record<string, Json>) => void
  ) => {
    setGeneralError(null)

    if (!isSectionDirty()) {
      onSuccess(answers)
      return
    }

    const sectionAnswers: Record<string, Json> = {}
    for (const q of currentSection.questions) {
      const val = (answers as Record<string, Json | undefined>)[q.key]
      sectionAnswers[q.key] = val !== undefined ? val : null
    }

    startTransition(async () => {
      const res = await callAction<QuestionnaireResponseDto>(() =>
        saveSectionAnswersFn({
          data: {
            templateId: template.id,
            answers: sectionAnswers,
          },
        })
      )

      if (!res.ok) {
        if (res.error.fieldErrors) {
          setFieldErrors(res.error.fieldErrors)
        } else {
          setGeneralError(res.error.key)
        }
        return
      }

      // Merge ONLY the saved section's keys from the server response into local state
      const mergedAnswers: Record<string, Json> = { ...answers }
      for (const q of currentSection.questions) {
        if (Object.hasOwn(res.data.answers, q.key)) {
          mergedAnswers[q.key] = res.data.answers[q.key]
        }
      }

      setAnswers(mergedAnswers)
      setSavedAnswers((prev) => {
        const next = { ...prev }
        for (const q of currentSection.questions) {
          if (Object.hasOwn(res.data.answers, q.key)) {
            next[q.key] = res.data.answers[q.key]
          }
        }
        return next
      })

      const updatedResponse: QuestionnaireResponseDto = {
        ...res.data,
        answers: mergedAnswers,
      }
      onResponseUpdated?.(updatedResponse)

      // Clear errors for this section
      setFieldErrors((prev) => {
        const next = { ...prev }
        for (const q of currentSection.questions) {
          for (const k of Object.keys(next)) {
            if (k === `answers.${q.key}` || k.startsWith(`answers.${q.key}.`)) {
              delete next[k]
            }
          }
        }
        return next
      })

      onSuccess(mergedAnswers)
    })
  }

  const handlePrevious = () => {
    if (currentSectionIndex > 0) {
      saveCurrentSectionAndProceed(() => {
        setCurrentSectionIndex((prev) => prev - 1)
        setGeneralError(null)
      })
    }
  }

  const handleSelectSection = (targetIdx: number) => {
    if (targetIdx === currentSectionIndex) return
    saveCurrentSectionAndProceed(() => {
      setCurrentSectionIndex(targetIdx)
      setGeneralError(null)
    })
  }

  const handleDoItLater = () => {
    saveCurrentSectionAndProceed(() => {
      if (onDoItLater) {
        onDoItLater()
      } else {
        void navigate({ to: "/dashboard" })
      }
    })
  }

  const handleReviewAndApply = () => {
    saveCurrentSectionAndProceed((updated) => {
      onComplete?.(updated)
    })
  }

  const handleSaveAndContinue = () => {
    if (isLastSection) {
      handleReviewAndApply()
    } else {
      saveCurrentSectionAndProceed(() => {
        setCurrentSectionIndex((prev) => prev + 1)
      })
    }
  }

  const sectionTitle = locale === "ar" ? currentSection.titleAr : currentSection.titleFr
  const sectionDescription =
    locale === "ar" ? currentSection.descriptionAr : currentSection.descriptionFr

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6">
      {/* Stepper Header */}
      <div className="space-y-3">
        <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
          <span>
            {t("questionnaire.stepProgress", {
              current: currentSectionIndex + 1,
              total: sections.length,
            })}
          </span>
          <div className="flex items-center gap-3">
            <span>{Math.round(((currentSectionIndex + 1) / sections.length) * 100)}%</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleReviewAndApply}
              disabled={pending}
              className="gap-1.5 text-xs h-7"
            >
              {pending && <Loader2 className="size-3 animate-spin" />}
              <span>{t("questionnaire.reviewAndApply")}</span>
            </Button>
          </div>
        </div>

        {/* Progress bar */}
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
          <div
            className="h-full bg-primary transition-all duration-300"
            style={{
              width: `${((currentSectionIndex + 1) / sections.length) * 100}%`,
            }}
          />
        </div>

        {/* Stepper Navigation Pills */}
        <div className="flex flex-wrap gap-1.5 pt-1">
          {sections.map((sec, idx) => {
            const isCompleted = sec.questions.every(
              (q) => !q.required || q.type === "file" || isAnswered(answers[q.key])
            )
            const isCurrent = idx === currentSectionIndex
            const secName = locale === "ar" ? sec.titleAr : sec.titleFr

            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => handleSelectSection(idx)}
                disabled={pending}
                className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
                  isCurrent
                    ? "bg-primary text-primary-foreground"
                    : isCompleted
                      ? "bg-primary/10 text-primary hover:bg-primary/20"
                      : "bg-muted text-muted-foreground hover:bg-muted/80"
                }`}
              >
                {isCompleted && !isCurrent ? (
                  <CheckCircle2 className="size-3 text-primary" />
                ) : (
                  <span className="size-3 text-center text-[10px]">{idx + 1}</span>
                )}
                <span className="max-w-28 truncate sm:max-w-40">{secName}</span>
              </button>
            )
          })}
        </div>
      </div>

      {/* Main Section Card */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="text-xl font-bold">{sectionTitle}</CardTitle>
          </div>
          {sectionDescription && (
            <CardDescription className="text-sm">{sectionDescription}</CardDescription>
          )}
        </CardHeader>

        <CardContent className="space-y-6">
          {generalError && (
            <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
              {generalError.startsWith("errors.")
                ? t(generalError as MessageKey)
                : generalError}
            </div>
          )}

          {currentSection.questions.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">
              {t("platform.questionnaire.noQuestions")}
            </p>
          ) : (
            currentSection.questions.map((q) => (
              <div key={q.id} className="border-b pb-5 last:border-b-0 last:pb-0">
                <QuestionField
                  question={q}
                  value={answers[q.key] ?? null}
                  onChange={(val) => handleFieldChange(q.key, val)}
                  fieldErrors={fieldErrors}
                  onUpdateFieldErrors={setFieldErrors}
                />
              </div>
            ))
          )}
        </CardContent>

        <CardFooter className="flex flex-col-reverse gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
          <Button
            type="button"
            variant="ghost"
            onClick={handleDoItLater}
            disabled={pending}
            className="text-xs text-muted-foreground hover:text-foreground"
          >
            {t("questionnaire.doItLater")}
          </Button>

          <div className="flex w-full items-center justify-end gap-2 sm:w-auto">
            <Button
              type="button"
              variant="outline"
              onClick={handlePrevious}
              disabled={currentSectionIndex === 0 || pending}
              className="gap-1 text-xs"
            >
              {isRtl ? <ArrowRight className="size-3.5" /> : <ArrowLeft className="size-3.5" />}
              {t("questionnaire.previous")}
            </Button>

            <Button
              type="button"
              onClick={handleSaveAndContinue}
              disabled={pending}
              className="gap-1 text-xs"
            >
              {pending && <Loader2 className="size-3.5 animate-spin" />}
              {isLastSection
                ? t("questionnaire.reviewAndApply")
                : t("questionnaire.saveAndContinue")}
              {!pending && (
                isRtl ? <ArrowLeft className="size-3.5" /> : <ArrowRight className="size-3.5" />
              )}
            </Button>
          </div>
        </CardFooter>
      </Card>
    </div>
  )
}
