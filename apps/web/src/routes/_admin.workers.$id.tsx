import { createFileRoute, useRouteContext } from "@tanstack/react-router"

import { WorkerEditor } from "@/components/wages/worker-editor"

export const Route = createFileRoute("/_admin/workers/$id")({
  staticData: {
    title: "nav.workers",
  },
  component: WorkerDetailPage,
})

function WorkerDetailPage() {
  const { id } = Route.useParams()
  const { viewer } = useRouteContext({ from: "/_admin" })
  return <WorkerEditor workerId={id} permissions={viewer.permissions} />
}
