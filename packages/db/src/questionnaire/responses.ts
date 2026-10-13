import { eq } from "drizzle-orm"

import {
  CATALOGS,
  NotFoundError,
  ValidationError,
  isCatalogName,
  missingRequired,
  normalizeAnswers,
  planApply,
  valuesEqual,
  type ApplyPlan,
  type CurrentSettings,
} from "@workspace/domain"

import type { Db, Tx } from "../client.ts"
import { writeAudit } from "../audit.ts"
import { createCatalogRecord, listCatalog } from "../catalogs/repository.ts"
import { qResponses, tenants } from "../schema.ts"
import { listPolicies, updatePolicy } from "../settings/policies.ts"
import { createSachetType, listSachetTypes } from "../settings/sachet-types.ts"
import { runAsTenant, type TenantContext } from "../tenant.ts"
import { getLatestPublished, getTemplate, type TemplateDetail } from "./repository.ts"

export type ResponseStatus = "in_progress" | "applied"

export type QuestionnaireResponseResult = {
  id: string | null
  templateId: string
  answers: Record<string, unknown>
  status: ResponseStatus
  appliedAt: Date | null
}

export type PreviewApplyResult = {
  plan: ApplyPlan
  missingRequired: string[]
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function loadCurrentSettings(
  tx: Tx,
  ctx: TenantContext,
  template: TemplateDetail
): Promise<CurrentSettings> {
  const policies = await listPolicies(tx as unknown as Db, ctx)

  const [tenantRow] = await tx
    .select({ name: tenants.name, metadata: tenants.metadata })
    .from(tenants)
    .where(eq(tenants.id, ctx.tenantId))

  let area: number | null = null
  let isMetadataObject = true
  if (tenantRow?.metadata !== null && tenantRow?.metadata !== undefined) {
    try {
      const parsed =
        typeof tenantRow.metadata === "string"
          ? JSON.parse(tenantRow.metadata)
          : tenantRow.metadata
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        if ("area" in parsed) {
          const rawArea = (parsed as { area: unknown }).area
          if (typeof rawArea === "number") {
            area = rawArea
          } else if (typeof rawArea === "string" && !Number.isNaN(Number(rawArea))) {
            area = Number(rawArea)
          }
        }
      } else {
        isMetadataObject = false
      }
    } catch {
      isMetadataObject = false
    }
  }

  const tenantSettings = {
    name: tenantRow?.name ?? "",
    area,
    isMetadataObject,
  }

  const boundCatalogs = new Set<string>()
  for (const section of template.sections) {
    for (const question of section.questions) {
      if (question.binding?.target === "catalog") {
        boundCatalogs.add(question.binding.catalog)
      }
    }
  }

  const currentCatalogs: Record<string, { key: string }[]> = {}
  for (const catName of boundCatalogs) {
    if (catName === "sachet_types") {
      const list = await listSachetTypes(tx as unknown as Db, ctx, { includeInactive: true })
      currentCatalogs["sachet_types"] = list.map((item) => ({ key: item.code }))
    } else if (isCatalogName(catName)) {
      const spec = CATALOGS[catName]
      const keyField = catName === "tree_species" ? "nameAr" : (spec.uniqueField ?? spec.labelField)
      const list = await listCatalog(tx as unknown as Db, ctx, catName, { includeInactive: true })
      currentCatalogs[catName] = list.map((item) => ({ key: String(item[keyField] ?? "") }))
    }
  }

  return {
    policies,
    tenant: tenantSettings,
    catalogs: currentCatalogs,
  }
}

/**
 * Returns the nursery's response for templateId, or for the latest published template when omitted.
 * Read permission: null.
 */
