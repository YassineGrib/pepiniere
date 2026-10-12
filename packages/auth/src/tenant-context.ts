import { and, eq } from "drizzle-orm"

import { members, type Db, type TenantContext } from "@workspace/db"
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

/**
 * Turns a request's session into the TenantContext used by runAsTenant, or null when there is no
 * session, no active nursery, or the user is no longer a member of it. `db` must be privileged.
 */
export async function resolveTenantContext(auth: Auth, db: Db, headers: Headers): Promise<TenantContext | null> {
  const result = await auth.api.getSession({ headers })
  if (!result) return null
  const userId = result.user.id
  const tenantId = (result.session as { activeOrganizationId?: string | null }).activeOrganizationId
  if (!tenantId) return null
  const [membership] = await db
    .select({ role: members.role })
    .from(members)
    .where(and(eq(members.organizationId, tenantId), eq(members.userId, userId)))
    .limit(1)
  if (!membership) return null
  return { tenantId, userId, permissions: permissionsForRoles(membership.role) }
}
