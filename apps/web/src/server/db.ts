import { createDatabase, type Database } from "@workspace/db"

let database: Promise<Database> | undefined

/** Postgres (two pools) when DATABASE_URL + DATABASE_ADMIN_URL are set, else PGlite in .data/ (dev only). */
export function getDatabase() {
  database ??= (async () => {
    const appUrl = process.env.DATABASE_URL
    const adminUrl = process.env.DATABASE_ADMIN_URL
    if (appUrl && adminUrl) return createDatabase({ kind: "postgres", appUrl, adminUrl })
    if (process.env.NODE_ENV === "production") {
      throw new Error("DATABASE_URL and DATABASE_ADMIN_URL are required in production")
    }
    return createDatabase({ kind: "pglite", dataDir: ".data/pglite" })
  })().catch((error: unknown) => {
    database = undefined // let the next request retry instead of caching the failure
    throw error
  })
  return database
}
