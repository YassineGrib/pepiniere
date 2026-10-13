import {
  Activity,
  ArrowLeftRight,
  BarChart3,
  Boxes,
  CalendarDays,
  ClipboardCheck,
  LayoutDashboard,
  type LucideIcon,
  Settings,
  Tags,
  Users,
} from "lucide-react"

import type { MessageKey } from "@workspace/i18n"

export type NavSubItem = {
  title: MessageKey
  url: string
  anyPermission?: readonly string[]
}

export type NavItem = {
  title: MessageKey
  url: string
  icon?: LucideIcon
  anyPermission?: readonly string[]
  items?: readonly NavSubItem[]
}

export type NavGroup = {
  label: MessageKey
  anyPermission?: readonly string[]
  items: readonly NavItem[]
}

/** Labels and titles are message keys, translated in NavMain. */
export const navigation: readonly NavGroup[] = [
  {
    label: "nav.groups.overview",
    items: [
      {
        title: "nav.dashboard",
        url: "/dashboard",
        icon: LayoutDashboard,
      },
    ],
  },

  {
    label: "nav.groups.stock",
    anyPermission: ["stock.issue", "stock.receive", "stock.adjust", "reports.view.stock"],
    items: [
      {
        title: "nav.stockBalances",
        url: "/stock",
        icon: Boxes,
      },
      {
        title: "nav.stockLots",
        url: "/stock/lots",
        icon: Tags,
      },
      {
        title: "nav.stockMovements",
        url: "/stock/movements",
        icon: ArrowLeftRight,
      },
      {
        title: "nav.stockCounts",
        url: "/stock/counts",
        icon: ClipboardCheck,
      },
    ],
  },

  {
    label: "nav.groups.analytics",
    items: [
      {
        title: "nav.reports",
        url: "/reports",
        icon: BarChart3,
      },
    ],
  },

  {
    label: "nav.groups.engagement",
    items: [
      {
        title: "nav.activities",
        url: "/activities",
        icon: Activity,
      },
      {
        title: "nav.calendar",
        url: "/calendar",
        icon: CalendarDays,
      },
    ],
  },

  {
    label: "nav.groups.workspace",
    items: [
      {
        title: "nav.team",
        url: "/team",
        icon: Users,
      },
    ],
  },

  {
    label: "nav.groups.settings",
    items: [
      {
        title: "nav.settings",
        url: "/settings",
        icon: Settings,
      },
    ],
  },
]
