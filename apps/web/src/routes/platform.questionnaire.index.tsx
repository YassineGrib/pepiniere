import { useCallback, useMemo, useState } from "react"
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router"
import { ArchiveIcon, CheckCircle2Icon, ExternalLinkIcon, PlusIcon, SendIcon } from "lucide-react"

import { formatDate  } from "@workspace/i18n"
import type {MessageKey} from "@workspace/i18n";
import { useI18n } from "@workspace/i18n/react"
import { Badge } from "@workspace/ui/components/badge"
import { Button, buttonVariants } from "@workspace/ui/components/button"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"

import { callAction } from "@/lib/call-action"
import {
  createDraftFn,
  listTemplatesFn,
  publishTemplateFn,
  retireTemplateFn
  
} from "@/server/questionnaire-admin"
import type {TemplateSummary} from "@/server/questionnaire-admin";

export const Route = createFileRoute("/platform/questionnaire/")({
  loader: async () => {
    const templates = await listTemplatesFn()
    return { templates }
  },
  component: QuestionnaireVersionsPage,
})

type ToastState = { type: "success" | "error"; message: string } | null

function QuestionnaireVersionsPage() {
  const { templates: initialTemplates } = Route.useLoaderData()
  const { t, locale } = useI18n()
  const navigate = useNavigate()

  const [templates, setTemplates] = useState<TemplateSummary[]>(initialTemplates)
  const [toast, setToast] = useState<ToastState>(null)
  const [pendingAction, setPendingAction] = useState<string | null>(null)

  const showToast = useCallback((type: "success" | "error", message: string) => {
    setToast({ type, message })
    const timer = setTimeout(() => {
      setToast((curr) => (curr?.message === message ? null : curr))
    }, 4000)
    return () => clearTimeout(timer)
  }, [])

  const reload = useCallback(async () => {
    const updated = await listTemplatesFn()
    setTemplates(updated)
  }, [])

  const hasDraft = useMemo(
    () => templates.some((t) => t.status === "draft"),
    [templates]
  )

  const maxPublishedVersion = useMemo(() => {
    const published = templates.filter((t) => t.status === "published")
    if (published.length === 0) return 0
    return Math.max(...published.map((t) => t.version))
  }, [templates])

  const handleCreateDraft = async () => {
    setPendingAction("create-draft")
    const result = await callAction(() => createDraftFn())
    setPendingAction(null)

    if (result.ok) {
      showToast("success", t("platform.toasts.draftCreated"))
      await navigate({
        to: "/platform/questionnaire/$id",
        params: { id: result.data.id },
      })
    } else {
      showToast("error", t(result.error.key as MessageKey))
    }
  }

  const handlePublish = async (id: string) => {
    setPendingAction(`publish-${id}`)
    const result = await callAction(() => publishTemplateFn({ data: { id } }))
    setPendingAction(null)

    if (result.ok) {
      showToast("success", t("platform.toasts.published"))
      await reload()
    } else {
      if (result.error.fieldErrors) {
        showToast("error", t("platform.questionnaire.publishErrors"))
        await navigate({
          to: "/platform/questionnaire/$id",
          params: { id },
        })
      } else {
        showToast("error", t(result.error.key as MessageKey))
      }
    }
  }

  const handleRetire = async (id: string) => {
    setPendingAction(`retire-${id}`)
    const result = await callAction(() => retireTemplateFn({ data: { id } }))
    setPendingAction(null)

    if (result.ok) {
      showToast("success", t("platform.toasts.retired"))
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
            <ArchiveIcon className="size-4 shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            {t("platform.questionnaire.title")}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("platform.questionnaire.subtitle")}
          </p>
        </div>

        <div>
          <Button
            onClick={handleCreateDraft}
            disabled={hasDraft || pendingAction === "create-draft"}
            className="gap-1.5"
          >
            <PlusIcon className="size-4" />
            <span>
              {pendingAction === "create-draft"
                ? t("platform.actions.newDraft") + "..."
                : t("platform.actions.newDraft")}
            </span>
          </Button>
        </div>
      </div>

      {/* Table */}
      <div className="rounded-lg border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-24">
                {t("platform.questionnaire.version")}
              </TableHead>
              <TableHead>{t("platform.questionnaire.templateTitleAr")}</TableHead>
              <TableHead className="w-32">
                {t("platform.questionnaire.status")}
              </TableHead>
              <TableHead className="w-32 text-center">
                {t("platform.questionnaire.questionsCount")}
              </TableHead>
              <TableHead className="w-44">
                {t("platform.questionnaire.publishedAt")}
              </TableHead>
              <TableHead className="w-64 text-end">
                {t("platform.questionnaire.actions")}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {templates.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="h-32 text-center text-muted-foreground">
                  {t("platform.questionnaire.empty")}
                </TableCell>
              </TableRow>
            ) : (
              templates.map((tpl) => {
                const canRetire =
                  tpl.status === "published" && tpl.version < maxPublishedVersion
                const isDraft = tpl.status === "draft"

                return (
                  <TableRow key={tpl.id}>
                    <TableCell className="font-semibold font-mono">
                      v{tpl.version}
                    </TableCell>

                    <TableCell>
                      <div className="flex flex-col">
                        <span className="font-medium">{tpl.titleAr}</span>
                        <span className="text-xs text-muted-foreground">
                          {tpl.titleFr}
                        </span>
                      </div>
                    </TableCell>

                    <TableCell>
                      {tpl.status === "draft" && (
                        <Badge variant="secondary">
                          {t("platform.status.draft")}
                        </Badge>
                      )}
                      {tpl.status === "published" && (
                        <Badge variant="default">
                          {t("platform.status.published")}
                        </Badge>
                      )}
                      {tpl.status === "retired" && (
                        <Badge variant="outline">
                          {t("platform.status.retired")}
                        </Badge>
                      )}
                    </TableCell>

                    <TableCell className="text-center font-mono">
                      {tpl.questionCount}
                    </TableCell>

                    <TableCell className="text-xs text-muted-foreground">
                      {tpl.publishedAt
                        ? formatDate(new Date(tpl.publishedAt), locale)
                        : "—"}
                    </TableCell>

                    <TableCell className="text-end">
                      <div className="inline-flex items-center gap-2">
                        <Link
                          to="/platform/questionnaire/$id"
                          params={{ id: tpl.id }}
                          className={buttonVariants({
                            variant: "outline",
                            size: "sm",
                            className: "gap-1",
                          })}
                        >
                          <ExternalLinkIcon className="size-3.5" />
                          <span>{t("platform.actions.open")}</span>
                        </Link>

                        {isDraft && (
                          <Button
                            variant="default"
                            size="sm"
                            className="gap-1"
                            disabled={pendingAction === `publish-${tpl.id}`}
                            onClick={() => handlePublish(tpl.id)}
                          >
                            <SendIcon className="size-3.5" />
                            <span>{t("platform.actions.publish")}</span>
                          </Button>
                        )}

                        {canRetire && (
                          <Button
                            variant="outline"
                            size="sm"
                            className="gap-1 text-muted-foreground hover:text-foreground"
                            disabled={pendingAction === `retire-${tpl.id}`}
                            onClick={() => handleRetire(tpl.id)}
                          >
                            <ArchiveIcon className="size-3.5" />
                            <span>{t("platform.actions.retire")}</span>
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
