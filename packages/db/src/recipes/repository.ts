import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm"

import {
  ConflictError,
  NotFoundError,
  ValidationError,
  batchSizeKg,
  canEdit,
  normalizeRecipe,
  type FertilizerStage,
  type RecipeStatus,
  type RecipeValues,
} from "@workspace/domain"

import type { Db, Tx } from "../client.ts"
import { writeAudit } from "../audit.ts"
import { materials, soilRecipeItems, soilRecipes, treeSpecies } from "../schema.ts"
import { auditSnapshot, isUniqueViolation } from "../settings/audit-snapshot.ts"
import { runAsTenant, type TenantContext } from "../tenant.ts"

export type RecipeItemRow = {
  materialId: string
  quantityG: number
  position: number
}

export type RecipeRow = {
  id: string
  name: string
  version: number
  status: RecipeStatus
  fertilizerStage: FertilizerStage
  expectedLossPct: number | null
  speciesId: string | null
  notes: string | null
  approvedAt: Date | null
  approvedBy: string | null
  createdAt: Date
  items: RecipeItemRow[]
  batchSizeKg: number
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function mapConflicts<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write()
  } catch (error) {
    if (isUniqueViolation(error)) throw new ConflictError("errors.catalog.duplicate")
    throw error
  }
}

async function findVisibleRecipe(
  tx: Tx,
  id: string,
  opts?: { forUpdate?: boolean }
): Promise<RecipeRow> {
  if (!UUID.test(id)) throw new NotFoundError("errors.recipe.notFound")
  const [row] = opts?.forUpdate
    ? await tx.select().from(soilRecipes).where(eq(soilRecipes.id, id)).for("update")
    : await tx.select().from(soilRecipes).where(eq(soilRecipes.id, id))
  if (!row) throw new NotFoundError("errors.recipe.notFound")

  const itemRows = await tx
    .select()
    .from(soilRecipeItems)
    .where(eq(soilRecipeItems.recipeId, id))
    .orderBy(asc(soilRecipeItems.position))

  const items: RecipeItemRow[] = itemRows.map((it) => ({
    materialId: it.materialId,
    quantityG: it.quantityG,
    position: it.position,
  }))

  return {
    id: row.id,
    name: row.name,
    version: row.version,
    status: row.status as RecipeStatus,
    fertilizerStage: row.fertilizerStage as FertilizerStage,
    expectedLossPct: row.expectedLossPct,
    speciesId: row.speciesId,
    notes: row.notes,
    approvedAt: row.approvedAt,
    approvedBy: row.approvedBy,
    createdAt: row.createdAt,
    items,
    batchSizeKg: batchSizeKg(items),
  }
}

/**
 * References must be visible under RLS for this tenant.
 * - speciesId: active for new links; keeping existing value on update is allowed even if deactivated.
 * - items: active for new links; keeping existing material in recipe is allowed even if deactivated.
 */
async function checkRecipeReferences(
  tx: Tx,
  values: RecipeValues,
  existing?: { speciesId: string | null; items: { materialId: string }[] }
) {
  const errors: Record<string, string> = {}

  if (values.speciesId !== null) {
    const [row] = await tx
      .select({ active: treeSpecies.active })
      .from(treeSpecies)
      .where(eq(treeSpecies.id, values.speciesId))
    const keepsExistingLink = existing?.speciesId === values.speciesId
    if (!row || (row.active === false && !keepsExistingLink)) {
      errors.speciesId = "errors.field.reference"
    }
  }

  const existingMaterialIds = new Set(existing?.items.map((it) => it.materialId) ?? [])
  for (const [i, item] of values.items.entries()) {
    const [row] = await tx
      .select({ active: materials.active })
      .from(materials)
      .where(eq(materials.id, item.materialId))
    const keepsExisting = existingMaterialIds.has(item.materialId)
    if (!row || (row.active === false && !keepsExisting)) {
      errors[`items.${i}.materialId`] = "errors.field.reference"
    }
  }

  if (Object.keys(errors).length > 0) {
    throw new ValidationError(errors)
  }
}

