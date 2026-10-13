import { isBlank, isParseError, parseOptionalNumber } from "../catalogs/parse.ts"
import { ValidationError } from "../errors.ts"
import type { QuestionOption, QuestionValues, RepeaterColumn, TemplateDraft } from "./model.ts"

const ANSWER_INVALID = "errors.questionnaire.answer.invalid"

function normalizeColumnCell(col: RepeaterColumn, cellRaw: unknown): unknown {
  if (isBlank(cellRaw)) return null

  switch (col.type) {
    case "text": {
      if (typeof cellRaw !== "string" && typeof cellRaw !== "number") {
        throw new Error(ANSWER_INVALID)
      }
      const trimmed = String(cellRaw).trim()
      if (trimmed.length > 4000) {
        throw new Error(ANSWER_INVALID)
      }
      return trimmed
    }

    case "number": {
      const parsed = parseOptionalNumber(cellRaw, { min: 0, max: 1e12 })
      if (isParseError(parsed) || parsed === null) {
        throw new Error(ANSWER_INVALID)
      }
      return parsed
    }

    case "choice": {
      if (typeof cellRaw !== "string") {
        throw new Error(ANSWER_INVALID)
      }
      const trimmed = cellRaw.trim()
      const allowed = col.options?.map((o: QuestionOption) => o.value) ?? []
      if (!allowed.includes(trimmed)) {
        throw new Error(ANSWER_INVALID)
      }
      return trimmed
    }

    case "boolean": {
      if (cellRaw === true || cellRaw === "true" || cellRaw === "on") return true
      if (cellRaw === false || cellRaw === "false" || cellRaw === "off") return false
      throw new Error(ANSWER_INVALID)
    }

    default:
      throw new Error(ANSWER_INVALID)
  }
}

/**
 * Normalises a single answer according to the question's type.
 * Throws ValidationError if the answer is invalid.
 */
export function normalizeAnswer(
  question: QuestionValues,
  raw: unknown,
  prefix = question.key
): unknown {
  switch (question.type) {
    case "file":
      return null

    case "text":
    case "long_text": {
      if (isBlank(raw)) return null
      if (typeof raw !== "string" && typeof raw !== "number") {
        throw new ValidationError({ [prefix]: ANSWER_INVALID })
      }
      const trimmed = String(raw).trim()
      if (trimmed.length === 0) return null
      if (trimmed.length > 4000) {
        throw new ValidationError({ [prefix]: ANSWER_INVALID })
      }
      return trimmed
    }

    case "number": {
      if (isBlank(raw)) return null
      const parsed = parseOptionalNumber(raw, { min: 0, max: 1e12 })
      if (isParseError(parsed) || parsed === null) {
        throw new ValidationError({ [prefix]: ANSWER_INVALID })
      }
      return parsed
    }

    case "choice": {
      if (isBlank(raw)) return null
      if (typeof raw !== "string") {
        throw new ValidationError({ [prefix]: ANSWER_INVALID })
      }
      const trimmed = raw.trim()
      const allowed = question.options?.map((o: QuestionOption) => o.value) ?? []
      if (!allowed.includes(trimmed)) {
        throw new ValidationError({ [prefix]: ANSWER_INVALID })
      }
      return trimmed
    }

    case "multi_choice": {
      if (isBlank(raw)) return null
      if (!Array.isArray(raw)) {
        throw new ValidationError({ [prefix]: ANSWER_INVALID })
      }
      const allowed = new Set(question.options?.map((o: QuestionOption) => o.value) ?? [])
      const unique: string[] = []
      for (const item of raw) {
        if (typeof item !== "string") {
          throw new ValidationError({ [prefix]: ANSWER_INVALID })
        }
        const trimmed = item.trim()
        if (!allowed.has(trimmed)) {
          throw new ValidationError({ [prefix]: ANSWER_INVALID })
        }
        if (!unique.includes(trimmed)) {
          unique.push(trimmed)
        }
      }
      return unique
    }

    case "boolean": {
      if (isBlank(raw)) return null
      if (raw === true || raw === "true" || raw === "on") return true
      if (raw === false || raw === "false" || raw === "off") return false
      throw new ValidationError({ [prefix]: ANSWER_INVALID })
    }

    case "repeater": {
      if (isBlank(raw)) return null
      if (!Array.isArray(raw)) {
        throw new ValidationError({ [prefix]: ANSWER_INVALID })
      }
      if (raw.length > 100) {
        throw new ValidationError({ [prefix]: ANSWER_INVALID })
      }

      const columns = question.columns ?? []
      const rows: Record<string, unknown>[] = []
      const fieldErrors: Record<string, string> = {}

      for (let r = 0; r < raw.length; r++) {
        const rawRow = raw[r]
        if (typeof rawRow !== "object" || rawRow === null || Array.isArray(rawRow)) {
          fieldErrors[`${prefix}.${r}`] = ANSWER_INVALID
          continue
        }
        const rowObj = rawRow as Record<string, unknown>

        // Rows whose cells are all blank OR false are dropped
        const isBlankOrFalseCell = (cell: unknown): boolean => {
          if (isBlank(cell)) return true
          if (cell === false || cell === "false" || cell === "off") return true
          return false
        }
        const allBlankOrFalse = columns.every((col) => isBlankOrFalseCell(rowObj[col.key]))
        if (allBlankOrFalse) {
          continue
        }

        const normalizedRow: Record<string, unknown> = {}
        for (const col of columns) {
          const cellRaw = rowObj[col.key]
          try {
            normalizedRow[col.key] = normalizeColumnCell(col, cellRaw)
          } catch {
            fieldErrors[`${prefix}.${r}.${col.key}`] = ANSWER_INVALID
          }
        }
        rows.push(normalizedRow)
      }

      if (Object.keys(fieldErrors).length > 0) {
        throw new ValidationError(fieldErrors)
      }

      return rows
    }

    default:
      throw new ValidationError({ [prefix]: ANSWER_INVALID })
  }
}

