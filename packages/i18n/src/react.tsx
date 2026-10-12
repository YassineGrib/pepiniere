import { createContext, useContext, useMemo, type ReactNode } from "react"

import { createTranslator, dirOf, type Locale, type Translator } from "./index.ts"

type I18nValue = { locale: Locale; dir: "rtl" | "ltr"; t: Translator }

const I18nContext = createContext<I18nValue | null>(null)

export function I18nProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  const value = useMemo(() => ({ locale, dir: dirOf(locale), t: createTranslator(locale) }), [locale])
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n(): I18nValue {
  const value = useContext(I18nContext)
  if (!value) throw new Error("useI18n must be used inside <I18nProvider>")
  return value
}
