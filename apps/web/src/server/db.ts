import { createDatabase, seedQuestionnaireV1  } from "@workspace/db"
import type {Database} from "@workspace/db";

let database: Promise<Database> | undefined

/** Postgres (two pools) when DATABASE_URL + DATABASE_ADMIN_URL are set, else PGlite in .data/ (dev only). */
export function getDatabase() {
  database ??= (async () => {
    const appUrl = process.env.DATABASE_URL
    const adminUrl = process.env.DATABASE_ADMIN_URL
    const db =
      appUrl && adminUrl
        ? await createDatabase({ kind: "postgres", appUrl, adminUrl })
        : await (async () => {
            if (process.env.NODE_ENV === "production") {
              throw new Error("DATABASE_URL and DATABASE_ADMIN_URL are required in production")
            }
            return createDatabase({ kind: "pglite", dataDir: ".data/pglite" })
          })()

    try {
      await seedQuestionnaireV1(db.authDb)
    } catch (error) {
      console.error("[seedQuestionnaireV1] failed:", error)
    }

    return db
  })().catch((error: unknown) => {
    database = undefined // let the next request retry instead of caching the failure
    throw error
  })
  return database
}