/**
 * Normalises all answers for a template. Collects all errors into a single ValidationError
 * with keys formatted as answers.<questionKey> or answers.<questionKey>.<row>.<column>.
 */
export function normalizeAnswers(
  template: Pick<TemplateDraft, "sections">,
  raw: unknown
): Record<string, unknown> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new ValidationError({ answers: ANSWER_INVALID })
  }

  const rawAnswers = raw as Record<string, unknown>
  const allErrors: Record<string, string> = {}
  const normalized: Record<string, unknown> = {}

  for (const section of template.sections) {
    for (const question of section.questions) {
      const rawVal = Object.hasOwn(rawAnswers, question.key) ? rawAnswers[question.key] : undefined
      try {
        normalized[question.key] = normalizeAnswer(question, rawVal, `answers.${question.key}`)
      } catch (err) {
        if (err instanceof ValidationError) {
          Object.assign(allErrors, err.fieldErrors)
        } else {
          allErrors[`answers.${question.key}`] = ANSWER_INVALID
        }
      }
    }
  }

  if (Object.keys(allErrors).length > 0) {
    throw new ValidationError(allErrors)
  }

  return normalized
}

function isAnswerEmpty(val: unknown): boolean {
  if (val === null || val === undefined) return true
  if (typeof val === "string") return val.trim() === ""
  if (Array.isArray(val)) return val.length === 0
  return false
}

/**
 * Returns keys of required questions whose answer is null or empty.
 * File questions are not supported in this phase and never count as missing.
 */
export function missingRequired(
  template: Pick<TemplateDraft, "sections">,
  answers: Record<string, unknown>
): string[] {
  const missing: string[] = []
  for (const section of template.sections) {
    for (const question of section.questions) {
      if (!question.required || question.type === "file") continue
      const val = answers[question.key]
      if (isAnswerEmpty(val)) {
        missing.push(question.key)
      }
    }
  }
  return missing
}
