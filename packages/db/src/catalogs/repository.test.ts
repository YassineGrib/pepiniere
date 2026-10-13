import { afterEach, beforeEach, describe, expect, test } from "vitest"

import { ConflictError, DEFAULT_ROLES, NotFoundError, ValidationError } from "@workspace/domain"

import { createTestDb } from "../client.ts"
import { auditLogs, tenants } from "../schema.ts"
import { PermissionDeniedError, runAsTenant, type TenantContext } from "../tenant.ts"
import { createCatalogRecord, listCatalog, setCatalogRecordActive, updateCatalogRecord } from "./repository.ts"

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

const material = { name: "Terre", category: "soil", baseUnit: "g", minStock: "500000", tracksLots: false, tracksExpiry: false }
const pine = { nameAr: "صنوبر حلبي", nameFr: "Pin d’Alep", scientificName: "Pinus halepensis", category: "conifer" }
const profileFor = (speciesId: string) => ({
  speciesId,
  seedsPerKg: "50000",
  expectedGerminationPct: "75",
  seedsPerSachet: "2",
  pretreatment: "soak",
  germinationDays: "21",
  thinningRule: "keep_one",
})
const filling = { task: "filling", basis: "per_bag", rate: "2,00", payOn: "accepted" }
const criteriaFor = (speciesId: string) => ({
  speciesId,
  minAgeDays: "180",
  minHeightCm: "25",
  minStemMm: "4",
  hardeningDays: "14",
})
const protocolFor = (materialId: string, speciesId = "") => ({
  name: "Traitement Fongicide",
  materialId,
  speciesId,
  growthStage: "seedling",
  dose: "2,5",
  doseUnit: "ml_per_l",
  approvedBy: "Ingénieur Agronome",
})
const priceFor = (speciesId: string, ageMonths = "", unitPrice = "45,00") => ({
  segment: "contractor",
  speciesId,
  ageMonths,
  unitPrice,
})

const errorKeysOf = async (promise: Promise<unknown>) => {
  try {
    await promise
  } catch (error) {
    if (error instanceof ValidationError) return error.fieldErrors
    throw error
  }
  throw new Error("expected ValidationError")
}

