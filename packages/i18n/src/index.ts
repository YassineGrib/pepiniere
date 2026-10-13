import { ar } from "./messages/ar.ts"
import { fr } from "./messages/fr.ts"
import type { MessageKey, Messages } from "./messages/types.ts"

export type { MessageKey, Messages }

export const LOCALES = ["ar", "fr"] as const
export type Locale = (typeof LOCALES)[number]
export const DEFAULT_LOCALE: Locale = "ar"
export const LOCALE_COOKIE = "pepiniere_locale"

const CATALOGS: Record<Locale, Messages> = { ar, fr }

export type Translator = (key: MessageKey, params?: Record<string, string | number>) => string

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value)
}

export function dirOf(locale: Locale): "rtl" | "ltr" {
  return locale === "ar" ? "rtl" : "ltr"
}

export function intlLocale(locale: Locale): "ar-DZ" | "fr-DZ" {
  return locale === "ar" ? "ar-DZ" : "fr-DZ"
}

export function createTranslator(locale: Locale): Translator {
  const catalog = CATALOGS[locale]
  return (key, params) => {
    const template = key
      .split(".")
      .reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], catalog) as string
    if (!params) return template
    return template.replace(/\{(\w+)\}/g, (match, name: string) =>
      name in params ? String(params[name]) : match
    )
  }
}

/** Cookie (if valid) → first supported language in Accept-Language order → Arabic. */
export function resolveLocale({
  cookie,
  acceptLanguage,
}: {
  cookie?: string | null
  acceptLanguage?: string | null
}): Locale {
  if (isLocale(cookie)) return cookie
  for (const part of (acceptLanguage ?? "").split(",")) {
    const language = part.trim().split(";")[0]?.split("-")[0]?.toLowerCase()
    if (isLocale(language)) return language
  }
  return DEFAULT_LOCALE
}

export function formatNumber(value: number, locale: Locale) {
  return new Intl.NumberFormat(intlLocale(locale)).format(value)
}

export function formatDate(date: Date, locale: Locale, style: "short" | "long" = "short") {
  return new Intl.DateTimeFormat(intlLocale(locale), { dateStyle: style === "short" ? "short" : "long" }).format(date)
}
