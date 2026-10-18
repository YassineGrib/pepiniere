import type { MessageKey } from "@workspace/i18n"

export type FormErrorState = {
  fieldErrors: Record<string, string | undefined>
  bannerError: string | null
  errorParams?: Record<string, string | number>
}

export function processActionResultError(
  error: {
    key: string
    fieldErrors?: Record<string, string | undefined>
    params?: Record<string, string | number>
  },
  isFieldRendered: (fieldKey: string) => boolean,
  t: (key: MessageKey, params?: Record<string, string | number>) => string
): FormErrorState {
  const renderedFieldErrors: Record<string, string> = {}
  const unrenderedFieldErrors: Array<{ key: string; msgKey: string }> = []

  if (error.fieldErrors) {
    for (const [fieldKey, rawMsgKey] of Object.entries(error.fieldErrors)) {
      const msgKey = rawMsgKey ?? error.key
      if (isFieldRendered(fieldKey)) {
        renderedFieldErrors[fieldKey] = msgKey
      } else {
        unrenderedFieldErrors.push({ key: fieldKey, msgKey })
      }
    }
  }

  let bannerError: string | null = null

  if (unrenderedFieldErrors.length > 0) {
    const first = unrenderedFieldErrors[0]
    {
      bannerError = t(first.msgKey as MessageKey, error.params)
    }
  } else if (error.key && error.key !== "errors.validation") {
    bannerError = t(error.key as MessageKey, error.params)
  } else if (Object.keys(renderedFieldErrors).length === 0) {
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
