import { fileURLToPath } from "node:url"

import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { migrate } from "drizzle-orm/pglite/migrator"

import * as schema from "./schema.ts"

const migrationsFolder = fileURLToPath(new URL("../migrations", import.meta.url))

export function createDb(client: PGlite) {
  return drizzle({ client, schema })
}

export type Db = ReturnType<typeof createDb>
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0]

/**
 * In-memory Postgres (PGlite) with all migrations applied.
 *
 * `db` mirrors production: the session runs as the unprivileged `app_user`, so any query that
 * bypasses `runAsTenant` hits RLS and sees nothing. In production the app connects with a LOGIN
 * role that is a member of `app_user` (never a superuser or table owner).
 *
 * `asAdmin` temporarily restores the bootstrap superuser for setup that the app itself never
 * does (creating tenants, inspecting catalogs). Test-only: PGlite has a single connection.
 */
export async function createTestDb() {
  const client = new PGlite()
  const db = createDb(client)
  await migrate(db, { migrationsFolder })
  await client.exec("set session authorization app_user")

  async function asAdmin<T>(fn: (admin: Db) => Promise<T>): Promise<T> {
    await client.exec("set session authorization postgres")
    try {
      return await fn(db)
    } finally {
      await client.exec("set session authorization app_user")
    }
  }

  return { db, asAdmin, close: () => client.close() }
}
