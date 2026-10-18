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
import { Textarea } from "@workspace/ui/components/textarea"

import { callAction } from "@/lib/call-action"
import {
  addSectionFn,
  updateSectionFn
  
} from "@/server/questionnaire-admin"
import type {SectionDetail} from "@/server/questionnaire-admin";

export function SectionDialog({
  open,
  templateId,
  editing,
  onOpenChange,
  onSaved,
}: {
  open: boolean
  templateId: string
  editing: SectionDetail | null
  onOpenChange: (open: boolean) => void
  onSaved: () => void
}) {
  const { t } = useI18n()

  const [titleAr, setTitleAr] = useState("")
  const [titleFr, setTitleFr] = useState("")
  const [descriptionAr, setDescriptionAr] = useState("")
  const [descriptionFr, setDescriptionFr] = useState("")

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<MessageKey | null>(null)
  const [pending, setPending] = useState(false)

  useEffect(() => {
    if (!open) return

    setFieldErrors({})
    setFormError(null)

    if (editing) {
      setTitleAr(editing.titleAr)
      setTitleFr(editing.titleFr)
      setDescriptionAr(editing.descriptionAr ?? "")
      setDescriptionFr(editing.descriptionFr ?? "")
    } else {
      setTitleAr("")
      setTitleFr("")
      setDescriptionAr("")
      setDescriptionFr("")
    }
  }, [open, editing])

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setPending(true)
    setFieldErrors({})
    setFormError(null)

    const payload = {
      titleAr: titleAr.trim(),
      titleFr: titleFr.trim(),
      descriptionAr: descriptionAr.trim() || null,
      descriptionFr: descriptionFr.trim() || null,
    }

    const result = editing
      ? await callAction(() =>
          updateSectionFn({
            data: {
              id: editing.id,
              ...payload,
            },
          })
        )
      : await callAction(() =>
          addSectionFn({
            data: {
              templateId,
              ...payload,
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
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {editing
              ? t("platform.actions.editSection")
              : t("platform.actions.addSection")}
          </DialogTitle>
          <DialogDescription>
            {editing
              ? t("platform.actions.editSection")
              : t("platform.actions.addSection")}
          </DialogDescription>
        </DialogHeader>

        <form id="section-form" onSubmit={submit} className="space-y-4 py-2">
          {formError && (
            <p
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
            >
              {t(formError)}
            </p>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="sec-title-ar">
              {t("platform.questionnaire.sectionTitleAr")}
              <span className="text-destructive"> *</span>
            </Label>
            <Input
              id="sec-title-ar"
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
            <Label htmlFor="sec-title-fr">
              {t("platform.questionnaire.sectionTitleFr")}
              <span className="text-destructive"> *</span>
            </Label>
            <Input
              id="sec-title-fr"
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

          <div className="space-y-1.5">
            <Label htmlFor="sec-desc-ar">
              {t("platform.questionnaire.sectionDescriptionAr")}
            </Label>
            <Textarea
              id="sec-desc-ar"
              dir="rtl"
              rows={2}
              value={descriptionAr}
              aria-invalid={Boolean(fieldErrors.descriptionAr)}
              onChange={(e) => setDescriptionAr(e.target.value)}
            />
            {fieldErrors.descriptionAr && (
              <p className="text-xs text-destructive">
                {t(fieldErrors.descriptionAr as MessageKey)}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="sec-desc-fr">
              {t("platform.questionnaire.sectionDescriptionFr")}
            </Label>
            <Textarea
              id="sec-desc-fr"
              dir="ltr"
              rows={2}
              value={descriptionFr}
              aria-invalid={Boolean(fieldErrors.descriptionFr)}
              onChange={(e) => setDescriptionFr(e.target.value)}
            />
            {fieldErrors.descriptionFr && (
              <p className="text-xs text-destructive">
                {t(fieldErrors.descriptionFr as MessageKey)}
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
          <Button type="submit" form="section-form" disabled={pending}>
            {pending ? t("platform.actions.save") + "..." : t("platform.actions.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
