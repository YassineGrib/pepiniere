import { SearchX } from "lucide-react"

import { useI18n } from "@workspace/i18n/react"
import { Button } from "@workspace/ui/components/button"

export function TeamEmptyState({ onClear }: { onClear: () => void }) {
  const { t } = useI18n()

  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed py-16 text-center">
      <SearchX className="h-8 w-8 text-muted-foreground" />
      <div className="space-y-1">
        <p className="text-sm font-medium">{t("team.empty")}</p>
        <p className="text-xs text-muted-foreground">{t("team.emptyHint")}</p>
      </div>
      <Button variant="outline" size="sm" onClick={onClear}>
        {t("team.clearFilters")}
      </Button>
    </div>
  )
}
