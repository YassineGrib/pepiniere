import { useEffect, useState  } from "react"
import type {FormEvent} from "react";

import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"
import { Button } from "@workspace/ui/components/button"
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

import { callAction } from "@/lib/call-action"
import { updateTemplateTitleFn } from "@/server/questionnaire-admin"

export function TitlesDialog({
  open,
  templateId,
  initialTitleAr,
  initialTitleFr,
  onOpenChange,
  onSaved,
}: {
  open: boolean
  templateId: string
  initialTitleAr: string
  initialTitleFr: string
  onOpenChange: (open: boolean) => void
  onSaved: () => void
}) {
  const { t } = useI18n()

  const [titleAr, setTitleAr] = useState("")
  const [titleFr, setTitleFr] = useState("")

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<MessageKey | null>(null)
  const [pending, setPending] = useState(false)

  useEffect(() => {
    if (!open) return
    setTitleAr(initialTitleAr)
    setTitleFr(initialTitleFr)
    setFieldErrors({})
    setFormError(null)
  }, [open, initialTitleAr, initialTitleFr])

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setPending(true)
    setFieldErrors({})
    setFormError(null)

    const result = await callAction(() =>
      updateTemplateTitleFn({
        data: {
          id: templateId,
          titleAr: titleAr.trim(),
          titleFr: titleFr.trim(),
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
    if (Object.keys(errors).length === 0) {
      setFormError(result.error.key as MessageKey)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("platform.questionnaire.editTitles")}</DialogTitle>
          <DialogDescription>
            {t("platform.questionnaire.editTitles")}
          </DialogDescription>
        </DialogHeader>

        <form id="titles-form" onSubmit={submit} className="space-y-4 py-2">
          {formError && (
            <p
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
            >
              {t(formError)}
            </p>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="tpl-title-ar">
              {t("platform.questionnaire.templateTitleAr")}
              <span className="text-destructive"> *</span>
            </Label>
            <Input
              id="tpl-title-ar"
              dir="rtl"
              value={titleAr}
              aria-invalid={Boolean(fieldErrors.titleAr)}
              onChange={(e) => setTitleAr(e.target.value)}
            />
            {fieldErrors.titleAr && (
              <p className="text-xs text-destructive">
                {t(fieldErrors.titleAr as MessageKey)}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="tpl-title-fr">
              {t("platform.questionnaire.templateTitleFr")}
              <span className="text-destructive"> *</span>
            </Label>
            <Input
              id="tpl-title-fr"
              dir="ltr"
              value={titleFr}
              aria-invalid={Boolean(fieldErrors.titleFr)}
              onChange={(e) => setTitleFr(e.target.value)}
            />
            {fieldErrors.titleFr && (
              <p className="text-xs text-destructive">
                {t(fieldErrors.titleFr as MessageKey)}
              </p>
            )}
          </div>
        </form>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={pending}
          >
            {t("platform.actions.cancel")}
          </Button>
          <Button type="submit" form="titles-form" disabled={pending}>
            {pending ? t("platform.actions.save") + "..." : t("platform.actions.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
