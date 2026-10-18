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
  
  NotebookPen,
  Receipt,
  RotateCcw,
  Settings,
  ShoppingBag,
  ShoppingCart,
  Sprout,
  Tags,
  Trees,
  Truck,
  Users,
  Wallet
} from "lucide-react"
import type {LucideIcon} from "lucide-react";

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
    label: "nav.groups.commerce",
    anyPermission: [
      "sales.create",
      "delivery.approve",
      "quality.approve",
      "reports.view.sales",
      "reports.view.finance",
    ],
    items: [
      {
        title: "nav.customers",
        url: "/sales/customers",
        icon: Users,
        anyPermission: [
          "sales.create",
          "delivery.approve",
          "reports.view.sales",
          "reports.view.finance",
        ],
      },
      {
        title: "nav.salesOrders",
        url: "/sales/orders",
        icon: ShoppingBag,
        anyPermission: [
          "sales.create",
          "delivery.approve",
          "reports.view.sales",
          "reports.view.finance",
        ],
      },
      {
        title: "nav.deliveries",
        url: "/sales/deliveries",
        icon: Truck,
        anyPermission: [
          "sales.create",
          "delivery.approve",
          "reports.view.sales",
          "reports.view.finance",
        ],
      },
      {
        title: "nav.invoices",
        url: "/sales/invoices",
        icon: Receipt,
        anyPermission: ["sales.create", "reports.view.finance"],
      },
      {
        title: "nav.customerPayments",
        url: "/sales/payments",
        icon: Wallet,
        anyPermission: ["sales.create", "reports.view.finance"],
      },
      {
        title: "nav.salesReturns",
        url: "/sales/returns",
        icon: RotateCcw,
        anyPermission: [
          "delivery.approve",
          "quality.approve",
          "reports.view.sales",
        ],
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
    anyPermission: [
      "reports.view.production",
      "reports.view.stock",
      "reports.view.agronomy",
      "reports.view.finance",
      "reports.view.sales",
      "wages.view",
      "wages.record",
    ],
    items: [
      {
        title: "nav.reports",
        url: "/reports",
        icon: BarChart3,
        anyPermission: [
          "reports.view.production",
          "reports.view.stock",
          "reports.view.agronomy",
          "reports.view.finance",
          "reports.view.sales",
          "wages.view",
          "wages.record",
        ],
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
