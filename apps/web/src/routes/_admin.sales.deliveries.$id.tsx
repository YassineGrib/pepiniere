import { createFileRoute, useRouteContext } from "@tanstack/react-router"

import { can } from "@workspace/domain"
import { useI18n } from "@workspace/i18n/react"

import { DeliveryEditor } from "@/components/commerce/delivery-editor"

export const Route = createFileRoute("/_admin/sales/deliveries/$id")({
  staticData: {
    title: "sales.deliveries.deliveryNote",
  },
  component: SalesDeliveryDetailRoute,
})

function SalesDeliveryDetailRoute() {
  const { id } = Route.useParams()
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
    <DeliveryEditor
      deliveryId={id}
      permissions={viewer.permissions}
    />
  )
}
