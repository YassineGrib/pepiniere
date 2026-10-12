import { afterEach, beforeEach, describe, expect, test } from "vitest"
import { eq, sql } from "drizzle-orm"

import { DEFAULT_ROLES, resolvePolicies } from "@workspace/domain"

import { createTestDb } from "./client.ts"
import { PermissionDeniedError, runAsTenant, type TenantContext } from "./tenant.ts"
import { writeAudit } from "./audit.ts"
import { auditLogs, sachetTypes, tenantPolicies, tenants } from "./schema.ts"

/** Raw execute() results are driver-typed as unknown; PGlite returns { rows }. */
const rowsOf = (result: unknown) => (result as { rows: Record<string, unknown>[] }).rows

let testDb: Awaited<ReturnType<typeof createTestDb>>
let A: TenantContext
let B: TenantContext

beforeEach(async () => {
  testDb = await createTestDb()
  const rows = await testDb.asAdmin((admin) =>
    admin
      .insert(tenants)
      .values([
        { name: "Pépinière A", slug: "a" },
        { name: "Pépinière B", slug: "b" },
      ])
      .returning({ id: tenants.id })
  )
  A = { tenantId: rows[0]!.id, userId: "user-a", permissions: DEFAULT_ROLES.owner }
  B = { tenantId: rows[1]!.id, userId: "user-b", permissions: DEFAULT_ROLES.owner }
})

afterEach(async () => {
  await testDb.close()
})

async function addSachet(ctx: TenantContext, code: string) {
  await runAsTenant(testDb.db, ctx, "settings.manage", (tx) =>
    tx.insert(sachetTypes).values({ tenantId: ctx.tenantId, code, name: code })
  )
}

describe("runAsTenant", () => {
  test("tenant sees only its own sachet types", async () => {
    await addSachet(A, "S-A")
    await addSachet(B, "S-B")
    const seen = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select({ code: sachetTypes.code }).from(sachetTypes)
    )
    expect(seen).toEqual([{ code: "S-A" }])
  })

  test("cross-tenant insert is rejected", async () => {
    const error = await runAsTenant(testDb.db, A, "settings.manage", (tx) =>
      tx.insert(sachetTypes).values({ tenantId: B.tenantId, code: "EVIL", name: "evil" })
    ).catch((e: unknown) => e)
    // Drizzle wraps the driver error; the Postgres message is on `cause`.
    expect(String((error as Error & { cause?: Error }).cause?.message)).toMatch(/row-level security/)
    const leaked = await runAsTenant(testDb.db, B, null, (tx) => tx.select().from(sachetTypes))
    expect(leaked).toEqual([])
  })

  test("cross-tenant update touches nothing", async () => {
    await addSachet(B, "S-B")
    await runAsTenant(testDb.db, A, "settings.manage", (tx) =>
      tx.update(sachetTypes).set({ name: "hacked" }).where(eq(sachetTypes.code, "S-B"))
    )
    const [row] = await runAsTenant(testDb.db, B, null, (tx) =>
      tx.select({ name: sachetTypes.name }).from(sachetTypes)
    )
    expect(row?.name).toBe("S-B")
  })

  test("unset tenant sees nothing", async () => {
    await addSachet(A, "S-A")
    const rows = await testDb.db.transaction(async (tx) => {
      await tx.execute(sql`set local role app_user`)
      return tx.select().from(sachetTypes)
    })
    expect(rows).toEqual([])
  })

  test("denied permission runs nothing", async () => {
    let ran = false
    const viewer: TenantContext = { ...A, permissions: DEFAULT_ROLES.viewer }
    await expect(
      runAsTenant(testDb.db, viewer, "settings.manage", async () => {
        ran = true
      })
    ).rejects.toBeInstanceOf(PermissionDeniedError)
    expect(ran).toBe(false)
  })

  test("writeAudit records user, action and entity under the tenant", async () => {
    await runAsTenant(testDb.db, A, "settings.manage", (tx) =>
      writeAudit(tx, A, { action: "sachet.create", entityType: "sachet_types", entityId: "S-A", after: { code: "S-A" } })
    )
    const mine = await runAsTenant(testDb.db, A, null, (tx) => tx.select().from(auditLogs))
    expect(mine).toHaveLength(1)
    expect(mine[0]).toMatchObject({ userId: "user-a", action: "sachet.create", entityType: "sachet_types", entityId: "S-A" })
    const theirs = await runAsTenant(testDb.db, B, null, (tx) => tx.select().from(auditLogs))
    expect(theirs).toEqual([])
  })

  test("tenant_policies round-trip feeds resolvePolicies", async () => {
    await runAsTenant(testDb.db, A, "settings.manage", (tx) =>
      tx.insert(tenantPolicies).values({ tenantId: A.tenantId, key: "costing.valuation", value: "fifo" })
    )
    const load = (ctx: TenantContext) =>
      runAsTenant(testDb.db, ctx, null, (tx) =>
        tx.select({ key: tenantPolicies.key, value: tenantPolicies.value }).from(tenantPolicies)
      )
    expect(resolvePolicies(await load(A))["costing.valuation"]).toBe("fifo")
    expect(resolvePolicies(await load(B))["costing.valuation"]).toBe("weighted_average")
  })
})

describe("isolation outside the gateway", () => {
  test("query outside runAsTenant sees nothing", async () => {
    await addSachet(A, "S-A")
    expect(await testDb.db.select().from(sachetTypes)).toEqual([])
  })

  test("reset role inside the callback stays unprivileged", async () => {
    const result = await runAsTenant(testDb.db, A, null, async (tx) => {
      await tx.execute(sql`reset role`)
      return tx.execute(sql`select current_user as who, (select rolsuper from pg_roles where rolname = current_user) as su`)
    })
    expect(rowsOf(result)[0]).toMatchObject({ su: false })
  })

  test("tenant sees only its own tenants row", async () => {
    const seen = await runAsTenant(testDb.db, A, null, (tx) => tx.select({ slug: tenants.slug }).from(tenants))
    expect(seen).toEqual([{ slug: "a" }])
  })

  test("every table with tenant_id has forced RLS and a policy", async () => {
    const rows = await testDb.asAdmin((admin) =>
      admin.execute(sql`
        select c.relname as table, c.relrowsecurity as rls, c.relforcerowsecurity as forced,
               exists (select 1 from pg_policy p where p.polrelid = c.oid) as has_policy
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r'
          and (exists (select 1 from information_schema.columns col
                       where col.table_schema = 'public' and col.table_name = c.relname and col.column_name = 'tenant_id')
               or c.relname = 'tenants')
        order by c.relname`)
    )
    expect(rowsOf(rows).length).toBeGreaterThan(0)
    for (const row of rowsOf(rows)) expect(row).toMatchObject({ rls: true, forced: true, has_policy: true })
  })
})
