import { createFileRoute, useRouteContext } from "@tanstack/react-router"
import { z } from "zod"

import { ReportsPage, type ReportTabId } from "@/components/reports/reports-page"

const reportsSearchSchema = z.object({
  tab: z.enum(["production", "workers", "stock", "finance"]).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  speciesId: z.string().optional(),
  batchId: z.string().optional(),
  customerId: z.string().optional(),
  employeeId: z.string().optional(),
  materialId: z.string().optional(),
  supplierId: z.string().optional(),
})

export type ReportsSearch = z.infer<typeof reportsSearchSchema>

export const Route = createFileRoute("/_admin/reports")({
  staticData: {
    title: "nav.reports",
  },
  validateSearch: (search: Record<string, unknown>): ReportsSearch =>
    reportsSearchSchema.parse(search),
  component: ReportsRoute,
})

function ReportsRoute() {
  const { viewer } = useRouteContext({ from: "/_admin" })
  const search = Route.useSearch()
  const navigate = Route.useNavigate()

  const handleSearchChange = (nextSearch: Partial<ReportsSearch>) => {
    void navigate({
      search: (prev) => {
        const merged: Record<string, string | undefined> = {
          ...prev,
          ...nextSearch,
        }
        const cleaned: Record<string, string> = {}
        for (const [k, v] of Object.entries(merged)) {
          if (v !== undefined && v !== "" && v !== null) {
            cleaned[k] = v
          }
        }
        return cleaned as ReportsSearch
      },
    })
  }

  return (
    <ReportsPage
      viewer={viewer}
      search={{
        ...search,
        tab: search.tab as ReportTabId | undefined,
      }}
      onSearchChange={handleSearchChange}
    />
  )
}