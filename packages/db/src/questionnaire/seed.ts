import type { QuestionBinding, QuestionOption, QuestionType, RepeaterColumn } from "@workspace/domain"

import type { Db } from "../client.ts"
import { qQuestions, qSections, questionnaireTemplates } from "../schema.ts"
import seedData from "./seed-v1.json" with { type: "json" }

type SeedV1Question = {
  key: string
  type: QuestionType
  labelAr: string
  labelFr: string
  helpAr?: string | null
  helpFr?: string | null
  required: boolean
  unit?: string | null
  options?: QuestionOption[] | null
  columns?: RepeaterColumn[] | null
  binding?: QuestionBinding | null
  position: number
}

type SeedV1Section = {
  position: number
  titleAr: string
  titleFr: string
  descriptionAr?: string | null
  descriptionFr?: string | null
  questions: SeedV1Question[]
}

type SeedV1Data = {
  version: number
  titleAr: string
  titleFr: string
  sections: SeedV1Section[]
}

export async function seedQuestionnaireV1(db: Db): Promise<void> {
  const data = seedData as SeedV1Data
  await db.transaction(async (tx) => {
    const existingTemplates = await tx
      .select({
        id: questionnaireTemplates.id,
        version: questionnaireTemplates.version,
        status: questionnaireTemplates.status,
      })
      .from(questionnaireTemplates)
      .for("update")

    const hasPublished = existingTemplates.some((t) => t.status === "published")
    if (hasPublished) {
      return
    }

    let version = data.version
    if (existingTemplates.length > 0) {
      const maxVersion = Math.max(...existingTemplates.map((t) => t.version))
      version = maxVersion + 1
    }

    const now = new Date()
    const [tpl] = await tx
      .insert(questionnaireTemplates)
      .values({
        version,
        status: "published",
        titleAr: data.titleAr,
        titleFr: data.titleFr,
        createdAt: now,
        publishedAt: now,
        createdBy: "seed",
      })
      .returning()

    if (!tpl) throw new Error("insert returned no template row")

    for (const sec of data.sections) {
      const [newSec] = await tx
        .insert(qSections)
        .values({
          templateId: tpl.id,
          position: sec.position,
          titleAr: sec.titleAr,
          titleFr: sec.titleFr,
          descriptionAr: sec.descriptionAr ?? null,
          descriptionFr: sec.descriptionFr ?? null,
        })
        .returning()

      if (!newSec) throw new Error("insert returned no section row")

      if (sec.questions.length > 0) {
        await tx.insert(qQuestions).values(
          sec.questions.map((q) => ({
            sectionId: newSec.id,
            templateId: tpl.id,
            position: q.position,
            key: q.key,
            type: q.type,
            labelAr: q.labelAr,
            labelFr: q.labelFr,
            helpAr: q.helpAr ?? null,
            helpFr: q.helpFr ?? null,
            required: q.required,
            unit: q.unit ?? null,
            options: q.options ?? null,
            columns: q.columns ?? null,
            binding: q.binding ?? null,
          }))
        )
      }
    }
  })
}