export async function listRecipes(
  db: Db,
  ctx: TenantContext,
  opts?: { includeArchived?: boolean }
): Promise<RecipeRow[]> {
  return runAsTenant(db, ctx, null, async (tx) => {
    const recipeRows = opts?.includeArchived
      ? await tx
          .select()
          .from(soilRecipes)
          .orderBy(asc(sql`lower(${soilRecipes.name})`), desc(soilRecipes.version))
      : await tx
          .select()
          .from(soilRecipes)
          .where(ne(soilRecipes.status, "archived"))
          .orderBy(asc(sql`lower(${soilRecipes.name})`), desc(soilRecipes.version))

    if (recipeRows.length === 0) return []

    const recipeIds = recipeRows.map((r) => r.id)
    const itemRows = await tx
      .select()
      .from(soilRecipeItems)
      .where(inArray(soilRecipeItems.recipeId, recipeIds))
      .orderBy(asc(soilRecipeItems.position))

    const itemsByRecipe = new Map<string, RecipeItemRow[]>()
    for (const it of itemRows) {
      let list = itemsByRecipe.get(it.recipeId)
      if (!list) {
        list = []
        itemsByRecipe.set(it.recipeId, list)
      }
      list.push({
        materialId: it.materialId,
        quantityG: it.quantityG,
        position: it.position,
      })
    }

    return recipeRows.map((row) => {
      const items = itemsByRecipe.get(row.id) ?? []
      return {
        id: row.id,
        name: row.name,
        version: row.version,
        status: row.status as RecipeStatus,
        fertilizerStage: row.fertilizerStage as FertilizerStage,
        expectedLossPct: row.expectedLossPct,
        speciesId: row.speciesId,
        notes: row.notes,
        approvedAt: row.approvedAt,
        approvedBy: row.approvedBy,
        createdAt: row.createdAt,
        items,
        batchSizeKg: batchSizeKg(items),
      }
    })
  })
}

export async function getRecipe(db: Db, ctx: TenantContext, id: string): Promise<RecipeRow> {
  return runAsTenant(db, ctx, null, async (tx) => {
    return findVisibleRecipe(tx, id)
  })
}

export async function createRecipe(db: Db, ctx: TenantContext, input: unknown): Promise<RecipeRow> {
  return mapConflicts(() =>
    runAsTenant(db, ctx, "batch.approve", async (tx) => {
      const values = normalizeRecipe(input)
      await checkRecipeReferences(tx, values)

      const [existingFamily] = await tx
        .select({ id: soilRecipes.id })
        .from(soilRecipes)
        .where(sql`lower(${soilRecipes.name}) = lower(${values.name})`)
        .limit(1)
      if (existingFamily) {
        throw new ConflictError("errors.catalog.duplicate")
      }

      const [recipeRow] = await tx
        .insert(soilRecipes)
        .values({
          tenantId: ctx.tenantId,
          name: values.name,
          version: 1,
          status: "draft",
          fertilizerStage: values.fertilizerStage,
          expectedLossPct: values.expectedLossPct,
          speciesId: values.speciesId,
          notes: values.notes,
        })
        .returning()
      if (!recipeRow) throw new Error("insert returned no row")

      if (values.items.length > 0) {
        await tx.insert(soilRecipeItems).values(
          values.items.map((it) => ({
            tenantId: ctx.tenantId,
            recipeId: recipeRow.id,
            materialId: it.materialId,
            quantityG: it.quantityG,
            position: it.position,
          }))
        )
      }

      const created = await findVisibleRecipe(tx, recipeRow.id)
      await writeAudit(tx, ctx, {
        action: "soil_recipe.create",
        entityType: "soil_recipes",
        entityId: created.id,
        after: auditSnapshot(created),
      })
      return created
    })
  )
}

export async function updateRecipe(db: Db, ctx: TenantContext, id: string, input: unknown): Promise<RecipeRow> {
  return mapConflicts(() =>
    runAsTenant(db, ctx, "batch.approve", async (tx) => {
      const before = await findVisibleRecipe(tx, id, { forUpdate: true })
      if (!canEdit(before.status)) {
        throw new ConflictError("errors.recipe.notEditable")
      }

      const values = normalizeRecipe(input)
      await checkRecipeReferences(tx, values, {
        speciesId: before.speciesId,
        items: before.items,
      })

      if (values.name.toLowerCase() !== before.name.toLowerCase()) {
        if (before.version > 1) {
          throw new ValidationError({ name: "errors.recipe.familyName" })
        }
        const [existingTarget] = await tx
          .select({ id: soilRecipes.id })
          .from(soilRecipes)
          .where(sql`lower(${soilRecipes.name}) = lower(${values.name})`)
          .limit(1)
        if (existingTarget) {
          throw new ConflictError("errors.catalog.duplicate")
        }
      }

      const updated = await tx
        .update(soilRecipes)
        .set({
          name: values.name,
          fertilizerStage: values.fertilizerStage,
          expectedLossPct: values.expectedLossPct,
          speciesId: values.speciesId,
          notes: values.notes,
        })
        .where(and(eq(soilRecipes.id, id), eq(soilRecipes.status, "draft")))
        .returning({ id: soilRecipes.id })

      if (updated.length === 0) {
        throw new ConflictError("errors.recipe.notEditable")
      }

      await tx.delete(soilRecipeItems).where(eq(soilRecipeItems.recipeId, id))

      if (values.items.length > 0) {
        await tx.insert(soilRecipeItems).values(
          values.items.map((it) => ({
            tenantId: ctx.tenantId,
            recipeId: id,
            materialId: it.materialId,
            quantityG: it.quantityG,
            position: it.position,
          }))
        )
      }

      const after = await findVisibleRecipe(tx, id)
      await writeAudit(tx, ctx, {
        action: "soil_recipe.update",
        entityType: "soil_recipes",
        entityId: id,
        before: auditSnapshot(before),
        after: auditSnapshot(after),
      })
      return after
    })
  )
}

