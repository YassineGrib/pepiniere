import { createFileRoute, useRouteContext } from "@tanstack/react-router"

import { ContractEditor } from "@/components/wages/contract-editor"

export const Route = createFileRoute("/_admin/workers/contracts/$id")({
  staticData: {
    title: "nav.workersContracts",
  },
  component: ContractDetailPage,
})

function ContractDetailPage() {
  const { id } = Route.useParams()
  const { viewer } = useRouteContext({ from: "/_admin" })
  return <ContractEditor contractId={id} permissions={viewer.permissions} />
}
