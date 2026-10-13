import { isBlank } from "../catalogs/parse.ts"
import { ValidationError } from "../errors.ts"
import { checkBinding } from "./bindings.ts"
import { normalizeQuestion, normalizeSection, type TemplateDraft } from "./model.ts"

export function validateTemplate(t: TemplateDraft): void {
  const fieldErrors: Record<string, string> = {}

  // Template titles: required <= 120
  if (isBlank(t.titleAr)) {
    fieldErrors.titleAr = "errors.field.required"
  } else if (String(t.titleAr).trim().length > 120) {
    fieldErrors.titleAr = "errors.field.range"
  }

  if (isBlank(t.titleFr)) {
    fieldErrors.titleFr = "errors.field.required"
  } else if (String(t.titleFr).trim().length > 120) {
    fieldErrors.titleFr = "errors.field.range"
  }

  // Sections: >= 1 section
  if (!Array.isArray(t.sections) || t.sections.length === 0) {
    fieldErrors.sections = "errors.questionnaire.noSections"
  } else {
    const seenQuestionKeys = new Set<string>()

    for (let i = 0; i < t.sections.length; i++) {
      const section = t.sections[i]
      if (!section) continue

      try {
        normalizeSection(section)
      } catch (error) {
        if (error instanceof ValidationError) {
          for (const [k, msg] of Object.entries(error.fieldErrors)) {
            fieldErrors[`sections.${i}.${k}`] = msg
          }
        } else {
          throw error
        }
      }

      // Section titles: required <= 120
      if (isBlank(section.titleAr)) {
        fieldErrors[`sections.${i}.titleAr`] = "errors.field.required"
      } else if (String(section.titleAr).trim().length > 120) {
        fieldErrors[`sections.${i}.titleAr`] = "errors.field.range"
      }

      if (isBlank(section.titleFr)) {
        fieldErrors[`sections.${i}.titleFr`] = "errors.field.required"
      } else if (String(section.titleFr).trim().length > 120) {
        fieldErrors[`sections.${i}.titleFr`] = "errors.field.range"
      }

      // Section descriptions: optional <= 1000
      if (!isBlank(section.descriptionAr) && String(section.descriptionAr).trim().length > 1000) {
        fieldErrors[`sections.${i}.descriptionAr`] = "errors.field.range"
      }
      if (!isBlank(section.descriptionFr) && String(section.descriptionFr).trim().length > 1000) {
        fieldErrors[`sections.${i}.descriptionFr`] = "errors.field.range"
      }

      // Section questions: each section >= 1 question
      if (!Array.isArray(section.questions) || section.questions.length === 0) {
        fieldErrors[`sections.${i}.questions`] = "errors.questionnaire.noQuestions"
      } else {
        for (let j = 0; j < section.questions.length; j++) {
          const question = section.questions[j]
          if (!question) continue

          try {
            normalizeQuestion(question)
          } catch (error) {
            if (error instanceof ValidationError) {
              for (const [k, msg] of Object.entries(error.fieldErrors)) {
                fieldErrors[`sections.${i}.questions.${j}.${k}`] = msg
              }
            } else {
              throw error
            }
          }

          // Question key unique across the template
          if (question.key) {
            if (seenQuestionKeys.has(question.key)) {
              fieldErrors[`sections.${i}.questions.${j}.key`] = "errors.questionnaire.duplicateKey"
            } else {
              seenQuestionKeys.add(question.key)
            }
          }

          // Semantic binding validation
          const bindingError = checkBinding(question)
          if (bindingError && !fieldErrors[`sections.${i}.questions.${j}.binding`]) {
            fieldErrors[`sections.${i}.questions.${j}.binding`] = bindingError
          }
        }
      }
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new ValidationError(fieldErrors)
  }
}
