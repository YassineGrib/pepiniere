import { and, asc, desc, eq, ne, sql } from "drizzle-orm"

import {
  ConflictError,
  NotFoundError,
  ValidationError,
  normalizeQuestion,
  normalizeSection,
  validateTemplate,
  type QuestionBinding,
  type QuestionOption,
  type QuestionType,
  type RepeaterColumn,
  type TemplateDraft,
} from "@workspace/domain"

import type { Db, Tx } from "../client.ts"
import { qQuestions, qSections, questionnaireTemplates } from "../schema.ts"
import { isUniqueViolation } from "../settings/audit-snapshot.ts"
import { PermissionDeniedError } from "../tenant.ts"

export type PlatformContext = {
  userId: string
  isPlatformAdmin: boolean
}

export type TemplateStatus = "draft" | "published" | "retired"

export type TemplateSummary = {
  id: string
  version: number
  status: TemplateStatus
  titleAr: string
  titleFr: string
  createdAt: Date
  publishedAt: Date | null
  createdBy: string
  questionCount: number
}

export type QuestionDetail = {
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

export type SectionDetail = {
  id: string
  templateId: string
  position: number
  titleAr: string
  titleFr: string
  descriptionAr: string | null
  descriptionFr: string | null
  questions: QuestionDetail[]
}

export type TemplateDetail = {
  id: string
  version: number
  status: TemplateStatus
  titleAr: string
  titleFr: string
  createdAt: Date
  publishedAt: Date | null
  createdBy: string
  sections: SectionDetail[]
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function isBlank(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    (typeof value === "string" && value.trim() === "")
  )
}

function assertPlatformAdmin(ctx: PlatformContext): void {
  if (!ctx.isPlatformAdmin) {
    throw new PermissionDeniedError("settings.manage")
  }
}

function formatQuestion(row: typeof qQuestions.$inferSelect): QuestionDetail {
  return {
    id: row.id,
    sectionId: row.sectionId,
    templateId: row.templateId,
    position: row.position,
    key: row.key,
    type: row.type as QuestionType,
    labelAr: row.labelAr,
    labelFr: row.labelFr,
    helpAr: row.helpAr,
    helpFr: row.helpFr,
    required: row.required,
    unit: row.unit,
    options: row.options,
    columns: row.columns,
    binding: row.binding,
  }
}

async function findDraftTemplateForUpdate(tx: Tx, templateId: string) {
  if (!UUID.test(templateId)) {
    throw new NotFoundError("errors.questionnaire.notFound")
  }
  const [template] = await tx
    .select()
    .from(questionnaireTemplates)
    .where(eq(questionnaireTemplates.id, templateId))
    .for("update")

  if (!template) {
    throw new NotFoundError("errors.questionnaire.notFound")
  }
  if (template.status !== "draft") {
    throw new ConflictError("errors.questionnaire.notEditable")
  }
  return template
}

export async function getTemplate(db: Db | Tx, id: string): Promise<TemplateDetail> {
  if (!UUID.test(id)) {
    throw new NotFoundError("errors.questionnaire.notFound")
  }

  const [template] = await db
    .select()
    .from(questionnaireTemplates)
    .where(eq(questionnaireTemplates.id, id))

  if (!template) {
    throw new NotFoundError("errors.questionnaire.notFound")
  }

  const sections = await db
    .select()
    .from(qSections)
    .where(eq(qSections.templateId, id))
    .orderBy(asc(qSections.position))

  const questions = await db
    .select()
    .from(qQuestions)
    .where(eq(qQuestions.templateId, id))
    .orderBy(asc(qQuestions.position))

  const questionsBySection = new Map<string, QuestionDetail[]>()
  for (const q of questions) {
    let list = questionsBySection.get(q.sectionId)
    if (!list) {
      list = []
      questionsBySection.set(q.sectionId, list)
    }
    list.push(formatQuestion(q))
  }

  return {
    id: template.id,
    version: template.version,
    status: template.status as TemplateStatus,
    titleAr: template.titleAr,
    titleFr: template.titleFr,
    createdAt: template.createdAt,
    publishedAt: template.publishedAt,
    createdBy: template.createdBy,
    sections: sections.map((sec) => ({
      id: sec.id,
      templateId: sec.templateId,
      position: sec.position,
      titleAr: sec.titleAr,
      titleFr: sec.titleFr,
      descriptionAr: sec.descriptionAr,
      descriptionFr: sec.descriptionFr,
      questions: questionsBySection.get(sec.id) ?? [],
    })),
  }
}

export async function getLatestPublished(db: Db | Tx): Promise<TemplateDetail | null> {
  const [latest] = await db
    .select({ id: questionnaireTemplates.id })
    .from(questionnaireTemplates)
    .where(eq(questionnaireTemplates.status, "published"))
    .orderBy(desc(questionnaireTemplates.version))
    .limit(1)

  if (!latest) {
    return null
  }

  return getTemplate(db, latest.id)
}

export async function listTemplates(db: Db | Tx): Promise<TemplateSummary[]> {
  const templates = await db
    .select()
    .from(questionnaireTemplates)
    .orderBy(desc(questionnaireTemplates.version))

  if (templates.length === 0) {
    return []
  }

  const counts = await db
    .select({
      templateId: qQuestions.templateId,
      questionCount: sql<number>`count(*)::int`,
    })
    .from(qQuestions)
    .groupBy(qQuestions.templateId)

  const countsMap = new Map<string, number>()
  for (const c of counts) {
    countsMap.set(c.templateId, Number(c.questionCount))
  }

  return templates.map((t) => ({
    id: t.id,
    version: t.version,
    status: t.status as TemplateStatus,
    titleAr: t.titleAr,
    titleFr: t.titleFr,
    createdAt: t.createdAt,
    publishedAt: t.publishedAt,
    createdBy: t.createdBy,
    questionCount: countsMap.get(t.id) ?? 0,
  }))
}

export async function createDraft(db: Db, ctx: PlatformContext): Promise<TemplateDetail> {
  assertPlatformAdmin(ctx)

  try {
    return await db.transaction(async (tx) => {
      const [existingDraft] = await tx
        .select({ id: questionnaireTemplates.id })
        .from(questionnaireTemplates)
        .where(eq(questionnaireTemplates.status, "draft"))
        .for("update")

      if (existingDraft) {
        throw new ConflictError("errors.questionnaire.draftExists")
      }

      const [maxRow] = await tx
        .select({ maxVersion: sql<number>`coalesce(max(${questionnaireTemplates.version}), 0)` })
        .from(questionnaireTemplates)
      const maxVersion = Number(maxRow?.maxVersion ?? 0)

      const [latestPublished] = await tx
        .select()
        .from(questionnaireTemplates)
        .where(eq(questionnaireTemplates.status, "published"))
        .orderBy(desc(questionnaireTemplates.version))
        .limit(1)

      if (latestPublished) {
        const [newTemplate] = await tx
          .insert(questionnaireTemplates)
          .values({
            version: maxVersion + 1,
            status: "draft",
            titleAr: latestPublished.titleAr,
            titleFr: latestPublished.titleFr,
            createdBy: ctx.userId,
          })
          .returning()

        if (!newTemplate) throw new Error("insert returned no template row")

        const sections = await tx
          .select()
          .from(qSections)
          .where(eq(qSections.templateId, latestPublished.id))
          .orderBy(asc(qSections.position))

        const questions = await tx
          .select()
          .from(qQuestions)
          .where(eq(qQuestions.templateId, latestPublished.id))
          .orderBy(asc(qQuestions.position))

        const oldToNewSectionId = new Map<string, string>()
        for (const sec of sections) {
          const [clonedSec] = await tx
            .insert(qSections)
            .values({
              templateId: newTemplate.id,
              position: sec.position,
              titleAr: sec.titleAr,
              titleFr: sec.titleFr,
              descriptionAr: sec.descriptionAr,
              descriptionFr: sec.descriptionFr,
            })
            .returning()

          if (!clonedSec) throw new Error("insert returned no section row")
          oldToNewSectionId.set(sec.id, clonedSec.id)
        }

        if (questions.length > 0) {
          await tx.insert(qQuestions).values(
            questions.map((q) => {
              const newSectionId = oldToNewSectionId.get(q.sectionId)
              if (!newSectionId) throw new Error(`Missing cloned section for ${q.sectionId}`)
              return {
                sectionId: newSectionId,
                templateId: newTemplate.id,
                position: q.position,
                key: q.key,
                type: q.type,
                labelAr: q.labelAr,
                labelFr: q.labelFr,
                helpAr: q.helpAr,
                helpFr: q.helpFr,
                required: q.required,
                unit: q.unit,
                options: q.options,
                columns: q.columns,
                binding: q.binding,
              }
            })
          )
        }

        return getTemplate(tx, newTemplate.id)
      }

      const [newTemplate] = await tx
        .insert(questionnaireTemplates)
        .values({
          version: maxVersion > 0 ? maxVersion + 1 : 1,
          status: "draft",
          titleAr: "استبيان",
          titleFr: "Questionnaire",
          createdBy: ctx.userId,
        })
        .returning()

      if (!newTemplate) throw new Error("insert returned no template row")

      return getTemplate(tx, newTemplate.id)
    })
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ConflictError("errors.questionnaire.draftExists")
    }
    throw error
  }
}

