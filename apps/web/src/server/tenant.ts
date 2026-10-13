import { createMiddleware, createServerFn } from "@tanstack/react-start"
import { getRequestHeaders, setResponseStatus } from "@tanstack/react-start/server"

import { resolveViewerState } from "@workspace/auth"
import { UnauthenticatedError } from "@workspace/domain"

import { getAuth } from "./auth"
import { getDatabase } from "./db"
import { isPlatformAdminEmail } from "./platform"

async function viewerState() {
  const [auth, { authDb }] = await Promise.all([getAuth(), getDatabase()])
  const headers = new Headers(getRequestHeaders() as HeadersInit)
  const [state, session] = await Promise.all([
    resolveViewerState(auth, authDb, headers),
    auth.api.getSession({ headers }),
  ])
  return { state, session }
}

/**
 * Server-function middleware: every handler behind it gets a verified TenantContext and the app
 * handle. Tenant data must still be read/written through runAsTenant(appDb, tenant, permission, …).
 * Unauthenticated calls get HTTP 401.
 */
export const tenantFn = createMiddleware({ type: "function" }).server(async ({ next }) => {
  const { state } = await viewerState()
  if (state.status !== "ready") {
    setResponseStatus(401)
    throw new UnauthenticatedError()
  }
  const { appDb } = await getDatabase()
  return next({ context: { tenant: state.tenant, appDb } })
})

export type Viewer = {
  user: { name: string; email: string }
  tenant: { id: string; name: string }
  /** For hiding controls only; the server enforces permissions on every call. */
  permissions: string[]
  isPlatformAdmin: boolean
}

export type ViewerStatus =
  | { status: "anonymous"; isPlatformAdmin: false }
  | { status: "needs-nursery"; user: { name: string; email: string }; isPlatformAdmin: boolean }
  | ({ status: "ready" } & Viewer)

/** Who is browsing: drives the app guard (/auth/login, /onboarding/nursery or the app). */
export const getViewer = createServerFn({ method: "GET" }).handler(async (): Promise<ViewerStatus> => {
  const { state, session } = await viewerState()
  if (state.status === "anonymous" || !session) return { status: "anonymous", isPlatformAdmin: false }
  const isPlatformAdmin = isPlatformAdminEmail(session.user.email, session.user.emailVerified)
  const user = { name: state.user.name, email: state.user.email }
  if (state.status === "needs-nursery") return { status: "needs-nursery", user, isPlatformAdmin }
  return {
    status: "ready",
    user,
    tenant: { id: state.tenant.tenantId, name: state.nurseryName },
    permissions: [...state.tenant.permissions],
    isPlatformAdmin,
  }
})
