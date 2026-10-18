import * as React from "react"
import { AlertCircle } from "lucide-react"

import { Card } from "@workspace/ui/components/card"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@workspace/ui/components/tabs"
import {
  can,
  periodPreset,
  REPORT_MAX_DAYS,
  todayInAlgeria
  
} from "@workspace/domain"
import type {ReportFilter} from "@workspace/domain";
import type { MessageKey, Translator } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { FinanceReportView } from "./finance-report"
import { ProductionReportView } from "./production-report"
import { ReportFilters  } from "./report-filters"
import type {FilterField} from "./report-filters";
import { StockReportView } from "./stock-report"
import { WorkersReportView } from "./workers-report"

export type ReportTabId = "production" | "workers" | "stock" | "finance"

export type ReportsPageProps = {
  viewer: {
    permissions: readonly string[]
  }
  search: {
    tab?: ReportTabId
    from?: string
    to?: string
    speciesId?: string
    batchId?: string
    customerId?: string
    employeeId?: string
    materialId?: string
    supplierId?: string
  }
  onSearchChange: (nextSearch: Partial<ReportsPageProps["search"]>) => void
}

function parseErrorMessage(
  err: unknown,
  t: Translator
): string {
  if (!err) return ""
  const raw = err instanceof Error ? err.message : String(err)
  try {
    const parsed = JSON.parse(raw) as {
      key?: string
      params?: Record<string, string | number>
    } | null
    if (parsed && typeof parsed.key === "string") {
      const p = parsed.params ?? (parsed.key === "errors.reports.periodTooLong" ? { max: REPORT_MAX_DAYS } : undefined)
      return t(parsed.key as MessageKey, p)
    }
  } catch {
    // plain string
  }

  if (raw === "errors.reports.periodTooLong") {
    return t("errors.reports.periodTooLong", { max: REPORT_MAX_DAYS })
  }
  if (raw === "errors.permission") {
    return t("errors.permission")
  }

  return raw
}

export function ReportsPage({
  viewer,
  search,
  onSearchChange,
}: ReportsPageProps) {
  const { t } = useI18n()
  const [filterError, setFilterError] = React.useState<unknown | null>(null)

  // Compute allowed tabs based on viewer permissions
  const allowedTabs = React.useMemo<ReportTabId[]>(() => {
    const tabs: ReportTabId[] = []
    if (can(viewer.permissions, "reports.view.production")) {
      tabs.push("production")
    }
    if (
      can(viewer.permissions, "wages.view") ||
      can(viewer.permissions, "wages.record")
    ) {
      tabs.push("workers")
    }
    if (can(viewer.permissions, "reports.view.stock")) {
      tabs.push("stock")
    }
    if (
      can(viewer.permissions, "reports.view.finance") ||
      can(viewer.permissions, "reports.view.sales") ||
      can(viewer.permissions, "reports.view.agronomy")
    ) {
      tabs.push("finance")
    }
    return tabs
  }, [viewer.permissions])

  // Active tab falls back to the first allowed tab
  const activeTab: ReportTabId | null = React.useMemo(() => {
    if (allowedTabs.length === 0) return null
    if (search.tab && allowedTabs.includes(search.tab)) {
      return search.tab
    }
    return allowedTabs[0] ?? null
  }, [allowedTabs, search.tab])

  const defaultBounds = React.useMemo(
    () => periodPreset("this_month", todayInAlgeria()),
    []
  )

  const currentFilter: ReportFilter = React.useMemo(
    () => ({
      from: search.from ?? defaultBounds.from,
      to: search.to ?? defaultBounds.to,
      speciesId: search.speciesId ?? null,
      batchId: search.batchId ?? null,
      customerId: search.customerId ?? null,
      employeeId: search.employeeId ?? null,
      materialId: search.materialId ?? null,
      supplierId: search.supplierId ?? null,
    }),
    [
      search.from,
      search.to,
      search.speciesId,
      search.batchId,
      search.customerId,
      search.employeeId,
      search.materialId,
      search.supplierId,
      defaultBounds.from,
      defaultBounds.to,
    ]
  )

  const handleFilterChange = (newVal: ReportFilter) => {
    setFilterError(null)
    onSearchChange({
      from: newVal.from,
      to: newVal.to,
      speciesId: newVal.speciesId ?? undefined,
      batchId: newVal.batchId ?? undefined,
      customerId: newVal.customerId ?? undefined,
      employeeId: newVal.employeeId ?? undefined,
      materialId: newVal.materialId ?? undefined,
      supplierId: newVal.supplierId ?? undefined,
    })
  }

  const handleTabChange = (newTab: string) => {
    setFilterError(null)
    onSearchChange({
      tab: newTab as ReportTabId,
    })
  }

  // Active tab filter fields
  const filterFields = React.useMemo<FilterField[]>(() => {
    switch (activeTab) {
      case "production":
        return ["period", "species", "batch"]
      case "workers":
        return ["period", "worker"]
      case "stock":
        return ["period", "material", "supplier"]
      case "finance":
        return ["period", "species", "batch", "customer"]
      default:
        return ["period"]
    }
  }, [activeTab])

  if (!activeTab || allowedTabs.length === 0) {
    return (
      <div className="flex flex-1 flex-col gap-4">
        <div className="border-b pb-4">
          <h1 className="text-xl font-bold tracking-tight text-foreground">
            {t("reports.title")}
          </h1>
          <p className="text-sm text-muted-foreground">{t("reports.subtitle")}</p>
        </div>
        <Card className="flex min-h-[240px] items-center justify-center p-8 text-center text-sm text-muted-foreground">
          {t("reports.noAccess")}
        </Card>
      </div>
    )
  }

  return (
    <div className="flex flex-1 flex-col gap-6">
      {/* Header */}
      <div className="border-b pb-4">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">
          {t("reports.title")}
        </h1>
        <p className="text-sm text-muted-foreground">{t("reports.subtitle")}</p>
      </div>

      <Tabs value={activeTab} onValueChange={(v) => handleTabChange(v ?? "")}>
        <TabsList className="mb-2">
          {allowedTabs.map((tab) => (
            <TabsTrigger key={tab} value={tab} role="tab">
              {t(`reports.tabs.${tab}` as MessageKey)}
            </TabsTrigger>
          ))}
        </TabsList>

        {/* Filters */}
        <div className="my-4 space-y-3">
          <ReportFilters
            value={currentFilter}
            onChange={handleFilterChange}
            show={filterFields}
          />

          {filterError ? (
            <div className="flex items-center gap-2 rounded-md border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">
              <AlertCircle className="size-4 shrink-0" />
              <span>{parseErrorMessage(filterError, t)}</span>
            </div>
          ) : null}
        </div>

        {/* Tab Content */}
        <TabsContent value="production">
          <ProductionReportView
            filter={currentFilter}
            onError={setFilterError}
          />
        </TabsContent>

        <TabsContent value="workers">
          <WorkersReportView filter={currentFilter} onError={setFilterError} />
        </TabsContent>

        <TabsContent value="stock">
          <StockReportView filter={currentFilter} onError={setFilterError} />
        </TabsContent>

        <TabsContent value="finance">
          <FinanceReportView
            filter={currentFilter}
            viewerPermissions={viewer.permissions}
            onError={setFilterError}
          />
        </TabsContent>
      </Tabs>
    </div>
  )
}
