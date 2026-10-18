import { createFileRoute, useRouteContext } from "@tanstack/react-router"
import { can } from "@workspace/domain"
import { useI18n } from "@workspace/i18n/react"

import { ExpensesPage } from "@/components/costing/expenses-page"

export const Route = createFileRoute("/_admin/costs/expenses")({
  staticData: {
    title: "nav.costsExpenses",
  },
  component: CostsExpensesRoute,
})

function CostsExpensesRoute() {
  const { viewer } = useRouteContext({ from: "/_admin" })
  const { t } = useI18n()

  const canViewCosts =
    can(viewer.permissions, "stock.receive") || can(viewer.permissions, "reports.view.finance")

  if (!canViewCosts) {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <p className="text-sm text-muted-foreground">{t("errors.permission")}</p>
      </div>
    )
  }

  return <ExpensesPage permissions={viewer.permissions} />
}
