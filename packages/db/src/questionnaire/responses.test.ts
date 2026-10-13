import { eq, sql } from "drizzle-orm"
import { afterEach, beforeEach, describe, expect, test } from "vitest"

import {
  ConflictError,
  DEFAULT_ROLES,
  NotFoundError,
  ValidationError,
  type QuestionBinding,
  type QuestionOption,
  type QuestionType,
  type RepeaterColumn,
} from "@workspace/domain"

import { createTestDb } from "../client.ts"
import { auditLogs, qQuestions, qSections, questionnaireTemplates, sachetTypes, tenants, treeSpecies } from "../schema.ts"
import { listPolicies, updatePolicy } from "../settings/policies.ts"
import { listSachetTypes } from "../settings/sachet-types.ts"
import { createCatalogRecord, listCatalog } from "../catalogs/repository.ts"
import { PermissionDeniedError, type TenantContext } from "../tenant.ts"
import {
  applyResponse,
  getResponse,
  previewApply,
  saveAnswers,
} from "./responses.ts"

let testDb: Awaited<ReturnType<typeof createTestDb>>
let A: TenantContext
let B: TenantContext
let viewerA: TenantContext

beforeEach(async () => {
  testDb = await createTestDb()
  const rows = await testDb.asAdmin((admin) =>
    admin
      .insert(tenants)
      .values([
        { name: "Pépinière A", slug: "nursery-a" },
        { name: "Pépinière B", slug: "nursery-b" },
      ])
      .returning({ id: tenants.id })
  )
  const tenantA = rows[0]
  const tenantB = rows[1]
  if (!tenantA || !tenantB) {
    throw new Error("Failed to seed test tenants")
  }
  A = { tenantId: tenantA.id, userId: "owner-a", permissions: DEFAULT_ROLES.owner }
  B = { tenantId: tenantB.id, userId: "owner-b", permissions: DEFAULT_ROLES.owner }
  viewerA = { tenantId: tenantA.id, userId: "viewer-a", permissions: DEFAULT_ROLES.viewer }
})

afterEach(async () => {
  await testDb.close()
})

async function createPublishedTemplate(
  version: number,
  sections: Array<{
    titleAr?: string
    titleFr?: string
    questions: Array<{
      key: string
      type: QuestionType
      labelAr?: string
      labelFr?: string
      required?: boolean
      options?: QuestionOption[] | null
      columns?: RepeaterColumn[] | null
      binding?: QuestionBinding | null
    }>
  }>
) {
  const [template] = await testDb.asAdmin((admin) =>
    admin
      .insert(questionnaireTemplates)
      .values({
        version,
        status: "published",
        titleAr: `استبيان ${version}`,
        titleFr: `Questionnaire ${version}`,
        createdBy: "admin",
        publishedAt: new Date(),
      })
      .returning()
  )
  if (!template) {
    throw new Error("Template creation failed")
  }

  for (let sIdx = 0; sIdx < sections.length; sIdx++) {
    const s = sections[sIdx]
    if (!s) continue
    const [sec] = await testDb.asAdmin((admin) =>
      admin
        .insert(qSections)
        .values({
          templateId: template.id,
          position: sIdx,
          titleAr: s.titleAr ?? `قسم ${sIdx}`,
          titleFr: s.titleFr ?? `Section ${sIdx}`,
        })
        .returning()
    )
    if (!sec) {
      throw new Error("Section creation failed")
    }

    for (let qIdx = 0; qIdx < s.questions.length; qIdx++) {
      const q = s.questions[qIdx]
      if (!q) continue
      const [question] = await testDb.asAdmin((admin) =>
        admin
          .insert(qQuestions)
          .values({
            sectionId: sec.id,
            templateId: template.id,
            position: qIdx,
            key: q.key,
            type: q.type,
            labelAr: q.labelAr ?? `سؤال ${q.key}`,
            labelFr: q.labelFr ?? `Question ${q.key}`,
            required: q.required ?? false,
            options: q.options ?? null,
            columns: q.columns ?? null,
            binding: q.binding ?? null,
          })
          .returning()
      )
      if (!question) {
        throw new Error("Question creation failed")
      }
    }
  }

  return template
}

