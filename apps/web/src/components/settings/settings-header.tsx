import { SlidersHorizontal } from "lucide-react"

import { useI18n } from "@workspace/i18n/react"

export function SettingsHeader() {
  const { t } = useI18n()
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <SlidersHorizontal className="size-5 text-muted-foreground" />
        <h1 className="text-2xl font-semibold tracking-tight">{t("settings.title")}</h1>
      </div>
      <p className="text-sm text-muted-foreground">{t("settings.subtitle")}</p>
    </div>
  )
}
