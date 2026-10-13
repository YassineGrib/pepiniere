import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { expect, test } from "vitest"

import { createDatabase } from "./client.ts"
import { tenants } from "./schema.ts"

test("pglite mode creates a missing nested data directory and migrates", async () => {
  const root = await mkdtemp(join(tmpdir(), "pepiniere db "))
  const database = await createDatabase({ kind: "pglite", dataDir: join(root, ".data", "pglite") })
  try {
    await database.authDb.insert(tenants).values({ name: "N", slug: "n" })
    expect(await database.authDb.select({ slug: tenants.slug }).from(tenants)).toEqual([{ slug: "n" }])
  } finally {
    await database.close()
    await rm(root, { recursive: true, force: true })
  }
}, 120_000)

