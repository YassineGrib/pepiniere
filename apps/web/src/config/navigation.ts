import {
  Activity,
  ArrowLeftRight,
  BadgeCheck,
  BarChart3,
  Boxes,
  Calculator,
  CalendarCheck,
  CalendarDays,
  ClipboardCheck,
  ClipboardList,
  FileSignature,
  Layers,
  LayoutDashboard,
  ListChecks,
  type LucideIcon,
  NotebookPen,
  Receipt,
  Settings,
  ShoppingCart,
  Sprout,
  Tags,
  Trees,
  Truck,
  Users,
  Wallet,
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
      {
        title: "nav.stockPurchases",
        url: "/stock/purchases",
        icon: ShoppingCart,
        anyPermission: ["stock.receive", "stock.issue", "stock.adjust", "reports.view.stock", "reports.view.finance"],
      },
      {
        title: "nav.stockSuppliers",
        url: "/stock/suppliers",
        icon: Truck,
        anyPermission: ["stock.receive", "stock.issue", "stock.adjust", "reports.view.stock"],
      },
    ],
  },

  {
    label: "nav.groups.production",
    anyPermission: [
      "batch.create",
      "batch.approve",
      "quality.approve",
      "care.record",
      "reports.view.production",
      "reports.view.agronomy",
      "reports.view.stock",
    ],
    items: [
      {
        title: "nav.productionBatches",
        url: "/production/batches",
        icon: Sprout,
        anyPermission: ["batch.create", "batch.approve", "reports.view.production"],
      },
      {
        title: "nav.productionRuns",
        url: "/production/runs",
        icon: Layers,
        anyPermission: ["batch.create", "batch.approve", "reports.view.production"],
      },
      {
        title: "nav.quality",
        url: "/quality",
        icon: BadgeCheck,
        anyPermission: [
          "batch.create",
          "batch.approve",
          "quality.approve",
          "care.record",
          "reports.view.agronomy",
        ],
      },
      {
        title: "nav.nurseryStock",
        url: "/nursery-stock",
        icon: Trees,
        anyPermission: [
          "batch.create",
          "batch.approve",
          "quality.approve",
          "care.record",
          "reports.view.agronomy",
          "reports.view.production",
          "reports.view.stock",
        ],
      },
    ],
  },

  {
    label: "nav.groups.care",
    anyPermission: ["care.schedule", "care.record", "batch.create", "reports.view.agronomy"],
    items: [
      {
        title: "nav.careTasks",
        url: "/care",
        icon: ListChecks,
        anyPermission: ["care.schedule", "care.record", "batch.create", "reports.view.agronomy"],
      },
      {
        title: "nav.careRecords",
        url: "/care/records",
        icon: NotebookPen,
        anyPermission: ["care.schedule", "care.record", "batch.create", "reports.view.agronomy"],
      },
    ],
  },

  {
    label: "nav.groups.workers",
    anyPermission: ["wages.record", "wages.view"],
    items: [
      {
        title: "nav.workers",
        url: "/workers",
        icon: Users,
        anyPermission: ["wages.record", "wages.view"],
      },
      {
        title: "nav.workersAttendance",
        url: "/workers/attendance",
        icon: CalendarCheck,
        anyPermission: ["wages.record", "wages.view"],
      },
      {
        title: "nav.workersPayroll",
        url: "/workers/payroll",
        icon: Calculator,
        anyPermission: ["wages.record", "wages.view"],
      },
      {
        title: "nav.workersPayments",
        url: "/workers/payments",
        icon: Wallet,
        anyPermission: ["wages.record", "wages.view"],
      },
      {
        title: "nav.workersContracts",
        url: "/workers/contracts",
        icon: FileSignature,
        anyPermission: ["wages.record", "wages.view"],
      },
      {
        title: "nav.workersLabor",
        url: "/workers/labor",
        icon: ClipboardList,
        anyPermission: ["wages.record", "wages.view"],
      },
    ],
  },

  {
    label: "nav.groups.costs",
    anyPermission: ["stock.receive", "reports.view.finance"],
    items: [
      {
        title: "nav.costsExpenses",
        url: "/costs/expenses",
        icon: Receipt,
        anyPermission: ["stock.receive", "reports.view.finance"],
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
