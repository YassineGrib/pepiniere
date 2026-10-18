import { createFileRoute } from "@tanstack/react-router"

import { MemberFormSheet } from "@/components/team/member-form-sheet"
import { TeamChangeRoleDialog } from "@/components/team/team-change-role-dialog"
import { TeamDeleteDialog } from "@/components/team/team-delete-dialog"
import { TeamEmptyState } from "@/components/team/team-empty-state"
import { TeamHeader } from "@/components/team/team-header"
import { TeamMemberCard } from "@/components/team/team-member-card"
import { TeamStats } from "@/components/team/team-stats"
import { TeamTable } from "@/components/team/team-table"
import { TeamToolbar } from "@/components/team/team-toolbar"
import { useTeam } from "@/components/team/use-team"
import { getTeamData } from "@/server/team"

export const Route = createFileRoute("/_admin/team")({
  loader: () => getTeamData(),
  component: TeamPage,
})

function TeamPage() {
  const initialData = Route.useLoaderData()
  const team = useTeam(initialData)

  return (
    <div className="flex flex-1 flex-col gap-4">
      <TeamHeader
        memberCount={team.rows.length}
        canManage={team.canManage}
        onInvite={team.openInvite}
      />

      <TeamStats stats={team.stats} />

      <TeamToolbar
        search={team.search}
        onSearchChange={team.setSearch}
        filters={team.filters}
        onFiltersChange={team.setFilters}
        hasActiveFilters={team.hasActiveFilters}
        onClearFilters={team.clearFilters}
        view={team.view}
        onViewChange={team.setView}
      />

      {team.filteredMembers.length === 0 ? (
        <TeamEmptyState onClear={team.clearFilters} />
      ) : team.view === "grid" ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {team.filteredMembers.map((member) => (
            <TeamMemberCard
              key={member.id}
              member={member}
              canManage={team.canManage}
              onChangeRole={team.openChangeRole}
              onRemove={team.openDelete}
            />
          ))}
        </div>
      ) : (
        <TeamTable
          members={team.filteredMembers}
          canManage={team.canManage}
          onChangeRole={team.openChangeRole}
          onRemove={team.openDelete}
        />
      )}

      <MemberFormSheet
        open={team.inviteOpen}
        onOpenChange={team.setInviteOpen}
        onInvite={team.inviteMember}
      />

      <TeamChangeRoleDialog
        member={team.roleTarget}
        open={team.roleDialogOpen}
        onOpenChange={team.setRoleDialogOpen}
        onConfirm={team.changeRole}
      />

      <TeamDeleteDialog
        member={team.deleteTarget}
        open={team.deleteDialogOpen}
        onOpenChange={team.setDeleteDialogOpen}
        onConfirm={team.removeMember}
      />
    </div>
  )
}