import type { ActionResult } from "@/server/settings"

type ClientErrorKey = "errors.unauthenticated" | "errors.unexpected"

/** Maps a rejected server-fn call (expired session → 401, network failure…) to a translatable key. */
export function rejectionKey(error: unknown): ClientErrorKey {
  const message = error instanceof Error ? error.message : String(error)
  return message.includes("errors.unauthenticated") ? "errors.unauthenticated" : "errors.unexpected"
}

/** Never throws: a rejected call becomes an `{ ok: false }` result the UI can show. */
export async function callAction<T>(run: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await run()
  } catch (error) {
    return { ok: false, error: { key: rejectionKey(error) } }
  }
}
