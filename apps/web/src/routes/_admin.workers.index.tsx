import { createFileRoute, useRouteContext } from "@tanstack/react-router"

import { WorkersList } from "@/components/wages/workers-list"

export const Route = createFileRoute("/_admin/workers/")({
  staticData: {
    title: "nav.workers",
  },
  component: WorkersIndexPage,
})

function WorkersIndexPage() {
  const { viewer } = useRouteContext({ from: "/_admin" })
  return <WorkersList permissions={viewer.permissions} />
}
