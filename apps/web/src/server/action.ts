import { PermissionDeniedError } from "@workspace/db"
import { DomainError, ValidationError } from "@workspace/domain"

/**
 * Server-only. Browser code may import the ActionResult *type* from here, never the function:
 * `action` pulls in @workspace/db (and the postgres driver), which must not reach the client bundle.
 */
export type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { key: string; fieldErrors?: Record<string, string>; params?: Record<string, string | number> } }

/** Runs a mutation and turns domain errors into a serialisable result. */
export async function action<T>(run: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await run() }
  } catch (error) {
    if (error instanceof ValidationError) {
      return {
        ok: false,
        error: {
          key: error.key,
          fieldErrors: error.fieldErrors,
          ...(error.params ? { params: error.params } : {}),
        },
      }
    }
    if (error instanceof DomainError) {
      const params = (error as unknown as { params?: Record<string, string | number> }).params
      return { ok: false, error: { key: error.key, ...(params ? { params } : {}) } }
    }
    if (error instanceof PermissionDeniedError) return { ok: false, error: { key: "errors.permission" } }
    // Log the kind of failure only: driver errors embed SQL text and parameters.
    const cause = (error as { cause?: { code?: string } }).cause
    console.error("[server action] unexpected", error instanceof Error ? error.name : typeof error, cause?.code ?? "")
    return { ok: false, error: { key: "errors.unexpected" } }
  }
}
