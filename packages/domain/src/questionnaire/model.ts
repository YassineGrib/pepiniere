import { ValidationError } from "../errors.ts"
import { isBlank } from "../catalogs/parse.ts"

export const QUESTION_TYPES = [
  "text",
  "long_text",
  "number",
  "choice",
  "multi_choice",
  "boolean",
  "repeater",
  "file",
] as const
export type QuestionType = (typeof QUESTION_TYPES)[number]

export const COLUMN_TYPES = ["text", "number", "choice", "boolean"] as const
export type ColumnType = (typeof COLUMN_TYPES)[number]

export type QuestionOption = {
  value: string
  labelAr: string
  labelFr: string
}

export type RepeaterColumn = {
  key: string
  type: ColumnType
  labelAr: string
  labelFr: string
  options?: QuestionOption[] | null
}

export type PolicyBinding = {
  target: "policy"
  key: string
}

export type CatalogRowsBinding = {
  target: "catalog"
  catalog: string
  mode: "rows"
  fieldMap: Record<string, string>
}

export type CatalogValuesBinding = {
  target: "catalog"
  catalog: string
  mode: "values"
  field: string
}

export type TenantBinding = {
  target: "tenant"
  field: string
}

export type QuestionBinding =
  | PolicyBinding
  | CatalogRowsBinding
  | CatalogValuesBinding
  | TenantBinding

export type QuestionValues = {
  key: string
  type: QuestionType
  labelAr: string
  labelFr: string
  helpAr: string | null
  helpFr: string | null
  required: boolean
  unit: string | null
  options: QuestionOption[] | null
  columns: RepeaterColumn[] | null
  binding: QuestionBinding | null
  position?: number
}

export type SectionValues = {
  titleAr: string
  titleFr: string
  descriptionAr: string | null
  descriptionFr: string | null
  position?: number
}

export type TemplateDraft = {
  titleAr: string
  titleFr: string
  sections: (SectionValues & { questions: QuestionValues[] })[]
}

const SLUG_REGEX = /^[a-z0-9_]{2,60}$/
const OPTION_VALUE_REGEX = /^[a-z0-9_]{1,60}$/

