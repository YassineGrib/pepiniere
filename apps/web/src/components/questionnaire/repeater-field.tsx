import { useMemo } from "react"
import { Plus, Trash2 } from "lucide-react"

import type { QuestionOption, RepeaterColumn } from "@workspace/domain"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"

import type { Json, QuestionDetailDto } from "@/server/questionnaire"

export type RepeaterFieldProps = {
  question: QuestionDetailDto
  rows: Record<string, Json>[]
  onChange: (rows: Record<string, Json>[]) => void
  fieldErrors?: Record<string, string>
  onUpdateFieldErrors?: (updater: (prev: Record<string, string>) => Record<string, string>) => void
}

function formatNumberDisplay(val?: Json): string {
  if (val === null || val === undefined || val === "") return ""
  return String(val).replace(".", ",")
}

export function RepeaterField({
  question,
  rows,
  onChange,
  fieldErrors = {},
  onUpdateFieldErrors,
}: RepeaterFieldProps) {
  const { t, locale } = useI18n()
  const columns: RepeaterColumn[] = useMemo(() => question.columns ?? [], [question.columns])

  const addRow = () => {
    if (rows.length >= 100) return
    const newRow: Record<string, Json> = {}
    for (const col of columns) {
      if (col.type === "boolean") {
        newRow[col.key] = null
      } else {
        newRow[col.key] = ""
      }
    }
    onChange([...rows, newRow])
  }

  const removeRow = (rIndex: number) => {
    const nextRows = rows.filter((_, idx) => idx !== rIndex)
    onChange(nextRows)

    if (onUpdateFieldErrors) {
      onUpdateFieldErrors((prev) => {
        const prefix = `answers.${question.key}.`
        const next: Record<string, string> = {}
        for (const [k, v] of Object.entries(prev)) {
          if (!k.startsWith(prefix)) {
            next[k] = v
            continue
          }
          const rest = k.slice(prefix.length)
          const parts = rest.split(".")
          const rNum = Number(parts[0])
          if (Number.isNaN(rNum)) {
            next[k] = v
          } else if (rNum < rIndex) {
            next[k] = v
          } else if (rNum > rIndex) {
            const rekeyed = [rNum - 1, ...parts.slice(1)].join(".")
            next[`${prefix}${rekeyed}`] = v
          }
          // if rNum === rIndex, it is dropped, clearing that row's errors
        }
        return next
      })
    }
  }

  const updateCell = (rIndex: number, colKey: string, val: Json) => {
    const nextRows = rows.map((r, idx) => {
      if (idx !== rIndex) return r
      return { ...r, [colKey]: val }
    })
    onChange(nextRows)

    // Clear specific cell error when modified
    if (onUpdateFieldErrors) {
      const errKey = `answers.${question.key}.${rIndex}.${colKey}`
      if (fieldErrors[errKey]) {
        onUpdateFieldErrors((prev) => {
          const next = { ...prev }
          delete next[errKey]
          return next
        })
      }
    }
  }

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-12 text-center text-xs">#</TableHead>
              {columns.map((col) => {
                const colLabel = locale === "ar" ? col.labelAr : col.labelFr
                return (
                  <TableHead key={col.key} className="min-w-32 text-xs font-semibold">
                    {colLabel}
                  </TableHead>
                )
              })}
              <TableHead className="w-12" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={columns.length + 2}
                  className="py-6 text-center text-xs text-muted-foreground"
                >
                  {t("questionnaire.notAnswered")}
                </TableCell>
              </TableRow>
            ) : (
              rows.map((row: Record<string, Json | undefined>, rIndex) => {
                const rowErrorKey = `answers.${question.key}.${rIndex}`
                const rowErrorMessage = fieldErrors[rowErrorKey]

                return (
                  <TableRow key={rIndex} className="align-top">
                    <TableCell className="pt-3 text-center text-xs text-muted-foreground">
                      {rIndex + 1}
                    </TableCell>
                    {columns.map((col) => {
                      const cellErrorKey = `answers.${question.key}.${rIndex}.${col.key}`
                      const cellErrorMessage = fieldErrors[cellErrorKey]
                      const cellValue: Json | undefined = row[col.key]

                      return (
                        <TableCell key={col.key} className="p-2">
                          {col.type === "text" && (
                            <Input
                              value={
                                cellValue !== undefined && cellValue !== null
                                  ? String(cellValue)
                                  : ""
                              }
                              onChange={(e) => updateCell(rIndex, col.key, e.target.value)}
                              className="h-8 text-xs"
                              aria-invalid={Boolean(cellErrorMessage)}
                            />
                          )}

                          {col.type === "number" && (
                            <Input
                              dir="ltr"
                              value={formatNumberDisplay(cellValue)}
                              onChange={(e) => updateCell(rIndex, col.key, e.target.value)}
                              className="h-8 text-xs"
                              aria-invalid={Boolean(cellErrorMessage)}
                            />
                          )}

                          {col.type === "choice" && (
                            (() => {
                              const opts = (col.options ?? []).map((o: QuestionOption) => ({
                                value: o.value,
                                label: locale === "ar" ? o.labelAr : o.labelFr,
                              }))
                              const currentVal =
                                typeof cellValue === "string" ? cellValue : ""
                              const currentOpt = opts.find((o: { value: string; label: string }) => o.value === currentVal)

                              return (
                                <Select
                                  items={opts}
                                  value={currentVal}
                                  onValueChange={(val) => updateCell(rIndex, col.key, val || null)}
                                >
                                  <SelectTrigger
                                    className="h-8 w-full text-xs"
                                    aria-invalid={Boolean(cellErrorMessage)}
                                  >
                                    <SelectValue>
                                      {currentOpt?.label || t("questionnaire.choosePlaceholder")}
                                    </SelectValue>
                                  </SelectTrigger>
                                  <SelectContent>
                                    {opts.map((opt: { value: string; label: string }) => (
                                      <SelectItem key={opt.value} value={opt.value}>
                                        {opt.label}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              )
                            })()
                          )}

                          {col.type === "boolean" && (
                            <div className="inline-flex rounded border bg-muted/30 p-0.5 text-[11px]">
                              <button
                                type="button"
                                onClick={() => updateCell(rIndex, col.key, true)}
                                className={`rounded px-1.5 py-0.5 font-medium transition-colors ${
                                  cellValue === true
                                    ? "bg-primary text-primary-foreground shadow-xs"
                                    : "text-muted-foreground hover:text-foreground"
                                }`}
                              >
                                {t("questionnaire.yes")}
                              </button>
                              <button
                                type="button"
                                onClick={() => updateCell(rIndex, col.key, false)}
                                className={`rounded px-1.5 py-0.5 font-medium transition-colors ${
                                  cellValue === false
                                    ? "bg-primary text-primary-foreground shadow-xs"
                                    : "text-muted-foreground hover:text-foreground"
                                }`}
                              >
                                {t("questionnaire.no")}
                              </button>
                              <button
                                type="button"
                                onClick={() => updateCell(rIndex, col.key, null)}
                                className={`rounded px-1.5 py-0.5 font-medium transition-colors ${
                                  cellValue === null || cellValue === undefined || cellValue === ""
                                    ? "bg-background text-foreground shadow-xs font-semibold"
                                    : "text-muted-foreground hover:text-foreground"
                                }`}
                              >
                                {t("questionnaire.notAnswered")}
                              </button>
                            </div>
                          )}

                          {cellErrorMessage && (
                            <p className="mt-1 text-xs text-destructive">
                              {cellErrorMessage.startsWith("errors.")
                                ? t(cellErrorMessage as MessageKey)
                                : cellErrorMessage}
                            </p>
                          )}
                        </TableCell>
                      )
                    })}
                    <TableCell className="pt-2 text-center">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        onClick={() => removeRow(rIndex)}
                        title={t("questionnaire.removeRow")}
                        className="text-destructive hover:bg-destructive/10"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                      {rowErrorMessage && (
                        <p className="mt-1 text-xs text-destructive">
                          {rowErrorMessage.startsWith("errors.")
                            ? t(rowErrorMessage as MessageKey)
                            : rowErrorMessage}
                        </p>
                      )}
                    </TableCell>
                  </TableRow>
                )
              })
            )}
          </TableBody>
        </Table>
      </div>

      <div className="flex items-center justify-between">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={addRow}
          disabled={rows.length >= 100}
          className="gap-1.5 text-xs"
        >
          <Plus className="size-3.5" />
          {t("questionnaire.addRow")}
        </Button>
        <span className="text-xs text-muted-foreground">{rows.length} / 100</span>
      </div>
    </div>
  )
}
