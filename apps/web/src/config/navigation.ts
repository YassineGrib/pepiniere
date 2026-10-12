import {
  Activity,
  BarChart3,
  CalendarDays,
  LayoutDashboard,
  Settings,
  Users,
} from "lucide-react"

export const navigation = [
  {
    label: "Overview",
    items: [
      {
        title: "Dashboard",
        url: "/dashboard",
        icon: LayoutDashboard,
      },
    ],
  },

  {
    label: "Analytics",
    items: [
      {
        title: "Reports",
        url: "/reports",
        icon: BarChart3,
      },
    ],
  },

  {
    label: "Engagement",
    items: [
      {
        title: "Activities",
        url: "/activities",
        icon: Activity,
      },
      {
        title: "Calendar",
        url: "/calendar",
        icon: CalendarDays,
      },
    ],
  },

  {
    label: "Workspace",
    items: [
      {
        title: "Team",
        url: "/team",
        icon: Users,
      },
    ],
  },

  {
    label: "Settings",
    items: [
      {
        title: "Settings",
        url: "/settings",
        icon: Settings,
      },
    ],
  },
] as const
