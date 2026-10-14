import { createFileRoute, useRouteContext } from "@tanstack/react-router"

import { LaborList } from "@/components/wages/labor-list"

export const Route = createFileRoute("/_admin/workers/labor")({
  staticData: {
    title: "nav.workersLabor",
  },
  component: LaborPage,
})

function LaborPage() {
  const { viewer } = useRouteContext({ from: "/_admin" })
  return <LaborList permissions={viewer.permissions} />
}
