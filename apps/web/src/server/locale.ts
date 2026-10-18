import { createServerFn } from "@tanstack/react-start"
import { getCookie, getRequestHeader, setCookie } from "@tanstack/react-start/server"

import { LOCALE_COOKIE, isLocale, resolveLocale  } from "@workspace/i18n"
import type {Locale} from "@workspace/i18n";

/** Cookie → Accept-Language → Arabic. Read on the server so the first paint has the right lang/dir. */
export const getLocale = createServerFn({ method: "GET" }).handler(
  async (): Promise<Locale> =>
    resolveLocale({
      cookie: getCookie(LOCALE_COOKIE),
      acceptLanguage: getRequestHeader("accept-language"),
    })
)

export const setLocale = createServerFn({ method: "POST" })
  .validator((locale: unknown) => {
    if (!isLocale(locale)) throw new Error("Unsupported locale")
    return locale
  })
  .handler(async ({ data }) => {
    setCookie(LOCALE_COOKIE, data, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" })
    return data
  })