export function normalizeQuestion(input: unknown): QuestionValues {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new ValidationError({ form: "errors.validation" })
  }

  const source = input as Record<string, unknown>
  const fieldErrors: Record<string, string> = {}

  // key: slug [a-z0-9_]{2,60}
  let key = ""
  if (isBlank(source.key) || typeof source.key !== "string") {
    fieldErrors.key = "errors.field.required"
  } else {
    const trimmedKey = source.key.trim()
    if (!SLUG_REGEX.test(trimmedKey)) {
      fieldErrors.key = "errors.field.slug"
    } else {
      key = trimmedKey
    }
  }

  // type: text|long_text|number|choice|multi_choice|boolean|repeater|file
  let type: QuestionType = "text"
  if (isBlank(source.type)) {
    fieldErrors.type = "errors.field.required"
  } else if (
    typeof source.type !== "string" ||
    !QUESTION_TYPES.includes(source.type as QuestionType)
  ) {
    fieldErrors.type = "errors.field.choice"
  } else {
    type = source.type as QuestionType
  }

  // labelAr: required text <= 500
  let labelAr = ""
  if (isBlank(source.labelAr)) {
    fieldErrors.labelAr = "errors.field.required"
  } else {
    const trimmed = String(source.labelAr).trim()
    if (!trimmed) {
      fieldErrors.labelAr = "errors.field.required"
    } else if (trimmed.length > 500) {
      fieldErrors.labelAr = "errors.field.range"
    } else {
      labelAr = trimmed
    }
  }

  // labelFr: required text <= 500
  let labelFr = ""
  if (isBlank(source.labelFr)) {
    fieldErrors.labelFr = "errors.field.required"
  } else {
    const trimmed = String(source.labelFr).trim()
    if (!trimmed) {
      fieldErrors.labelFr = "errors.field.required"
    } else if (trimmed.length > 500) {
      fieldErrors.labelFr = "errors.field.range"
    } else {
      labelFr = trimmed
    }
  }

  // helpAr: optional text <= 1000
  let helpAr: string | null = null
  if (!isBlank(source.helpAr)) {
    const trimmed = String(source.helpAr).trim()
    if (trimmed.length > 1000) {
      fieldErrors.helpAr = "errors.field.range"
    } else {
      helpAr = trimmed.length > 0 ? trimmed : null
    }
  }

  // helpFr: optional text <= 1000
  let helpFr: string | null = null
  if (!isBlank(source.helpFr)) {
    const trimmed = String(source.helpFr).trim()
    if (trimmed.length > 1000) {
      fieldErrors.helpFr = "errors.field.range"
    } else {
      helpFr = trimmed.length > 0 ? trimmed : null
    }
  }

  // required: boolean (default false)
  let required = false
  if (source.required === true || source.required === "true") {
    required = true
  } else if (
    source.required === false ||
    source.required === "false" ||
    isBlank(source.required)
  ) {
    required = false
  } else {
    fieldErrors.required = "errors.validation"
  }

  // unit: optional <= 20, number only
  let unit: string | null = null
  if (type === "number") {
    if (!isBlank(source.unit)) {
      const trimmed = String(source.unit).trim()
      if (trimmed.length > 20) {
        fieldErrors.unit = "errors.field.range"
      } else {
        unit = trimmed.length > 0 ? trimmed : null
      }
    }
  } else if (!isBlank(source.unit)) {
    fieldErrors.unit = "errors.questionnaire.unitNotAllowed"
  }

  // options: choice/multi_choice: 2..30 { value, labelAr, labelFr }, unique slugs; forbidden otherwise
  let options: QuestionOption[] | null = null
  if (type === "choice" || type === "multi_choice") {
    if (!Array.isArray(source.options) || source.options.length < 2 || source.options.length > 30) {
      fieldErrors.options = "errors.field.range"
    } else {
      const parsedOptions: QuestionOption[] = []
      const seenSlugs = new Set<string>()
      for (let i = 0; i < source.options.length; i++) {
        const rawOpt = source.options[i]
        if (typeof rawOpt !== "object" || rawOpt === null || Array.isArray(rawOpt)) {
          fieldErrors[`options.${i}`] = "errors.validation"
          continue
        }
        const opt = rawOpt as Record<string, unknown>

        let optValue = ""
        if (isBlank(opt.value)) {
          fieldErrors[`options.${i}.value`] = "errors.field.required"
        } else {
          const trimmedVal = String(opt.value).trim()
          if (!OPTION_VALUE_REGEX.test(trimmedVal)) {
            fieldErrors[`options.${i}.value`] = "errors.field.slug"
          } else if (seenSlugs.has(trimmedVal)) {
            fieldErrors[`options.${i}.value`] = "errors.questionnaire.duplicateOption"
          } else {
            seenSlugs.add(trimmedVal)
            optValue = trimmedVal
          }
        }

        let optLabelAr = ""
        if (isBlank(opt.labelAr)) {
          fieldErrors[`options.${i}.labelAr`] = "errors.field.required"
        } else {
          const trimmed = String(opt.labelAr).trim()
          if (!trimmed) {
            fieldErrors[`options.${i}.labelAr`] = "errors.field.required"
          } else if (trimmed.length > 500) {
            fieldErrors[`options.${i}.labelAr`] = "errors.field.range"
          } else {
            optLabelAr = trimmed
          }
        }

        let optLabelFr = ""
        if (isBlank(opt.labelFr)) {
          fieldErrors[`options.${i}.labelFr`] = "errors.field.required"
        } else {
          const trimmed = String(opt.labelFr).trim()
          if (!trimmed) {
            fieldErrors[`options.${i}.labelFr`] = "errors.field.required"
          } else if (trimmed.length > 500) {
            fieldErrors[`options.${i}.labelFr`] = "errors.field.range"
          } else {
            optLabelFr = trimmed
          }
        }

        if (optValue && optLabelAr && optLabelFr) {
          parsedOptions.push({ value: optValue, labelAr: optLabelAr, labelFr: optLabelFr })
        }
      }
      options = parsedOptions
    }
  } else if (!isBlank(source.options)) {
    if (Array.isArray(source.options) ? source.options.length > 0 : true) {
      fieldErrors.options = "errors.questionnaire.optionsNotAllowed"
    }
  }

  // columns: repeater only: 1..15 { key, type, labelAr, labelFr, options? }; forbidden otherwise
  let columns: RepeaterColumn[] | null = null
  if (type === "repeater") {
    if (!Array.isArray(source.columns) || source.columns.length < 1) {
      fieldErrors.columns = "errors.questionnaire.noColumns"
    } else if (source.columns.length > 15) {
      fieldErrors.columns = "errors.field.range"
    } else {
      const parsedColumns: RepeaterColumn[] = []
      const seenColKeys = new Set<string>()
      for (let i = 0; i < source.columns.length; i++) {
        const rawCol = source.columns[i]
        if (typeof rawCol !== "object" || rawCol === null || Array.isArray(rawCol)) {
          fieldErrors[`columns.${i}`] = "errors.validation"
          continue
        }
        const col = rawCol as Record<string, unknown>

        let colKey = ""
        if (isBlank(col.key)) {
          fieldErrors[`columns.${i}.key`] = "errors.field.required"
        } else {
          const trimmed = String(col.key).trim()
          if (!SLUG_REGEX.test(trimmed)) {
            fieldErrors[`columns.${i}.key`] = "errors.field.slug"
          } else if (seenColKeys.has(trimmed)) {
            fieldErrors[`columns.${i}.key`] = "errors.questionnaire.duplicateColumn"
          } else {
            seenColKeys.add(trimmed)
            colKey = trimmed
          }
        }

        let colType: ColumnType = "text"
        if (isBlank(col.type)) {
          fieldErrors[`columns.${i}.type`] = "errors.field.required"
        } else if (
          typeof col.type !== "string" ||
          !COLUMN_TYPES.includes(col.type as ColumnType)
        ) {
          fieldErrors[`columns.${i}.type`] = "errors.field.choice"
        } else {
          colType = col.type as ColumnType
        }

        let colLabelAr = ""
        if (isBlank(col.labelAr)) {
          fieldErrors[`columns.${i}.labelAr`] = "errors.field.required"
        } else {
          const trimmed = String(col.labelAr).trim()
          if (!trimmed) {
            fieldErrors[`columns.${i}.labelAr`] = "errors.field.required"
          } else if (trimmed.length > 500) {
            fieldErrors[`columns.${i}.labelAr`] = "errors.field.range"
          } else {
            colLabelAr = trimmed
          }
        }

        let colLabelFr = ""
        if (isBlank(col.labelFr)) {
          fieldErrors[`columns.${i}.labelFr`] = "errors.field.required"
        } else {
          const trimmed = String(col.labelFr).trim()
          if (!trimmed) {
            fieldErrors[`columns.${i}.labelFr`] = "errors.field.required"
          } else if (trimmed.length > 500) {
            fieldErrors[`columns.${i}.labelFr`] = "errors.field.range"
          } else {
            colLabelFr = trimmed
          }
        }

        let colOptions: QuestionOption[] | null = null
        if (colType === "choice") {
          if (!Array.isArray(col.options) || col.options.length < 2 || col.options.length > 30) {
            fieldErrors[`columns.${i}.options`] = "errors.field.range"
          } else {
            const parsedColOptions: QuestionOption[] = []
            const seenColSlugs = new Set<string>()
            for (let k = 0; k < col.options.length; k++) {
              const rawCo = col.options[k]
              if (typeof rawCo !== "object" || rawCo === null || Array.isArray(rawCo)) {
                fieldErrors[`columns.${i}.options.${k}`] = "errors.validation"
                continue
              }
              const co = rawCo as Record<string, unknown>

              let coVal = ""
              if (isBlank(co.value)) {
                fieldErrors[`columns.${i}.options.${k}.value`] = "errors.field.required"
              } else {
                const tv = String(co.value).trim()
                if (!OPTION_VALUE_REGEX.test(tv)) {
                  fieldErrors[`columns.${i}.options.${k}.value`] = "errors.field.slug"
                } else if (seenColSlugs.has(tv)) {
                  fieldErrors[`columns.${i}.options.${k}.value`] =
                    "errors.questionnaire.duplicateOption"
                } else {
                  seenColSlugs.add(tv)
                  coVal = tv
                }
              }

              let coAr = ""
              if (isBlank(co.labelAr)) {
                fieldErrors[`columns.${i}.options.${k}.labelAr`] = "errors.field.required"
              } else {
                const t = String(co.labelAr).trim()
                if (!t) {
                  fieldErrors[`columns.${i}.options.${k}.labelAr`] = "errors.field.required"
                } else if (t.length > 500) {
                  fieldErrors[`columns.${i}.options.${k}.labelAr`] = "errors.field.range"
                } else {
                  coAr = t
                }
              }

              let coFr = ""
              if (isBlank(co.labelFr)) {
                fieldErrors[`columns.${i}.options.${k}.labelFr`] = "errors.field.required"
              } else {
                const t = String(co.labelFr).trim()
                if (!t) {
                  fieldErrors[`columns.${i}.options.${k}.labelFr`] = "errors.field.required"
                } else if (t.length > 500) {
                  fieldErrors[`columns.${i}.options.${k}.labelFr`] = "errors.field.range"
                } else {
                  coFr = t
                }
              }

              if (coVal && coAr && coFr) {
                parsedColOptions.push({ value: coVal, labelAr: coAr, labelFr: coFr })
              }
            }
            colOptions = parsedColOptions
          }
        } else if (!isBlank(col.options)) {
          fieldErrors[`columns.${i}.options`] = "errors.questionnaire.optionsNotAllowed"
        }

        if (colKey && colLabelAr && colLabelFr) {
          parsedColumns.push({
            key: colKey,
            type: colType,
            labelAr: colLabelAr,
            labelFr: colLabelFr,
            options: colOptions,
          })
        }
      }
      columns = parsedColumns
    }
  } else if (!isBlank(source.columns)) {
    if (Array.isArray(source.columns) ? source.columns.length > 0 : true) {
      fieldErrors.columns = "errors.questionnaire.columnsNotAllowed"
    }
  }

  // binding: shape parsed, semantic check deferred
  let binding: QuestionBinding | null = null
  if (!isBlank(source.binding)) {
    if (
      typeof source.binding !== "object" ||
      source.binding === null ||
      Array.isArray(source.binding)
    ) {
      fieldErrors.binding = "errors.questionnaire.binding.unknownTarget"
    } else {
      const b = source.binding as Record<string, unknown>
      if (isBlank(b.target) || typeof b.target !== "string") {
        fieldErrors.binding = "errors.questionnaire.binding.unknownTarget"
      } else if (b.target === "policy") {
        if (isBlank(b.key) || typeof b.key !== "string") {
          fieldErrors.binding = "errors.field.required"
        } else {
          binding = { target: "policy", key: b.key.trim() }
        }
      } else if (b.target === "catalog") {
        if (isBlank(b.catalog) || typeof b.catalog !== "string") {
          fieldErrors.binding = "errors.field.required"
        } else if (b.mode === "rows") {
          if (
            typeof b.fieldMap !== "object" ||
            b.fieldMap === null ||
            Array.isArray(b.fieldMap)
          ) {
            fieldErrors.binding = "errors.validation"
          } else {
            const fm: Record<string, string> = {}
            for (const [k, v] of Object.entries(b.fieldMap)) {
              if (typeof v !== "string") {
                fieldErrors.binding = "errors.questionnaire.binding.unknownField"
                break
              }
              fm[k] = v.trim()
            }
            if (!fieldErrors.binding) {
              binding = {
                target: "catalog",
                catalog: b.catalog.trim(),
                mode: "rows",
                fieldMap: fm,
              }
            }
          }
        } else if (b.mode === "values") {
          if (isBlank(b.field) || typeof b.field !== "string") {
            fieldErrors.binding = "errors.field.required"
          } else {
            binding = {
              target: "catalog",
              catalog: b.catalog.trim(),
              mode: "values",
              field: b.field.trim(),
            }
          }
        } else {
          fieldErrors.binding = "errors.questionnaire.binding.unknownTarget"
        }
      } else if (b.target === "tenant") {
        if (isBlank(b.field) || typeof b.field !== "string") {
          fieldErrors.binding = "errors.field.required"
        } else {
          binding = { target: "tenant", field: b.field.trim() }
        }
      } else {
        fieldErrors.binding = "errors.questionnaire.binding.unknownTarget"
      }
    }
  }

  // position: optional integer >= 0
  let position: number | undefined
  if (!isBlank(source.position)) {
    const pos = typeof source.position === "number" ? source.position : Number(source.position)
    if (Number.isInteger(pos) && pos >= 0) {
      position = pos
    } else {
      fieldErrors.position = "errors.field.range"
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new ValidationError(fieldErrors)
  }

  return {
    key,
    type,
    labelAr,
    labelFr,
    helpAr,
    helpFr,
    required,
    unit,
    options,
    columns,
    binding,
    position,
  }
}