export async function updateTemplateTitle(
  db: Db,
  ctx: PlatformContext,
  id: string,
  input: unknown
): Promise<TemplateDetail> {
  assertPlatformAdmin(ctx)
  if (!UUID.test(id)) throw new NotFoundError("errors.questionnaire.notFound")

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

  if (Object.keys(fieldErrors).length > 0) {
    throw new ValidationError(fieldErrors)
  }

  return db.transaction(async (tx) => {
    await findDraftTemplateForUpdate(tx, id)

    const [updated] = await tx
      .update(questionnaireTemplates)
      .set({ titleAr, titleFr })
      .where(eq(questionnaireTemplates.id, id))
      .returning()

    if (!updated) throw new Error("update returned no row")

    return getTemplate(tx, id)
  })
}

export async function addSection(
  db: Db,
  ctx: PlatformContext,
  templateId: string,
  input: unknown
): Promise<SectionDetail> {
  assertPlatformAdmin(ctx)
  if (!UUID.test(templateId)) throw new NotFoundError("errors.questionnaire.notFound")

  const values = normalizeSection(input)

  return db.transaction(async (tx) => {
    await findDraftTemplateForUpdate(tx, templateId)

    const [countRow] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(qSections)
      .where(eq(qSections.templateId, templateId))
    const position = countRow?.count ?? 0

    const [newSec] = await tx
      .insert(qSections)
      .values({
        templateId,
        position,
        titleAr: values.titleAr,
        titleFr: values.titleFr,
        descriptionAr: values.descriptionAr,
        descriptionFr: values.descriptionFr,
      })
      .returning()

    if (!newSec) throw new Error("insert returned no row")

    return {
      id: newSec.id,
      templateId: newSec.templateId,
      position: newSec.position,
      titleAr: newSec.titleAr,
      titleFr: newSec.titleFr,
      descriptionAr: newSec.descriptionAr,
      descriptionFr: newSec.descriptionFr,
      questions: [],
    }
  })
}