export async function approveRecipe(db: Db, ctx: TenantContext, id: string): Promise<RecipeRow> {
  return mapConflicts(() =>
    runAsTenant(db, ctx, "batch.approve", async (tx) => {
      const before = await findVisibleRecipe(tx, id, { forUpdate: true })
      if (!canEdit(before.status)) {
        throw new ConflictError("errors.recipe.notEditable")
      }

      // FIRST: archive the family's currently approved row (if any)
      await tx
        .update(soilRecipes)
        .set({ status: "archived" })
        .where(
          and(
            sql`lower(${soilRecipes.name}) = lower(${before.name})`,
            eq(soilRecipes.status, "approved")
          )
        )

      // THEN: set this row approved
      const now = new Date()
      const updated = await tx
        .update(soilRecipes)
        .set({
          status: "approved",
          approvedAt: now,
          approvedBy: ctx.userId,
        })
        .where(and(eq(soilRecipes.id, id), eq(soilRecipes.status, "draft")))
        .returning({ id: soilRecipes.id })

      if (updated.length === 0) {
        throw new ConflictError("errors.recipe.notEditable")
      }

      const after = await findVisibleRecipe(tx, id)
      await writeAudit(tx, ctx, {
        action: "soil_recipe.approve",
        entityType: "soil_recipes",
        entityId: id,
        before: auditSnapshot(before),
        after: auditSnapshot(after),
      })
      return after
    })
  )
}

export async function newRecipeVersion(db: Db, ctx: TenantContext, id: string): Promise<RecipeRow> {
  return mapConflicts(() =>
    runAsTenant(db, ctx, "batch.approve", async (tx) => {
      const source = await findVisibleRecipe(tx, id, { forUpdate: true })
      if (canEdit(source.status)) {
        throw new ConflictError("errors.recipe.notEditable")
      }

      // At most one draft per family
      const [existingDraft] = await tx
        .select({ id: soilRecipes.id })
        .from(soilRecipes)
        .where(
          and(
            sql`lower(${soilRecipes.name}) = lower(${source.name})`,
            eq(soilRecipes.status, "draft")
          )
        )
        .limit(1)
      if (existingDraft) {
        throw new ConflictError("errors.recipe.draftExists")
      }

      const [maxRow] = await tx
        .select({ maxVersion: sql<number>`max(${soilRecipes.version})` })
        .from(soilRecipes)
        .where(sql`lower(${soilRecipes.name}) = lower(${source.name})`)
      const nextVersion = (Number(maxRow?.maxVersion) || source.version) + 1

      const [newRecipe] = await tx
        .insert(soilRecipes)
        .values({
          tenantId: ctx.tenantId,
          name: source.name,
          version: nextVersion,
          status: "draft",
          fertilizerStage: source.fertilizerStage,
          expectedLossPct: source.expectedLossPct,
          speciesId: source.speciesId,
          notes: source.notes,
        })
        .returning()
      if (!newRecipe) throw new Error("insert returned no row")

      if (source.items.length > 0) {
        await tx.insert(soilRecipeItems).values(
          source.items.map((it) => ({
            tenantId: ctx.tenantId,
            recipeId: newRecipe.id,
            materialId: it.materialId,
            quantityG: it.quantityG,
            position: it.position,
          }))
        )
      }

      const created = await findVisibleRecipe(tx, newRecipe.id)
      await writeAudit(tx, ctx, {
        action: "soil_recipe.new_version",
        entityType: "soil_recipes",
        entityId: created.id,
        after: auditSnapshot(created),
      })
      return created
    })
  )
}

export async function deleteRecipeDraft(db: Db, ctx: TenantContext, id: string): Promise<void> {
  return runAsTenant(db, ctx, "batch.approve", async (tx) => {
    const before = await findVisibleRecipe(tx, id, { forUpdate: true })
    if (!canEdit(before.status)) {
      throw new ConflictError("errors.recipe.notEditable")
    }

    const deleted = await tx
      .delete(soilRecipes)
      .where(and(eq(soilRecipes.id, id), eq(soilRecipes.status, "draft")))
      .returning({ id: soilRecipes.id })

    if (deleted.length === 0) {
      throw new ConflictError("errors.recipe.notEditable")
    }

    await writeAudit(tx, ctx, {
      action: "soil_recipe.delete",
      entityType: "soil_recipes",
      entityId: id,
      before: auditSnapshot(before),
    })
  })
}