export function normalizeSection(input: unknown): SectionValues {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new ValidationError({ form: "errors.validation" })
  }

  const source = input as Record<string, unknown>
  const fieldErrors: Record<string, string> = {}

  let titleAr = ""
  if (isBlank(source.titleAr)) {
    fieldErrors.titleAr = "errors.field.required"
  } else {
    const trimmed = String(source.titleAr).trim()
    if (!trimmed) {
      fieldErrors.titleAr = "errors.field.required"
    } else if (trimmed.length > 120) {
      fieldErrors.titleAr = "errors.field.range"
    } else {
      titleAr = trimmed
    }
  }

  let titleFr = ""
  if (isBlank(source.titleFr)) {
    fieldErrors.titleFr = "errors.field.required"
  } else {
    const trimmed = String(source.titleFr).trim()
    if (!trimmed) {
      fieldErrors.titleFr = "errors.field.required"
    } else if (trimmed.length > 120) {
      fieldErrors.titleFr = "errors.field.range"
    } else {
      titleFr = trimmed
    }
  }

  let descriptionAr: string | null = null
  if (!isBlank(source.descriptionAr)) {
    const trimmed = String(source.descriptionAr).trim()
    if (trimmed.length > 1000) {
      fieldErrors.descriptionAr = "errors.field.range"
    } else {
      descriptionAr = trimmed.length > 0 ? trimmed : null
    }
  }

  let descriptionFr: string | null = null
  if (!isBlank(source.descriptionFr)) {
    const trimmed = String(source.descriptionFr).trim()
    if (trimmed.length > 1000) {
      fieldErrors.descriptionFr = "errors.field.range"
    } else {
      descriptionFr = trimmed.length > 0 ? trimmed : null
    }
  }

  let position: number | undefined
  if (!isBlank(source.position)) {
    const pos = typeof source.position === "number" ? source.position : Number(source.position)
    if (Number.isInteger(pos) && pos >= 0) {
      position = pos
    } else {
      fieldErrors.position = "errors.field.range"
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new ValidationError(fieldErrors)
  }

  return {
    titleAr,
    titleFr,
    descriptionAr,
    descriptionFr,
    position,
  }
}