export async function updateSection(
  db: Db,
  ctx: PlatformContext,
  id: string,
  input: unknown
): Promise<SectionDetail> {
  assertPlatformAdmin(ctx)
  if (!UUID.test(id)) throw new NotFoundError("errors.questionnaire.notFound")

  const values = normalizeSection(input)

  return db.transaction(async (tx) => {
    const [section] = await tx.select().from(qSections).where(eq(qSections.id, id))
    if (!section) throw new NotFoundError("errors.questionnaire.notFound")

    await findDraftTemplateForUpdate(tx, section.templateId)

    const [updated] = await tx
      .update(qSections)
      .set({
        titleAr: values.titleAr,
        titleFr: values.titleFr,
        descriptionAr: values.descriptionAr,
        descriptionFr: values.descriptionFr,
      })
      .where(eq(qSections.id, id))
      .returning()

    if (!updated) throw new Error("update returned no row")

    const questions = await tx
      .select()
      .from(qQuestions)
      .where(eq(qQuestions.sectionId, id))
      .orderBy(asc(qQuestions.position))

    return {
      id: updated.id,
      templateId: updated.templateId,
      position: updated.position,
      titleAr: updated.titleAr,
      titleFr: updated.titleFr,
      descriptionAr: updated.descriptionAr,
      descriptionFr: updated.descriptionFr,
      questions: questions.map(formatQuestion),
    }
  })
}

