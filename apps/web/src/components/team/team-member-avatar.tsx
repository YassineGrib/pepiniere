import { Avatar, AvatarFallback } from "@workspace/ui/components/avatar"
import type { TeamRow } from "./team-types"
import { getAvatarColor, getInitials } from "./team-utils"

interface TeamMemberAvatarProps {
  member: TeamRow
  size?: "sm" | "lg"
}

/** Initials avatar with a small status dot. */
export function TeamMemberAvatar({
  member,
  size = "lg",
}: TeamMemberAvatarProps) {
  const isLarge = size === "lg"
  const isPending = member.status === "pending"

  return (
    <div className="relative shrink-0">
      <Avatar className={isLarge ? "h-11 w-11" : "h-9 w-9"}>
        <AvatarFallback
          className={`font-medium ${isLarge ? "text-sm" : "text-xs"} ${getAvatarColor(
            member.name
          )}`}
        >
          {getInitials(member.name)}
        </AvatarFallback>
      </Avatar>
      <span
        title={isPending ? "Invitation pending" : "Active"}
        className={`absolute end-0 bottom-0 rounded-full ring-2 ring-card ${
          isLarge ? "h-3 w-3" : "h-2.5 w-2.5"
        } ${isPending ? "bg-blue-500" : "bg-emerald-500"}`}
      />
    </div>
  )
}
