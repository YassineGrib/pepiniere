import { betterAuth, type BetterAuthPlugin } from "better-auth"
import { drizzleAdapter } from "better-auth/adapters/drizzle"
import { organization } from "better-auth/plugins"
import { asc, eq } from "drizzle-orm"

import { authSchema, members, type Db } from "@workspace/db"

export type CreateAuthOptions = {
  /** Privileged handle (production: admin pool). */
  db: Db
  secret: string
  baseURL: string
  /** e.g. tanstackStartCookies() in the web app. */
  plugins?: BetterAuthPlugin[]
}

export function createAuth({ db, secret, baseURL, plugins = [] }: CreateAuthOptions) {
  return betterAuth({
    secret,
    baseURL,
    // No adapter transactions: on PGlite (one exclusive connection) they deadlock with the session
    // hook below, which queries db directly. The dangerous multi-step op (org deletion) is disabled.
    database: drizzleAdapter(db, { provider: "pg", schema: authSchema }),
    advanced: { database: { generateId: "uuid" } },
    emailAndPassword: { enabled: true, autoSignIn: true, minPasswordLength: 8 },
    plugins: [
      // A nursery is an organization; its rows live in our `tenants` table.
      // Deleting a nursery is a platform action (audited, data-aware), never a self-service API call.
      organization({
        creatorRole: "owner",
        disableOrganizationDeletion: true,
        schema: { organization: { modelName: "tenants" } },
      }),
      ...plugins,
    ],
    databaseHooks: {
      session: {
        create: {
          // A fresh sign-in lands in the user's (oldest) nursery instead of no tenant.
          before: async (session) => {
            const record = session as typeof session & { activeOrganizationId?: string | null }
            if (record.activeOrganizationId) return { data: record }
            const [membership] = await db
              .select({ organizationId: members.organizationId })
              .from(members)
              .where(eq(members.userId, record.userId))
              .orderBy(asc(members.createdAt))
              .limit(1)
            return { data: { ...record, activeOrganizationId: membership?.organizationId ?? null } }
          },
        },
      },
    },
  })
}

export type Auth = ReturnType<typeof createAuth>
