import { useState } from "react"
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router"
import { ClipboardList, LayoutDashboard, Sparkles } from "lucide-react"
import { z } from "zod"

import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"
import { Button } from "@workspace/ui/components/button"

import { LocaleSwitcher } from "@/components/locale-switcher"
import { ApplyPreview } from "@/components/questionnaire/apply-preview"
import { QuestionnaireWizard } from "@/components/questionnaire/wizard"
import { getQuestionnaireFn  } from "@/server/questionnaire"
import type {QuestionnaireData} from "@/server/questionnaire";
import { getViewer } from "@/server/tenant"

const searchSchema = z.object({
  step: z.number().int().min(0).optional(),
})

export const Route = createFileRoute("/onboarding/questionnaire")({
  validateSearch: (search: Record<string, unknown>) => searchSchema.parse(search),
  beforeLoad: async () => {
    const viewer = await getViewer()
    if (viewer.status === "anonymous") throw redirect({ to: "/auth/login" })
    if (viewer.status === "needs-nursery") throw redirect({ to: "/onboarding/nursery" })
    if (!viewer.permissions.includes("settings.manage")) throw redirect({ to: "/dashboard" })
    return { viewer }
  },
  loader: async (): Promise<{ data: QuestionnaireData | null; errorKey: string | null }> => {
    try {
      const data = await getQuestionnaireFn()
      return { data, errorKey: null }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      return { data: null, errorKey: message }
    }
  },
  component: OnboardingQuestionnairePage,
})

function OnboardingQuestionnairePage() {
  const { data: initialData, errorKey } = Route.useLoaderData()
  const { step: requestedStepIndex } = Route.useSearch()
  const { t, locale } = useI18n()
  const navigate = useNavigate()

  const [questionnaireData, setQuestionnaireData] = useState<QuestionnaireData | null>(initialData)
  const [viewMode, setViewMode] = useState<"wizard" | "preview">("wizard")

  if (!questionnaireData) {
    return (
      <main className="relative flex min-h-svh flex-col items-center justify-center bg-background px-6">
        <LocaleSwitcher className="absolute top-6 end-6" />
        <div className="w-full max-w-md rounded-2xl border bg-background p-8 text-center shadow-lg">
          <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-xl bg-muted text-muted-foreground">
            <ClipboardList className="size-6" />
          </div>
          <h2 className="text-lg font-semibold tracking-tight">
            {errorKey && errorKey.startsWith("errors.")
              ? t(errorKey as MessageKey)
              : t("errors.questionnaire.noPublished")}
          </h2>
          <p className="mt-2 text-xs text-muted-foreground">
            {t("questionnaire.subtitle")}
          </p>
          <div className="mt-6 flex justify-center">
            <Button
              type="button"
              onClick={() => void navigate({ to: "/dashboard" })}
              className="gap-2 text-xs"
            >
              <LayoutDashboard className="size-4" />
              {t("nav.dashboard")}
            </Button>
          </div>
        </div>
      </main>
    )
  }

  const { template, response } = questionnaireData

  return (
    <main className="relative min-h-svh bg-background py-10 px-4 sm:px-6">
      <div className="absolute top-6 end-6">
        <LocaleSwitcher />
      </div>

      <div className="mx-auto w-full max-w-4xl space-y-6">
        {/* Header Branding */}
        <div className="text-center space-y-1">
          <div className="inline-flex items-center gap-2 rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">
            <Sparkles className="size-3.5" />
            <span>{t("questionnaire.title")}</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            {locale === "ar" ? template.titleAr : template.titleFr}
          </h1>
          <p className="text-xs text-muted-foreground sm:text-sm">
            {t("questionnaire.subtitle")}
          </p>
        </div>

        {/* View Mode Switching: Wizard vs Apply Preview */}
        {viewMode === "wizard" ? (
          <QuestionnaireWizard
            template={template}
            initialResponse={response}
            initialSectionIndex={requestedStepIndex}
            onComplete={() => setViewMode("preview")}
            onDoItLater={() => void navigate({ to: "/dashboard" })}
            onResponseUpdated={(updated) =>
              setQuestionnaireData((prev) => (prev ? { ...prev, response: updated } : prev))
            }
          />
        ) : (
          <ApplyPreview
            template={template}
            responseId={response.id ?? ""}
            onBack={() => setViewMode("wizard")}
            onApplied={() => {
              void navigate({ to: "/dashboard" })
            }}
          />
        )}
      </div>
    </main>
  )
}
