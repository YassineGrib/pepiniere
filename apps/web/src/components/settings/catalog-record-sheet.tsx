import { useEffect, useState  } from "react"
import type {FormEvent} from "react";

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
import type { CatalogSpec, FieldSpec } from "@workspace/domain"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { callAction } from "@/lib/call-action"
import { saveCatalogRecord   } from "@/server/catalogs"
import type {CatalogDto, ReferenceOption} from "@/server/catalogs";

import { fieldLabel, optionLabel, referenceLabel, toDraftValue } from "./catalog-format"

type Draft = Record<string, string | boolean>

function emptyDraft(spec: CatalogSpec): Draft {
  return Object.fromEntries(spec.fields.map((field) => [field.name, field.kind === "boolean" ? false : ""]))
}

export function CatalogRecordSheet({
  spec,
  open,
  editing,
  references,
  onOpenChange,
  onSaved,
}: {
  spec: CatalogSpec
  open: boolean
  editing: CatalogDto | null
  references: Record<string, ReferenceOption[]>
  onOpenChange: (open: boolean) => void
  onSaved: () => void
}) {
  const { t, locale } = useI18n()
  const [draft, setDraft] = useState<Draft>(() => emptyDraft(spec))
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<MessageKey | null>(null)
  const [pending, setPending] = useState(false)

  useEffect(() => {
    if (!open) return
    setDraft(
      editing
        ? Object.fromEntries(spec.fields.map((field) => [field.name, toDraftValue(field, editing[field.name])]))
        : emptyDraft(spec)
    )
    setFieldErrors({})
    setFormError(null)
  }, [open, editing, spec])

  const set = (name: string, value: string | boolean) => setDraft((d) => ({ ...d, [name]: value }))

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setPending(true)
    const result = await callAction(() => saveCatalogRecord({ data: { name: spec.name, id: editing?.id, values: draft } }))
    setPending(false)
    if (result.ok) {
      onSaved()
      onOpenChange(false)
      return
    }
    const errors = result.error.fieldErrors ?? {}
    setFieldErrors(errors)
    const unmatched = Object.keys(errors).some((name) => !spec.fields.some((field) => field.name === name))
    setFormError(!result.error.fieldErrors || unmatched ? (result.error.key as MessageKey) : null)
  }

  const control = (field: FieldSpec) => {
    const id = `catalog-${field.name}`
    const value = draft[field.name]
    if (field.kind === "boolean") {
      return (
        <div className="flex items-center gap-3">
          <Switch id={id} checked={value === true} onCheckedChange={(checked) => set(field.name, checked)} />
          <Label htmlFor={id}>{t(fieldLabel(spec, field))}</Label>
        </div>
      )
    }
    let options: { value: string; label: string }[] | null = null
    if (field.kind === "enum") {
      options = (field.options ?? []).map((option) => ({ value: option, label: t(optionLabel(spec, field, option)) }))
    } else if (field.kind === "reference") {
      // Active records, plus the record's current (possibly deactivated) value.
      const refOptions = (references[field.name] ?? [])
        .filter((option) => option.active || option.id === editing?.[field.name])
        .map((option) => ({ value: option.id, label: referenceLabel(option, locale) }))
      options = field.required
        ? refOptions
        : [{ value: "", label: t(`catalogs.${spec.name}.empty.${field.name}` as MessageKey) }, ...refOptions]
    }
    return (
      <div className="space-y-1.5">
        <Label htmlFor={id}>
          {t(fieldLabel(spec, field))}
          {field.required && <span className="text-destructive"> *</span>}
        </Label>
        {options ? (
          <Select
            value={typeof value === "string" && options.some((o) => o.value === value) ? value : null}
            items={options}
            onValueChange={(next) => set(field.name, next === null ? "" : String(next))}
          >
            <SelectTrigger id={id} className="w-full" aria-invalid={Boolean(fieldErrors[field.name])}>
              <SelectValue placeholder={t("catalogs.common.choose")}>
                {value === "" && options.some((o) => o.value === "")
                  ? options.find((o) => o.value === "")?.label
                  : undefined}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {options.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <Input
            id={id}
            dir={field.ltr || field.kind === "number" || field.kind === "money" ? "ltr" : undefined}
            inputMode={field.kind === "number" || field.kind === "money" ? "decimal" : undefined}
            value={typeof value === "string" ? value : ""}
            aria-invalid={Boolean(fieldErrors[field.name])}
            onChange={(e) => set(field.name, e.target.value)}
          />
        )}
        {fieldErrors[field.name] && <p className="text-xs text-destructive">{t(fieldErrors[field.name] as MessageKey)}</p>}
      </div>
    )
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex !w-full flex-col sm:!w-[500px] sm:!max-w-[500px]">
        <SheetHeader>
          <SheetTitle>
            {editing ? t("catalogs.common.edit") : t("catalogs.common.add")} · {t(`catalogs.${spec.name}.title` as MessageKey)}
          </SheetTitle>
          <SheetDescription>{t(`catalogs.${spec.name}.description` as MessageKey)}</SheetDescription>
        </SheetHeader>

        <form id="catalog-record-form" onSubmit={submit} className="flex-1 space-y-4 overflow-y-auto px-4 pb-4">
          {formError && (
            <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
              {t(formError)}
            </p>
          )}
          {spec.fields.map((field) => (
            <div key={field.name}>{control(field)}</div>
          ))}
        </form>

        <SheetFooter className="flex-row justify-end gap-2 border-t">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t("catalogs.common.cancel")}
          </Button>
          <Button type="submit" form="catalog-record-form" disabled={pending}>
            {t("catalogs.common.save")}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}
