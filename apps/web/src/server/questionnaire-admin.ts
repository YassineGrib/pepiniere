import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"

import {
  addQuestion,
  addSection,
  createDraft,
  deleteQuestion,
  deleteSection,
  getTemplate,
  listTemplates,
  moveQuestion,
  moveSection,
  publishTemplate,
  retireTemplate,
  updateQuestion,
  updateSection,
  updateTemplateTitle
  
  
  
  
} from "@workspace/db"
import type {QuestionDetail, SectionDetail, TemplateDetail, TemplateSummary} from "@workspace/db";

import { action  } from "./action"
import type {ActionResult} from "./action";
import { platformFn } from "./platform"

export type { ActionResult, QuestionDetail, SectionDetail, TemplateDetail, TemplateSummary }

const idInput = z.object({ id: z.string().uuid() })

const moveInput = z.object({
  id: z.string().uuid(),
  direction: z.enum(["up", "down"]),
})

const updateTitleInput = z.object({
  id: z.string().uuid(),
  titleAr: z.string(),
  titleFr: z.string(),
})

const addSectionInput = z.object({
  templateId: z.string().uuid(),
  titleAr: z.string(),
  titleFr: z.string(),
  descriptionAr: z.string().nullable().optional(),
  descriptionFr: z.string().nullable().optional(),
})

const updateSectionInput = z.object({
  id: z.string().uuid(),
  titleAr: z.string(),
  titleFr: z.string(),
  descriptionAr: z.string().nullable().optional(),
  descriptionFr: z.string().nullable().optional(),
})

const addQuestionInput = z
  .object({
    sectionId: z.string().uuid(),
    values: z.unknown().optional(),
  })
  .passthrough()

const updateQuestionInput = z
  .object({
    id: z.string().uuid(),
    values: z.unknown().optional(),
  })
  .passthrough()

export const listTemplatesFn = createServerFn({ method: "GET" })
  .middleware([platformFn])
  .handler(async ({ context }): Promise<TemplateSummary[]> => {
    return listTemplates(context.authDb)
  })

export const getTemplateFn = createServerFn({ method: "GET" })
  .middleware([platformFn])
  .validator((input: unknown) => idInput.parse(input))
  .handler(async ({ context, data }): Promise<TemplateDetail> => {
    return getTemplate(context.authDb, data.id)
  })

export const createDraftFn = createServerFn({ method: "POST" })
  .middleware([platformFn])
  .handler(
    async ({ context }): Promise<ActionResult<TemplateDetail>> =>
      action(async () => createDraft(context.authDb, context.platform))
  )

export const updateTemplateTitleFn = createServerFn({ method: "POST" })
  .middleware([platformFn])
  .validator((input: unknown) => updateTitleInput.parse(input))
  .handler(
    async ({ context, data }): Promise<ActionResult<TemplateDetail>> =>
      action(async () =>
        updateTemplateTitle(context.authDb, context.platform, data.id, {
          titleAr: data.titleAr,
          titleFr: data.titleFr,
        })
      )
  )

export const addSectionFn = createServerFn({ method: "POST" })
  .middleware([platformFn])
  .validator((input: unknown) => addSectionInput.parse(input))
  .handler(
    async ({ context, data }): Promise<ActionResult<SectionDetail>> =>
      action(async () =>
        addSection(context.authDb, context.platform, data.templateId, {
          titleAr: data.titleAr,
          titleFr: data.titleFr,
          descriptionAr: data.descriptionAr,
          descriptionFr: data.descriptionFr,
        })
      )
  )

export const updateSectionFn = createServerFn({ method: "POST" })
  .middleware([platformFn])
  .validator((input: unknown) => updateSectionInput.parse(input))
  .handler(
    async ({ context, data }): Promise<ActionResult<SectionDetail>> =>
      action(async () =>
        updateSection(context.authDb, context.platform, data.id, {
          titleAr: data.titleAr,
          titleFr: data.titleFr,
          descriptionAr: data.descriptionAr,
          descriptionFr: data.descriptionFr,
        })
      )
  )

export const moveSectionFn = createServerFn({ method: "POST" })
  .middleware([platformFn])
  .validator((input: unknown) => moveInput.parse(input))
  .handler(
    async ({ context, data }): Promise<ActionResult<{ success: true }>> =>
      action(async () => {
        await moveSection(context.authDb, context.platform, data.id, data.direction)
        return { success: true }
      })
  )

export const deleteSectionFn = createServerFn({ method: "POST" })
  .middleware([platformFn])
  .validator((input: unknown) => idInput.parse(input))
  .handler(
    async ({ context, data }): Promise<ActionResult<{ id: string }>> =>
      action(async () => {
        await deleteSection(context.authDb, context.platform, data.id)
        return { id: data.id }
      })
  )

export const addQuestionFn = createServerFn({ method: "POST" })
  .middleware([platformFn])
  .validator((input: unknown) => addQuestionInput.parse(input))
  .handler(
    async ({ context, data }): Promise<ActionResult<QuestionDetail>> =>
      action(async () => {
        const values = data.values !== undefined ? data.values : data
        return addQuestion(context.authDb, context.platform, data.sectionId, values)
      })
  )

export const updateQuestionFn = createServerFn({ method: "POST" })
  .middleware([platformFn])
  .validator((input: unknown) => updateQuestionInput.parse(input))
  .handler(
    async ({ context, data }): Promise<ActionResult<QuestionDetail>> =>
      action(async () => {
        const values = data.values !== undefined ? data.values : data
        return updateQuestion(context.authDb, context.platform, data.id, values)
      })
  )

export const moveQuestionFn = createServerFn({ method: "POST" })
  .middleware([platformFn])
  .validator((input: unknown) => moveInput.parse(input))
  .handler(
    async ({ context, data }): Promise<ActionResult<{ success: true }>> =>
      action(async () => {
        await moveQuestion(context.authDb, context.platform, data.id, data.direction)
        return { success: true }
      })
  )

export const deleteQuestionFn = createServerFn({ method: "POST" })
  .middleware([platformFn])
  .validator((input: unknown) => idInput.parse(input))
  .handler(
    async ({ context, data }): Promise<ActionResult<{ id: string }>> =>
      action(async () => {
        await deleteQuestion(context.authDb, context.platform, data.id)
        return { id: data.id }
      })
  )

export const publishTemplateFn = createServerFn({ method: "POST" })
  .middleware([platformFn])
  .validator((input: unknown) => idInput.parse(input))
  .handler(
    async ({ context, data }): Promise<ActionResult<TemplateDetail>> =>
      action(async () => publishTemplate(context.authDb, context.platform, data.id))
  )

export const retireTemplateFn = createServerFn({ method: "POST" })
  .middleware([platformFn])
  .validator((input: unknown) => idInput.parse(input))
  .handler(
    async ({ context, data }): Promise<ActionResult<TemplateDetail>> =>
      action(async () => retireTemplate(context.authDb, context.platform, data.id))
  )
