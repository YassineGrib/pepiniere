# Phase 1b — Auth, Nurseries & Tenant Context Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Users can register a nursery, sign in, and every server function receives a verified `TenantContext` (tenant id, user id, permissions). Tenant data stays isolated by phase 1a's `runAsTenant`.

**Architecture:**
- **`packages/db`:** gains the Better Auth tables. Better Auth's `organization` model **is** our `tenants` table (`modelName: "tenants"`), so there is no sync.
- **Two database handles:**
  - `authDb` is privileged. It is used by Better Auth and platform lookups.
  - `appDb` is used for tenant data, always through `runAsTenant`.
  - In production they are two `postgres-js` pools: an admin URL, and an app login role that is a member of `app_user`. Dev/tests on PGlite share one connection (see Global Constraints).
- **`packages/auth`:** `createAuth()` (Better Auth + email/password + organization plugin) and `resolveTenantContext()`, which turns a request's session into a `TenantContext`.
- **`apps/web`:**
  - SPA mode is off, so SSR and server functions are on.
  - `/api/auth/$` is a server route.
  - A `tenantFn` server middleware puts `TenantContext` on the context.
  - The `_admin` layout guards on the session.
  - The template login and register screens are wired to the Better Auth client.

**Tech Stack:** better-auth 1.7.7 (`better-auth/plugins` organization, `better-auth/tanstack-start` cookies, `better-auth/react` + `better-auth/client/plugins`), drizzle-orm 0.45 (`pglite` + `postgres-js` drivers), postgres 3.x, @tanstack/react-start 1.168.

**Spec:** `docs/superpowers/specs/2026-10-12-pepiniere-erp-design.md` §2 (stack), §3 (layout), §4 (tenancy & security). Builds on `docs/superpowers/plans/2026-10-12-phase-1a-domain-and-tenant-db.md`.

## Global Constraints

- Better Auth table fields are exactly those `getAuthTables` reports for 1.7.7 with the organization plugin:
  - `user`: name, email, emailVerified, image?, createdAt, updatedAt
  - `session`: expiresAt, token, createdAt, updatedAt, ipAddress?, userAgent?, userId→user, activeOrganizationId?
  - `account`: accountId, providerId, userId→user, accessToken?, refreshToken?, idToken?, accessTokenExpiresAt?, refreshTokenExpiresAt?, scope?, password?, createdAt, updatedAt
  - `verification`: identifier, value, expiresAt, createdAt, updatedAt
  - organization → `tenants`: name, slug, logo?, createdAt, metadata?
  - `member`: organizationId→tenants, userId→user, role, createdAt
  - `invitation`: organizationId→tenants, email, role?, status, expiresAt, createdAt, inviterId→user
- Ids: `advanced.database.generateId: "uuid"`; every id column is `uuid default gen_random_uuid()`.
- Auth tables get **no** grants to `app_user` (`app_user` cannot read users, sessions, passwords or members).
- Member roles store our role keys (`owner` … `viewer`); a nursery creator gets `owner` (`creatorRole: "owner"`). Permissions = union of `DEFAULT_ROLES[role]` over the comma-separated `member.role`. Unknown role names grant nothing.
- **PGlite dev/test connection model:**
  - Tests (`createTestDb`) keep phase 1a's strict mode: the session runs as `app_user`, with `asAdmin` for privileged steps. Auth calls in tests are wrapped in `asAdmin`.
  - The dev server on PGlite has one privileged connection. `runAsTenant` still switches role per transaction, but stray queries are not blocked in dev. This is documented in `createDatabase`.
  - Production must use the two-URL postgres mode.
