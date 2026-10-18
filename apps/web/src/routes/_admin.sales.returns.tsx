import { createFileRoute, useRouteContext } from "@tanstack/react-router"
import { z } from "zod"

import { can } from "@workspace/domain"
import { useI18n } from "@workspace/i18n/react"

import { ReturnsPage } from "@/components/commerce/returns-page"

const searchSchema = z.object({
  customerId: z.string().optional(),
})

export const Route = createFileRoute("/_admin/sales/returns")({
  staticData: {
    title: "nav.salesReturns",
  },
  validateSearch: (search) => searchSchema.parse(search),
  component: SalesReturnsRoute,
})

function SalesReturnsRoute() {
  const { viewer } = useRouteContext({ from: "/_admin" })
  const search = Route.useSearch()
  const { t } = useI18n()

  const canRead =
    can(viewer.permissions, "sales.create") ||
    can(viewer.permissions, "delivery.approve") ||
    can(viewer.permissions, "quality.approve") ||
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
    <ReturnsPage
      permissions={viewer.permissions}
      initialCustomerId={search.customerId}
    />
  )
}
