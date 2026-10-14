import { createFileRoute } from "@tanstack/react-router"
import { NurseryStockPage } from "@/components/nursery-stock/nursery-stock-page"

export const Route = createFileRoute("/_admin/nursery-stock")({
  staticData: {
    title: "nav.nurseryStock",
  },
  component: NurseryStockRoute,
})

function NurseryStockRoute() {
  const { viewer } = Route.useRouteContext()
  return <NurseryStockPage permissions={viewer.permissions} />
}