- Env: `BETTER_AUTH_SECRET` (required in production), `BETTER_AUTH_URL` (default `http://localhost:3000`), `DATABASE_URL` + `DATABASE_ADMIN_URL` (postgres mode), else PGlite at `.data/pglite` (gitignored).
- UI copy for new fields stays English in this phase (i18n is phase 1c); new labels: "Nursery name".
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Session without an active nursery** (a user with no membership, or a removed membership): `resolveTenantContext` must return `null`, never a context with another nursery's id. Test `user without membership gets no context`.
2. **Stale active organization:** a session whose `activeOrganizationId` points to a nursery the user is no longer a member of must yield `null`. Test `removed member loses context`.
3. **Tenant table exposure:** `app_user` must not be able to read `user`, `account` (password hashes), `session`, `member`, `invitation`. Test `app_user has no privileges on auth tables`.
4. **Login with an existing nursery:** a fresh sign-in must land with the user's nursery active (new session), not `null`. Test `new session activates the user's nursery`.
5. **Unauthenticated access to app pages:** `/dashboard` without a cookie must redirect to `/auth/login`. Verification step in Task 3.

---

## File Structure

| Path | Responsibility |
|---|---|
| `packages/db/src/schema.ts` | + auth tables; `tenants` + `logo`, `metadata` |
| `packages/db/migrations/0003_auth.sql` (generated) + `0004_auth_grants.sql` (custom) | auth tables; explicit revoke for `app_user` |
| `packages/db/src/client.ts` | `Db`/`Tx` generalised to `PgDatabase`; `createDatabase()` |
| `packages/db/src/tenant.ts` | `runAsTenant` typed on the generic `Db` |
| `packages/auth/src/auth.ts` | `createAuth()` |
| `packages/auth/src/tenant-context.ts` | `resolveTenantContext()`, `permissionsForRoles()` |
| `packages/auth/src/client.ts` | `createPepiniereAuthClient()` for React |
| `packages/auth/src/*.test.ts` | integration tests on PGlite |
| `apps/web/vite.config.ts` | SPA mode off |
| `apps/web/src/server/{db,auth,tenant}.ts` | singletons + `tenantFn` middleware + `getViewer` server fn |
| `apps/web/src/routes/api/auth/$.ts` | Better Auth handler |
| `apps/web/src/lib/auth-client.ts` | client instance |
| `apps/web/src/routes/_admin.tsx` | `beforeLoad` session guard |
| `apps/web/src/components/auth/{login,register}.tsx` | wired forms (+ nursery name) |
| `apps/web/src/components/nav-user.tsx` / `app-sidebar.tsx` | real user + nursery name |

---

### Task 1: Auth tables, generic `Db`, `createDatabase`

**Files:** Modify `packages/db/src/{schema,client,tenant}.ts`, `packages/db/package.json` (+ `postgres`), tests `packages/db/src/auth-tables.test.ts`; generate `0003_auth`, custom `0004_auth_grants`.

**Interfaces — Produces:**
- Drizzle tables `user`, `session`, `account`, `verification`, `member`, `invitation` (exported as `users`, `sessions`, `accounts`, `verifications`, `members`, `invitations`), `tenants` + `logo text`, `metadata text`. Exported `authSchema = { user: users, session: sessions, account: accounts, verification: verifications, tenants, member: members, invitation: invitations }` for the Better Auth drizzle adapter.
- `type Db = PgDatabase<PgQueryResultHKT, typeof schema>`; `type Tx = PgTransaction<PgQueryResultHKT, typeof schema>`. `runAsTenant` and `writeAudit` accept them unchanged.
- `createDatabase(opts: { kind: "pglite"; dataDir?: string } | { kind: "postgres"; appUrl: string; adminUrl: string }): Promise<{ appDb: Db; authDb: Db; close(): Promise<void> }>`. The PGlite kind runs migrations on open; the postgres kind does not (deploy step).
- `migrateDatabase(adminDb)` is exported for the postgres deploy script.

- [ ] **Step 1: Failing tests** (`auth-tables.test.ts`):
  - `app_user has no privileges on auth tables`: as `app_user`, `select` from each auth table throws a permission error.
  - `tenants carries Better Auth organization columns`: `asAdmin` insert with `logo`, `metadata` round-trips.
  - The existing 11 phase 1a tests still pass.
- [ ] **Step 2:** `npm test -w @workspace/db` → FAIL.
- [ ] **Step 3:** Implement. Run `npx drizzle-kit generate --name auth`, then `--custom --name auth_grants` with `REVOKE ALL ON "user","session","account","verification","member","invitation" FROM app_user;`.
- [ ] **Step 4:** `npm test -w @workspace/db` → PASS (13); `npm run typecheck` → PASS.
- [ ] **Step 5:** Commit `feat(db): add Better Auth tables (organization = tenants) and connection factory`.

---

### Task 2: `@workspace/auth` — createAuth + resolveTenantContext

**Files:** Create `packages/auth/{tsconfig.json,vitest.config.ts}`, `src/auth.ts`, `src/tenant-context.ts`, `src/client.ts`, `src/index.ts`, tests `src/tenant-context.test.ts`.

**Interfaces:**
- Consumes: `Db`, `authSchema`, `members`, `TenantContext`, `createTestDb` (Task 1/1a); `DEFAULT_ROLES`, `ROLE_KEYS` (1a).
- Produces:
  - `createAuth(opts: { db: Db; secret: string; baseURL: string; plugins?: BetterAuthPlugin[] }): Auth`. It enables `emailAndPassword` (`autoSignIn: true`, `minPasswordLength: 8`) and `organization({ creatorRole: "owner", schema: { organization: { modelName: "tenants" } } })`. A `databaseHooks.session.create.before` hook sets `activeOrganizationId` to the user's oldest membership when absent. It uses `advanced.database.generateId: "uuid"`.
  - `type Auth = ReturnType<typeof createAuth>`.
  - `permissionsForRoles(role: string): Permission[]`: splits on `,`, trims, unions `DEFAULT_ROLES`, deduplicates.
  - `resolveTenantContext(auth: Auth, db: Db, headers: Headers): Promise<TenantContext | null>`. It calls `auth.api.getSession({ headers })`; with no session or no `activeOrganizationId` it returns `null`. It looks up `members` by (`organizationId`, `userId`) on the privileged `db`; with no row it returns `null`. Otherwise it returns `{ tenantId, userId, permissions: permissionsForRoles(row.role) }`.
  - `createPepiniereAuthClient(baseURL?: string)`: `createAuthClient({ baseURL, plugins: [organizationClient()] })` from `better-auth/react`.

- [ ] **Step 1: Failing tests:** each test calls `createTestDb()`, then `createAuth` with `db` and a fixed secret. All auth calls go through `asAdmin`.
  - `permissionsForRoles("owner")` has 20 keys; `permissionsForRoles("viewer, sales")` is the union; `permissionsForRoles("hacker")` is `[]`.
  - `registered owner gets owner context`:
    - Call `signUpEmail({ body, returnHeaders: true })` and take the cookie.
    - Call `createOrganization({ body: { name, slug }, headers })`.
    - Call `setActiveOrganization({ body: { organizationId }, headers })`.
    - `resolveTenantContext` then returns the tenant id, the user id and 20 permissions.
    - `runAsTenant` with that context can insert a sachet type.
  - `user without membership gets no context`: signed up, no organization → `null`.
  - `removed member loses context`: delete the member row → `null`.
  - `new session activates the user's nursery`: sign in again with `signInEmail({ returnHeaders: true })`; context resolves without calling `setActiveOrganization`.
  - `no cookie gets no context` → `null`.
- [ ] **Step 2:** `npm test -w @workspace/auth` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test` (root) → PASS; `npm run typecheck` → PASS.
- [ ] **Step 5:** Commit `feat(auth): add Better Auth with nurseries as organizations and tenant context resolution`.

---

### Task 3: Wire auth into the web app

**Files:** listed in File Structure under `apps/web`; add `.data/` to `.gitignore`; `apps/web/.env.example`.

**Interfaces:**
- Consumes: `createDatabase`, `createAuth`, `resolveTenantContext`, `createPepiniereAuthClient`.
- Produces:
  - `src/server/db.ts`: `getDatabase()`, a memoised `createDatabase` from env.
  - `src/server/auth.ts`: `getAuth()`, a memoised `createAuth({ db: authDb, plugins: [tanstackStartCookies()] })`.
  - `src/server/tenant.ts`:
    - `tenantFn`: `createMiddleware({ type: "function" }).server(...)`. It resolves the context from `getRequestHeaders()` and throws `PermissionDeniedError`-style `Error("UNAUTHENTICATED")` when there is none. It calls `next({ context: { tenant, appDb } })`.
    - `getViewer`: `createServerFn({ method: "GET" })`. It returns `{ user: { name, email }, tenant: { id, name } } | null`, reading the tenant name through `runAsTenant`.
  - `src/routes/api/auth/$.ts`: `server.handlers` GET/POST → `getAuth().handler(request)`.
  - `_admin.tsx`: `beforeLoad` calls `getViewer()`; a `null` result redirects to `/auth/login`. The viewer goes in the route context.
  - Register form: adds a "Nursery name" input. On submit it calls `signUp.email`, then `organization.create({ name, slug: slugify(name) + "-" + 4 random chars })`, then `organization.setActive`, then navigates to `/dashboard`. Errors show in the existing message slot.
  - Login form: `signIn.email`, then navigate to `/dashboard`.
  - The sidebar shows the viewer's name, email and nursery name.

- [ ] **Step 1: Turn SPA mode off.** Remove `spa: { enabled: true }`. `npm run build` → PASS.
- [ ] **Step 2: Implement** the server files, the API route, the guard and the forms.
- [ ] **Step 3: Verify** with `npm run typecheck` and `npm run build` → PASS.
- [ ] **Step 4: Verify on the running dev server** (`npm run dev` in `apps/web`, PGlite in `.data/`):
  - `curl -i localhost:3000/dashboard` → 307 to `/auth/login`.
  - `curl` POST `/api/auth/sign-up/email` (JSON name/email/password) → 200 with `set-cookie`.
  - POST `/api/auth/organization/create`, then `/api/auth/organization/set-active` with that cookie → 200.
  - `curl -i -b cookie /dashboard` → 200 and the HTML contains the nursery name.
  - Wrong-password sign-in → 401.
- [ ] **Step 5:** Commit `feat(web): enable SSR auth, nursery registration and protected app routes`.
