import { createFileRoute, useRouteContext } from "@tanstack/react-router"
import { z } from "zod"

import { can } from "@workspace/domain"
import { useI18n } from "@workspace/i18n/react"

import { DeliveriesPage } from "@/components/commerce/deliveries-page"

const searchSchema = z.object({
  new: z.union([z.string(), z.boolean()]).optional(),
  orderId: z.string().optional(),
})

export const Route = createFileRoute("/_admin/sales/deliveries/")({
  staticData: {
    title: "nav.deliveries",
  },
  validateSearch: (search) => searchSchema.parse(search),
  component: SalesDeliveriesIndexRoute,
})

function SalesDeliveriesIndexRoute() {
  const { viewer } = useRouteContext({ from: "/_admin" })
  const search = Route.useSearch()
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
    <DeliveriesPage
      permissions={viewer.permissions}
      initialOrderId={search.orderId}
      openCreateImmediately={Boolean(search.new)}
    />
  )
}
