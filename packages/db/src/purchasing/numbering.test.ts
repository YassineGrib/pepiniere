import { afterEach, beforeEach, describe, expect, test } from "vitest"

import { DEFAULT_ROLES } from "@workspace/domain"

import { createTestDb } from "../client.ts"
import { tenants } from "../schema.ts"
import { runAsTenant, type TenantContext } from "../tenant.ts"
import { nextDocumentNumber } from "./numbering.ts"

let testDb: Awaited<ReturnType<typeof createTestDb>>
let A: TenantContext
let B: TenantContext

beforeEach(async () => {
  testDb = await createTestDb()
  const rows = await testDb.asAdmin((admin) =>
    admin
      .insert(tenants)
      .values([
        { name: "Pépinière A", slug: "pepiniere-a" },
        { name: "Pépinière B", slug: "pepiniere-b" },
      ])
      .returning({ id: tenants.id })
  )
  const tenantA = rows[0]?.id
  const tenantB = rows[1]?.id
  if (!tenantA || !tenantB) throw new Error("failed to seed tenants")
  A = { tenantId: tenantA, userId: "owner-a", permissions: DEFAULT_ROLES.owner }
  B = { tenantId: tenantB, userId: "owner-b", permissions: DEFAULT_ROLES.owner }
})

afterEach(async () => {
  await testDb.close()
})

describe("purchasing document numbering", () => {
  test("counter increments per tenant and year", async () => {
    const pattern = "ACH-{YYYY}-{#####}"

    // 1. Tenant A in 2026 -> 00001
    const numA1 = await runAsTenant(testDb.db, A, "stock.receive", (tx) =>
      nextDocumentNumber(tx, A, "purchase", pattern, new Date(2026, 0, 10))
    )
    expect(numA1).toBe("ACH-2026-00001")

    // 2. Tenant B in 2026 -> 00001 (isolated counter per tenant)
    const numB1 = await runAsTenant(testDb.db, B, "stock.receive", (tx) =>
      nextDocumentNumber(tx, B, "purchase", pattern, new Date(2026, 0, 15))
    )
    expect(numB1).toBe("ACH-2026-00001")

    // 3. Tenant A in 2026 -> 00002 (increments)
    const numA2 = await runAsTenant(testDb.db, A, "stock.receive", (tx) =>
      nextDocumentNumber(tx, A, "purchase", pattern, new Date(2026, 4, 1))
    )
    expect(numA2).toBe("ACH-2026-00002")

    // 4. Tenant B in 2026 -> 00002
    const numB2 = await runAsTenant(testDb.db, B, "stock.receive", (tx) =>
      nextDocumentNumber(tx, B, "purchase", pattern, new Date(2026, 6, 20))
    )
    expect(numB2).toBe("ACH-2026-00002")

    // 5. Tenant A in 2027 -> 00001 (year rollover restarts at 1)
    const numA2027_1 = await runAsTenant(testDb.db, A, "stock.receive", (tx) =>
      nextDocumentNumber(tx, A, "purchase", pattern, new Date(2027, 0, 1))
    )
    expect(numA2027_1).toBe("ACH-2027-00001")

    // 6. Tenant A in 2026 again -> 00003 (continues 2026 sequence independently)
    const numA3 = await runAsTenant(testDb.db, A, "stock.receive", (tx) =>
      nextDocumentNumber(tx, A, "purchase", pattern, new Date(2026, 11, 31))
    )
    expect(numA3).toBe("ACH-2026-00003")

    // 7. Tenant B in 2027 -> 00001 (year rollover restarts at 1)
    const numB2027_1 = await runAsTenant(testDb.db, B, "stock.receive", (tx) =>
      nextDocumentNumber(tx, B, "purchase", pattern, new Date(2027, 2, 14))
    )
    expect(numB2027_1).toBe("ACH-2027-00001")
  })

  test("supports custom patterns and format padding", async () => {
    const customPattern = "PO/{YYYY}/{###}"

    const num1 = await runAsTenant(testDb.db, A, "stock.receive", (tx) =>
      nextDocumentNumber(tx, A, "purchase", customPattern, new Date(2028, 5, 1))
    )
    expect(num1).toBe("PO/2028/001")

    const num2 = await runAsTenant(testDb.db, A, "stock.receive", (tx) =>
      nextDocumentNumber(tx, A, "purchase", customPattern, new Date(2028, 5, 2))
    )
    expect(num2).toBe("PO/2028/002")
  })
})
