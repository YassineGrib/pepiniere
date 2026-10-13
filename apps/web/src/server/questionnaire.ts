import { createServerFn } from "@tanstack/react-start"
import { desc, eq } from "drizzle-orm"
import { z } from "zod"

import {
  NotFoundError,
  missingRequired,
  type ApplyPlan,
  type QuestionBinding,
  type QuestionOption,
  type QuestionType,
  type RepeaterColumn,
} from "@workspace/domain"
import {
  applyResponse,
  getLatestPublished,
  getResponse,
  getTemplate,
  listPolicies,
  previewApply,
  qResponses,
  runAsTenant,
  saveAnswers,
  type PreviewApplyResult,
  type QuestionnaireResponseResult,
  type TemplateDetail,
} from "@workspace/db"

import { action, type ActionResult } from "./action"
import { tenantFn } from "./tenant"

export type { ActionResult }

export type Json = string | number | boolean | null | Json[] | { [key: string]: Json }

export type QuestionDetailDto = {
  id: string
  sectionId: string
  templateId: string
  position: number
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
}

export type SectionDetailDto = {
  id: string
  templateId: string
  position: number
  titleAr: string
  titleFr: string
  descriptionAr: string | null
  descriptionFr: string | null
  questions: QuestionDetailDto[]
}

export type TemplateDetailDto = {
  id: string
  version: number
  status: "draft" | "published" | "retired"
  titleAr: string
  titleFr: string
  createdAt: string
  publishedAt: string | null
  createdBy: string
  sections: SectionDetailDto[]
}

export type ResponseStatus = "in_progress" | "applied"

export type QuestionnaireResponseDto = {
  id: string | null
  templateId: string
  answers: Record<string, Json>
  status: ResponseStatus
  appliedAt: string | null
}

export type PlannedWriteDto =
  | { kind: "policy"; key: string; value: Json }
  | { kind: "tenant"; field: "name" | "area"; value: Json }
  | {
      kind: "catalogCreate"
      catalog: string
      values: Record<string, Json>
      questionKey: string
      row?: number
    }

export type ApplyPlanDto = {
  writes: PlannedWriteDto[]
  rejected: { questionKey: string; row?: number; errors: Record<string, string> }[]
  manual: { questionKey: string; catalog: string }[]
  notes: { questionKey: string; value: Json }[]
  unchanged: { questionKey: string; detail: string }[]
}

export type PreviewApplyDataDto = {
  plan: ApplyPlanDto
  missingRequired: string[]
  currentPolicies: Record<string, Json>
}

export type QuestionnaireData = {
  template: TemplateDetailDto
  response: QuestionnaireResponseDto
  missingRequired: string[]
}

export type QuestionnaireDataDto = QuestionnaireData
export type PreviewApplyData = PreviewApplyDataDto

function toJson(value: unknown): Json {
  if (value === null || value === undefined) return null
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value
  }
  if (value instanceof Date) {
    return value.toISOString()
  }
  if (Array.isArray(value)) {
    return value.map(toJson)
  }
  if (typeof value === "object") {
    const res: { [key: string]: Json } = {}
    for (const [k, v] of Object.entries(value)) {
      res[k] = toJson(v)
    }
    return res
  }
  return String(value)
}

function toJsonRecord(rec: Record<string, unknown> | null | undefined): Record<string, Json> {
  if (!rec) return {}
  const res: Record<string, Json> = {}
  for (const [k, v] of Object.entries(rec)) {
    res[k] = toJson(v)
  }
  return res
}

function toTemplateDto(template: TemplateDetail): TemplateDetailDto {
  return {
    id: template.id,
    version: template.version,
    status: template.status,
    titleAr: template.titleAr,
    titleFr: template.titleFr,
    createdAt: template.createdAt.toISOString(),
    publishedAt: template.publishedAt ? template.publishedAt.toISOString() : null,
    createdBy: template.createdBy,
    sections: template.sections.map((s) => ({
      id: s.id,
      templateId: s.templateId,
      position: s.position,
      titleAr: s.titleAr,
      titleFr: s.titleFr,
      descriptionAr: s.descriptionAr,
      descriptionFr: s.descriptionFr,
      questions: s.questions.map((q) => ({
        id: q.id,
        sectionId: q.sectionId,
        templateId: q.templateId,
        position: q.position,
        key: q.key,
        type: q.type,
        labelAr: q.labelAr,
        labelFr: q.labelFr,
        helpAr: q.helpAr,
        helpFr: q.helpFr,
        required: q.required,
        unit: q.unit,
        options: q.options
          ? q.options.map((opt) => ({
              value: opt.value,
              labelAr: opt.labelAr,
              labelFr: opt.labelFr,
            }))
          : null,
        columns: q.columns
          ? q.columns.map((col) => ({
              key: col.key,
              type: col.type,
              labelAr: col.labelAr,
              labelFr: col.labelFr,
              options: col.options
                ? col.options.map((opt) => ({
                    value: opt.value,
                    labelAr: opt.labelAr,
                    labelFr: opt.labelFr,
                  }))
                : null,
            }))
          : null,
        binding: q.binding,
      })),
    })),
  }
}

