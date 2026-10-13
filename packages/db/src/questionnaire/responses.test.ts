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
import { auditLogs, qQuestions, qSections, questionnaireTemplates, sachetTypes, tenants, treeSpecies, wageRules } from "../schema.ts"
import { listPolicies, updatePolicy } from "../settings/policies.ts"
import { listSachetTypes } from "../settings/sachet-types.ts"
import { createCatalogRecord, listCatalog } from "../catalogs/repository.ts"
import { PermissionDeniedError, type TenantContext } from "../tenant.ts"
import { getLatestPublished } from "./repository.ts"
import {
  applyResponse,
  getResponse,
  previewApply,
  saveAnswers,
} from "./responses.ts"
import { seedQuestionnaireV1 } from "./seed.ts"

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

  test("sachet rows store fill weight and price exactly once", async () => {
    const template = await createPublishedTemplate(10, [
      {
        questions: [
          {
            key: "sachets",
            type: "repeater",
            columns: [
              { key: "code", type: "text", labelAr: "الرمز", labelFr: "Code" },
              { key: "name", type: "text", labelAr: "الاسم", labelFr: "Nom" },
              { key: "fill_weight_kg", type: "number", labelAr: "الوزن", labelFr: "Poids" },
              { key: "unit_price_dzd", type: "number", labelAr: "السعر", labelFr: "Prix" },
              { key: "length_cm", type: "number", labelAr: "الطول", labelFr: "Longueur" },
            ],
            binding: {
              target: "catalog",
              catalog: "sachet_types",
              mode: "rows",
              fieldMap: {
                code: "code",
                name: "name",
                fill_weight_kg: "fillWeightKg",
                unit_price_dzd: "unitPriceDzd",
                length_cm: "lengthCm",
              },
            },
          },
        ],
      },
    ])

    const saved = await saveAnswers(testDb.db, A, template.id, {
      sachets: [
        {
          code: "S-07",
          name: "S-07",
          fill_weight_kg: "1,5",
          unit_price_dzd: "12,5",
          length_cm: "20",
        },
      ],
    })
    if (!saved.id) throw new Error("Expected saved.id to be defined")

    await applyResponse(testDb.db, A, saved.id)

    const [row] = await testDb.asAdmin((admin) =>
      admin.select().from(sachetTypes).where(eq(sachetTypes.code, "S-07"))
    )
    expect(row).toBeDefined()
    expect(row?.fillWeightG).toBe(1500)
    expect(row?.unitPrice).toBe(1250n)
    expect(Number(row?.unitPrice)).toBe(1250)
    expect(row?.lengthCm).toBe(20)
  })

  test("money is not multiplied twice", async () => {
    const template = await createPublishedTemplate(11, [
      {
        questions: [
          {
            key: "wages",
            type: "repeater",
            columns: [
              {
                key: "task",
                type: "choice",
                labelAr: "المهمة",
                labelFr: "Tâche",
                options: [
                  { value: "sieving", labelAr: "غربلة", labelFr: "Criblage" },
                  { value: "mixing", labelAr: "خلط", labelFr: "Mélange" },
                ],
              },
              {
                key: "basis",
                type: "choice",
                labelAr: "أساس الدفع",
                labelFr: "Base de paiement",
                options: [
                  { value: "per_ton", labelAr: "لكل طن", labelFr: "Par tonne" },
                  { value: "per_bag", labelAr: "لكل ساشي", labelFr: "Par sachet" },
                ],
              },
              { key: "rate", type: "number", labelAr: "السعر", labelFr: "Tarif" },
              {
                key: "pay_on",
                type: "choice",
                labelAr: "يُحسب على",
                labelFr: "Calculé sur",
                options: [
                  { value: "produced", labelAr: "منتج", labelFr: "Produit" },
                  { value: "accepted", labelAr: "مقبول", labelFr: "Accepté" },
                ],
              },
            ],
            binding: {
              target: "catalog",
              catalog: "wage_rules",
              mode: "rows",
              fieldMap: {
                task: "task",
                basis: "basis",
                rate: "rate",
                pay_on: "payOn",
              },
            },
          },
        ],
      },
    ])

    const saved = await saveAnswers(testDb.db, A, template.id, {
      wages: [
        {
          task: "sieving",
          basis: "per_ton",
          rate: "1500",
          pay_on: "produced",
        },
      ],
    })
    if (!saved.id) throw new Error("Expected saved.id to be defined")

    await applyResponse(testDb.db, A, saved.id)

    const [row] = await testDb.asAdmin((admin) =>
      admin.select().from(wageRules).where(eq(wageRules.tenantId, A.tenantId))
    )
    expect(row).toBeDefined()
    expect(row?.task).toBe("sieving")
    expect(row?.rate).toBe(150000n)
    expect(Number(row?.rate)).toBe(150000)
  })

  test("apply seed v1 with representative answers", async () => {
    await testDb.asAdmin((admin) => seedQuestionnaireV1(admin))
    const latest = await getLatestPublished(testDb.db)
    if (!latest) throw new Error("Expected published template from seed v1")

    const saved = await saveAnswers(testDb.db, A, latest.id, {
      s1_q1: "Pépinière Test Seed",
      s1_q2: 3,
      s2_sachet_types: [
        {
          code: "S-SEED-01",
          name: "S-SEED-01",
          fill_weight_kg: "1,5",
          unit_price_dzd: "12,5",
          length_cm: "20",
        },
      ],
      s3_q7: "Tourbe\nSable",
      s1_q5: "Pin d’Alep\nCèdre",
      s3_q5: false,
      s6_q16: "monthly",
      s6_wage_rules: [
        {
          task: "sieving",
          basis: "per_ton",
          rate: "1500",
          pay_on: "produced",
        },
      ],
    })
    if (!saved.id) throw new Error("Expected saved.id to be defined")

    const preview = await previewApply(testDb.db, A, saved.id)
    const materialsWrites = preview.plan.writes.filter(
      (w) => w.kind === "catalogCreate" && w.catalog === "materials"
    )
    expect(materialsWrites).toHaveLength(0)
    expect(preview.plan.needsCompletion.filter((n) => n.catalog === "materials")).toHaveLength(2)

    const speciesWrites = preview.plan.writes.filter(
      (w) => w.kind === "catalogCreate" && w.catalog === "tree_species"
    )
    expect(speciesWrites).toHaveLength(2)

    const appliedPlan = await applyResponse(testDb.db, A, saved.id)
    expect(appliedPlan).toBeDefined()

    // Assert stored rows match preview creates
    const speciesInDb = await listCatalog(testDb.db, A, "tree_species", { includeInactive: true })
    expect(speciesInDb.some((s) => s.nameAr === "Pin d’Alep")).toBe(true)
    expect(speciesInDb.some((s) => s.nameAr === "Cèdre")).toBe(true)

    const sachetsInDb = await listSachetTypes(testDb.db, A, { includeInactive: true })
    const sFound = sachetsInDb.find((s) => s.code === "S-SEED-01")
    expect(sFound).toBeDefined()
    expect(sFound?.fillWeightG).toBe(1500)
    expect(sFound?.unitPrice).toBe(1250n)

    const wagesInDb = await listCatalog(testDb.db, A, "wage_rules", { includeInactive: true })
    const wFound = wagesInDb.find((w) => w.task === "sieving")
    expect(wFound).toBeDefined()
    expect(wFound?.rate).toBe(150000n)

    const policiesInDb = await listPolicies(testDb.db, A)
    expect(policiesInDb["costing.include_transport_in_material"]).toBe(false)
    expect(policiesInDb["wages.pay_period"]).toBe("monthly")

    const [tRow] = await testDb.asAdmin((admin) =>
      admin.select().from(tenants).where(eq(tenants.id, A.tenantId))
    )
    expect(tRow?.name).toBe("Pépinière Test Seed")

    // Second apply makes zero writes and leaves row counts unchanged
    const speciesCountBefore = speciesInDb.length
    const sachetCountBefore = sachetsInDb.length
    const wageCountBefore = wagesInDb.length

    const secondPlan = await applyResponse(testDb.db, A, saved.id)
    expect(secondPlan.writes).toHaveLength(0)

    const speciesAfter = await listCatalog(testDb.db, A, "tree_species", { includeInactive: true })
    const sachetAfter = await listSachetTypes(testDb.db, A, { includeInactive: true })
    const wageAfter = await listCatalog(testDb.db, A, "wage_rules", { includeInactive: true })

    expect(speciesAfter).toHaveLength(speciesCountBefore)
    expect(sachetAfter).toHaveLength(sachetCountBefore)
    expect(wageAfter).toHaveLength(wageCountBefore)
  })

  test("conflicting answers for one policy do not flip", async () => {
    const template = await createPublishedTemplate(13, [
      {
        questions: [
          {
            key: "base_unit_1",
            type: "choice",
            options: [
              { value: "healthy_seedling", labelAr: "شتلة سليمة", labelFr: "Plant sain" },
              { value: "sown_sachet", labelAr: "ساشي مبذور", labelFr: "Sachet semé" },
            ],
            binding: { target: "policy", key: "production.base_unit_of_output" },
          },
          {
            key: "base_unit_2",
            type: "choice",
            options: [
              { value: "healthy_seedling", labelAr: "شتلة سليمة", labelFr: "Plant sain" },
              { value: "ready_seedling", labelAr: "شتلة جاهزة", labelFr: "Plant prêt" },
            ],
            binding: { target: "policy", key: "production.base_unit_of_output" },
          },
        ],
      },
    ])

    const saved = await saveAnswers(testDb.db, A, template.id, {
      base_unit_1: "sown_sachet",
      base_unit_2: "ready_seedling",
    })
    if (!saved.id) throw new Error("Expected saved.id to be defined")

    const preview = await previewApply(testDb.db, A, saved.id)
    expect(preview.plan.conflicts.some((c) => c.key === "production.base_unit_of_output")).toBe(true)
    const policyWrites = preview.plan.writes.filter(
      (w) => w.kind === "policy" && w.key === "production.base_unit_of_output"
    )
    expect(policyWrites).toHaveLength(0)

    // First apply leaves policy at its previous value
    await applyResponse(testDb.db, A, saved.id)
    let policies = await listPolicies(testDb.db, A)
    expect(policies["production.base_unit_of_output"]).toBe("healthy_seedling")

    // Second apply still leaves policy at its previous value without flipping
    await applyResponse(testDb.db, A, saved.id)
    policies = await listPolicies(testDb.db, A)
    expect(policies["production.base_unit_of_output"]).toBe("healthy_seedling")
  })

  test("re-saving identical answers keeps the applied status", async () => {
    const template = await createPublishedTemplate(14, [
      {
        questions: [
          {
            key: "test_step",
            type: "text",
          },
        ],
      },
    ])

    const s1 = await saveAnswers(testDb.db, A, template.id, { test_step: "Value 1" })
    if (!s1.id) throw new Error("Expected s1.id to be defined")
    expect(s1.status).toBe("in_progress")
    expect(s1.appliedAt).toBeNull()

    await applyResponse(testDb.db, A, s1.id)
    const applied = await getResponse(testDb.db, A, template.id)
    expect(applied.status).toBe("applied")
    expect(applied.appliedAt).not.toBeNull()
    const appliedAt1 = applied.appliedAt

    // Re-saving identical answers keeps applied status and appliedAt timestamp
    const s2 = await saveAnswers(testDb.db, A, template.id, { test_step: "Value 1" })
    expect(s2.status).toBe("applied")
    expect(s2.appliedAt).toEqual(appliedAt1)

    const checkApplied = await getResponse(testDb.db, A, template.id)
    expect(checkApplied.status).toBe("applied")
    expect(checkApplied.appliedAt).toEqual(appliedAt1)

    // Saving a changed answer resets status to in_progress
    const s3 = await saveAnswers(testDb.db, A, template.id, { test_step: "Value Changed" })
    expect(s3.status).toBe("in_progress")
    expect(s3.appliedAt).toBeNull()

    const checkReset = await getResponse(testDb.db, A, template.id)
    expect(checkReset.status).toBe("in_progress")
    expect(checkReset.appliedAt).toBeNull()
  })

  test("tenant name over 120 characters is rejected, not written", async () => {
    const template = await createPublishedTemplate(15, [
      {
        questions: [
          {
            key: "nursery_name",
            type: "text",
            binding: { target: "tenant", field: "name" },
          },
        ],
      },
    ])

    const longName = "Pépinière ".repeat(15)
    const saved = await saveAnswers(testDb.db, A, template.id, {
      nursery_name: longName,
    })
    if (!saved.id) throw new Error("Expected saved.id to be defined")

    const preview = await previewApply(testDb.db, A, saved.id)
    expect(preview.plan.rejected.some((r) => r.questionKey === "nursery_name")).toBe(true)
    const tenantWrites = preview.plan.writes.filter(
      (w) => w.kind === "tenant" && w.field === "name"
    )
    expect(tenantWrites).toHaveLength(0)

    await applyResponse(testDb.db, A, saved.id)

    const [tRow] = await testDb.asAdmin((admin) =>
      admin.select({ name: tenants.name }).from(tenants).where(eq(tenants.id, A.tenantId))
    )
    expect(tRow?.name).toBe("Pépinière A")
  })

  test("draft templates cannot be answered", async () => {
    const [draftTemplate] = await testDb.asAdmin((admin) =>
      admin
        .insert(questionnaireTemplates)
        .values({
          version: 99,
          status: "draft",
          titleAr: "مسودة",
          titleFr: "Brouillon",
          createdBy: "admin",
        })
        .returning()
    )
    if (!draftTemplate) throw new Error("Draft template creation failed")

    await expect(
      saveAnswers(testDb.db, A, draftTemplate.id, { key: "val" })
    ).rejects.toThrow(NotFoundError)

    await expect(
      saveAnswers(testDb.db, A, draftTemplate.id, { key: "val" })
    ).rejects.toMatchObject({
      message: "errors.questionnaire.noPublished",
    })

    await expect(
      getResponse(testDb.db, A, draftTemplate.id)
    ).rejects.toThrow(NotFoundError)

    await expect(
      getResponse(testDb.db, A, draftTemplate.id)
    ).rejects.toMatchObject({
      message: "errors.questionnaire.noPublished",
    })
  })
})
