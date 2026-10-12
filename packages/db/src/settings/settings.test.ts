import { afterEach, beforeEach, describe, expect, test } from "vitest"

import { ConflictError, DEFAULT_ROLES, NotFoundError, ValidationError } from "@workspace/domain"

import { createTestDb } from "../client.ts"
import { auditLogs, tenants } from "../schema.ts"
import { PermissionDeniedError, runAsTenant, type TenantContext } from "../tenant.ts"
import { listPolicies, updatePolicy } from "./policies.ts"
import { createSachetType, listSachetTypes, setSachetTypeActive, updateSachetType } from "./sachet-types.ts"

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

const audits = (ctx: TenantContext) => runAsTenant(testDb.db, ctx, null, (tx) => tx.select().from(auditLogs))

const sachet = { code: "S-01", name: "Petit", fillWeightKg: "1,2", unitPriceDzd: "3,50", reusable: false }

describe("policies", () => {
  test("listPolicies returns spec defaults", async () => {
    expect((await listPolicies(testDb.db, A))["costing.valuation"]).toBe("weighted_average")
  })

  test("updatePolicy stores and audits", async () => {
    await updatePolicy(testDb.db, A, "costing.valuation", "fifo")
    expect((await listPolicies(testDb.db, A))["costing.valuation"]).toBe("fifo")
    expect((await listPolicies(testDb.db, B))["costing.valuation"]).toBe("weighted_average")
    const [entry] = await audits(A)
    expect(entry).toMatchObject({
      action: "policy.update",
      entityId: "costing.valuation",
      before: "weighted_average",
      after: "fifo",
    })
  })

  test("updating twice keeps one row (upsert)", async () => {
    await updatePolicy(testDb.db, A, "wages.pay_period", "daily")
    await updatePolicy(testDb.db, A, "wages.pay_period", "monthly")
    expect((await listPolicies(testDb.db, A))["wages.pay_period"]).toBe("monthly")
  })

  test("rejects invalid policy value", async () => {
    await expect(updatePolicy(testDb.db, A, "costing.valuation", "lifo")).rejects.toBeInstanceOf(ValidationError)
    expect(await audits(A)).toEqual([])
  })

  test("rejects unknown policy key", async () => {
    await expect(updatePolicy(testDb.db, A, "costing.magic", "fifo")).rejects.toBeInstanceOf(ValidationError)
  })

  test("viewer cannot update a policy", async () => {
    await expect(updatePolicy(testDb.db, viewerA, "costing.valuation", "fifo")).rejects.toBeInstanceOf(
      PermissionDeniedError
    )
    expect(await audits(A)).toEqual([])
  })
})

describe("sachet types", () => {
  test("create + list sachet types", async () => {
    const created = await createSachetType(testDb.db, A, sachet)
    expect(created).toMatchObject({ code: "S-01", fillWeightG: 1200, unitPrice: 350n, active: true })
    expect((await listSachetTypes(testDb.db, A)).map((r) => r.code)).toEqual(["S-01"])
    expect(await listSachetTypes(testDb.db, B)).toEqual([])
    expect((await audits(A))[0]).toMatchObject({ action: "sachet_type.create", entityId: created.id })
  })

  test("duplicate code (case/whitespace) is a conflict", async () => {
    await createSachetType(testDb.db, A, sachet)
    await expect(createSachetType(testDb.db, A, { ...sachet, code: " s-01" })).rejects.toBeInstanceOf(ConflictError)
    // another nursery may reuse the code
    await expect(createSachetType(testDb.db, B, sachet)).resolves.toMatchObject({ code: "S-01" })
  })

  test("update changes values and audits before/after", async () => {
    const created = await createSachetType(testDb.db, A, sachet)
    const updated = await updateSachetType(testDb.db, A, created.id, { ...sachet, name: "Grand", fillWeightKg: "2" })
    expect(updated).toMatchObject({ name: "Grand", fillWeightG: 2000 })
    const actions = (await audits(A)).map((a) => a.action)
    expect(actions).toEqual(expect.arrayContaining(["sachet_type.create", "sachet_type.update"]))
  })

  test("cannot update another nursery's sachet type", async () => {
    const created = await createSachetType(testDb.db, A, sachet)
    await expect(updateSachetType(testDb.db, B, created.id, { ...sachet, name: "Hacked" })).rejects.toBeInstanceOf(
      NotFoundError
    )
    await expect(setSachetTypeActive(testDb.db, B, created.id, false)).rejects.toBeInstanceOf(NotFoundError)
    expect((await listSachetTypes(testDb.db, A))[0]).toMatchObject({ name: "Petit", active: true })
  })

  test("deactivate hides from default list but keeps the row", async () => {
    const created = await createSachetType(testDb.db, A, sachet)
    await setSachetTypeActive(testDb.db, A, created.id, false)
    expect(await listSachetTypes(testDb.db, A)).toEqual([])
    expect(await listSachetTypes(testDb.db, A, { includeInactive: true })).toHaveLength(1)
    expect((await audits(A)).map((a) => a.action)).toContain("sachet_type.deactivate")
  })

  test("viewer cannot create sachet types", async () => {
    await expect(createSachetType(testDb.db, viewerA, sachet)).rejects.toBeInstanceOf(PermissionDeniedError)
  })
})

describe("review fixes", () => {
  test("count_method is stored canonically (extra fields dropped)", async () => {
    await updatePolicy(testDb.db, A, "quality.count_method", { method: "full", junk: "x".repeat(50) })
    expect((await listPolicies(testDb.db, A))["quality.count_method"]).toEqual({ method: "full" })
    const [entry] = await audits(A)
    expect(entry?.after).toEqual({ method: "full" })
  })

  test("a malformed id is NotFound, not a database error", async () => {
    await expect(updateSachetType(testDb.db, A, "not-a-uuid", sachet)).rejects.toBeInstanceOf(NotFoundError)
    await expect(setSachetTypeActive(testDb.db, A, "not-a-uuid", false)).rejects.toBeInstanceOf(NotFoundError)
  })
})