function toResponseDto(res: QuestionnaireResponseResult): QuestionnaireResponseDto {
  return {
    id: res.id,
    templateId: res.templateId,
    answers: toJsonRecord(res.answers),
    status: res.status,
    appliedAt: res.appliedAt ? res.appliedAt.toISOString() : null,
  }
}

function toPlanDto(plan: ApplyPlan): ApplyPlanDto {
  return {
    writes: plan.writes.map((w): PlannedWriteDto => {
      if (w.kind === "policy") {
        return { kind: "policy", key: w.key, value: toJson(w.value) }
      }
      if (w.kind === "tenant") {
        return { kind: "tenant", field: w.field, value: toJson(w.value) }
      }
      return {
        kind: "catalogCreate",
        catalog: w.catalog,
        values: toJsonRecord(w.values),
        questionKey: w.questionKey,
        row: w.row,
      }
    }),
    rejected: plan.rejected,
    manual: plan.manual,
    notes: plan.notes.map((n) => ({
      questionKey: n.questionKey,
      value: toJson(n.value),
    })),
    unchanged: plan.unchanged,
  }
}

function toPreviewDto(
  preview: PreviewApplyResult,
  currentPolicies: Record<string, unknown>
): PreviewApplyDataDto {
  return {
    plan: toPlanDto(preview.plan),
    missingRequired: preview.missingRequired,
    currentPolicies: toJsonRecord(currentPolicies),
  }
}

const saveSectionAnswersInput = z.object({
  templateId: z.string().min(1),
  answers: z.record(z.string(), z.unknown()),
})

const responseIdInput = z.object({
  responseId: z.string().min(1),
})

/**
 * Returns the questionnaire template, the nursery's current response, and the keys of
 * any missing required questions. Resumes at the template used by the nursery's existing response,
 * or falls back to the latest published template.
 */
export const getQuestionnaireFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .handler(async ({ context }): Promise<QuestionnaireData> => {
    const [existing] = await runAsTenant(context.appDb, context.tenant, null, (tx) =>
      tx
        .select({ templateId: qResponses.templateId })
        .from(qResponses)
        .where(eq(qResponses.tenantId, context.tenant.tenantId))
        .orderBy(desc(qResponses.updatedAt))
        .limit(1)
    )

    let template: TemplateDetail
    if (existing) {
      try {
        template = await getTemplate(context.appDb, existing.templateId)
      } catch {
        const latest = await getLatestPublished(context.appDb)
        if (!latest) {
          throw new NotFoundError("errors.questionnaire.noPublished")
        }
        template = latest
      }
    } else {
      const latest = await getLatestPublished(context.appDb)
      if (!latest) {
        throw new NotFoundError("errors.questionnaire.noPublished")
      }
      template = latest
    }

    const response = await getResponse(context.appDb, context.tenant, template.id)
    const missing = missingRequired(template, response.answers)

    return {
      template: toTemplateDto(template),
      response: toResponseDto(response),
      missingRequired: missing,
    }
  })

/**
 * Saves answers for a section of the questionnaire.
 * Partial answers are allowed (required questions are enforced on Apply).
 */
export const saveSectionAnswersFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => saveSectionAnswersInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<QuestionnaireResponseDto>> =>
      action(async () => {
        const saved = await saveAnswers(
          context.appDb,
          context.tenant,
          data.templateId,
          data.answers
        )
        return toResponseDto(saved)
      })
  )

/**
 * Previews how the nursery's questionnaire answers will apply to Settings.
 */
export const previewApplyFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => responseIdInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<PreviewApplyDataDto>> =>
      action(async () => {
        const preview = await previewApply(context.appDb, context.tenant, data.responseId)
        const currentPolicies = await listPolicies(context.appDb, context.tenant)
        return toPreviewDto(preview, currentPolicies)
      })
  )

/**
 * Applies the questionnaire response to nursery settings in a single transaction.
 * Requires settings.manage.
 */
export const applyFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => responseIdInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<ApplyPlanDto>> =>
      action(async () => {
        const plan = await applyResponse(context.appDb, context.tenant, data.responseId)
        return toPlanDto(plan)
      })
  )