export async function getResponse(
  db: Db | Tx,
  ctx: TenantContext,
  templateId?: string
): Promise<QuestionnaireResponseResult> {
  let targetTemplateId = templateId
  if (!targetTemplateId) {
    const latest = await getLatestPublished(db)
    if (!latest) {
      throw new NotFoundError("errors.questionnaire.noPublished")
    }
    targetTemplateId = latest.id
  } else {
    const tpl = await getTemplate(db, targetTemplateId)
    if (tpl.status === "draft") {
      throw new NotFoundError("errors.questionnaire.noPublished")
    }
  }

  return runAsTenant(db as Db, ctx, null, async (tx) => {
    const [row] = await tx
      .select()
      .from(qResponses)
      .where(eq(qResponses.templateId, targetTemplateId))

    if (!row) {
      return {
        id: null,
        templateId: targetTemplateId,
        answers: {},
        status: "in_progress",
        appliedAt: null,
      }
    }

    return {
      id: row.id,
      templateId: row.templateId,
      answers: row.answers ?? {},
      status: (row.status as ResponseStatus) ?? "in_progress",
      appliedAt: row.appliedAt,
    }
  })
}

/**
 * Saves answers for a template section.
 * Merges existing and new answers (null value deletes key), validates with normalizeAnswers,
 * and upserts the row in progress. Requires settings.manage.
 */
export async function saveAnswers(
  db: Db | Tx,
  ctx: TenantContext,
  templateId: string,
  sectionAnswers: Record<string, unknown>
): Promise<QuestionnaireResponseResult> {
  return runAsTenant(db as Db, ctx, "settings.manage", async (tx) => {
    const template = await getTemplate(tx, templateId)
    if (template.status === "draft") {
      throw new NotFoundError("errors.questionnaire.noPublished")
    }

    const [existing] = await tx
      .select()
      .from(qResponses)
      .where(eq(qResponses.templateId, templateId))
      .for("update")

    const merged: Record<string, unknown> = { ...(existing?.answers ?? {}) }
    for (const [key, value] of Object.entries(sectionAnswers)) {
      if (value === null) {
        delete merged[key]
      } else {
        merged[key] = value
      }
    }

    const normalized = normalizeAnswers(template, merged)
    const cleaned: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(normalized)) {
      if (v !== null && v !== undefined) {
        cleaned[k] = v
      }
    }

    const answersDiffer = !existing || !valuesEqual(existing.answers ?? {}, cleaned)
    const nextStatus: ResponseStatus = answersDiffer
      ? "in_progress"
      : ((existing.status as ResponseStatus) ?? "in_progress")
    const nextAppliedAt: Date | null = answersDiffer ? null : (existing.appliedAt ?? null)

    const now = new Date()
    const [saved] = await tx
      .insert(qResponses)
      .values({
        tenantId: ctx.tenantId,
        templateId,
        answers: cleaned,
        status: nextStatus,
        appliedAt: nextAppliedAt,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [qResponses.tenantId, qResponses.templateId],
        set: {
          answers: cleaned,
          status: nextStatus,
          appliedAt: nextAppliedAt,
          updatedAt: now,
        },
      })
      .returning()

    if (!saved) {
      throw new Error("Failed to save questionnaire response")
    }

    return {
      id: saved.id,
      templateId: saved.templateId,
      answers: saved.answers ?? {},
      status: (saved.status as ResponseStatus) ?? "in_progress",
      appliedAt: saved.appliedAt,
    }
  })
}

/**
 * Previews the application plan for a questionnaire response against current settings.
 * Returns the planned writes and any missing required question keys.
 */
export async function previewApply(
  db: Db | Tx,
  ctx: TenantContext,
  responseId: string
): Promise<PreviewApplyResult> {
  return runAsTenant(db as Db, ctx, null, async (tx) => {
    if (!UUID.test(responseId)) {
      throw new NotFoundError("errors.questionnaire.notFound")
    }

    const [resp] = await tx
      .select()
      .from(qResponses)
      .where(eq(qResponses.id, responseId))

    if (!resp) {
      throw new NotFoundError("errors.questionnaire.notFound")
    }

    const template = await getTemplate(tx, resp.templateId)
    const currentSettings = await loadCurrentSettings(tx, ctx, template)

    const plan = planApply(template, resp.answers ?? {}, currentSettings)
    const missing = missingRequired(template, resp.answers ?? {})

    return { plan, missingRequired: missing }
  })
}