describe("catalog repository", () => {
  test("create + list materials", async () => {
    const created = await createCatalogRecord(testDb.db, A, "materials", material)
    expect(created).toMatchObject({ name: "Terre", category: "soil", minStock: 500000, active: true })
    expect((await listCatalog(testDb.db, A, "materials")).map((r) => r.name)).toEqual(["Terre"])
    expect(await listCatalog(testDb.db, B, "materials")).toEqual([])
    const audits = await runAsTenant(testDb.db, A, null, (tx) => tx.select().from(auditLogs))
    expect(audits[0]).toMatchObject({ action: "materials.create", entityId: created.id })
  })

  test("duplicate material name (case) is a conflict", async () => {
    await createCatalogRecord(testDb.db, A, "materials", material)
    await expect(createCatalogRecord(testDb.db, A, "materials", { ...material, name: "TERRE" })).rejects.toBeInstanceOf(
      ConflictError
    )
  })

  test("one wage rule per task per nursery", async () => {
    const rule = await createCatalogRecord(testDb.db, A, "wage_rules", filling)
    expect(rule).toMatchObject({ task: "filling", rate: 200n })
    await expect(createCatalogRecord(testDb.db, A, "wage_rules", { ...filling, rate: "3" })).rejects.toBeInstanceOf(
      ConflictError
    )
    await expect(createCatalogRecord(testDb.db, B, "wage_rules", filling)).resolves.toMatchObject({ task: "filling" })
  })

  test("rejects a reference to another nursery's species", async () => {
    const theirs = await createCatalogRecord(testDb.db, B, "tree_species", pine)
    expect(await errorKeysOf(createCatalogRecord(testDb.db, A, "seed_profiles", profileFor(theirs.id)))).toMatchObject({
      speciesId: "errors.field.reference",
    })
    expect(
      await errorKeysOf(
        createCatalogRecord(testDb.db, A, "seed_profiles", profileFor("0b7f5a52-6a6a-4c6e-9c3f-1f2a3b4c5d6e"))
      )
    ).toMatchObject({ speciesId: "errors.field.reference" })
    expect(await listCatalog(testDb.db, A, "seed_profiles")).toEqual([])
  })

  test("seed profile per species is unique", async () => {
    const species = await createCatalogRecord(testDb.db, A, "tree_species", pine)
    await createCatalogRecord(testDb.db, A, "seed_profiles", profileFor(species.id))
    await expect(createCatalogRecord(testDb.db, A, "seed_profiles", profileFor(species.id))).rejects.toBeInstanceOf(
      ConflictError
    )
  })

  test("deactivated species still labels existing profiles", async () => {
    const species = await createCatalogRecord(testDb.db, A, "tree_species", pine)
    const profile = await createCatalogRecord(testDb.db, A, "seed_profiles", profileFor(species.id))
    await setCatalogRecordActive(testDb.db, A, "tree_species", species.id, false)
    // existing profile may keep its (now inactive) species
    await expect(
      updateCatalogRecord(testDb.db, A, "seed_profiles", profile.id, { ...profileFor(species.id), seedsPerKg: "60000" })
    ).resolves.toMatchObject({ seedsPerKg: 60000 })
    // but a new record cannot pick an inactive species
    const other = await createCatalogRecord(testDb.db, A, "tree_species", { ...pine, nameAr: "بلوط", nameFr: "Chêne" })
    await setCatalogRecordActive(testDb.db, A, "tree_species", other.id, false)
    expect(await errorKeysOf(createCatalogRecord(testDb.db, A, "seed_profiles", profileFor(other.id)))).toMatchObject({
      speciesId: "errors.field.reference",
    })
  })

  test("cross-tenant update is NotFound", async () => {
    const mine = await createCatalogRecord(testDb.db, A, "materials", material)
    await expect(updateCatalogRecord(testDb.db, B, "materials", mine.id, material)).rejects.toBeInstanceOf(NotFoundError)
    await expect(setCatalogRecordActive(testDb.db, B, "materials", mine.id, false)).rejects.toBeInstanceOf(NotFoundError)
    await expect(updateCatalogRecord(testDb.db, A, "materials", "not-a-uuid", material)).rejects.toBeInstanceOf(
      NotFoundError
    )
  })

  test("deactivate hides from default list", async () => {
    const mine = await createCatalogRecord(testDb.db, A, "stock_locations", { name: "Dépôt", type: "warehouse" })
    await setCatalogRecordActive(testDb.db, A, "stock_locations", mine.id, false)
    expect(await listCatalog(testDb.db, A, "stock_locations")).toEqual([])
    expect(await listCatalog(testDb.db, A, "stock_locations", { includeInactive: true })).toHaveLength(1)
  })

  test("viewer cannot write catalogs", async () => {
    await expect(createCatalogRecord(testDb.db, viewerA, "materials", material)).rejects.toBeInstanceOf(
      PermissionDeniedError
    )
  })

  test("viewer cannot list wage rules", async () => {
    await expect(listCatalog(testDb.db, viewerA, "wage_rules")).rejects.toBeInstanceOf(PermissionDeniedError)
  })

  test("labor supervisor can list wage rules", async () => {
    const supervisorA: TenantContext = { ...A, userId: "supervisor-a", permissions: DEFAULT_ROLES.labor_supervisor }
    await createCatalogRecord(testDb.db, A, "wage_rules", filling)
    await expect(listCatalog(testDb.db, supervisorA, "wage_rules")).resolves.toMatchObject([{ task: "filling" }])
  })

  test("viewer cannot list price lists", async () => {
    await expect(listCatalog(testDb.db, viewerA, "price_lists")).rejects.toBeInstanceOf(PermissionDeniedError)
  })

  test("accountant can list price lists", async () => {
    const accountantA: TenantContext = { ...A, userId: "accountant-a", permissions: DEFAULT_ROLES.accountant }
    const species = await createCatalogRecord(testDb.db, A, "tree_species", pine)
    await createCatalogRecord(testDb.db, A, "price_lists", priceFor(species.id))
    await expect(listCatalog(testDb.db, accountantA, "price_lists")).resolves.toMatchObject([{ segment: "contractor" }])
  })

  test("rejects unknown catalog names", async () => {
    await expect(listCatalog(testDb.db, A, "users" as never)).rejects.toBeInstanceOf(NotFoundError)
    await expect(createCatalogRecord(testDb.db, A, "__proto__" as never, material)).rejects.toBeInstanceOf(NotFoundError)
  })

  test("quality criteria are unique per species", async () => {
    const species = await createCatalogRecord(testDb.db, A, "tree_species", pine)
    await createCatalogRecord(testDb.db, A, "quality_criteria", criteriaFor(species.id))
    await expect(
      createCatalogRecord(testDb.db, A, "quality_criteria", criteriaFor(species.id))
    ).rejects.toBeInstanceOf(ConflictError)
  })

  test("treatment for all species stores null species", async () => {
    const mat = await createCatalogRecord(testDb.db, A, "materials", material)
    const saved = await createCatalogRecord(testDb.db, A, "treatment_protocols", protocolFor(mat.id, ""))
    expect(saved).toMatchObject({ speciesId: null, name: "Traitement Fongicide" })

    const otherSpecies = await createCatalogRecord(testDb.db, B, "tree_species", pine)
    expect(
      await errorKeysOf(
        createCatalogRecord(
          testDb.db,
          A,
          "treatment_protocols",
          { ...protocolFor(mat.id, otherSpecies.id), name: "Autre Traitement" }
        )
      )
    ).toMatchObject({ speciesId: "errors.field.reference" })
  })

  test("rejects a treatment for another nursery's material", async () => {
    const matB = await createCatalogRecord(testDb.db, B, "materials", material)
    expect(
      await errorKeysOf(
        createCatalogRecord(testDb.db, A, "treatment_protocols", protocolFor(matB.id))
      )
    ).toMatchObject({ materialId: "errors.field.reference" })
  })

  test("updating a treatment protocol to reference another nursery's species is rejected", async () => {
    const mat = await createCatalogRecord(testDb.db, A, "materials", material)
    const proto = await createCatalogRecord(testDb.db, A, "treatment_protocols", protocolFor(mat.id, ""))
    const theirs = await createCatalogRecord(testDb.db, B, "tree_species", pine)
    expect(
      await errorKeysOf(
        updateCatalogRecord(testDb.db, A, "treatment_protocols", proto.id, {
          ...protocolFor(mat.id),
          speciesId: theirs.id,
        })
      )
    ).toMatchObject({ speciesId: "errors.field.reference" })
  })

  test("duplicate price row with blank age is a conflict", async () => {
    const speciesA = await createCatalogRecord(testDb.db, A, "tree_species", pine)
    await createCatalogRecord(testDb.db, A, "price_lists", priceFor(speciesA.id, "", "45,00"))
    await expect(
      createCatalogRecord(testDb.db, A, "price_lists", priceFor(speciesA.id, "", "45,00"))
    ).rejects.toBeInstanceOf(ConflictError)

    await expect(
      createCatalogRecord(testDb.db, A, "price_lists", priceFor(speciesA.id, "12", "45,00"))
    ).resolves.toMatchObject({ segment: "contractor", ageMonths: 12 })

    const speciesB = await createCatalogRecord(testDb.db, B, "tree_species", pine)
    await expect(
      createCatalogRecord(testDb.db, B, "price_lists", priceFor(speciesB.id, "", "45,00"))
    ).resolves.toMatchObject({ segment: "contractor" })
  })

  test("treatment dose validation enforces scale and positive range", async () => {
    const mat = await createCatalogRecord(testDb.db, A, "materials", material)
    expect(
      await errorKeysOf(
        createCatalogRecord(testDb.db, A, "treatment_protocols", { ...protocolFor(mat.id), dose: "0,0004" })
      )
    ).toMatchObject({ dose: "errors.field.decimals" })
    expect(
      await errorKeysOf(
        createCatalogRecord(testDb.db, A, "treatment_protocols", { ...protocolFor(mat.id), dose: "0" })
      )
    ).toMatchObject({ dose: "errors.field.range" })
  })
})
