import { createFileRoute, useRouteContext } from "@tanstack/react-router"
import { can } from "@workspace/domain"
import { useI18n } from "@workspace/i18n/react"

import { OrderEditor } from "@/components/sales/order-editor"

export const Route = createFileRoute("/_admin/sales/orders/$id")({
  validateSearch: (search: Record<string, unknown>): { customerId?: string } => {
    return {
      customerId: typeof search.customerId === "string" ? search.customerId : undefined,
    }
  },
  staticData: {
    title: "nav.salesOrders",
  },
  component: SalesOrderDetailRoute,
})

function SalesOrderDetailRoute() {
  const { id } = Route.useParams()
  const search = Route.useSearch()
  const { viewer } = useRouteContext({ from: "/_admin" })
  const { t } = useI18n()

  const canRead =
    can(viewer.permissions, "sales.create") ||
    can(viewer.permissions, "delivery.approve") ||
    can(viewer.permissions, "reports.view.sales") ||
    can(viewer.permissions, "reports.view.finance")

  if (!canRead) {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <p className="text-sm text-muted-foreground">{t("errors.permission")}</p>
      </div>
    )
  }

  return (
    <OrderEditor
      orderId={id}
      initialCustomerId={search.customerId}
      permissions={viewer.permissions}
    />
  )
}