/**
 * Applies a questionnaire response to nursery settings in a single transaction.
 * Requires settings.manage. Validates that no required answers are missing.
 * Executes every planned write through existing repository functions.
 */
export async function applyResponse(
  db: Db | Tx,
  ctx: TenantContext,
  responseId: string
): Promise<ApplyPlan> {
  return runAsTenant(db as Db, ctx, "settings.manage", async (tx) => {
    if (!UUID.test(responseId)) {
      throw new NotFoundError("errors.questionnaire.notFound")
    }

    const [resp] = await tx
      .select()
      .from(qResponses)
      .where(eq(qResponses.id, responseId))
      .for("update")

    if (!resp) {
      throw new NotFoundError("errors.questionnaire.notFound")
    }

    const template = await getTemplate(tx, resp.templateId)

    const missing = missingRequired(template, resp.answers ?? {})
    if (missing.length > 0) {
      const fieldErrors: Record<string, string> = {
        answers: "errors.questionnaire.required",
      }
      for (const k of missing) {
        fieldErrors[`answers.${k}`] = "errors.field.required"
      }
      throw new ValidationError(fieldErrors)
    }

    const currentSettings = await loadCurrentSettings(tx, ctx, template)
    const plan = planApply(template, resp.answers ?? {}, currentSettings)

    for (const write of plan.writes) {
      switch (write.kind) {
        case "policy": {
          await updatePolicy(tx as unknown as Db, ctx, write.key, write.value)
          break
        }
        case "catalogCreate": {
          if (write.catalog === "sachet_types") {
            await createSachetType(tx as unknown as Db, ctx, write.input)
          } else if (isCatalogName(write.catalog)) {
            await createCatalogRecord(tx as unknown as Db, ctx, write.catalog, write.input)
          }
          break
        }
        case "tenant": {
          if (write.field === "name") {
            await tx
              .update(tenants)
              .set({ name: String(write.value) })
              .where(eq(tenants.id, ctx.tenantId))
          } else if (write.field === "area") {
            const [tRow] = await tx
              .select({ metadata: tenants.metadata })
              .from(tenants)
              .where(eq(tenants.id, ctx.tenantId))
              .for("update")

            let meta: Record<string, unknown> = {}
            let canUpdateMeta = true
            if (tRow?.metadata !== null && tRow?.metadata !== undefined) {
              try {
                const parsed =
                  typeof tRow.metadata === "string"
                    ? JSON.parse(tRow.metadata)
                    : tRow.metadata
                if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
                  meta = { ...(parsed as Record<string, unknown>) }
                } else {
                  canUpdateMeta = false
                }
              } catch {
                canUpdateMeta = false
              }
            }
            if (canUpdateMeta) {
              meta.area = write.value
              await tx
                .update(tenants)
                .set({ metadata: JSON.stringify(meta) })
                .where(eq(tenants.id, ctx.tenantId))
            }
          }
          break
        }
      }
    }

    const now = new Date()
    await tx
      .update(qResponses)
      .set({
        status: "applied",
        appliedAt: now,
        appliedBy: ctx.userId,
        updatedAt: now,
      })
      .where(eq(qResponses.id, responseId))

    await writeAudit(tx, ctx, {
      action: "questionnaire.apply",
      entityType: "q_responses",
      entityId: responseId,
      after: {
        writes: plan.writes.length,
        rejected: plan.rejected.length,
        needsCompletion: plan.needsCompletion.length,
        conflicts: plan.conflicts.length,
        manual: plan.manual.length,
      },
    })

    return plan
  })
}
