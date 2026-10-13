import { POLICY_DEFINITIONS, ValidationError, normalizePolicyValue, resolvePolicies, type Policies, type PolicyKey } from "@workspace/domain"

import type { Db, Tx } from "../client.ts"
import { writeAudit } from "../audit.ts"
import { tenantPolicies } from "../schema.ts"
import { runAsTenant, type TenantContext } from "../tenant.ts"
import { auditSnapshot } from "./audit-snapshot.ts"

function isPolicyKey(key: string): key is PolicyKey {
  return Object.hasOwn(POLICY_DEFINITIONS, key)
}

export async function readPolicies(tx: Tx): Promise<Policies> {
  const rows = await tx.select({ key: tenantPolicies.key, value: tenantPolicies.value }).from(tenantPolicies)
  return resolvePolicies(rows)
}

export function listPolicies(db: Db, ctx: TenantContext): Promise<Policies> {
  return runAsTenant(db, ctx, null, async (tx) => readPolicies(tx))
}

/** Validates against the policy registry, upserts, audits, and returns the resolved policies. */
export function updatePolicy(db: Db, ctx: TenantContext, key: string, value: unknown): Promise<Policies> {
  return runAsTenant(db, ctx, "settings.manage", async (tx) => {
    const canonical = isPolicyKey(key) ? normalizePolicyValue(key, value) : undefined
    if (!isPolicyKey(key) || canonical === undefined) {
      throw new ValidationError({ value: "errors.policy.invalid" })
    }
    value = canonical
    const stored = await tx.select({ key: tenantPolicies.key, value: tenantPolicies.value }).from(tenantPolicies)
    const before = resolvePolicies(stored)[key]
    await tx
      .insert(tenantPolicies)
      .values({ tenantId: ctx.tenantId, key, value })
      .onConflictDoUpdate({
        target: [tenantPolicies.tenantId, tenantPolicies.key],
        set: { value, updatedAt: new Date() },
      })
    await writeAudit(tx, ctx, {
      action: "policy.update",
      entityType: "tenant_policies",
      entityId: key,
      before: auditSnapshot(before),
      after: auditSnapshot(value),
    })
    const after = await tx.select({ key: tenantPolicies.key, value: tenantPolicies.value }).from(tenantPolicies)
    return resolvePolicies(after)
  })
}

