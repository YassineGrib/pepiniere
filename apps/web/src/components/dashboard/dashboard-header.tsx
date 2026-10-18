import { BarChart3 } from "lucide-react"
import { Link } from "@tanstack/react-router"

import { can } from "@workspace/domain"
import { intlLocale } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"
import { buttonVariants } from "@workspace/ui/components/button"

const REPORT_PERMISSIONS = [
  "reports.view.production",
  "reports.view.stock",
  "reports.view.agronomy",
  "reports.view.finance",
  "reports.view.sales",
  "wages.view",
  "wages.record",
] as const

export function canViewAnyReport(permissions: readonly string[] = []): boolean {
  return REPORT_PERMISSIONS.some((p) => can(permissions, p))
}

function formatToday(isoDate: string | undefined, locale: "ar" | "fr"): string {
  const intlLoc = intlLocale(locale)
  let date: Date
  if (isoDate) {
    const parts = isoDate.split("-").map(Number)
    const y = parts[0] ?? 2026
    const m = parts[1] ?? 1
    const d = parts[2] ?? 1
    date = new Date(Date.UTC(y, m - 1, d, 12))
  } else {
    date = new Date()
  }
  return new Intl.DateTimeFormat(intlLoc, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date)
}

export type DashboardHeaderProps = {
  today?: string
  permissions?: readonly string[]
}

export function DashboardHeader({ today, permissions = [] }: DashboardHeaderProps) {
  const { t, locale } = useI18n()
  const canSeeReports = canViewAnyReport(permissions)

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">
          {t("dashboard.title")}
        </h1>
        <p className="text-sm text-muted-foreground">
          {t("dashboard.subtitle")}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm font-medium text-muted-foreground capitalize">
          {formatToday(today, locale)}
        </span>
        {canSeeReports ? (
          <Link
            to="/reports"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <BarChart3 className="size-4 me-1.5" />
            {t("dashboard.viewReports")}
          </Link>
        ) : null}
      </div>
    </div>
  )
}