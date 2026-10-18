import { useMemo } from "react"
import { AlertCircle } from "lucide-react"

import type { QuestionOption } from "@workspace/domain"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"
import { Checkbox } from "@workspace/ui/components/checkbox"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import { Textarea } from "@workspace/ui/components/textarea"

import type { Json, QuestionDetailDto } from "@/server/questionnaire"
import { RepeaterField } from "./repeater-field"

export type QuestionFieldProps = {
  question: QuestionDetailDto
  value?: Json
  onChange: (value: Json) => void
  fieldErrors?: Record<string, string>
  onUpdateFieldErrors?: (updater: (prev: Record<string, string>) => Record<string, string>) => void
}

function formatNumberDisplay(val?: Json): string {
  if (val === null || val === undefined || val === "") return ""
  return String(val).replace(".", ",")
}

export function QuestionField({
  question,
  value,
  onChange,
  fieldErrors = {},
  onUpdateFieldErrors,
}: QuestionFieldProps) {
  const { t, locale } = useI18n()

  const label = locale === "ar" ? question.labelAr : question.labelFr
  const help = locale === "ar" ? (question.helpAr ?? question.helpFr) : (question.helpFr ?? question.helpAr)

  const errorKey = `answers.${question.key}`
  const errorMessage = fieldErrors[errorKey]

  const choiceItems = useMemo(
    () =>
      (question.options ?? []).map((opt: QuestionOption) => ({
        value: opt.value,
        label: locale === "ar" ? opt.labelAr : opt.labelFr,
      })),
    [question.options, locale]
  )

  const selectedMultiChoice: string[] = useMemo(() => {
    if (Array.isArray(value)) {
      return value.filter((v): v is string => typeof v === "string")
    }
    return []
  }, [value])

  const handleMultiChoiceToggle = (optionValue: string, checked: boolean) => {
    let next: string[]
    if (checked) {
      next = [...selectedMultiChoice, optionValue]
    } else {
      next = selectedMultiChoice.filter((v) => v !== optionValue)
    }
    onChange(next)
  }

  return (
    <div className="space-y-2">
      <div className="space-y-1">
        <Label htmlFor={`q-${question.key}`} className="text-sm font-medium">
          {label}
          {question.required && question.type !== "file" && (
            <span className="text-destructive font-bold"> *</span>
          )}
        </Label>
        {help && <p className="text-xs text-muted-foreground">{help}</p>}
      </div>

      {question.type === "text" && (
        <Input
          id={`q-${question.key}`}
          value={value !== undefined && value !== null ? String(value) : ""}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={Boolean(errorMessage)}
          className="w-full"
        />
      )}

      {question.type === "long_text" && (
        <Textarea
          id={`q-${question.key}`}
          rows={3}
          value={value !== undefined && value !== null ? String(value) : ""}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={Boolean(errorMessage)}
          className="w-full"
        />
      )}

      {question.type === "number" && (
        <div className="flex items-center gap-2">
          <Input
            id={`q-${question.key}`}
            dir="ltr"
            value={formatNumberDisplay(value)}
            onChange={(e) => onChange(e.target.value)}
            aria-invalid={Boolean(errorMessage)}
            className="w-full max-w-xs"
          />
          {question.unit && (
            <span className="text-xs font-medium text-muted-foreground">{question.unit}</span>
          )}
        </div>
      )}

      {question.type === "choice" && (
        <Select
          items={choiceItems}
          value={typeof value === "string" ? value : ""}
          onValueChange={(val) => onChange(val || null)}
        >
          <SelectTrigger
            id={`q-${question.key}`}
            className="w-full"
            aria-invalid={Boolean(errorMessage)}
          >
            <SelectValue>
              {choiceItems.find((o) => o.value === value)?.label ||
                t("questionnaire.choosePlaceholder")}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {choiceItems.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                {opt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}

      {question.type === "multi_choice" && (
        <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
          {choiceItems.map((opt) => {
            const isChecked = selectedMultiChoice.includes(opt.value)
            return (
              <label
                key={opt.value}
                className="flex cursor-pointer items-center gap-2.5 rounded-lg border p-2.5 text-xs transition-colors hover:bg-muted/50 has-aria-checked:bg-muted"
                aria-checked={isChecked}
              >
                <Checkbox
                  checked={isChecked}
                  onCheckedChange={(checked) =>
                    handleMultiChoiceToggle(opt.value, Boolean(checked))
                  }
                />
                <span className="select-none font-medium">{opt.label}</span>
              </label>
            )
          })}
        </div>
      )}

      {question.type === "boolean" && (
        <div className="inline-flex rounded-lg border bg-muted/40 p-1 text-xs">
          <button
            type="button"
            onClick={() => onChange(true)}
            className={`rounded-md px-3 py-1 font-medium transition-colors ${
              value === true
                ? "bg-primary text-primary-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {t("questionnaire.yes")}
          </button>
          <button
            type="button"
            onClick={() => onChange(false)}
            className={`rounded-md px-3 py-1 font-medium transition-colors ${
              value === false
                ? "bg-primary text-primary-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {t("questionnaire.no")}
          </button>
          <button
            type="button"
            onClick={() => onChange(null)}
            className={`rounded-md px-3 py-1 font-medium transition-colors ${
              value === null || value === undefined
                ? "bg-background text-foreground shadow-xs font-semibold"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {t("questionnaire.notAnswered")}
          </button>
        </div>
      )}

      {question.type === "repeater" && (
        <RepeaterField
          question={question}
          rows={Array.isArray(value) ? (value as Record<string, Json>[]) : []}
          onChange={(newRows) => onChange(newRows)}
          fieldErrors={fieldErrors}
          onUpdateFieldErrors={onUpdateFieldErrors}
        />
      )}

      {question.type === "file" && (
        <div className="flex items-center gap-2 rounded-lg border border-dashed bg-muted/20 p-3 text-xs text-muted-foreground">
          <AlertCircle className="size-4 shrink-0 text-muted-foreground" />
          <span>{t("questionnaire.fileComingSoon")}</span>
        </div>
      )}

      {errorMessage && (
        <p className="text-xs text-destructive">
          {errorMessage.startsWith("errors.")
            ? t(errorMessage as MessageKey)
            : errorMessage}
        </p>
      )}
    </div>
  )
}
