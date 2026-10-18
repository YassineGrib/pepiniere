import { useEffect, useState  } from "react"
import type {FormEvent} from "react";

import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@workspace/ui/components/sheet"
import { Switch } from "@workspace/ui/components/switch"
import type { SachetTypeInput } from "@workspace/domain"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { callAction } from "@/lib/call-action"
import { saveSachetType  } from "@/server/settings"
import type {SachetTypeDto} from "@/server/settings";

type FieldName = Exclude<keyof SachetTypeInput, "reusable">

const FIELDS: { name: FieldName; label: MessageKey; numeric: boolean; ltr?: boolean }[] = [
  { name: "code", label: "settings.sachetTypes.fields.code", numeric: false, ltr: true },
  { name: "name", label: "settings.sachetTypes.fields.name", numeric: false },
  { name: "lengthCm", label: "settings.sachetTypes.fields.lengthCm", numeric: true },
  { name: "widthCm", label: "settings.sachetTypes.fields.widthCm", numeric: true },
  { name: "thicknessMicron", label: "settings.sachetTypes.fields.thicknessMicron", numeric: true },
  { name: "fillWeightKg", label: "settings.sachetTypes.fields.fillWeightKg", numeric: true },
  { name: "emptyWeightG", label: "settings.sachetTypes.fields.emptyWeightG", numeric: true },
  { name: "drainHoles", label: "settings.sachetTypes.fields.drainHoles", numeric: true },
  { name: "unitPriceDzd", label: "settings.sachetTypes.fields.unitPriceDzd", numeric: true },
]

type Draft = Record<FieldName, string> & { reusable: boolean }

const EMPTY: Draft = {
  code: "",
  name: "",
  lengthCm: "",
  widthCm: "",
  thicknessMicron: "",
  fillWeightKg: "",
  emptyWeightG: "",
  drainHoles: "",
  unitPriceDzd: "",
  reusable: false,
}

/** Stored units → form units (g → kg for the fill weight, centimes → DZD for the price). */
function toDraft(row: SachetTypeDto): Draft {
  const text = (value: number | null) => (value === null ? "" : String(value))
  return {
    code: row.code,
    name: row.name,
    lengthCm: text(row.lengthCm),
    widthCm: text(row.widthCm),
    thicknessMicron: text(row.thicknessMicron),
    fillWeightKg: row.fillWeightG === null ? "" : String(row.fillWeightG / 1000),
    emptyWeightG: text(row.emptyWeightG),
    drainHoles: text(row.drainHoles),
    unitPriceDzd: row.unitPrice === null ? "" : (Number(row.unitPrice) / 100).toFixed(2),
    reusable: row.reusable,
  }
}

export function SachetTypeSheet({
  open,
  editing,
  onOpenChange,
  onSaved,
}: {
  open: boolean
  /** null = create */
  editing: SachetTypeDto | null
  onOpenChange: (open: boolean) => void
  onSaved: () => void
}) {
  const { t } = useI18n()
  const [draft, setDraft] = useState<Draft>(EMPTY)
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

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setPending(true)
    const result = await callAction(() => saveSachetType({ data: { id: editing?.id, values: draft } }))
    setPending(false)
    if (result.ok) {
      onSaved()
      onOpenChange(false)
      return
    }
    const fieldErrors = result.error.fieldErrors ?? {}
    setFieldErrors(fieldErrors)
    // Errors without a matching input (e.g. a shape error under "form") are shown at the top.
    const unmatched = Object.keys(fieldErrors).some((name) => !FIELDS.some((field) => field.name === name))
    setFormError(!result.error.fieldErrors || unmatched ? (result.error.key as MessageKey) : null)
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex !w-full flex-col sm:!w-[500px] sm:!max-w-[500px]">
        <SheetHeader>
          <SheetTitle>{editing ? t("settings.sachetTypes.edit") : t("settings.sachetTypes.add")}</SheetTitle>
          <SheetDescription>{t("settings.sachetTypes.description")}</SheetDescription>
        </SheetHeader>

        <form id="sachet-type-form" onSubmit={submit} className="flex-1 space-y-4 overflow-y-auto px-4 pb-4">
          {formError && (
            <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
              {t(formError)}
            </p>
          )}

          <div className="grid grid-cols-2 gap-4">
            {FIELDS.map((field) => (
              <div key={field.name} className={`space-y-1.5 ${field.name === "name" ? "col-span-2" : ""}`}>
                <Label htmlFor={`sachet-${field.name}`}>{t(field.label)}</Label>
                <Input
                  id={`sachet-${field.name}`}
                  dir={field.ltr || field.numeric ? "ltr" : undefined}
                  inputMode={field.numeric ? "decimal" : undefined}
                  value={draft[field.name]}
                  aria-invalid={Boolean(fieldErrors[field.name])}
                  onChange={(e) => setDraft((d) => ({ ...d, [field.name]: e.target.value }))}
                />
                {fieldErrors[field.name] && (
                  <p className="text-xs text-destructive">{t(fieldErrors[field.name] as MessageKey)}</p>
                )}
              </div>
            ))}
          </div>

          <div className="flex items-center gap-3">
            <Switch
              id="sachet-reusable"
              checked={draft.reusable}
              onCheckedChange={(checked) => setDraft((d) => ({ ...d, reusable: checked }))}
            />
            <Label htmlFor="sachet-reusable">{t("settings.sachetTypes.fields.reusable")}</Label>
          </div>
        </form>

        <SheetFooter className="flex-row justify-end gap-2 border-t">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t("settings.sachetTypes.cancel")}
          </Button>
          <Button type="submit" form="sachet-type-form" disabled={pending}>
            {t("settings.sachetTypes.save")}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}
