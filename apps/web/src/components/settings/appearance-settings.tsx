import { useState } from "react"
import { useRouter } from "@tanstack/react-router"
import { Check, Languages, Monitor, Moon, Palette, Sun } from "lucide-react"

import { Card } from "@workspace/ui/components/card"
import { useTheme } from "@workspace/ui/components/theme-provider"
import { useI18n } from "@workspace/i18n/react"

import { setLocale } from "@/server/locale"

export function AppearanceSettings() {
  const { t, locale } = useI18n()
  const router = useRouter()
  const { theme, setTheme } = useTheme()
  const [localePending, setLocalePending] = useState(false)

  const themeOptions = [
    {
      id: "light" as const,
      label: t("settings.appearance.themes.light"),
      description: t("settings.appearance.themes.lightDesc"),
      icon: Sun,
    },
    {
      id: "dark" as const,
      label: t("settings.appearance.themes.dark"),
      description: t("settings.appearance.themes.darkDesc"),
      icon: Moon,
    },
    {
      id: "system" as const,
      label: t("settings.appearance.themes.system"),
      description: t("settings.appearance.themes.systemDesc"),
      icon: Monitor,
    },
  ]

  const languageOptions = [
    {
      id: "fr" as const,
      label: t("settings.appearance.languages.fr"),
      description: t("settings.appearance.languages.frDesc"),
      dir: "ltr",
    },
    {
      id: "ar" as const,
      label: t("settings.appearance.languages.ar"),
      description: t("settings.appearance.languages.arDesc"),
      dir: "rtl",
    },
  ]

  const handleSelectLocale = async (newLocale: "fr" | "ar") => {
    if (newLocale === locale || localePending) return
    setLocalePending(true)
    try {
      await setLocale({ data: newLocale })
      await router.invalidate()
    } finally {
      setLocalePending(false)
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {/* Header */}
      <div>
        <h2 className="text-xl font-bold tracking-tight">{t("settings.appearance.title")}</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">{t("settings.appearance.subtitle")}</p>
      </div>

      {/* Theme Selection */}
      <Card className="p-6">
        <div className="mb-4 flex items-center gap-3">
          <div className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Palette className="size-5" />
          </div>
          <div>
            <h3 className="text-sm font-semibold">{t("settings.appearance.themeTitle")}</h3>
            <p className="text-xs text-muted-foreground">{t("settings.appearance.themeSubtitle")}</p>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          {themeOptions.map((opt) => {
            const isSelected = theme === opt.id
            const Icon = opt.icon
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTheme(opt.id)}
                className={`relative flex flex-col items-start rounded-xl border p-4 text-start transition-all hover:bg-muted/50 ${
                  isSelected
                    ? "border-primary bg-primary/5 text-foreground shadow-xs ring-1 ring-primary/20"
                    : "border-border bg-card text-card-foreground"
                }`}
              >
                <div className="flex w-full items-center justify-between pb-3">
                  <div
                    className={`flex size-8 items-center justify-center rounded-lg ${
                      isSelected ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
                    }`}
                  >
                    <Icon className="size-4" />
                  </div>
                  {isSelected && <Check className="size-4 text-primary" />}
                </div>

                <div className="space-y-1">
                  <span className="text-xs font-semibold">{opt.label}</span>
                  <p className="text-[11px] leading-relaxed text-muted-foreground">{opt.description}</p>
                </div>
              </button>
            )
          })}
        </div>
      </Card>

      {/* Interface Language */}
      <Card className="p-6">
        <div className="mb-4 flex items-center gap-3">
          <div className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Languages className="size-5" />
          </div>
          <div>
            <h3 className="text-sm font-semibold">{t("settings.appearance.languageTitle")}</h3>
            <p className="text-xs text-muted-foreground">{t("settings.appearance.languageSubtitle")}</p>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {languageOptions.map((opt) => {
            const isSelected = locale === opt.id
            return (
              <button
                key={opt.id}
                type="button"
                disabled={localePending}
                onClick={() => void handleSelectLocale(opt.id)}
                className={`relative flex flex-col items-start rounded-xl border p-4 text-start transition-all disabled:opacity-60 ${
                  isSelected
                    ? "border-primary bg-primary/5 text-foreground shadow-xs ring-1 ring-primary/20"
                    : "border-border bg-card text-card-foreground hover:bg-muted/50"
                }`}
              >
                <div className="flex w-full items-center justify-between pb-3">
                  <span className="rounded-md border bg-muted/60 px-2 py-0.5 text-xs font-bold uppercase tracking-wider text-foreground">
                    {opt.id}
                  </span>
                  {isSelected && <Check className="size-4 text-primary" />}
                </div>

                <div className="space-y-1">
                  <span className="text-xs font-semibold">{opt.label}</span>
                  <p className="text-[11px] leading-relaxed text-muted-foreground">{opt.description}</p>
                </div>
              </button>
            )
          })}
        </div>
      </Card>
    </div>
  )
}
