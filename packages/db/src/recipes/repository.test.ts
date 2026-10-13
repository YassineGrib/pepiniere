import { afterEach, beforeEach, describe, expect, test } from "vitest"

import {
  ConflictError,
  DEFAULT_ROLES,
  NotFoundError,
  ValidationError,
} from "@workspace/domain"

import { createTestDb } from "../client.ts"
import { auditLogs, tenants } from "../schema.ts"
import { PermissionDeniedError, runAsTenant, type TenantContext } from "../tenant.ts"
import { createCatalogRecord, setCatalogRecordActive } from "../catalogs/repository.ts"
import {
  approveRecipe,
  createRecipe,
  deleteRecipeDraft,
  getRecipe,
  listRecipes,
  newRecipeVersion,
  updateRecipe,
} from "./repository.ts"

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
        { name: "A", slug: "a" },
        { name: "B", slug: "b" },
      ])
      .returning({ id: tenants.id })
  )
  A = { tenantId: rows[0]!.id, userId: "owner-a", permissions: DEFAULT_ROLES.owner }
  B = { tenantId: rows[1]!.id, userId: "owner-b", permissions: DEFAULT_ROLES.owner }
  viewerA = { ...A, userId: "viewer-a", permissions: DEFAULT_ROLES.viewer }
})

afterEach(async () => {
  await testDb.close()
})

const materialTerre = {
  name: "Terre",
  category: "soil",
  baseUnit: "g",
  minStock: "500000",
  tracksLots: false,
  tracksExpiry: false,
}

const materialSable = {
  name: "Sable",
  category: "soil",
  baseUnit: "g",
  minStock: "200000",
  tracksLots: false,
  tracksExpiry: false,
}

const materialCompost = {
  name: "Compost",
  category: "soil",
  baseUnit: "g",
  minStock: "100000",
  tracksLots: false,
  tracksExpiry: false,
}

const pine = {
  nameAr: "صنوبر حلبي",
  nameFr: "Pin d’Alep",
  scientificName: "Pinus halepensis",
  category: "conifer",
}

const errorKeysOf = async (promise: Promise<unknown>) => {
  try {
    await promise
  } catch (error) {
    if (error instanceof ValidationError) return error.fieldErrors
    throw error
  }
  throw new Error("expected ValidationError")
}