export async function moveSection(
  db: Db,
  ctx: PlatformContext,
  id: string,
  direction: "up" | "down"
): Promise<void> {
  assertPlatformAdmin(ctx)
  if (!UUID.test(id)) throw new NotFoundError("errors.questionnaire.notFound")

  await db.transaction(async (tx) => {
    const [section] = await tx.select().from(qSections).where(eq(qSections.id, id))
    if (!section) throw new NotFoundError("errors.questionnaire.notFound")

    await findDraftTemplateForUpdate(tx, section.templateId)

    const allSections = await tx
      .select()
      .from(qSections)
      .where(eq(qSections.templateId, section.templateId))
      .orderBy(asc(qSections.position))

    const currentIndex = allSections.findIndex((s) => s.id === id)
    if (currentIndex === -1) return
    const targetIndex = direction === "up" ? currentIndex - 1 : currentIndex + 1
    if (targetIndex < 0 || targetIndex >= allSections.length) return

    const current = allSections[currentIndex]
    const target = allSections[targetIndex]
    if (!current || !target) return

    allSections[currentIndex] = target
    allSections[targetIndex] = current

    for (let i = 0; i < allSections.length; i++) {
      const item = allSections[i]
      if (item && item.position !== i) {
        await tx.update(qSections).set({ position: i }).where(eq(qSections.id, item.id))
      }
    }
  })
}

export async function deleteSection(
  db: Db,
  ctx: PlatformContext,
  id: string
): Promise<void> {
  assertPlatformAdmin(ctx)
  if (!UUID.test(id)) throw new NotFoundError("errors.questionnaire.notFound")

  await db.transaction(async (tx) => {
    const [section] = await tx.select().from(qSections).where(eq(qSections.id, id))
    if (!section) throw new NotFoundError("errors.questionnaire.notFound")

    await findDraftTemplateForUpdate(tx, section.templateId)

    await tx.delete(qSections).where(eq(qSections.id, id))

    const remaining = await tx
      .select()
      .from(qSections)
      .where(eq(qSections.templateId, section.templateId))
      .orderBy(asc(qSections.position))

    for (let i = 0; i < remaining.length; i++) {
      const item = remaining[i]
      if (item && item.position !== i) {
        await tx.update(qSections).set({ position: i }).where(eq(qSections.id, item.id))
      }
    }
  })
}

export async function addQuestion(
  db: Db,
  ctx: PlatformContext,
  sectionId: string,
  input: unknown
): Promise<QuestionDetail> {
  assertPlatformAdmin(ctx)
  if (!UUID.test(sectionId)) throw new NotFoundError("errors.questionnaire.notFound")

  const values = normalizeQuestion(input)

  return db.transaction(async (tx) => {
    const [section] = await tx.select().from(qSections).where(eq(qSections.id, sectionId))
    if (!section) throw new NotFoundError("errors.questionnaire.notFound")

    await findDraftTemplateForUpdate(tx, section.templateId)

    const [existingKey] = await tx
      .select({ id: qQuestions.id })
      .from(qQuestions)
      .where(
        and(
          eq(qQuestions.templateId, section.templateId),
          eq(qQuestions.key, values.key)
        )
      )
      .limit(1)

    if (existingKey) {
      throw new ValidationError({ key: "errors.questionnaire.duplicateKey" })
    }

    const [countRow] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(qQuestions)
      .where(eq(qQuestions.sectionId, sectionId))
    const position = countRow?.count ?? 0

    try {
      const [newQ] = await tx
        .insert(qQuestions)
        .values({
          sectionId,
          templateId: section.templateId,
          position,
          key: values.key,
          type: values.type,
          labelAr: values.labelAr,
          labelFr: values.labelFr,
          helpAr: values.helpAr,
          helpFr: values.helpFr,
          required: values.required,
          unit: values.unit,
          options: values.options,
          columns: values.columns,
          binding: values.binding,
        })
        .returning()

      if (!newQ) throw new Error("insert returned no row")

      return formatQuestion(newQ)
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ValidationError({ key: "errors.questionnaire.duplicateKey" })
      }
      throw error
    }
  })
}

