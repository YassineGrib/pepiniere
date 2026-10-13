import { useState } from "react"
import { useRouter } from "@tanstack/react-router"
import { LanguagesIcon } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import { useI18n } from "@workspace/i18n/react"

import { setLocale } from "@/server/locale"

/** Toggles between Arabic and French; the cookie is set server-side and the page re-renders. */
export function LocaleSwitcher({ className }: { className?: string }) {
  const { locale, t } = useI18n()
  const router = useRouter()
  const [pending, setPending] = useState(false)
  const next = locale === "ar" ? "fr" : "ar"
  const nextName = t(`locale.${next}`)

  const switchLocale = async () => {
    setPending(true)
    await setLocale({ data: next })
    await router.invalidate()
    setPending(false)
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className={className}
      disabled={pending}
      onClick={switchLocale}
      aria-label={t("locale.switchTo", { language: nextName })}
      lang={next}
    >
      <LanguagesIcon className="size-4" />
      <span>{nextName}</span>
    </Button>
  )
}
