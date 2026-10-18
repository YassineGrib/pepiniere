import { useCallback, useEffect, useMemo, useState } from "react"
import { useRouter } from "@tanstack/react-router"

import { authClient } from "@/lib/auth-client"
import { getTeamData } from "@/server/team"
import type { TeamData } from "@/server/team"
import type { TeamRow, TeamStatsData, TeamView } from "./team-types"
import { DEFAULT_TEAM_FILTERS, applyTeamFilters } from "./team-utils"
import type { TeamFilters } from "./team-utils"

const EMPTY_TEAM_DATA: TeamData = {
  organization: {
    id: "",
    name: "",
    slug: "",
  },
  members: [],
  invitations: [],
  canManage: false,
  currentUserId: "",
}

export function useTeam(initialData?: TeamData) {
  const router = useRouter()
  const [data, setData] = useState<TeamData>(initialData ?? EMPTY_TEAM_DATA)
  const [search, setSearch] = useState("")
  const [filters, setFilters] = useState<TeamFilters>(DEFAULT_TEAM_FILTERS)
  const [view, setView] = useState<TeamView>("grid")

  // Dialog controls
  const [inviteOpen, setInviteOpen] = useState(false)
  const [roleTarget, setRoleTarget] = useState<TeamRow | null>(null)
  const [roleDialogOpen, setRoleDialogOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<TeamRow | null>(null)
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)

  // Keep state in sync with loader updates
  useEffect(() => {
    if (initialData) {
      setData(initialData)
    }
  }, [initialData])

  const refresh = useCallback(async () => {
    try {
      await router.invalidate()
      const fresh = await getTeamData()
      setData(fresh)
    } catch {
      // Fallback: router.invalidate will refresh route context
    }
  }, [router])

  // Combine members and pending invitations into rows
  const rows: TeamRow[] = useMemo(() => {
    const memberRows: TeamRow[] = data.members.map((m) => ({
      kind: "member" as const,
      id: m.id,
      userId: m.userId,
      name: m.name,
      email: m.email,
      role: m.role,
      joined: m.joined,
      status: "active" as const,
      isYou: m.isYou,
    }))

    const invitationRows: TeamRow[] = data.invitations.map((inv) => ({
      kind: "invitation" as const,
      id: inv.id,
      name: inv.email.split("@")[0] || inv.email,
      email: inv.email,
      role: inv.role,
      status: "pending" as const,
      expiresAt: inv.expiresAt,
      createdAt: inv.createdAt,
      isYou: false as const,
    }))

    return [...memberRows, ...invitationRows]
  }, [data.members, data.invitations])

  const filteredMembers = useMemo(
    () => applyTeamFilters(rows, search, filters),
    [rows, search, filters]
  )

  const hasActiveFilters =
    search.trim() !== "" ||
    filters.role !== DEFAULT_TEAM_FILTERS.role ||
    filters.status !== DEFAULT_TEAM_FILTERS.status

  const clearFilters = () => {
    setSearch("")
    setFilters(DEFAULT_TEAM_FILTERS)
  }

  const stats: TeamStatsData = useMemo(() => {
    const active = data.members.length
    const pending = data.invitations.length
    return {
      total: active + pending,
      active,
      pending,
    }
  }, [data.members.length, data.invitations.length])

  // Dialog triggers
  const openInvite = () => {
    setInviteOpen(true)
  }

  const openChangeRole = (member: TeamRow) => {
    setRoleTarget(member)
    setRoleDialogOpen(true)
  }

  const openDelete = (member: TeamRow) => {
    setDeleteTarget(member)
    setDeleteDialogOpen(true)
  }

  // Mutations
  const inviteMember = async ({
    email,
    role,
  }: {
    email: string
    role: string
  }): Promise<{ invitationId: string } | { error: string }> => {
    if (!data.canManage) {
      return { error: "Permission refusée." }
    }

    const res = await authClient.organization.inviteMember({
      email,
      role: role as Parameters<
        typeof authClient.organization.inviteMember
      >[0]["role"],
      organizationId: data.organization.id || undefined,
    })

    if (res.error) {
      return {
        error: res.error.message || "Impossible de créer l'invitation.",
      }
    }

    await refresh()
    const invitationId =
      (res.data as { id?: string } | null | undefined)?.id || ""
    return {
      invitationId,
    }
  }

  const changeRole = async (memberId: string, role: string): Promise<void> => {
    if (!data.canManage) return

    const res = await authClient.organization.updateMemberRole({
      memberId,
      role,
      organizationId: data.organization.id || undefined,
    })

    if (res.error) {
      throw new Error(res.error.message || "Impossible de modifier le rôle.")
    }

    await refresh()
  }

  const removeMember = async (
    id: string,
    kind: "member" | "invitation"
  ): Promise<void> => {
    if (!data.canManage) return

    if (kind === "invitation") {
      const res = await authClient.organization.cancelInvitation({
        invitationId: id,
      })
      if (res.error) {
        throw new Error(
          res.error.message || "Impossible d'annuler l'invitation."
        )
      }
    } else {
      const res = await authClient.organization.removeMember({
        memberIdOrEmail: id,
        organizationId: data.organization.id || undefined,
      })
      if (res.error) {
        throw new Error(
          res.error.message || "Impossible de retirer ce membre."
        )
      }
    }

    await refresh()
  }

  return {
    data,
    rows,
    filteredMembers,
    stats,
    search,
    setSearch,
    filters,
    setFilters,
    hasActiveFilters,
    clearFilters,
    view,
    setView,
    canManage: data.canManage,
    // invite
    inviteOpen,
    setInviteOpen,
    openInvite,
    inviteMember,
    // change role
    roleTarget,
    roleDialogOpen,
    setRoleDialogOpen,
    openChangeRole,
    changeRole,
    // delete
    deleteTarget,
    deleteDialogOpen,
    setDeleteDialogOpen,
    openDelete,
    removeMember,
    refresh,
  }
}
