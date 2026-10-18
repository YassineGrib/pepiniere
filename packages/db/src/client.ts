import { mkdirSync } from "node:fs"
import { fileURLToPath } from "node:url"

import { PGlite } from "@electric-sql/pglite"
import type { ExtractTablesWithRelations } from "drizzle-orm"
import type { PgDatabase, PgQueryResultHKT, PgTransaction } from "drizzle-orm/pg-core"
import { drizzle as drizzlePglite } from "drizzle-orm/pglite"
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator"
import { drizzle as drizzlePostgres } from "drizzle-orm/postgres-js"
import { migrate as migratePostgres } from "drizzle-orm/postgres-js/migrator"
import postgres from "postgres"

import * as schema from "./schema.ts"

const migrationsFolder = fileURLToPath(new URL("../migrations", import.meta.url))

type Schema = typeof schema

/** Driver-agnostic handles (PGlite in dev/tests, postgres-js in production). */
export type Db = PgDatabase<PgQueryResultHKT, Schema>
export type Tx = PgTransaction<PgQueryResultHKT, Schema, ExtractTablesWithRelations<Schema>>

export type DatabaseOptions =
  | { kind: "pglite"; dataDir?: string }
  | { kind: "postgres"; appUrl: string; adminUrl: string }

export type Database = {
  /** Tenant data, always through runAsTenant. */
  appDb: Db
  /** Privileged: Better Auth and platform lookups. */
  authDb: Db
  close(): Promise<void>
}

/**
 * Production (`postgres`): two pools. `adminUrl` is a privileged role for auth/platform work;
 * `appUrl` is a LOGIN role that is a member of `app_user` (never superuser or table owner), so a
 * query that forgets runAsTenant hits RLS and sees nothing. Migrations are a deploy step
 * (`migrateDatabase`).
 *
 * Dev (`pglite`): one privileged connection shared by both handles; migrations run on open.
 * runAsTenant still switches to app_user per transaction, but stray queries are NOT blocked in
 * dev. Never use this mode in production.
 */
export async function createDatabase(options: DatabaseOptions): Promise<Database> {
  if (options.kind === "postgres") {
    const appClient = postgres(options.appUrl)
    const adminClient = postgres(options.adminUrl)
    return {
      appDb: drizzlePostgres({ client: appClient, schema }) as unknown as Db,
      authDb: drizzlePostgres({ client: adminClient, schema }) as unknown as Db,
      close: async () => {
        await Promise.all([appClient.end(), adminClient.end()])
      },
    }
  }
  // PGlite creates its own folder but not missing parents (e.g. .data/ on a fresh checkout).
  if (options.dataDir) mkdirSync(options.dataDir, { recursive: true })
  const client = new PGlite(options.dataDir)
  const db = drizzlePglite({ client, schema })
  await migratePglite(db, { migrationsFolder })
  const handle = db as unknown as Db
  return { appDb: handle, authDb: handle, close: () => client.close() }
}

/** Applies migrations on a privileged postgres-js connection (deploy step). */
export async function migrateDatabase(adminUrl: string) {
  const client = postgres(adminUrl, { max: 1 })
  try {
    await migratePostgres(drizzlePostgres({ client, schema }), { migrationsFolder })
  } finally {
    await client.end()
  }
}

/**
 * In-memory Postgres (PGlite) with all migrations applied, in strict mode.
 *
 * `db` mirrors production's app pool: the session runs as the unprivileged `app_user`, so any
 * query that bypasses `runAsTenant` hits RLS and sees nothing.
 *
 * `asAdmin` temporarily restores the bootstrap superuser for setup that the app pool never does
 * (creating tenants, Better Auth calls, inspecting catalogs). Test-only: PGlite has one connection.
 */
export async function createTestDb(options?: { loadDataDir?: Blob | File }) {
  const client = options?.loadDataDir
    ? new PGlite({ loadDataDir: options.loadDataDir })
    : new PGlite()
  const pglite = drizzlePglite({ client, schema })
  await migratePglite(pglite, { migrationsFolder })
  await client.exec("set session authorization app_user")
  const db = pglite as unknown as Db

  async function asAdmin<T>(fn: (admin: Db) => Promise<T>): Promise<T> {
    await client.exec("set session authorization postgres")
    try {
      return await fn(db)
    } finally {
      await client.exec("set session authorization app_user")
    }
  }

  async function dump(): Promise<Blob> {
    await client.exec("set session authorization postgres")
    try {
      return await client.dumpDataDir("none")
    } finally {
      await client.exec("set session authorization app_user")
    }
  }

  return { db, asAdmin, dump, close: () => client.close() }
}
