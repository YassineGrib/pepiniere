import { afterEach, beforeEach, describe, expect, test } from "vitest"
import { and, eq } from "drizzle-orm"

import { createTestDb, members, runAsTenant, sachetTypes } from "@workspace/db"
import { PERMISSIONS } from "@workspace/domain"

import { createAuth, type Auth } from "./auth.ts"
import { permissionsForRoles, resolveTenantContext, resolveViewerState } from "./tenant-context.ts"

let testDb: Awaited<ReturnType<typeof createTestDb>>
let auth: Auth

beforeEach(async () => {
  testDb = await createTestDb()
  auth = createAuth({ db: testDb.db, secret: "test-secret-at-least-32-characters-long", baseURL: "http://localhost:3000" })
})

afterEach(async () => {
  await testDb.close()
})

/** Better Auth runs on the privileged handle (production: admin pool). */
const admin = <T>(fn: () => Promise<T>) => testDb.asAdmin(() => fn())

function cookieFrom(headers: Headers) {
  const cookie = headers.get("set-cookie")?.split(";")[0]
  if (!cookie) throw new Error("no session cookie")
  return new Headers({ cookie })
}

async function signUp(email: string) {
  const res = await admin(() =>
    auth.api.signUpEmail({ body: { name: "Moussa", email, password: "password-123" }, returnHeaders: true })
  )
  return { headers: cookieFrom(res.headers), userId: res.response.user.id }
}

async function createNursery(headers: Headers, name: string) {
  const org = await admin(() =>
    auth.api.createOrganization({ body: { name, slug: name.toLowerCase().replace(/\s+/g, "-") }, headers })
  )
  await admin(() => auth.api.setActiveOrganization({ body: { organizationId: org!.id }, headers }))
  return org!.id
}

const resolve = (headers: Headers) => admin(() => resolveTenantContext(auth, testDb.db, headers))

describe("permissionsForRoles", () => {
  test("owner has every permission", () => {
    expect(permissionsForRoles("owner")).toHaveLength(PERMISSIONS.length)
    expect(permissionsForRoles("owner")).toContain("stock.negative")
  })

  test("multiple roles are unioned without duplicates", () => {
    const perms = permissionsForRoles("viewer, sales")
    expect(perms).toEqual(expect.arrayContaining(["sales.create", "reports.view.stock"]))
    expect(new Set(perms).size).toBe(perms.length)
  })

  test("unknown roles grant nothing", () => {
    expect(permissionsForRoles("hacker")).toEqual([])
  })
})

describe("resolveTenantContext", () => {
  test("registered owner gets owner context", async () => {
    const { headers, userId } = await signUp("owner@example.com")
    const tenantId = await createNursery(headers, "Ain Zaroug")
    const ctx = await resolve(headers)
    expect(ctx).toMatchObject({ tenantId, userId })
    expect(ctx?.permissions).toHaveLength(PERMISSIONS.length)
    await runAsTenant(testDb.db, ctx!, "settings.manage", (tx) =>
      tx.insert(sachetTypes).values({ tenantId, code: "S-01", name: "S-01" })
    )
  })

  test("user without membership gets no context", async () => {
    const { headers } = await signUp("lonely@example.com")
    expect(await resolve(headers)).toBeNull()
  })

  test("removed member loses context", async () => {
    const { headers, userId } = await signUp("gone@example.com")
    const tenantId = await createNursery(headers, "Old Nursery")
    await admin(() =>
      testDb.db.delete(members).where(and(eq(members.organizationId, tenantId), eq(members.userId, userId)))
    )
    expect(await resolve(headers)).toBeNull()
  })

  test("new session activates the user's nursery", async () => {
    const { headers } = await signUp("back@example.com")
    const tenantId = await createNursery(headers, "Back Again")
    const res = await admin(() =>
      auth.api.signInEmail({ body: { email: "back@example.com", password: "password-123" }, returnHeaders: true })
    )
    const ctx = await resolve(cookieFrom(res.headers))
    expect(ctx?.tenantId).toBe(tenantId)
  })

  test("no cookie gets no context", async () => {
    expect(await resolve(new Headers())).toBeNull()
  })
})

describe("resolveViewerState", () => {
  const state = (headers: Headers) => admin(() => resolveViewerState(auth, testDb.db, headers))

  test("anonymous without a session", async () => {
    expect(await state(new Headers())).toEqual({ status: "anonymous" })
  })

  test("signed-up user without a nursery needs onboarding (not anonymous)", async () => {
    const { headers } = await signUp("stuck@example.com")
    expect(await state(headers)).toMatchObject({ status: "needs-nursery", user: { email: "stuck@example.com" } })
  })

  test("member gets user, tenant context and nursery name", async () => {
    const { headers } = await signUp("ready@example.com")
    const tenantId = await createNursery(headers, "Ready Nursery")
    expect(await state(headers)).toMatchObject({
      status: "ready",
      user: { email: "ready@example.com" },
      tenant: { tenantId },
      nurseryName: "Ready Nursery",
    })
  })
})

describe("organization lifecycle", () => {
  test("owners cannot delete a nursery through the auth API (membership stays intact)", async () => {
    const { headers } = await signUp("deleter@example.com")
    const tenantId = await createNursery(headers, "Keep Me")
    await admin(() =>
      auth.api.deleteOrganization({ body: { organizationId: tenantId }, headers }).catch(() => undefined)
    )
    expect((await resolve(headers))?.tenantId).toBe(tenantId)
  })
})