export async function updateQuestion(
  db: Db,
  ctx: PlatformContext,
  id: string,
  input: unknown
): Promise<QuestionDetail> {
  assertPlatformAdmin(ctx)
  if (!UUID.test(id)) throw new NotFoundError("errors.questionnaire.notFound")

  const values = normalizeQuestion(input)

  return db.transaction(async (tx) => {
    const [question] = await tx.select().from(qQuestions).where(eq(qQuestions.id, id))
    if (!question) throw new NotFoundError("errors.questionnaire.notFound")

    await findDraftTemplateForUpdate(tx, question.templateId)

    if (values.key !== question.key) {
      const [existingKey] = await tx
        .select({ id: qQuestions.id })
        .from(qQuestions)
        .where(
          and(
            eq(qQuestions.templateId, question.templateId),
            eq(qQuestions.key, values.key),
            ne(qQuestions.id, id)
          )
        )
        .limit(1)

      if (existingKey) {
        throw new ValidationError({ key: "errors.questionnaire.duplicateKey" })
      }
    }

    try {
      const [updated] = await tx
        .update(qQuestions)
        .set({
          key: values.key,
          type: values.type,
          labelAr: values.labelAr,
          labelFr: values.labelFr,
          helpAr: values.helpAr,
          helpFr: values.helpFr,
          required: values.required,
          unit: values.unit,
          options: values.options,
          columns: values.columns,
          binding: values.binding,
        })
        .where(eq(qQuestions.id, id))
        .returning()

      if (!updated) throw new Error("update returned no row")

      return formatQuestion(updated)
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ValidationError({ key: "errors.questionnaire.duplicateKey" })
      }
      throw error
    }
  })
}

export async function moveQuestion(
  db: Db,
  ctx: PlatformContext,
  id: string,
  direction: "up" | "down"
): Promise<void> {
  assertPlatformAdmin(ctx)
  if (!UUID.test(id)) throw new NotFoundError("errors.questionnaire.notFound")

  await db.transaction(async (tx) => {
    const [question] = await tx.select().from(qQuestions).where(eq(qQuestions.id, id))
    if (!question) throw new NotFoundError("errors.questionnaire.notFound")

    await findDraftTemplateForUpdate(tx, question.templateId)

    const allQuestions = await tx
      .select()
      .from(qQuestions)
      .where(eq(qQuestions.sectionId, question.sectionId))
      .orderBy(asc(qQuestions.position))

    const currentIndex = allQuestions.findIndex((q) => q.id === id)
    if (currentIndex === -1) return
    const targetIndex = direction === "up" ? currentIndex - 1 : currentIndex + 1
    if (targetIndex < 0 || targetIndex >= allQuestions.length) return

    const current = allQuestions[currentIndex]
    const target = allQuestions[targetIndex]
    if (!current || !target) return

    allQuestions[currentIndex] = target
    allQuestions[targetIndex] = current

    for (let i = 0; i < allQuestions.length; i++) {
      const item = allQuestions[i]
      if (item && item.position !== i) {
        await tx.update(qQuestions).set({ position: i }).where(eq(qQuestions.id, item.id))
      }
    }
  })
}

