import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

import { afterEach, beforeEach, describe, expect, test } from "vitest"

import { ValidationError, validateTemplate, type TemplateDraft } from "@workspace/domain"

import { createTestDb } from "../client.ts"
import { qSections, questionnaireTemplates } from "../schema.ts"
import { isUniqueViolation } from "../settings/audit-snapshot.ts"
import { PermissionDeniedError } from "../tenant.ts"
import {
  addQuestion,
  addSection,
  createDraft,
  deleteQuestion,
  deleteSection,
  getLatestPublished,
  getTemplate,
  moveQuestion,
  moveSection,
  publishTemplate,
  retireTemplate,
  updateQuestion,
  updateSection,
  updateTemplateTitle,
  type PlatformContext,
} from "./repository.ts"
import { seedQuestionnaireV1 } from "./seed.ts"

const seedPath = fileURLToPath(new URL("./seed-v1.json", import.meta.url))
const seedJson = JSON.parse(readFileSync(seedPath, "utf-8")) as {
  version: number
  titleAr: string
  titleFr: string
  sections: { questions: unknown[] }[]
}

let testDb: Awaited<ReturnType<typeof createTestDb>>
const adminCtx: PlatformContext = { userId: "admin-user", isPlatformAdmin: true }
const nonAdminCtx: PlatformContext = { userId: "regular-user", isPlatformAdmin: false }

beforeEach(async () => {
  testDb = await createTestDb()
})

afterEach(async () => {
  await testDb.close()
})

