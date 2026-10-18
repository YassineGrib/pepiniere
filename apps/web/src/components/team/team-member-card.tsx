import { Calendar, Clock, Mail } from "lucide-react"

import { useI18n } from "@workspace/i18n/react"
import { Badge } from "@workspace/ui/components/badge"
import { Card } from "@workspace/ui/components/card"
import { RoleBadge, StatusBadge } from "./team-badges"
import { TeamMemberActions } from "./team-member-actions"
import { TeamMemberAvatar } from "./team-member-avatar"
import type { TeamRow } from "./team-types"
import { formatTeamDate } from "./team-utils"

interface TeamMemberCardProps {
  member: TeamRow
  canManage: boolean
  onChangeRole: (member: TeamRow) => void
  onRemove: (member: TeamRow) => void
}

export function TeamMemberCard({
  member,
  canManage,
  onChangeRole,
  onRemove,
}: TeamMemberCardProps) {
  const { t } = useI18n()

  return (
    <Card className="gap-0 border-border/70 py-0 shadow-xs transition-all duration-200 hover:border-border hover:shadow-md">
      <div className="space-y-4 p-4">
        {/* Identity */}
        <div className="flex items-start gap-3">
          <TeamMemberAvatar member={member} />

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h3 className="truncate text-sm leading-tight font-semibold">
                {member.name}
              </h3>
              {member.isYou && (
                <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
                  {t("team.youBadge")}
                </Badge>
              )}
            </div>
            <div className="mt-1 flex items-center gap-1.5 truncate text-xs text-muted-foreground">
              <Mail className="h-3 w-3 shrink-0" />
              <span className="truncate">{member.email}</span>
            </div>
          </div>

          <TeamMemberActions
            member={member}
            canManage={canManage}
            onChangeRole={onChangeRole}
            onRemove={onRemove}
          />
        </div>

        {/* Role + status */}
        <div className="flex flex-wrap items-center gap-2">
          <RoleBadge role={member.role} />
          <StatusBadge status={member.status} />
        </div>
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between border-t bg-muted/30 px-4 py-2.5 text-[11px] text-muted-foreground">
        <span className="flex items-center gap-1">
          {member.kind === "invitation" ? (
            <>
              <Clock className="h-3 w-3 shrink-0" />
              <span>
                {t("team.columns.expires")}{" "}
                {formatTeamDate(member.expiresAt)}
              </span>
            </>
          ) : (
            <>
              <Calendar className="h-3 w-3 shrink-0" />
              <span>
                {t("team.columns.joined")}{" "}
                {formatTeamDate(member.joined)}
              </span>
            </>
          )}
        </span>
      </div>
    </Card>
  )
}
