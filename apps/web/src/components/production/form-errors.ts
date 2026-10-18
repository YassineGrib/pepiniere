import type { MessageKey } from "@workspace/i18n"

export type FormErrorState = {
  fieldErrors: Record<string, string>
  bannerError: string | null
  errorParams?: Record<string, string | number>
}

/**
 * Handles ActionResult error payload according to production UX contract:
 * - Field errors matching rendered fields are mapped to fieldErrors.
 * - Any field error that is NOT rendered on a field goes to the form banner.
 * - Domain errors (error.key !== "errors.validation") go to the form banner.
 * - If error.key === "errors.validation" and a banner is needed, shows the first field error,
 *   never the generic text "errors.validation".
 * - Never ends silently: if no field error was rendered and banner would be null,
 *   banner shows the first field error or fallback.
 * - Interpolates parameters into messages.
 */
export function processActionResultError(
  error: {
    key: string
    fieldErrors?: Record<string, string>
    params?: Record<string, string | number>
  },
  isFieldRendered: (fieldKey: string) => boolean,
  t: (key: MessageKey, params?: Record<string, string | number>) => string
): FormErrorState {
  const renderedFieldErrors: Record<string, string> = {}
  const unrenderedFieldErrors: Array<{ key: string; msgKey: string }> = []

  if (error.fieldErrors) {
    for (const [fieldKey, msgKey] of Object.entries(error.fieldErrors)) {
      if (isFieldRendered(fieldKey)) {
        renderedFieldErrors[fieldKey] = msgKey
      } else {
        unrenderedFieldErrors.push({ key: fieldKey, msgKey })
      }
    }
  }

  let bannerError: string | null = null

  const firstUnrendered = unrenderedFieldErrors[0] as { key: string; msgKey: string } | undefined
  if (firstUnrendered) {
    // Show first unrendered field error with params interpolated
    bannerError = t(firstUnrendered.msgKey as MessageKey, error.params)



  } else if (error.key && error.key !== "errors.validation") {
    // Domain error (e.g. errors.production.fillingInUse, errors.permission)
    bannerError = t(error.key as MessageKey, error.params)
  } else if (Object.keys(renderedFieldErrors).length === 0) {
    // No fields rendered any error; for errors.validation show first field error or fallback
    const allFieldErrors = Object.values(error.fieldErrors ?? {})
    if (allFieldErrors.length > 0 && allFieldErrors[0]) {
      bannerError = t(allFieldErrors[0] as MessageKey, error.params)
    } else {
      bannerError = t((error.key || "errors.validation") as MessageKey, error.params)
    }
  }

  return {
    fieldErrors: renderedFieldErrors,
    bannerError,
    errorParams: error.params,
  }
}

/**
 * Checks if a field error key belongs to the labor section:
 * teamQty, teamAccepted, employeeIds, employeeIds.N, perWorker.N.*, or prefixed with labor/workers.
 */
export function isLaborField(k: string): boolean {
  return (
    k === "teamQty" ||
    k === "teamAccepted" ||
    k === "employeeIds" ||
    k.startsWith("employeeIds.") ||
    k.startsWith("perWorker") ||
    k.startsWith("workers") ||
    k.startsWith("labor")
  )
}
