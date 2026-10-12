import { and, eq } from "drizzle-orm"

import { members, tenants, type Db, type TenantContext } from "@workspace/db"
import { DEFAULT_ROLES, ROLE_KEYS, type Permission, type RoleKey } from "@workspace/domain"

import type { Auth } from "./auth.ts"

function isRoleKey(role: string): role is RoleKey {
  return (ROLE_KEYS as readonly string[]).includes(role)
}

/** member.role may hold several comma-separated role keys; unknown names grant nothing. */
export function permissionsForRoles(role: string): Permission[] {
  const granted = new Set<Permission>()
  for (const name of role.split(",").map((r) => r.trim())) {
    if (isRoleKey(name)) for (const permission of DEFAULT_ROLES[name]) granted.add(permission)
  }
  return [...granted]
}

export type ViewerUser = { id: string; name: string; email: string }

/**
 * - anonymous: no session → sign in
 * - needs-nursery: signed in but no usable nursery (never created one, or membership removed) → onboarding
 * - ready: signed in with an active nursery they belong to
 */
export type ViewerState =
  | { status: "anonymous" }
  | { status: "needs-nursery"; user: ViewerUser }
  | { status: "ready"; user: ViewerUser; tenant: TenantContext; nurseryName: string }

/** One session lookup per request. `db` must be the privileged handle. */
export async function resolveViewerState(auth: Auth, db: Db, headers: Headers): Promise<ViewerState> {
  const result = await auth.api.getSession({ headers })
  if (!result) return { status: "anonymous" }
  const user = { id: result.user.id, name: result.user.name, email: result.user.email }
  const tenantId = (result.session as { activeOrganizationId?: string | null }).activeOrganizationId
  if (!tenantId) return { status: "needs-nursery", user }
  const [membership] = await db
    .select({ role: members.role, nurseryName: tenants.name })
    .from(members)
    .innerJoin(tenants, eq(tenants.id, members.organizationId))
    .where(and(eq(members.organizationId, tenantId), eq(members.userId, user.id)))
    .limit(1)
  if (!membership) return { status: "needs-nursery", user }
  return {
    status: "ready",
    user,
    tenant: { tenantId, userId: user.id, permissions: permissionsForRoles(membership.role) },
    nurseryName: membership.nurseryName,
  }
}

/**
 * The TenantContext used by runAsTenant, or null when there is no session, no active nursery, or
 * the user is no longer a member of it. `db` must be privileged.
 */
export async function resolveTenantContext(auth: Auth, db: Db, headers: Headers): Promise<TenantContext | null> {
  const state = await resolveViewerState(auth, db, headers)
  return state.status === "ready" ? state.tenant : null
}
