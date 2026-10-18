import { createServerFn } from "@tanstack/react-start"
import { getRequestHeaders } from "@tanstack/react-start/server"

import { resolveViewerState } from "@workspace/auth"
import { UnauthenticatedError } from "@workspace/domain"

import { getAuth } from "./auth"
import { getDatabase } from "./db"

export interface TeamMemberDto {
  id: string
  userId: string
  name: string
  email: string
  role: string
  joined: string
  isYou: boolean
}

export interface TeamInvitationDto {
  id: string
  email: string
  role: string
  status: string
  expiresAt: string
  createdAt: string
}

export interface TeamData {
  organization: {
    id: string
    name: string
    slug: string
  }
  members: TeamMemberDto[]
  invitations: TeamInvitationDto[]
  canManage: boolean
  currentUserId: string
}

export const getTeamData = createServerFn({ method: "GET" }).handler(
  async (): Promise<TeamData> => {
    const [auth, { authDb }] = await Promise.all([getAuth(), getDatabase()])
    const headers = new Headers(getRequestHeaders())
    const state = await resolveViewerState(auth, authDb, headers)
    if (state.status !== "ready") {
      throw new UnauthenticatedError()
    }

    const org = await auth.api.getFullOrganization({
      headers,
      query: { organizationId: state.tenant.tenantId },
    })

    const members: TeamMemberDto[] = (org?.members ?? []).map((m) => {
      const u = m.user as { id?: string; name?: string; email?: string } | undefined
      return {
        id: m.id,
        userId: m.userId,
        name: u?.name || u?.email || "Membre",
        email: u?.email || "",
        role: m.role,
        joined: m.createdAt instanceof Date ? m.createdAt.toISOString() : String(m.createdAt),
        isYou: m.userId === state.user.id,
      }
    })

    const invitations: TeamInvitationDto[] = (org?.invitations ?? [])
      .filter((inv) => inv.status === "pending")
      .map((inv) => ({
        id: inv.id,
        email: inv.email,
        role: inv.role,
        status: inv.status,
        expiresAt:
          inv.expiresAt instanceof Date
            ? inv.expiresAt.toISOString()
            : String(inv.expiresAt),
        createdAt:
          inv.createdAt instanceof Date
            ? inv.createdAt.toISOString()
            : String(inv.createdAt),
      }))

    return {
      organization: {
        id: org?.id ?? state.tenant.tenantId,
        name: org?.name ?? state.nurseryName,
        slug: org?.slug ?? "",
      },
      members,
      invitations,
      canManage: state.tenant.permissions.includes("members.manage"),
      currentUserId: state.user.id,
    }
  }
)
