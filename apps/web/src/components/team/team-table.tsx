import { Badge } from "@workspace/ui/components/badge"
import { useI18n } from "@workspace/i18n/react"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"
import { RoleBadge, StatusBadge } from "./team-badges"
import { TeamMemberActions } from "./team-member-actions"
import { TeamMemberAvatar } from "./team-member-avatar"
import type { TeamRow } from "./team-types"
import { formatTeamDate } from "./team-utils"

interface TeamTableProps {
  members: TeamRow[]
  canManage: boolean
  onChangeRole: (member: TeamRow) => void
  onRemove: (member: TeamRow) => void
}

export function TeamTable({
  members,
  canManage,
  onChangeRole,
  onRemove,
}: TeamTableProps) {
  const { t } = useI18n()

  return (
    <div className="overflow-x-auto rounded-xl border bg-card">
      <Table>
        <TableHeader>
          <TableRow className="bg-muted/40 hover:bg-muted/40">
            <TableHead className="ps-4">{t("team.columns.member")}</TableHead>
            <TableHead>{t("team.columns.role")}</TableHead>
            <TableHead>{t("team.columns.status")}</TableHead>
            <TableHead>{t("team.columns.joined")}</TableHead>
            <TableHead className="w-12 pe-4" />
          </TableRow>
        </TableHeader>

        <TableBody>
          {members.map((member) => (
            <TableRow key={member.id}>
              <TableCell className="ps-4">
                <div className="flex items-center gap-3">
                  <TeamMemberAvatar member={member} size="sm" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-medium">
                        {member.name}
                      </span>
                      {member.isYou && (
                        <Badge
                          variant="secondary"
                          className="h-4 px-1.5 text-[10px]"
                        >
                          {t("team.youBadge")}
                        </Badge>
                      )}
                    </div>
                    <div className="truncate text-xs text-muted-foreground">
                      {member.email}
                    </div>
                  </div>
                </div>
              </TableCell>

              <TableCell>
                <RoleBadge role={member.role} />
              </TableCell>

              <TableCell>
                <StatusBadge status={member.status} />
              </TableCell>

              <TableCell className="text-xs text-muted-foreground">
                {member.kind === "invitation"
                  ? `${t("team.columns.expires")} ${formatTeamDate(member.expiresAt)}`
                  : formatTeamDate(member.joined)}
              </TableCell>

                <TableCell className="pe-4 text-end">
                  <TeamMemberActions
                    member={member}
                    canManage={canManage}
                    onChangeRole={onChangeRole}
                    onRemove={onRemove}
                  />
                </TableCell>
              </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
