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

/** In-memory Postgres (PGlite) with all migrations applied. For tests and local tooling. */
export async function createTestDb() {
  const client = new PGlite()
  const db = createDb(client)
  await migrate(db, { migrationsFolder })
  return { db, close: () => client.close() }
}
