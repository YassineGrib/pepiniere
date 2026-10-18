import { UserPlus } from "lucide-react"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { useI18n } from "@workspace/i18n/react"

interface TeamHeaderProps {
  memberCount: number
  canManage: boolean
  onInvite: () => void
}

export function TeamHeader({
  memberCount,
  canManage,
  onInvite,
}: TeamHeaderProps) {
  const { t } = useI18n()

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="space-y-1">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">
            {t("team.title")}
          </h1>
          <Badge variant="secondary" className="rounded-full px-2.5 py-0.5">
            {t("team.membersCount", { count: memberCount })}
          </Badge>
        </div>
        <p className="text-sm text-muted-foreground">{t("team.subtitle")}</p>
      </div>

      {canManage && (
        <Button onClick={onInvite} className="gap-2">
          <UserPlus className="h-4 w-4" />
          <span>{t("team.inviteButton")}</span>
        </Button>
      )}
    </div>
  )
}
