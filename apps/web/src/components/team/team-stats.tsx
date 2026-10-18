import { Clock, UserCheck, Users } from "lucide-react"
import type { LucideIcon } from "lucide-react"

import { Card, CardContent } from "@workspace/ui/components/card"
import { useI18n } from "@workspace/i18n/react"
import type { TeamStatsData } from "./team-types"

interface TeamStatsProps {
  stats: TeamStatsData
}

function StatCard({
  icon: Icon,
  label,
  value,
  hint,
  iconClassName,
}: {
  icon: LucideIcon
  label: string
  value: string
  hint: string
  iconClassName: string
}) {
  return (
    <Card>
      <CardContent className="pt-6">
        <div className="flex items-start gap-3">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${iconClassName}`}
          >
            <Icon className="h-5 w-5" />
          </div>

          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-muted-foreground">{label}</p>

            <p className="mt-0.5 text-2xl leading-tight font-bold tracking-tight">
              {value}
            </p>

            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              {hint}
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

export function TeamStats({ stats }: TeamStatsProps) {
  const { t } = useI18n()

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <StatCard
        icon={Users}
        label={t("team.stats.total")}
        value={String(stats.total)}
        hint={`${stats.active} actifs · ${stats.pending} en attente`}
        iconClassName="bg-blue-500/10 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400"
      />

      <StatCard
        icon={UserCheck}
        label={t("team.stats.active")}
        value={String(stats.active)}
        hint={t("team.stats.activeHint", { count: stats.active })}
        iconClassName="bg-emerald-500/10 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400"
      />

      <StatCard
        icon={Clock}
        label={t("team.stats.pending")}
        value={String(stats.pending)}
        hint={t("team.stats.pendingHint", { count: stats.pending })}
        iconClassName="bg-amber-500/10 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400"
      />
    </div>
  )
}