export async function deleteQuestion(
  db: Db,
  ctx: PlatformContext,
  id: string
): Promise<void> {
  assertPlatformAdmin(ctx)
  if (!UUID.test(id)) throw new NotFoundError("errors.questionnaire.notFound")

  await db.transaction(async (tx) => {
    const [question] = await tx.select().from(qQuestions).where(eq(qQuestions.id, id))
    if (!question) throw new NotFoundError("errors.questionnaire.notFound")

    await findDraftTemplateForUpdate(tx, question.templateId)

    await tx.delete(qQuestions).where(eq(qQuestions.id, id))

    const remaining = await tx
      .select()
      .from(qQuestions)
      .where(eq(qQuestions.sectionId, question.sectionId))
      .orderBy(asc(qQuestions.position))

    for (let i = 0; i < remaining.length; i++) {
      const item = remaining[i]
      if (item && item.position !== i) {
        await tx.update(qQuestions).set({ position: i }).where(eq(qQuestions.id, item.id))
      }
    }
  })
}

export async function publishTemplate(
  db: Db,
  ctx: PlatformContext,
  id: string
): Promise<TemplateDetail> {
  assertPlatformAdmin(ctx)
  if (!UUID.test(id)) throw new NotFoundError("errors.questionnaire.notFound")

  return db.transaction(async (tx) => {
    const template = await findDraftTemplateForUpdate(tx, id)

    const sections = await tx
      .select()
      .from(qSections)
      .where(eq(qSections.templateId, id))
      .orderBy(asc(qSections.position))

    const questions = await tx
      .select()
      .from(qQuestions)
      .where(eq(qQuestions.templateId, id))
      .orderBy(asc(qQuestions.position))

    const questionsBySection = new Map<string, typeof questions>()
    for (const q of questions) {
      let list = questionsBySection.get(q.sectionId)
      if (!list) {
        list = []
        questionsBySection.set(q.sectionId, list)
      }
      list.push(q)
    }

    const draft: TemplateDraft = {
      titleAr: template.titleAr,
      titleFr: template.titleFr,
      sections: sections.map((sec) => ({
        titleAr: sec.titleAr,
        titleFr: sec.titleFr,
        descriptionAr: sec.descriptionAr,
        descriptionFr: sec.descriptionFr,
        position: sec.position,
        questions: (questionsBySection.get(sec.id) ?? []).map((q) => ({
          key: q.key,
          type: q.type as QuestionType,
          labelAr: q.labelAr,
          labelFr: q.labelFr,
          helpAr: q.helpAr,
          helpFr: q.helpFr,
          required: q.required,
          unit: q.unit,
          options: q.options,
          columns: q.columns,
          binding: q.binding,
          position: q.position,
        })),
      })),
    }

    validateTemplate(draft)

    const now = new Date()
    const [published] = await tx
      .update(questionnaireTemplates)
      .set({
        status: "published",
        publishedAt: now,
      })
      .where(eq(questionnaireTemplates.id, id))
      .returning()

    if (!published) throw new Error("update returned no row")

    return getTemplate(tx, id)
  })
}

export async function retireTemplate(
  db: Db,
  ctx: PlatformContext,
  id: string
): Promise<TemplateDetail> {
  assertPlatformAdmin(ctx)
  if (!UUID.test(id)) throw new NotFoundError("errors.questionnaire.notFound")

  return db.transaction(async (tx) => {
    const [template] = await tx
      .select()
      .from(questionnaireTemplates)
      .where(eq(questionnaireTemplates.id, id))
      .for("update")

    if (!template) {
      throw new NotFoundError("errors.questionnaire.notFound")
    }

    if (template.status !== "published") {
      throw new ConflictError("errors.questionnaire.notRetirable")
    }

    const [maxRow] = await tx
      .select({ maxVersion: sql<number>`coalesce(max(${questionnaireTemplates.version}), 0)` })
      .from(questionnaireTemplates)
      .where(eq(questionnaireTemplates.status, "published"))

    const maxPublishedVersion = Number(maxRow?.maxVersion ?? 0)
    if (template.version >= maxPublishedVersion) {
      throw new ConflictError("errors.questionnaire.notRetirable")
    }

    const [retired] = await tx
      .update(questionnaireTemplates)
      .set({ status: "retired" })
      .where(eq(questionnaireTemplates.id, id))
      .returning()

    if (!retired) throw new Error("update returned no row")

    return getTemplate(tx, id)
  })
}
