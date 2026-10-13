import { afterEach, beforeEach, describe, expect, test } from "vitest"
import { eq, sql } from "drizzle-orm"

import { createTestDb } from "./client.ts"
import { tenants } from "./schema.ts"

let testDb: Awaited<ReturnType<typeof createTestDb>>

beforeEach(async () => {
  testDb = await createTestDb()
})

afterEach(async () => {
  await testDb.close()
})

describe("auth tables", () => {
  test.each(["user", "session", "account", "verification", "member", "invitation"])(
    "app_user has no privileges on auth table %s",
    async (table) => {
      const error = await testDb.db.execute(sql.raw(`select * from "${table}"`)).catch((e: unknown) => e)
      expect(String((error as Error & { cause?: Error }).cause?.message)).toMatch(/permission denied/)
    }
  )

  test("tenants carries Better Auth organization columns", async () => {
    const row = await testDb.asAdmin(async (admin) => {
      const [created] = await admin
        .insert(tenants)
        .values({ name: "Ain Zaroug", slug: "ain-zaroug", logo: "logo.png", metadata: '{"a":1}' })
        .returning({ id: tenants.id })
      return admin.select().from(tenants).where(eq(tenants.id, created!.id))
    })
    expect(row[0]).toMatchObject({ logo: "logo.png", metadata: '{"a":1}' })
  })
})
