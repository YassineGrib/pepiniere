import { createMiddleware } from "@tanstack/react-start"
import { getRequestHeaders, setResponseStatus } from "@tanstack/react-start/server"

import { PermissionDeniedError  } from "@workspace/db"
import type {PlatformContext} from "@workspace/db";
import { UnauthenticatedError } from "@workspace/domain"

import { getAuth } from "./auth"
import { getDatabase } from "./db"

/**
 * Platform admin check:
 * Returns true when the lower-cased email is in env PLATFORM_ADMIN_EMAILS (comma-separated,
 * trimmed, case-insensitive) AND (emailVerified OR process.env.NODE_ENV !== "production").
 */
export function isPlatformAdminEmail(
  email: string | null | undefined,
  emailVerified?: boolean
): boolean {
  if (!email) return false
  const adminEmails = (process.env.PLATFORM_ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
  const isListed = adminEmails.includes(email.trim().toLowerCase())
  const isVerified = Boolean(emailVerified || process.env.NODE_ENV !== "production")
  return isListed && isVerified
}

/**
 * Server-function middleware: rejects non-admins with HTTP 401 / 403 and the error shapes
 * the app already uses (UnauthenticatedError, PermissionDeniedError), putting
 * { authDb, appDb, platform: PlatformContext } into context.
 */
export const platformFn = createMiddleware({ type: "function" }).server(async ({ next }) => {
  const [auth, { authDb, appDb }] = await Promise.all([getAuth(), getDatabase()])
  const headers = new Headers(getRequestHeaders())
  const session = await auth.api.getSession({ headers })

  if (!session) {
    setResponseStatus(401)
    throw new UnauthenticatedError()
  }

  const isAdmin = isPlatformAdminEmail(session.user.email, session.user.emailVerified)
  if (!isAdmin) {
    setResponseStatus(403)
    throw new PermissionDeniedError("settings.manage")
  }

  const platform: PlatformContext = {
    userId: session.user.id,
    isPlatformAdmin: true,
  }

  return next({
    context: {
      authDb,
      appDb,
      platform,
    },
  })
})
