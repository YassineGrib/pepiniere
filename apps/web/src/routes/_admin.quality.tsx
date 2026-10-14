import { createFileRoute } from "@tanstack/react-router"
import { ApprovalQueuePage } from "@/components/quality/approval-queue-page"

export const Route = createFileRoute("/_admin/quality")({
  staticData: {
    title: "nav.quality",
  },
  component: QualityRoute,
})

function QualityRoute() {
  const { viewer } = Route.useRouteContext()
  return <ApprovalQueuePage permissions={viewer.permissions} />
}