describe("questionnaire repository", () => {
  test("published template is immutable", async () => {
    const draft = await testDb.asAdmin((admin) => createDraft(admin, adminCtx))
    const sec = await testDb.asAdmin((admin) =>
      addSection(admin, adminCtx, draft.id, {
        titleAr: "القسم الأول",
        titleFr: "Section 1",
      })
    )
    const q = await testDb.asAdmin((admin) =>
      addQuestion(admin, adminCtx, sec.id, {
        key: "test_q1",
        type: "text",
        labelAr: "سؤال 1",
        labelFr: "Question 1",
      })
    )
    const published = await testDb.asAdmin((admin) =>
      publishTemplate(admin, adminCtx, draft.id)
    )
    expect(published.status).toBe("published")

    await expect(
      testDb.asAdmin((admin) =>
        updateTemplateTitle(admin, adminCtx, draft.id, {
          titleAr: "عنوان جديد",
          titleFr: "Nouveau titre",
        })
      )
    ).rejects.toMatchObject({ key: "errors.questionnaire.notEditable" })

    await expect(
      testDb.asAdmin((admin) =>
        addSection(admin, adminCtx, draft.id, {
          titleAr: "قسم آخر",
          titleFr: "Autre section",
        })
      )
    ).rejects.toMatchObject({ key: "errors.questionnaire.notEditable" })

    await expect(
      testDb.asAdmin((admin) =>
        updateSection(admin, adminCtx, sec.id, {
          titleAr: "قسم معدل",
          titleFr: "Section modifiée",
        })
      )
    ).rejects.toMatchObject({ key: "errors.questionnaire.notEditable" })

    await expect(
      testDb.asAdmin((admin) => moveSection(admin, adminCtx, sec.id, "down"))
    ).rejects.toMatchObject({ key: "errors.questionnaire.notEditable" })

    await expect(
      testDb.asAdmin((admin) => deleteSection(admin, adminCtx, sec.id))
    ).rejects.toMatchObject({ key: "errors.questionnaire.notEditable" })

    await expect(
      testDb.asAdmin((admin) =>
        addQuestion(admin, adminCtx, sec.id, {
          key: "test_q2",
          type: "text",
          labelAr: "سؤال 2",
          labelFr: "Question 2",
        })
      )
    ).rejects.toMatchObject({ key: "errors.questionnaire.notEditable" })

    await expect(
      testDb.asAdmin((admin) =>
        updateQuestion(admin, adminCtx, q.id, {
          key: "test_q1",
          type: "text",
          labelAr: "سؤال معدل",
          labelFr: "Question modifiée",
        })
      )
    ).rejects.toMatchObject({ key: "errors.questionnaire.notEditable" })

    await expect(
      testDb.asAdmin((admin) => moveQuestion(admin, adminCtx, q.id, "down"))
    ).rejects.toMatchObject({ key: "errors.questionnaire.notEditable" })

    await expect(
      testDb.asAdmin((admin) => deleteQuestion(admin, adminCtx, q.id))
    ).rejects.toMatchObject({ key: "errors.questionnaire.notEditable" })

    await expect(
      testDb.asAdmin((admin) => publishTemplate(admin, adminCtx, draft.id))
    ).rejects.toMatchObject({ key: "errors.questionnaire.notEditable" })

    const current = await getTemplate(testDb.db, draft.id)
    expect(current.titleAr).toBe(draft.titleAr)
    expect(current.sections).toHaveLength(1)
    expect(current.sections[0]?.questions).toHaveLength(1)
  })

  test("publish rejects invalid bindings", async () => {
    const draft = await testDb.asAdmin((admin) => createDraft(admin, adminCtx))
    const sec = await testDb.asAdmin((admin) =>
      addSection(admin, adminCtx, draft.id, {
        titleAr: "القسم الأول",
        titleFr: "Section 1",
      })
    )
    await testDb.asAdmin((admin) =>
      addQuestion(admin, adminCtx, sec.id, {
        key: "val_method",
        type: "text",
        labelAr: "طريقة التقييم",
        labelFr: "Méthode d’évaluation",
        binding: { target: "policy", key: "costing.valuation" },
      })
    )

    const error = await testDb
      .asAdmin((admin) => publishTemplate(admin, adminCtx, draft.id))
      .catch((err: unknown) => err)

    expect(error).toBeInstanceOf(ValidationError)
    expect((error as ValidationError).fieldErrors).toMatchObject({
      "sections.0.questions.0.binding": "errors.questionnaire.binding.typeMismatch",
    })

    const current = await getTemplate(testDb.db, draft.id)
    expect(current.status).toBe("draft")
    expect(current.publishedAt).toBeNull()
  })

  test("non-admin cannot edit templates", async () => {
    const draft = await testDb.asAdmin((admin) => createDraft(admin, adminCtx))
    const sec = await testDb.asAdmin((admin) =>
      addSection(admin, adminCtx, draft.id, {
        titleAr: "القسم",
        titleFr: "Section",
      })
    )
    const q = await testDb.asAdmin((admin) =>
      addQuestion(admin, adminCtx, sec.id, {
        key: "q_test",
        type: "text",
        labelAr: "سؤال",
        labelFr: "Question",
      })
    )

    await expect(
      testDb.asAdmin((admin) => createDraft(admin, nonAdminCtx))
    ).rejects.toBeInstanceOf(PermissionDeniedError)

    await expect(
      testDb.asAdmin((admin) =>
        updateTemplateTitle(admin, nonAdminCtx, draft.id, {
          titleAr: "تغيير",
          titleFr: "Changement",
        })
      )
    ).rejects.toBeInstanceOf(PermissionDeniedError)

    await expect(
      testDb.asAdmin((admin) =>
        addSection(admin, nonAdminCtx, draft.id, {
          titleAr: "قسم",
          titleFr: "Section",
        })
      )
    ).rejects.toBeInstanceOf(PermissionDeniedError)

    await expect(
      testDb.asAdmin((admin) =>
        updateSection(admin, nonAdminCtx, sec.id, {
          titleAr: "قسم",
          titleFr: "Section",
        })
      )
    ).rejects.toBeInstanceOf(PermissionDeniedError)

    await expect(
      testDb.asAdmin((admin) => moveSection(admin, nonAdminCtx, sec.id, "down"))
    ).rejects.toBeInstanceOf(PermissionDeniedError)

    await expect(
      testDb.asAdmin((admin) => deleteSection(admin, nonAdminCtx, sec.id))
    ).rejects.toBeInstanceOf(PermissionDeniedError)

    await expect(
      testDb.asAdmin((admin) =>
        addQuestion(admin, nonAdminCtx, sec.id, {
          key: "q_other",
          type: "text",
          labelAr: "سؤال",
          labelFr: "Question",
        })
      )
    ).rejects.toBeInstanceOf(PermissionDeniedError)

    await expect(
      testDb.asAdmin((admin) =>
        updateQuestion(admin, nonAdminCtx, q.id, {
          key: "q_test",
          type: "text",
          labelAr: "سؤال",
          labelFr: "Question",
        })
      )
    ).rejects.toBeInstanceOf(PermissionDeniedError)

    await expect(
      testDb.asAdmin((admin) => moveQuestion(admin, nonAdminCtx, q.id, "down"))
    ).rejects.toBeInstanceOf(PermissionDeniedError)

    await expect(
      testDb.asAdmin((admin) => deleteQuestion(admin, nonAdminCtx, q.id))
    ).rejects.toBeInstanceOf(PermissionDeniedError)

    await expect(
      testDb.asAdmin((admin) => publishTemplate(admin, nonAdminCtx, draft.id))
    ).rejects.toBeInstanceOf(PermissionDeniedError)

    await expect(
      testDb.asAdmin((admin) => retireTemplate(admin, nonAdminCtx, draft.id))
    ).rejects.toBeInstanceOf(PermissionDeniedError)
  })

  test("app_user cannot write questionnaire tables", async () => {
    await expect(
      testDb.db.insert(questionnaireTemplates).values({
        version: 999,
        status: "draft",
        titleAr: "محاولة",
        titleFr: "Tentative",
        createdBy: "malicious",
      })
    ).rejects.toThrow()

    const templates = await testDb.asAdmin((admin) =>
      admin.select().from(questionnaireTemplates)
    )
    expect(templates).toEqual([])
  })

  test("seed v1 is valid and reproducible", async () => {
    await testDb.asAdmin((admin) => seedQuestionnaireV1(admin))

    const latest = await getLatestPublished(testDb.db)
    expect(latest).not.toBeNull()
    if (!latest) throw new Error("latest is null")
    expect(latest.version).toBe(1)
    expect(latest.status).toBe("published")
    expect(latest.sections).toHaveLength(14)

    const seedQuestionsCount = seedJson.sections.reduce(
      (acc: number, sec: { questions: unknown[] }) => acc + sec.questions.length,
      0
    )
    const actualQuestionsCount = latest.sections.reduce(
      (acc, sec) => acc + sec.questions.length,
      0
    )
    expect(actualQuestionsCount).toBe(seedQuestionsCount)

    const draftFromSeed: TemplateDraft = {
      titleAr: latest.titleAr,
      titleFr: latest.titleFr,
      sections: latest.sections.map((sec) => ({
        titleAr: sec.titleAr,
        titleFr: sec.titleFr,
        descriptionAr: sec.descriptionAr,
        descriptionFr: sec.descriptionFr,
        position: sec.position,
        questions: sec.questions.map((q) => ({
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
          position: q.position,
        })),
      })),
    }
    expect(() => validateTemplate(draftFromSeed)).not.toThrow()

    await testDb.asAdmin((admin) => seedQuestionnaireV1(admin))
    const allTemplates = await testDb.asAdmin((admin) =>
      admin.select().from(questionnaireTemplates)
    )
    expect(allTemplates).toHaveLength(1)
  })

  test("draft clones the latest published", async () => {
    await testDb.asAdmin((admin) => seedQuestionnaireV1(admin))
    const published = await getLatestPublished(testDb.db)
    expect(published).not.toBeNull()
    if (!published) throw new Error("published is null")

    const draft = await testDb.asAdmin((admin) => createDraft(admin, adminCtx))
    expect(draft.version).toBe(2)
    expect(draft.status).toBe("draft")
    expect(draft.sections).toHaveLength(published.sections.length)

    const publishedSecIds = new Set(published.sections.map((s) => s.id))
    for (const sec of draft.sections) {
      expect(publishedSecIds.has(sec.id)).toBe(false)
      expect(sec.templateId).toBe(draft.id)
    }

    const publishedQKeys = published.sections.flatMap((s) => s.questions.map((q) => q.key))
    const draftQKeys = draft.sections.flatMap((s) => s.questions.map((q) => q.key))
    expect(draftQKeys).toEqual(publishedQKeys)
  })

  test("only one draft", async () => {
    await testDb.asAdmin((admin) => createDraft(admin, adminCtx))
    await expect(
      testDb.asAdmin((admin) => createDraft(admin, adminCtx))
    ).rejects.toMatchObject({ key: "errors.questionnaire.draftExists" })
  })

  test("the database allows at most one draft", async () => {
    await testDb.asAdmin((admin) =>
      admin.insert(questionnaireTemplates).values({
        version: 1,
        status: "draft",
        titleAr: "مسودة 1",
        titleFr: "Brouillon 1",
        createdBy: adminCtx.userId,
      })
    )

    let caught: unknown
    await expect(
      testDb.asAdmin((admin) =>
        admin.insert(questionnaireTemplates).values({
          version: 2,
          status: "draft",
          titleAr: "مسودة 2",
          titleFr: "Brouillon 2",
          createdBy: adminCtx.userId,
        })
      ).catch((err) => {
        caught = err
        throw err
      })
    ).rejects.toThrow()

    expect(isUniqueViolation(caught)).toBe(true)
  })

  test("status outside the lifecycle is rejected by the database", async () => {
    await expect(
      testDb.asAdmin((admin) =>
        admin.insert(questionnaireTemplates).values({
          version: 1,
          status: "archived",
          titleAr: "استبيان",
          titleFr: "Questionnaire",
          createdBy: adminCtx.userId,
        })
      )
    ).rejects.toThrow()
  })

  test("reorder keeps positions dense", async () => {
    const draft = await testDb.asAdmin((admin) => createDraft(admin, adminCtx))
    const sec = await testDb.asAdmin((admin) =>
      addSection(admin, adminCtx, draft.id, {
        titleAr: "القسم الأول",
        titleFr: "Section 1",
      })
    )
    const q1 = await testDb.asAdmin((admin) =>
      addQuestion(admin, adminCtx, sec.id, {
        key: "q_one",
        type: "text",
        labelAr: "سؤال 1",
        labelFr: "Question 1",
      })
    )
    const q2 = await testDb.asAdmin((admin) =>
      addQuestion(admin, adminCtx, sec.id, {
        key: "q_two",
        type: "text",
        labelAr: "سؤال 2",
        labelFr: "Question 2",
      })
    )
    const q3 = await testDb.asAdmin((admin) =>
      addQuestion(admin, adminCtx, sec.id, {
        key: "q_three",
        type: "text",
        labelAr: "سؤال 3",
        labelFr: "Question 3",
      })
    )

    let tpl = await getTemplate(testDb.db, draft.id)
    let questions = tpl.sections[0]?.questions ?? []
    expect(questions.map((q) => q.position)).toEqual([0, 1, 2])
    expect(questions.map((q) => q.key)).toEqual(["q_one", "q_two", "q_three"])
    expect(questions.map((q) => q.id)).toEqual([q1.id, q2.id, q3.id])

    // Move q2 up
    await testDb.asAdmin((admin) => moveQuestion(admin, adminCtx, q2.id, "up"))
    tpl = await getTemplate(testDb.db, draft.id)
    questions = tpl.sections[0]?.questions ?? []
    expect(questions.map((q) => q.position)).toEqual([0, 1, 2])
    expect(questions.map((q) => q.key)).toEqual(["q_two", "q_one", "q_three"])
    expect(questions.map((q) => q.id)).toEqual([q2.id, q1.id, q3.id])

    // Move q2 down
    await testDb.asAdmin((admin) => moveQuestion(admin, adminCtx, q2.id, "down"))
    tpl = await getTemplate(testDb.db, draft.id)
    questions = tpl.sections[0]?.questions ?? []
    expect(questions.map((q) => q.position)).toEqual([0, 1, 2])
    expect(questions.map((q) => q.key)).toEqual(["q_one", "q_two", "q_three"])
    expect(questions.map((q) => q.id)).toEqual([q1.id, q2.id, q3.id])

    // Delete q2 -> re-number so positions stay dense 0..n-1
    await testDb.asAdmin((admin) => deleteQuestion(admin, adminCtx, q2.id))
    tpl = await getTemplate(testDb.db, draft.id)
    questions = tpl.sections[0]?.questions ?? []
    expect(questions.map((q) => q.position)).toEqual([0, 1])
    expect(questions.map((q) => q.key)).toEqual(["q_one", "q_three"])
    expect(questions.map((q) => q.id)).toEqual([q1.id, q3.id])

    // Test sections reordering & dense re-numbering
    const sec2 = await testDb.asAdmin((admin) =>
      addSection(admin, adminCtx, draft.id, {
        titleAr: "القسم 2",
        titleFr: "Section 2",
      })
    )
    const sec3 = await testDb.asAdmin((admin) =>
      addSection(admin, adminCtx, draft.id, {
        titleAr: "القسم 3",
        titleFr: "Section 3",
      })
    )

    tpl = await getTemplate(testDb.db, draft.id)
    expect(tpl.sections.map((s) => s.position)).toEqual([0, 1, 2])

    await testDb.asAdmin((admin) => moveSection(admin, adminCtx, sec2.id, "up"))
    tpl = await getTemplate(testDb.db, draft.id)
    expect(tpl.sections.map((s) => s.position)).toEqual([0, 1, 2])
    expect(tpl.sections.map((s) => s.id)).toEqual([sec2.id, sec.id, sec3.id])

    await testDb.asAdmin((admin) => deleteSection(admin, adminCtx, sec.id))
    tpl = await getTemplate(testDb.db, draft.id)
    expect(tpl.sections.map((s) => s.position)).toEqual([0, 1])
    expect(tpl.sections.map((s) => s.id)).toEqual([sec2.id, sec3.id])
  })

  test("seed is idempotent", async () => {
    await testDb.asAdmin((admin) => seedQuestionnaireV1(admin))
    await testDb.asAdmin((admin) => seedQuestionnaireV1(admin))
    await testDb.asAdmin((admin) => seedQuestionnaireV1(admin))

    const templates = await testDb.asAdmin((admin) =>
      admin.select().from(questionnaireTemplates)
    )
    expect(templates).toHaveLength(1)

    const sections = await testDb.asAdmin((admin) =>
      admin.select().from(qSections)
    )
    expect(sections).toHaveLength(14)
  })

  test("seedQuestionnaireV1 inserts version max+1 published when draft exists without published", async () => {
    const draft = await testDb.asAdmin((admin) => createDraft(admin, adminCtx))
    expect(draft.version).toBe(1)
    expect(draft.status).toBe("draft")

    await testDb.asAdmin((admin) => seedQuestionnaireV1(admin))

    const published = await getLatestPublished(testDb.db)
    expect(published).not.toBeNull()
    if (!published) throw new Error("published is null")
    expect(published.version).toBe(2)
    expect(published.status).toBe("published")
    expect(published.sections).toHaveLength(14)
  })

  test("retire only older published versions", async () => {
    await testDb.asAdmin((admin) => seedQuestionnaireV1(admin))
    const v1 = await getLatestPublished(testDb.db)
    expect(v1).not.toBeNull()

    if (!v1) throw new Error("v1 is null")
    await expect(
      testDb.asAdmin((admin) => retireTemplate(admin, adminCtx, v1.id))
    ).rejects.toMatchObject({ key: "errors.questionnaire.notRetirable" })

    const draftV2 = await testDb.asAdmin((admin) => createDraft(admin, adminCtx))
    const v2 = await testDb.asAdmin((admin) =>
      publishTemplate(admin, adminCtx, draftV2.id)
    )
    expect(v2.version).toBe(2)

    await expect(
      testDb.asAdmin((admin) => retireTemplate(admin, adminCtx, v2.id))
    ).rejects.toMatchObject({ key: "errors.questionnaire.notRetirable" })

    const retiredV1 = await testDb.asAdmin((admin) =>
      retireTemplate(admin, adminCtx, v1.id)
    )
    expect(retiredV1.status).toBe("retired")

    await expect(
      testDb.asAdmin((admin) => retireTemplate(admin, adminCtx, v1.id))
    ).rejects.toMatchObject({ key: "errors.questionnaire.notRetirable" })
  })

  test("rejects duplicate question key within template", async () => {
    const draft = await testDb.asAdmin((admin) => createDraft(admin, adminCtx))
    const sec1 = await testDb.asAdmin((admin) =>
      addSection(admin, adminCtx, draft.id, {
        titleAr: "القسم 1",
        titleFr: "Section 1",
      })
    )
    const sec2 = await testDb.asAdmin((admin) =>
      addSection(admin, adminCtx, draft.id, {
        titleAr: "القسم 2",
        titleFr: "Section 2",
      })
    )
    await testDb.asAdmin((admin) =>
      addQuestion(admin, adminCtx, sec1.id, {
        key: "my_key",
        type: "text",
        labelAr: "سؤال",
        labelFr: "Question",
      })
    )

    await expect(
      testDb.asAdmin((admin) =>
        addQuestion(admin, adminCtx, sec1.id, {
          key: "my_key",
          type: "number",
          labelAr: "سؤال مكرر",
          labelFr: "Question doublon",
        })
      )
    ).rejects.toMatchObject({
      fieldErrors: { key: "errors.questionnaire.duplicateKey" },
    })

    await expect(
      testDb.asAdmin((admin) =>
        addQuestion(admin, adminCtx, sec2.id, {
          key: "my_key",
          type: "number",
          labelAr: "سؤال مكرر",
          labelFr: "Question doublon",
        })
      )
    ).rejects.toMatchObject({
      fieldErrors: { key: "errors.questionnaire.duplicateKey" },
    })
  })
})