describe("soil recipes repository", () => {
  test("a later version cannot be renamed", async () => {
    const m = await createCatalogRecord(testDb.db, A, "materials", materialTerre)

    const v1Draft = await createRecipe(testDb.db, A, {
      name: "Mélange A",
      fertilizerStage: "none",
      items: [{ materialId: m.id, quantityKg: "10" }],
    })
    const v1 = await approveRecipe(testDb.db, A, v1Draft.id)
    const v2 = await newRecipeVersion(testDb.db, A, v1.id)

    // Renaming v2 to a different family name fails with ValidationError (errors.recipe.familyName)
    let error: unknown
    try {
      await updateRecipe(testDb.db, A, v2.id, {
        name: "Mélange B",
        fertilizerStage: "none",
        items: [{ materialId: m.id, quantityKg: "10" }],
      })
    } catch (e) {
      error = e
    }

    expect(error).toBeInstanceOf(ValidationError)
    expect((error as ValidationError).fieldErrors).toMatchObject({
      name: "errors.recipe.familyName",
    })

    // Changing only the case ("mélange a") on v2 is allowed
    const updatedCase = await updateRecipe(testDb.db, A, v2.id, {
      name: "mélange a",
      fertilizerStage: "none",
      items: [{ materialId: m.id, quantityKg: "10" }],
    })
    expect(updatedCase.name).toBe("mélange a")
    expect(updatedCase.version).toBe(2)
  })

  test("renaming v1 draft to an existing family is a conflict", async () => {
    const m = await createCatalogRecord(testDb.db, A, "materials", materialTerre)

    await createRecipe(testDb.db, A, {
      name: "Mélange Existant",
      fertilizerStage: "none",
      items: [{ materialId: m.id, quantityKg: "5" }],
    })

    const draft = await createRecipe(testDb.db, A, {
      name: "Mélange Nouveau",
      fertilizerStage: "none",
      items: [{ materialId: m.id, quantityKg: "5" }],
    })

    let err: unknown
    try {
      await updateRecipe(testDb.db, A, draft.id, {
        name: "mélange existant",
        fertilizerStage: "none",
        items: [{ materialId: m.id, quantityKg: "5" }],
      })
    } catch (e) {
      err = e
    }

    expect(err).toBeInstanceOf(ConflictError)
    expect((err as ConflictError).key).toBe("errors.catalog.duplicate")
  })

  test("approved recipe is immutable", async () => {
    const m1 = await createCatalogRecord(testDb.db, A, "materials", materialTerre)
    const m2 = await createCatalogRecord(testDb.db, A, "materials", materialSable)

    const draft = await createRecipe(testDb.db, A, {
      name: "Mélange Standard",
      fertilizerStage: "during_mixing",
      expectedLossPct: "5",
      notes: "Note initiale",
      items: [
        { materialId: m1.id, quantityKg: "10" },
        { materialId: m2.id, quantityKg: "5" },
      ],
    })

    const approved = await approveRecipe(testDb.db, A, draft.id)
    expect(approved.status).toBe("approved")

    // Attempting to update the approved recipe must fail with errors.recipe.notEditable
    let caughtError: unknown
    try {
      await updateRecipe(testDb.db, A, approved.id, {
        name: "Mélange Modifié",
        fertilizerStage: "none",
        expectedLossPct: "2",
        notes: "Hacked",
        items: [{ materialId: m1.id, quantityKg: "20" }],
      })
    } catch (error) {
      caughtError = error
    }

    expect(caughtError).toBeInstanceOf(ConflictError)
    expect((caughtError as ConflictError).key).toBe("errors.recipe.notEditable")

    // The recipe and its items must remain unchanged
    const unchanged = await getRecipe(testDb.db, A, approved.id)
    expect(unchanged.name).toBe("Mélange Standard")
    expect(unchanged.status).toBe("approved")
    expect(unchanged.fertilizerStage).toBe("during_mixing")
    expect(unchanged.expectedLossPct).toBe(5)
    expect(unchanged.notes).toBe("Note initiale")
    expect(unchanged.items).toEqual(approved.items)
    expect(unchanged.batchSizeKg).toBe(15)
  })

  test("approving v2 archives v1", async () => {
    const m1 = await createCatalogRecord(testDb.db, A, "materials", materialTerre)

    const v1Draft = await createRecipe(testDb.db, A, {
      name: "Substrat A",
      fertilizerStage: "none",
      items: [{ materialId: m1.id, quantityKg: "10" }],
    })

    const v1Approved = await approveRecipe(testDb.db, A, v1Draft.id)
    expect(v1Approved.status).toBe("approved")
    expect(v1Approved.version).toBe(1)

    const v2Draft = await newRecipeVersion(testDb.db, A, v1Approved.id)
    expect(v2Draft.status).toBe("draft")
    expect(v2Draft.version).toBe(2)

    const v2Approved = await approveRecipe(testDb.db, A, v2Draft.id)
    expect(v2Approved.status).toBe("approved")
    expect(v2Approved.version).toBe(2)
    expect(v2Approved.approvedAt).toBeInstanceOf(Date)
    expect(v2Approved.approvedBy).toBe(A.userId)

    // v1 must now be archived
    const v1Fresh = await getRecipe(testDb.db, A, v1Approved.id)
    expect(v1Fresh.status).toBe("archived")

    // Check that exactly one approved row exists in the family
    const allFamily = await listRecipes(testDb.db, A, { includeArchived: true })
    const approvedRows = allFamily.filter(
      (r) => r.name.toLowerCase() === "substrat a" && r.status === "approved"
    )
    expect(approvedRows).toHaveLength(1)
    expect(approvedRows[0]!.id).toBe(v2Approved.id)
  })

  test("rejects another nursery's material in items", async () => {
    const mA = await createCatalogRecord(testDb.db, A, "materials", materialTerre)
    const mB = await createCatalogRecord(testDb.db, B, "materials", materialSable)

    // Foreign material from nursery B rejected
    const errors = await errorKeysOf(
      createRecipe(testDb.db, A, {
        name: "Mélange Foreign",
        fertilizerStage: "none",
        items: [
          { materialId: mA.id, quantityKg: "5" },
          { materialId: mB.id, quantityKg: "5" },
        ],
      })
    )
    expect(errors).toMatchObject({
      "items.1.materialId": "errors.field.reference",
    })
    expect(errors["items.0.materialId"]).toBeUndefined()

    // Inactive material for new recipe rejected
    const mInactive = await createCatalogRecord(testDb.db, A, "materials", materialCompost)
    await setCatalogRecordActive(testDb.db, A, "materials", mInactive.id, false)

    const inactiveErrors = await errorKeysOf(
      createRecipe(testDb.db, A, {
        name: "Mélange Inactive",
        fertilizerStage: "none",
        items: [{ materialId: mInactive.id, quantityKg: "5" }],
      })
    )
    expect(inactiveErrors).toMatchObject({
      "items.0.materialId": "errors.field.reference",
    })
  })

  test("invalid update keeps existing items", async () => {
    const m1 = await createCatalogRecord(testDb.db, A, "materials", materialTerre)
    const m2 = await createCatalogRecord(testDb.db, A, "materials", materialSable)
    const mB = await createCatalogRecord(testDb.db, B, "materials", materialCompost)

    const recipe = await createRecipe(testDb.db, A, {
      name: "Mélange Test",
      fertilizerStage: "during_mixing",
      items: [
        { materialId: m1.id, quantityKg: "10" },
        { materialId: m2.id, quantityKg: "5" },
      ],
    })

    // Invalid update referencing nursery B's material
    await expect(
      updateRecipe(testDb.db, A, recipe.id, {
        name: "Mélange Test",
        fertilizerStage: "during_mixing",
        items: [{ materialId: mB.id, quantityKg: "25" }],
      })
    ).rejects.toBeInstanceOf(ValidationError)

    // Old items must remain completely intact
    const fresh = await getRecipe(testDb.db, A, recipe.id)
    expect(fresh.items).toHaveLength(2)
    expect(fresh.items).toEqual(recipe.items)
    expect(fresh.batchSizeKg).toBe(15)
  })

  test("family is case-insensitive", async () => {
    const m = await createCatalogRecord(testDb.db, A, "materials", materialTerre)

    await createRecipe(testDb.db, A, {
      name: "Mélange Semis",
      fertilizerStage: "none",
      items: [{ materialId: m.id, quantityKg: "10" }],
    })

    // Same family in lower case is a duplicate conflict
    let err = await createRecipe(testDb.db, A, {
      name: "mélange semis",
      fertilizerStage: "none",
      items: [{ materialId: m.id, quantityKg: "5" }],
    }).catch((e) => e)
    expect(err).toBeInstanceOf(ConflictError)
    expect((err as ConflictError).key).toBe("errors.catalog.duplicate")

    // Same family in uppercase is a duplicate conflict
    err = await createRecipe(testDb.db, A, {
      name: "MÉLANGE SEMIS",
      fertilizerStage: "none",
      items: [{ materialId: m.id, quantityKg: "5" }],
    }).catch((e) => e)
    expect(err).toBeInstanceOf(ConflictError)
    expect((err as ConflictError).key).toBe("errors.catalog.duplicate")

    // Updating another recipe to take this family's name is a duplicate conflict
    const other = await createRecipe(testDb.db, A, {
      name: "Autre Recette",
      fertilizerStage: "none",
      items: [{ materialId: m.id, quantityKg: "5" }],
    })

    err = await updateRecipe(testDb.db, A, other.id, {
      name: "mélange semis",
      fertilizerStage: "none",
      items: [{ materialId: m.id, quantityKg: "5" }],
    }).catch((e) => e)
    expect(err).toBeInstanceOf(ConflictError)
    expect((err as ConflictError).key).toBe("errors.catalog.duplicate")
  })

  test("viewer cannot create recipes", async () => {
    const m = await createCatalogRecord(testDb.db, A, "materials", materialTerre)

    const recipeInput = {
      name: "Recette Viewer",
      fertilizerStage: "none",
      items: [{ materialId: m.id, quantityKg: "10" }],
    }

    await expect(createRecipe(testDb.db, viewerA, recipeInput)).rejects.toBeInstanceOf(
      PermissionDeniedError
    )

    const created = await createRecipe(testDb.db, A, recipeInput)

    await expect(updateRecipe(testDb.db, viewerA, created.id, recipeInput)).rejects.toBeInstanceOf(
      PermissionDeniedError
    )
    await expect(approveRecipe(testDb.db, viewerA, created.id)).rejects.toBeInstanceOf(
      PermissionDeniedError
    )
    await expect(deleteRecipeDraft(testDb.db, viewerA, created.id)).rejects.toBeInstanceOf(
      PermissionDeniedError
    )

    const approved = await approveRecipe(testDb.db, A, created.id)
    await expect(newRecipeVersion(testDb.db, viewerA, approved.id)).rejects.toBeInstanceOf(
      PermissionDeniedError
    )
  })

  test("newVersion copies items and bumps version", async () => {
    const m1 = await createCatalogRecord(testDb.db, A, "materials", materialTerre)
    const m2 = await createCatalogRecord(testDb.db, A, "materials", materialSable)
    const sp = await createCatalogRecord(testDb.db, A, "tree_species", pine)

    const v1 = await createRecipe(testDb.db, A, {
      name: "Recette V1",
      fertilizerStage: "after_mixing",
      expectedLossPct: "7,5",
      speciesId: sp.id,
      notes: "Notes V1",
      items: [
        { materialId: m1.id, quantityKg: "10" },
        { materialId: m2.id, quantityKg: "2,5" },
      ],
    })

    await approveRecipe(testDb.db, A, v1.id)

    const v2 = await newRecipeVersion(testDb.db, A, v1.id)

    expect(v2.version).toBe(2)
    expect(v2.status).toBe("draft")
    expect(v2.name).toBe("Recette V1")
    expect(v2.fertilizerStage).toBe("after_mixing")
    expect(v2.expectedLossPct).toBe(7.5)
    expect(v2.speciesId).toBe(sp.id)
    expect(v2.notes).toBe("Notes V1")
    expect(v2.approvedAt).toBeNull()
    expect(v2.approvedBy).toBeNull()
    expect(v2.batchSizeKg).toBe(12.5)

    expect(v2.items).toHaveLength(2)
    expect(v2.items[0]).toEqual({
      materialId: m1.id,
      quantityG: 10000,
      position: 0,
    })
    expect(v2.items[1]).toEqual({
      materialId: m2.id,
      quantityG: 2500,
      position: 1,
    })
  })

  test("second draft for a family is a conflict", async () => {
    const m = await createCatalogRecord(testDb.db, A, "materials", materialTerre)

    const v1 = await createRecipe(testDb.db, A, {
      name: "Recette Draft Conflict",
      fertilizerStage: "none",
      items: [{ materialId: m.id, quantityKg: "10" }],
    })

    await approveRecipe(testDb.db, A, v1.id)
    await newRecipeVersion(testDb.db, A, v1.id)

    // Second draft creation while a draft exists must fail with errors.recipe.draftExists
    let err = await newRecipeVersion(testDb.db, A, v1.id).catch((e) => e)
    expect(err).toBeInstanceOf(ConflictError)
    expect((err as ConflictError).key).toBe("errors.recipe.draftExists")
  })

  test("delete only drafts", async () => {
    const m = await createCatalogRecord(testDb.db, A, "materials", materialTerre)

    const draft = await createRecipe(testDb.db, A, {
      name: "A Supprimer",
      fertilizerStage: "none",
      items: [{ materialId: m.id, quantityKg: "5" }],
    })

    await deleteRecipeDraft(testDb.db, A, draft.id)
    await expect(getRecipe(testDb.db, A, draft.id)).rejects.toBeInstanceOf(NotFoundError)

    // Approved cannot be deleted
    const approved = await createRecipe(testDb.db, A, {
      name: "Ne Pas Supprimer",
      fertilizerStage: "none",
      items: [{ materialId: m.id, quantityKg: "5" }],
    })
    await approveRecipe(testDb.db, A, approved.id)

    let err = await deleteRecipeDraft(testDb.db, A, approved.id).catch((e) => e)
    expect(err).toBeInstanceOf(ConflictError)
    expect((err as ConflictError).key).toBe("errors.recipe.notEditable")

    // Must still exist
    const stillThere = await getRecipe(testDb.db, A, approved.id)
    expect(stillThere.status).toBe("approved")
  })

  test("list hides archived unless asked", async () => {
    const m = await createCatalogRecord(testDb.db, A, "materials", materialTerre)

    // Family 1: v1 will be archived, v2 approved
    const r1 = await createRecipe(testDb.db, A, {
      name: "Famille 1",
      fertilizerStage: "none",
      items: [{ materialId: m.id, quantityKg: "5" }],
    })
    await approveRecipe(testDb.db, A, r1.id)
    const r1v2 = await newRecipeVersion(testDb.db, A, r1.id)
    await approveRecipe(testDb.db, A, r1v2.id)

    // Family 2: draft
    const r2 = await createRecipe(testDb.db, A, {
      name: "Famille 2",
      fertilizerStage: "none",
      items: [{ materialId: m.id, quantityKg: "5" }],
    })

    const defaultList = await listRecipes(testDb.db, A)
    const defaultIds = defaultList.map((r) => r.id)
    expect(defaultIds).toContain(r1v2.id)
    expect(defaultIds).toContain(r2.id)
    expect(defaultIds).not.toContain(r1.id) // r1 is archived

    const fullList = await listRecipes(testDb.db, A, { includeArchived: true })
    const fullIds = fullList.map((r) => r.id)
    expect(fullIds).toContain(r1.id)
    expect(fullIds).toContain(r1v2.id)
    expect(fullIds).toContain(r2.id)
  })

  test("batchSizeKg is computed from items", async () => {
    const m1 = await createCatalogRecord(testDb.db, A, "materials", materialTerre)
    const m2 = await createCatalogRecord(testDb.db, A, "materials", materialSable)
    const m3 = await createCatalogRecord(testDb.db, A, "materials", materialCompost)

    const recipe = await createRecipe(testDb.db, A, {
      name: "Mélange Poids",
      fertilizerStage: "during_mixing",
      items: [
        { materialId: m1.id, quantityKg: "12,5" },
        { materialId: m2.id, quantityKg: "3,25" },
        { materialId: m3.id, quantityKg: "0,25" },
      ],
    })

    expect(recipe.batchSizeKg).toBe(16)
    expect(recipe.items).toHaveLength(3)
    expect(recipe.items[0]).toMatchObject({ materialId: m1.id, quantityG: 12500, position: 0 })
    expect(recipe.items[1]).toMatchObject({ materialId: m2.id, quantityG: 3250, position: 1 })
    expect(recipe.items[2]).toMatchObject({ materialId: m3.id, quantityG: 250, position: 2 })

    const loaded = await getRecipe(testDb.db, A, recipe.id)
    expect(loaded.batchSizeKg).toBe(16)
  })

  test("audit rows are written for each lifecycle action", async () => {
    const m = await createCatalogRecord(testDb.db, A, "materials", materialTerre)

    // 1. Create
    const draft = await createRecipe(testDb.db, A, {
      name: "Recette Audit",
      fertilizerStage: "none",
      items: [{ materialId: m.id, quantityKg: "10" }],
    })

    // 2. Update
    await updateRecipe(testDb.db, A, draft.id, {
      name: "Recette Audit Maj",
      fertilizerStage: "during_mixing",
      items: [{ materialId: m.id, quantityKg: "15" }],
    })

    // 3. Approve
    await approveRecipe(testDb.db, A, draft.id)

    // 4. New version
    await newRecipeVersion(testDb.db, A, draft.id)

    // 5. Delete draft
    const draftToDelete = await createRecipe(testDb.db, A, {
      name: "Recette Temporaire",
      fertilizerStage: "none",
      items: [{ materialId: m.id, quantityKg: "1" }],
    })
    await deleteRecipeDraft(testDb.db, A, draftToDelete.id)

    const auditsA = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(auditLogs)
    )
    const recipeAudits = auditsA.filter((a) => a.entityType === "soil_recipes")
    const actions = recipeAudits.map((a) => a.action)

    expect(actions).toContain("soil_recipe.create")
    expect(actions).toContain("soil_recipe.update")
    expect(actions).toContain("soil_recipe.approve")
    expect(actions).toContain("soil_recipe.new_version")
    expect(actions).toContain("soil_recipe.delete")

    for (const entry of recipeAudits) {
      expect(entry.userId).toBe(A.userId)
    }

    // Cross-tenant: tenant B must see none of tenant A's audits
    const auditsB = await runAsTenant(testDb.db, B, null, (tx) =>
      tx.select().from(auditLogs)
    )
    expect(auditsB.filter((a) => a.entityType === "soil_recipes")).toEqual([])
  })

  test("deactivated species can be kept on update but rejected for new links", async () => {
    const m = await createCatalogRecord(testDb.db, A, "materials", materialTerre)
    const sp = await createCatalogRecord(testDb.db, A, "tree_species", pine)

    const recipe = await createRecipe(testDb.db, A, {
      name: "Recette Pin",
      fertilizerStage: "none",
      speciesId: sp.id,
      items: [{ materialId: m.id, quantityKg: "10" }],
    })

    // Deactivate species
    await setCatalogRecordActive(testDb.db, A, "tree_species", sp.id, false)

    // Existing recipe can keep its now-inactive species
    await expect(
      updateRecipe(testDb.db, A, recipe.id, {
        name: "Recette Pin",
        fertilizerStage: "none",
        speciesId: sp.id,
        notes: "Updated note",
        items: [{ materialId: m.id, quantityKg: "10" }],
      })
    ).resolves.toMatchObject({ notes: "Updated note" })

    // But a new recipe cannot pick an inactive species
    const errors = await errorKeysOf(
      createRecipe(testDb.db, A, {
        name: "Recette Pin 2",
        fertilizerStage: "none",
        speciesId: sp.id,
        items: [{ materialId: m.id, quantityKg: "10" }],
      })
    )
    expect(errors).toMatchObject({ speciesId: "errors.field.reference" })
  })

  test("deactivated material can be kept on update if already in recipe", async () => {
    const m1 = await createCatalogRecord(testDb.db, A, "materials", materialTerre)
    const m2 = await createCatalogRecord(testDb.db, A, "materials", materialSable)

    const recipe = await createRecipe(testDb.db, A, {
      name: "Recette Terre Sable",
      fertilizerStage: "none",
      items: [
        { materialId: m1.id, quantityKg: "10" },
        { materialId: m2.id, quantityKg: "5" },
      ],
    })

    // Deactivate m1
    await setCatalogRecordActive(testDb.db, A, "materials", m1.id, false)

    // Updating the recipe keeping m1 is allowed
    await expect(
      updateRecipe(testDb.db, A, recipe.id, {
        name: "Recette Terre Sable",
        fertilizerStage: "none",
        items: [
          { materialId: m1.id, quantityKg: "12" },
          { materialId: m2.id, quantityKg: "5" },
        ],
      })
    ).resolves.toMatchObject({ batchSizeKg: 17 })

    // But adding a different inactive material is rejected
    const m3 = await createCatalogRecord(testDb.db, A, "materials", materialCompost)
    await setCatalogRecordActive(testDb.db, A, "materials", m3.id, false)

    const errors = await errorKeysOf(
      updateRecipe(testDb.db, A, recipe.id, {
        name: "Recette Terre Sable",
        fertilizerStage: "none",
        items: [
          { materialId: m1.id, quantityKg: "10" },
          { materialId: m3.id, quantityKg: "5" },
        ],
      })
    )
    expect(errors).toMatchObject({ "items.1.materialId": "errors.field.reference" })
  })

  test("getRecipe returns NotFoundError for bad uuid or invisible recipe", async () => {
    await expect(getRecipe(testDb.db, A, "not-a-uuid")).rejects.toBeInstanceOf(NotFoundError)
    await expect(
      getRecipe(testDb.db, A, "00000000-0000-4000-8000-000000000000")
    ).rejects.toBeInstanceOf(NotFoundError)

    const m = await createCatalogRecord(testDb.db, A, "materials", materialTerre)
    const recipeA = await createRecipe(testDb.db, A, {
      name: "Recette A",
      fertilizerStage: "none",
      items: [{ materialId: m.id, quantityKg: "10" }],
    })

    // Cross-tenant: tenant B cannot see tenant A's recipe
    await expect(getRecipe(testDb.db, B, recipeA.id)).rejects.toBeInstanceOf(NotFoundError)
  })

  test("update after approve is rejected even with a stale read", async () => {
    const m = await createCatalogRecord(testDb.db, A, "materials", materialTerre)

    const draft = await createRecipe(testDb.db, A, {
      name: "Recette Concurrent Update",
      fertilizerStage: "none",
      items: [{ materialId: m.id, quantityKg: "10" }],
    })

    const approved = await approveRecipe(testDb.db, A, draft.id)

    let caughtError: unknown
    try {
      await updateRecipe(testDb.db, A, draft.id, {
        name: "Recette Modifiée",
        fertilizerStage: "during_mixing",
        items: [{ materialId: m.id, quantityKg: "20" }],
      })
    } catch (error) {
      caughtError = error
    }

    expect(caughtError).toBeInstanceOf(ConflictError)
    expect((caughtError as ConflictError).key).toBe("errors.recipe.notEditable")

    const unchanged = await getRecipe(testDb.db, A, approved.id)
    expect(unchanged.name).toBe("Recette Concurrent Update")
    expect(unchanged.items).toEqual(approved.items)
  })

  test("second approve is rejected", async () => {
    const m = await createCatalogRecord(testDb.db, A, "materials", materialTerre)

    const draft = await createRecipe(testDb.db, A, {
      name: "Recette Double Approve",
      fertilizerStage: "none",
      items: [{ materialId: m.id, quantityKg: "10" }],
    })

    await approveRecipe(testDb.db, A, draft.id)

    let caughtError: unknown
    try {
      await approveRecipe(testDb.db, A, draft.id)
    } catch (error) {
      caughtError = error
    }

    expect(caughtError).toBeInstanceOf(ConflictError)
    expect((caughtError as ConflictError).key).toBe("errors.recipe.notEditable")

    const audits = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(auditLogs)
    )
    const approveAudits = audits.filter(
      (a) => a.entityType === "soil_recipes" && a.entityId === draft.id && a.action === "soil_recipe.approve"
    )
    expect(approveAudits).toHaveLength(1)
  })

  test("delete after approve is rejected", async () => {
    const m = await createCatalogRecord(testDb.db, A, "materials", materialTerre)

    const draft = await createRecipe(testDb.db, A, {
      name: "Recette Delete Rejet",
      fertilizerStage: "none",
      items: [{ materialId: m.id, quantityKg: "5" }],
    })

    await approveRecipe(testDb.db, A, draft.id)

    let caughtError: unknown
    try {
      await deleteRecipeDraft(testDb.db, A, draft.id)
    } catch (error) {
      caughtError = error
    }

    expect(caughtError).toBeInstanceOf(ConflictError)
    expect((caughtError as ConflictError).key).toBe("errors.recipe.notEditable")

    const stillThere = await getRecipe(testDb.db, A, draft.id)
    expect(stillThere.status).toBe("approved")
  })

  test("sub-gram quantities round-trip", async () => {
    const m = await createCatalogRecord(testDb.db, A, "materials", materialTerre)

    const created = await createRecipe(testDb.db, A, {
      name: "Recette Sub-gram",
      fertilizerStage: "none",
      items: [{ materialId: m.id, quantityKg: "0,0042" }],
    })

    const readBack = await getRecipe(testDb.db, A, created.id)
    const quantityG = readBack.items[0]!.quantityG
    expect(quantityG).toBe(4.2)

    const computedKg = Number((quantityG / 1000).toFixed(6))
    const formattedKg = String(computedKg).replace(".", ",")

    const updated = await updateRecipe(testDb.db, A, created.id, {
      name: "Recette Sub-gram",
      fertilizerStage: "none",
      items: [{ materialId: m.id, quantityKg: formattedKg }],
    })

    expect(updated.items[0]!.quantityG).toBe(4.2)

    const reloaded = await getRecipe(testDb.db, A, created.id)
    expect(reloaded.items[0]!.quantityG).toBe(4.2)
  })
})
