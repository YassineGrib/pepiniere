import { createFileRoute } from "@tanstack/react-router"

import { useI18n } from "@workspace/i18n/react"

import { CatalogSettings } from "@/components/settings/catalog-settings"

export const Route = createFileRoute("/_admin/stock/suppliers")({
  staticData: {
    title: "nav.stockSuppliers",
  },
  component: StockSuppliersPage,
})

function StockSuppliersPage() {
  const { t } = useI18n()

  return (
    <div className="flex flex-1 flex-col gap-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t("catalogs.suppliers.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("catalogs.suppliers.description")}</p>
      </div>

      <CatalogSettings catalog="suppliers" />
    </div>
  )
}
