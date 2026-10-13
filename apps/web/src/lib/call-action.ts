import type { ActionResult } from "@/server/action"

type ClientErrorKey = "errors.unauthenticated" | "errors.permission" | "errors.unexpected"

/** Maps a rejected server-fn call (expired session → 401, network failure…) to a translatable key. */
export function rejectionKey(error: unknown): ClientErrorKey {
  const message = error instanceof Error ? error.message : String(error)
  if (message.includes("errors.unauthenticated")) return "errors.unauthenticated"
  if (message.includes("errors.permission")) return "errors.permission"
  return "errors.unexpected"
}

/** Never throws: a rejected call becomes an `{ ok: false }` result the UI can show. */
export async function callAction<T>(run: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await run()
  } catch (error) {
    return { ok: false, error: { key: rejectionKey(error) } }
  }
}
