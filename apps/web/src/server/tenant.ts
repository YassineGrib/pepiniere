import { createMiddleware, createServerFn } from "@tanstack/react-start"
import { getRequestHeaders } from "@tanstack/react-start/server"

import { resolveTenantContext } from "@workspace/auth"
import { runAsTenant, tenants } from "@workspace/db"

import { getAuth } from "./auth"
import { getDatabase } from "./db"

async function currentTenant() {
  const [auth, { authDb }] = await Promise.all([getAuth(), getDatabase()])
  const headers = new Headers(getRequestHeaders() as HeadersInit)
  return resolveTenantContext(auth, authDb, headers)
}

/**
 * Server-function middleware: every handler behind it gets a verified TenantContext and the app
 * handle. Tenant data must still be read/written through runAsTenant(appDb, tenant, permission, …).
 */
export const tenantFn = createMiddleware({ type: "function" }).server(async ({ next }) => {
  const tenant = await currentTenant()
  if (!tenant) throw new Error("UNAUTHENTICATED")
  const { appDb } = await getDatabase()
  return next({ context: { tenant, appDb } })
})

export type Viewer = {
  user: { name: string; email: string }
  tenant: { id: string; name: string }
}

/** The signed-in user and their active nursery, or null (used by the app layout guard). */
export const getViewer = createServerFn({ method: "GET" }).handler(async (): Promise<Viewer | null> => {
  const [auth, { appDb }] = await Promise.all([getAuth(), getDatabase()])
  const headers = new Headers(getRequestHeaders() as HeadersInit)
  const session = await auth.api.getSession({ headers })
  const tenant = await currentTenant()
  if (!session || !tenant) return null
  const [row] = await runAsTenant(appDb, tenant, null, (tx) => tx.select({ name: tenants.name }).from(tenants))
  if (!row) return null
  return {
    user: { name: session.user.name, email: session.user.email },
    tenant: { id: tenant.tenantId, name: row.name },
  }
})