describe("questionnaire responses", () => {
  test("apply is additive and idempotent", async () => {
    const template = await createPublishedTemplate(1, [
      {
        questions: [
          {
            key: "species",
            type: "long_text",
            binding: { target: "catalog", catalog: "tree_species", mode: "values", field: "nameAr" },
          },
          {
            key: "allow_neg",
            type: "boolean",
            binding: { target: "policy", key: "stock.allow_negative" },
          },
        ],
      },
    ])

    // Pre-create 5 species for tenant A
    const speciesNames = ["Pin d’Alep", "Cyprès", "Cèdre de l’Atlas", "Olivier", "Caroubier"]
    for (const name of speciesNames) {
      await createCatalogRecord(testDb.db, A, "tree_species", {
        nameAr: name,
        nameFr: name,
        category: "other",
      })
    }

    // Answers list only 2 of the 5 already present species, plus unchanged policy
    const saved = await saveAnswers(testDb.db, A, template.id, {
      species: "Pin d’Alep\nCyprès",
      allow_neg: false,
    })
    expect(saved.status).toBe("in_progress")

    if (!saved.id) {
      throw new Error("Expected saved.id to be non-null")
    }

    const preview = await previewApply(testDb.db, A, saved.id)
    expect(preview.plan.writes).toHaveLength(0)
    expect(preview.plan.unchanged.length).toBeGreaterThanOrEqual(2)

    const appliedPlan = await applyResponse(testDb.db, A, saved.id)
    expect(appliedPlan.writes).toHaveLength(0)

    // Verify nothing was deleted or deactivated
    const catalog = await listCatalog(testDb.db, A, "tree_species", { includeInactive: true })
    expect(catalog).toHaveLength(5)
    expect(catalog.every((row) => row.active)).toBe(true)

    // Re-apply is idempotent: second apply writes no changes
    const reapplyPlan = await applyResponse(testDb.db, A, saved.id)
    expect(reapplyPlan.writes).toHaveLength(0)
    const catalogAfterReapply = await listCatalog(testDb.db, A, "tree_species", { includeInactive: true })
    expect(catalogAfterReapply).toHaveLength(5)
  })

  test("apply rolls back on failure", async () => {
    const template = await createPublishedTemplate(2, [
      {
        questions: [
          {
            key: "allow_neg",
            type: "boolean",
            binding: { target: "policy", key: "stock.allow_negative" },
          },
          {
            key: "sachets",
            type: "repeater",
            columns: [
              { key: "code", type: "text", labelAr: "رمز", labelFr: "Code" },
              { key: "name", type: "text", labelAr: "اسم", labelFr: "Nom" },
            ],
            binding: {
              target: "catalog",
              catalog: "sachet_types",
              mode: "rows",
              fieldMap: { code: "code", name: "name" },
            },
          },
        ],
      },
    ])

    const saved = await saveAnswers(testDb.db, A, template.id, {
      allow_neg: true,
      sachets: [
        { code: "S-01", name: "Sachet One" },
        { code: "S-02", name: "Sachet Conflict" },
      ],
    })

    if (!saved.id) {
      throw new Error("Expected saved.id to be non-null")
    }

    // Between preview and apply, a unique constraint on sachet name is added and S-02's name is inserted
    await testDb.asAdmin((admin) =>
      admin.execute(
        sql`CREATE UNIQUE INDEX test_sachet_name_unique ON sachet_types (tenant_id, name)`
      )
    )
    await testDb.asAdmin((admin) =>
      admin.insert(sachetTypes).values({
        tenantId: A.tenantId,
        code: "S-EXISTING",
        name: "Sachet Conflict",
      })
    )

    // Apply should fail when creating the second sachet, rolling back the policy update and first sachet
    await expect(applyResponse(testDb.db, A, saved.id)).rejects.toBeInstanceOf(ConflictError)

    // Assert nothing from the plan persisted
    const policies = await listPolicies(testDb.db, A)
    expect(policies["stock.allow_negative"]).toBe(false)

    const sachets = await listSachetTypes(testDb.db, A, { includeInactive: true })
    expect(sachets.some((s) => s.code === "S-01")).toBe(false)

    const resp = await getResponse(testDb.db, A, template.id)
    expect(resp.status).toBe("in_progress")
    expect(resp.appliedAt).toBeNull()

    const audits = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.action, "questionnaire.apply"))
    )
    expect(audits).toHaveLength(0)
  })

  test("invalid repeater rows are reported, valid rows applied", async () => {
    const template = await createPublishedTemplate(3, [
      {
        questions: [
          {
            key: "sachets",
            type: "repeater",
            columns: [
              { key: "code", type: "text", labelAr: "رمز", labelFr: "Code" },
              { key: "name", type: "text", labelAr: "اسم", labelFr: "Nom" },
            ],
            binding: {
              target: "catalog",
              catalog: "sachet_types",
              mode: "rows",
              fieldMap: { code: "code", name: "name" },
            },
          },
        ],
      },
    ])

    const saved = await saveAnswers(testDb.db, A, template.id, {
      sachets: [
        { code: "S-VALID", name: "Valid Sachet" },
        { code: "   ", name: "Invalid Blank Code" },
      ],
    })

    if (!saved.id) {
      throw new Error("Expected saved.id to be non-null")
    }

    const preview = await previewApply(testDb.db, A, saved.id)
    expect(preview.plan.writes).toHaveLength(1)
    expect(preview.plan.rejected).toHaveLength(1)
    expect(preview.plan.rejected[0]).toMatchObject({
      questionKey: "sachets",
      row: 1,
      errors: { code: "errors.field.required" },
    })

    const executed = await applyResponse(testDb.db, A, saved.id)
    expect(executed.writes).toHaveLength(1)
    expect(executed.rejected).toHaveLength(1)

    const sachets = await listSachetTypes(testDb.db, A)
    expect(sachets).toHaveLength(1)
    const firstSachet = sachets[0]
    if (!firstSachet) {
      throw new Error("Expected first sachet to exist")
    }
    expect(firstSachet.code).toBe("S-VALID")

    const resp = await getResponse(testDb.db, A, template.id)
    expect(resp.status).toBe("applied")
  })

  test("policy answers map to stored shapes", async () => {
    const template = await createPublishedTemplate(4, [
      {
        questions: [
          {
            key: "neg_answer",
            type: "text",
            binding: { target: "policy", key: "stock.allow_negative" },
          },
          {
            key: "count_answer",
            type: "text",
            binding: { target: "policy", key: "quality.count_method" },
          },
          {
            key: "nursery_name",
            type: "text",
            binding: { target: "tenant", field: "name" },
          },
          {
            key: "nursery_area",
            type: "number",
            binding: { target: "tenant", field: "area" },
          },
        ],
      },
    ])

    const saved = await saveAnswers(testDb.db, A, template.id, {
      neg_answer: "false",
      count_answer: "sample",
      nursery_name: "Pépinière Al Atlas",
      nursery_area: 7500,
    })

    if (!saved.id) {
      throw new Error("Expected saved.id to be non-null")
    }

    const preview = await previewApply(testDb.db, A, saved.id)
    const countWrite = preview.plan.writes.find(
      (w) => w.kind === "policy" && w.key === "quality.count_method"
    )
    expect(countWrite).toMatchObject({
      kind: "policy",
      key: "quality.count_method",
      value: { method: "sample", samplePct: 10 },
    })

    await applyResponse(testDb.db, A, saved.id)

    const policies = await listPolicies(testDb.db, A)
    expect(policies["stock.allow_negative"]).toBe(false)
    expect(policies["quality.count_method"]).toEqual({ method: "sample", samplePct: 10 })

    const [tenantRow] = await testDb.asAdmin((admin) =>
      admin.select().from(tenants).where(eq(tenants.id, A.tenantId))
    )
    if (!tenantRow) {
      throw new Error("Expected tenant row to exist")
    }
    expect(tenantRow.name).toBe("Pépinière Al Atlas")
    expect(tenantRow.metadata).toContain('"area":7500')
  })

  test("responses are tenant-isolated", async () => {
    const template = await createPublishedTemplate(5, [
      {
        questions: [
          { key: "q1", type: "text" },
        ],
      },
    ])

    const savedA = await saveAnswers(testDb.db, A, template.id, { q1: "Secret A" })
    if (!savedA.id) {
      throw new Error("Expected savedA.id to be non-null")
    }

    // Tenant B cannot see tenant A's response
    const respB = await getResponse(testDb.db, B, template.id)
    expect(respB.id).toBeNull()
    expect(respB.answers).toEqual({})

    // Tenant B cannot preview or apply tenant A's response
    await expect(previewApply(testDb.db, B, savedA.id)).rejects.toBeInstanceOf(NotFoundError)
    await expect(applyResponse(testDb.db, B, savedA.id)).rejects.toBeInstanceOf(NotFoundError)
  })

  test("apply requires settings.manage", async () => {
    const template = await createPublishedTemplate(6, [
      {
        questions: [
          { key: "q1", type: "text" },
        ],
      },
    ])

    const saved = await saveAnswers(testDb.db, A, template.id, { q1: "Ready" })
    if (!saved.id) {
      throw new Error("Expected saved.id to be non-null")
    }

    // Viewer role has no settings.manage permission
    await expect(applyResponse(testDb.db, viewerA, saved.id)).rejects.toBeInstanceOf(
      PermissionDeniedError
    )
  })

  test("required answers block apply", async () => {
    const template = await createPublishedTemplate(7, [
      {
        questions: [
          { key: "req_title", type: "text", required: true },
          { key: "opt_desc", type: "text", required: false },
        ],
      },
    ])

    const saved = await saveAnswers(testDb.db, A, template.id, {
      opt_desc: "Optional value provided",
    })

    if (!saved.id) {
      throw new Error("Expected saved.id to be non-null")
    }

    const preview = await previewApply(testDb.db, A, saved.id)
    expect(preview.missingRequired).toEqual(["req_title"])

    let caughtError: unknown
    try {
      await applyResponse(testDb.db, A, saved.id)
    } catch (err) {
      caughtError = err
    }

    expect(caughtError).toBeInstanceOf(ValidationError)
    const valErr = caughtError as ValidationError
    expect(valErr.fieldErrors).toMatchObject({
      answers: "errors.questionnaire.required",
      "answers.req_title": "errors.field.required",
    })

    const resp = await getResponse(testDb.db, A, template.id)
    expect(resp.status).toBe("in_progress")
  })

  test("resume returns saved answers", async () => {
    const template = await createPublishedTemplate(8, [
      {
        titleAr: "القسم الأول",
        titleFr: "Section 1",
        questions: [{ key: "step1", type: "text" }],
      },
      {
        titleAr: "القسم الثاني",
        titleFr: "Section 2",
        questions: [{ key: "step2", type: "number" }],
      },
    ])

    // Initial getResponse before any save returns empty answers
    const initial = await getResponse(testDb.db, A, template.id)
    expect(initial.id).toBeNull()
    expect(initial.answers).toEqual({})

    // Save section 1
    const s1 = await saveAnswers(testDb.db, A, template.id, { step1: "First Step Done" })
    expect(s1.answers).toEqual({ step1: "First Step Done" })

    // Resume returns section 1 answers
    const resumed1 = await getResponse(testDb.db, A, template.id)
    expect(resumed1.id).toBe(s1.id)
    expect(resumed1.answers).toEqual({ step1: "First Step Done" })

    // Save section 2 merges with section 1
    const s2 = await saveAnswers(testDb.db, A, template.id, { step2: 42 })
    expect(s2.answers).toEqual({ step1: "First Step Done", step2: 42 })

    const resumed2 = await getResponse(testDb.db, A, template.id)
    expect(resumed2.answers).toEqual({ step1: "First Step Done", step2: 42 })

    // Setting a key to null removes it from saved answers
    const s3 = await saveAnswers(testDb.db, A, template.id, { step1: null })
    expect(s3.answers).toEqual({ step2: 42 })

    const resumed3 = await getResponse(testDb.db, A, template.id)
    expect(resumed3.answers).toEqual({ step2: 42 })
  })

  test("apply rolls back on a failed catalog write", async () => {
    // Ensure current value is false so answering true produces a planned write
    await updatePolicy(testDb.db, A, "costing.include_transport_in_material", false)

    const template = await createPublishedTemplate(9, [
      {
        questions: [
          {
            key: "include_transport",
            type: "boolean",
            binding: { target: "policy", key: "costing.include_transport_in_material" },
          },
          {
            key: "species",
            type: "long_text",
            binding: {
              target: "catalog",
              catalog: "tree_species",
              mode: "values",
              field: "nameAr",
            },
          },
        ],
      },
    ])

    const saved = await saveAnswers(testDb.db, A, template.id, {
      include_transport: true,
      species: "Pin d’Alep\nCèdre de l’Atlas",
    })

    if (!saved.id) {
      throw new Error("Expected saved.id to be non-null")
    }

    const preview = await previewApply(testDb.db, A, saved.id)
    expect(preview.plan.writes).toHaveLength(3)

    // Between previewApply and applyResponse, add a unique index on tree_species name_fr
    // and insert a record with name_fr matching the second value
    await testDb.asAdmin((admin) =>
      admin.execute(
        sql`CREATE UNIQUE INDEX test_tree_species_fr_unique ON tree_species (tenant_id, lower(name_fr))`
      )
    )
    await testDb.asAdmin((admin) =>
      admin.insert(treeSpecies).values({
        tenantId: A.tenantId,
        nameAr: "Espèce Existante",
        nameFr: "Cèdre de l’Atlas",
        category: "other",
      })
    )

    // Apply should fail on the second catalog write, rolling back policy and the first species
    await expect(applyResponse(testDb.db, A, saved.id)).rejects.toBeInstanceOf(ConflictError)

    // Assert policy is unchanged
    const policies = await listPolicies(testDb.db, A)
    expect(policies["costing.include_transport_in_material"]).toBe(false)

    // Assert the first value was NOT created
    const catalog = await listCatalog(testDb.db, A, "tree_species", { includeInactive: true })
    expect(catalog.some((s) => s.nameAr === "Pin d’Alep")).toBe(false)

    // Assert response status is still in_progress
    const resp = await getResponse(testDb.db, A, template.id)
    expect(resp.status).toBe("in_progress")
    expect(resp.appliedAt).toBeNull()
  })
})
