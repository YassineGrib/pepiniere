import { afterEach, beforeEach, describe, expect, test } from "vitest"

import { createTestDb } from "../client.ts"
import { members, tenants, users } from "../schema.ts"
import { runAsTenant, type TenantContext } from "../tenant.ts"
import { loadUserNames } from "./names.ts"

describe("loadUserNames", () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>

  beforeEach(async () => {
    testDb = await createTestDb()
  })

  afterEach(async () => {
    await testDb.close()
  })

  test("names come only from the current tenant", async () => {
    const tenantRows = await testDb.asAdmin((admin) =>
      admin
        .insert(tenants)
        .values([
          { name: "Pépinière A", slug: `pepiniere-a-${crypto.randomUUID()}` },
          { name: "Pépinière B", slug: `pepiniere-b-${crypto.randomUUID()}` },
        ])
        .returning({ id: tenants.id })
    )
    const tA = tenantRows[0]
    const tB = tenantRows[1]
    if (!tA || !tB) throw new Error("Failed to seed tenants")

    const userRows = await testDb.asAdmin((admin) =>
      admin
        .insert(users)
        .values([
          { name: "Alice", email: `alice-${crypto.randomUUID()}@example.com` },
          { name: "Bob", email: `bob-${crypto.randomUUID()}@example.com` },
        ])
        .returning({ id: users.id, name: users.name })
    )
    const uA = userRows[0]
    const uB = userRows[1]
    if (!uA || !uB) throw new Error("Failed to seed users")

    await testDb.asAdmin((admin) =>
      admin.insert(members).values([
        { organizationId: tA.id, userId: uA.id, role: "owner" },
        { organizationId: tB.id, userId: uB.id, role: "owner" },
      ])
    )

    const ctxA: TenantContext = {
      tenantId: tA.id,
      userId: uA.id,
      permissions: [],
    }

    const names = await runAsTenant(testDb.db, ctxA, null, (tx) =>
      loadUserNames(tx, [uA.id, uB.id])
    )

    expect(names.size).toBe(1)
    expect(names.get(uA.id)).toBe("Alice")
    expect(names.has(uB.id)).toBe(false)
  })

  test("unknown ids are ignored", async () => {
    const tenantRows = await testDb.asAdmin((admin) =>
      admin
        .insert(tenants)
        .values([
          { name: "Pépinière A", slug: `pepiniere-a-${crypto.randomUUID()}` },
        ])
        .returning({ id: tenants.id })
    )
    const tA = tenantRows[0]
    if (!tA) throw new Error("Failed to seed tenant")

    const userRows = await testDb.asAdmin((admin) =>
      admin
        .insert(users)
        .values([
          { name: "Alice", email: `alice-${crypto.randomUUID()}@example.com` },
        ])
        .returning({ id: users.id, name: users.name })
    )
    const uA = userRows[0]
    if (!uA) throw new Error("Failed to seed user")

    await testDb.asAdmin((admin) =>
      admin.insert(members).values([
        { organizationId: tA.id, userId: uA.id, role: "owner" },
      ])
    )

    const ctxA: TenantContext = {
      tenantId: tA.id,
      userId: uA.id,
      permissions: [],
    }

    const nonExistentId = crypto.randomUUID()
    const names = await runAsTenant(testDb.db, ctxA, null, (tx) =>
      loadUserNames(tx, [uA.id, nonExistentId, null, undefined, "", "   "])
    )

    expect(names.size).toBe(1)
    expect(names.get(uA.id)).toBe("Alice")
    expect(names.has(nonExistentId)).toBe(false)

    const empty = await runAsTenant(testDb.db, ctxA, null, (tx) =>
      loadUserNames(tx, [null, undefined, ""])
    )
    expect(empty.size).toBe(0)

    const unknownOnly = await runAsTenant(testDb.db, ctxA, null, (tx) =>
      loadUserNames(tx, [nonExistentId])
    )
    expect(unknownOnly.size).toBe(0)
  })
})
