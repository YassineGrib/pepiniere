import {
  Activity,
  BarChart3,
  CalendarDays,
  LayoutDashboard,
  Settings,
  Users,
} from "lucide-react"

import type { MessageKey } from "@workspace/i18n"

/** Labels and titles are message keys, translated in NavMain. */
export const navigation: ReadonlyArray<{
  label: MessageKey
  items: ReadonlyArray<{ title: MessageKey; url: string; icon: typeof Settings }>
}> = [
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
