import { useState } from "react"
import { Check, Copy, MoreHorizontal, Trash2, UserCog } from "lucide-react"

import { useI18n } from "@workspace/i18n/react"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu"
import type { TeamRow } from "./team-types"

interface TeamMemberActionsProps {
  member: TeamRow
  canManage: boolean
  onChangeRole: (member: TeamRow) => void
  onRemove: (member: TeamRow) => void
}

export function TeamMemberActions({
  member,
  canManage,
  onChangeRole,
  onRemove,
}: TeamMemberActionsProps) {
  const { t } = useI18n()
  const [copied, setCopied] = useState(false)

  // Actions are only visible if the viewer has members.manage permission
  if (!canManage) {
    return null
  }

  const isOwner = member.role === "owner"
  const isInvited = member.status === "pending"

  // Owner cannot be removed or demoted; self cannot be removed
  const canChangeRole = !isOwner && !isInvited
  const canRemove = !isOwner && !member.isYou

  const copyInviteLink = async () => {
    const origin = typeof window !== "undefined" ? window.location.origin : ""
    const link = `${origin}/auth/accept-invite?id=${member.id}`
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // fallback
    }
  }

  if (isOwner && !isInvited) {
    // Owner has no mutating actions
    return null
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Actions pour ${member.name}`}
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground data-[popup-open]:bg-muted"
      >
        <MoreHorizontal className="h-4 w-4" />
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuGroup>
          <DropdownMenuLabel>{t("team.actionsMenu")}</DropdownMenuLabel>

          {isInvited && (
            <DropdownMenuItem onClick={copyInviteLink}>
              {copied ? (
                <>
                  <Check className="h-4 w-4 text-emerald-500" />
                  <span className="font-medium text-emerald-600">
                    {t("team.copied")}
                  </span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" />
                  <span>{t("team.copyInviteLink")}</span>
                </>
              )}
            </DropdownMenuItem>
          )}

          {canChangeRole && (
            <DropdownMenuItem onClick={() => onChangeRole(member)}>
              <UserCog className="h-4 w-4" />
              <span>{t("team.changeRole")}</span>
            </DropdownMenuItem>
          )}
        </DropdownMenuGroup>

        {canRemove && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="text-destructive focus:text-destructive"
              onClick={() => onRemove(member)}
            >
              <Trash2 className="h-4 w-4" />
              <span>
                {isInvited
                  ? t("team.cancelInvitation")
                  : t("team.removeMember")}
              </span>
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
