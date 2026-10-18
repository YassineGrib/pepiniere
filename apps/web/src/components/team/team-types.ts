export type TeamView = "grid" | "list"

export interface TeamMemberItem {
  kind: "member"
  id: string
  userId: string
  name: string
  email: string
  role: string
  joined: string
  status: "active"
  isYou: boolean
}

export interface TeamInvitationItem {
  kind: "invitation"
  id: string
  name: string
  email: string
  role: string
  status: "pending"
  expiresAt: string
  createdAt: string
  isYou: false
}

export type TeamRow = TeamMemberItem | TeamInvitationItem

export interface TeamStatsData {
  total: number
  active: number
  pending: number
}
