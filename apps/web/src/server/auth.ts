import { tanstackStartCookies } from "better-auth/tanstack-start"

import { createAuth  } from "@workspace/auth"
import type {Auth} from "@workspace/auth";

import { getDatabase } from "./db"

let auth: Promise<Auth> | undefined

const DEV_SECRET = "dev-only-secret-change-me-in-production-0000"

export function getAuth() {
  auth ??= getDatabase().then(({ authDb }) => {
    const secret = process.env.BETTER_AUTH_SECRET
    if (!secret && process.env.NODE_ENV === "production") {
      throw new Error("BETTER_AUTH_SECRET is required in production")
    }
    return createAuth({
      db: authDb,
      secret: secret ?? DEV_SECRET,
      baseURL: process.env.BETTER_AUTH_URL ?? "http://localhost:3000",
      plugins: [tanstackStartCookies()],
    })
  }).catch((error: unknown) => {
    auth = undefined // let the next request retry instead of caching the failure
    throw error
  })
  return auth
}
