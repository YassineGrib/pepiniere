import { createFileRoute } from "@tanstack/react-router"

import { AcceptInvite } from "@/components/auth/accept-invite"

type AcceptInviteSearch = {
  id?: string
}

export const Route = createFileRoute("/auth/accept-invite")({
  validateSearch: (search: Record<string, unknown>): AcceptInviteSearch => ({
    id: typeof search.id === "string" && search.id.length > 0 ? search.id : undefined,
  }),
  component: AcceptInvitePage,
})

function AcceptInvitePage() {
  const { id } = Route.useSearch()
  return <AcceptInvite invitationId={id} />
}