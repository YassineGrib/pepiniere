import { createFileRoute, useRouteContext } from "@tanstack/react-router"

import { ContractsList } from "@/components/wages/contracts-list"

export const Route = createFileRoute("/_admin/workers/contracts/")({
  staticData: {
    title: "nav.workersContracts",
  },
  component: ContractsIndexPage,
})

function ContractsIndexPage() {
  const { viewer } = useRouteContext({ from: "/_admin" })
  return <ContractsList permissions={viewer.permissions} />
}
