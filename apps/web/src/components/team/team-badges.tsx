import {
  Calculator,
  Eye,
  Leaf,
  Package,
  ShieldCheck,
  Sprout,
  Tag,
  Users,
} from "lucide-react"
import type { LucideIcon } from "lucide-react"

import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"
import { Badge } from "@workspace/ui/components/badge"

const ROLE_ICONS: Record<string, LucideIcon> = {
  owner: ShieldCheck,
  production_manager: Sprout,
  stock_manager: Package,
  labor_supervisor: Users,
  agronomist: Leaf,
  accountant: Calculator,
  sales: Tag,
  viewer: Eye,
}

export function RoleBadge({ role }: { role: string }) {
  const { t } = useI18n()
  const Icon = ROLE_ICONS[role] ?? Tag

  let label = role
  try {
    label = t(`team.roles.${role}` as MessageKey) || role
  } catch {
    label = role
  }

  return (
    <Badge variant="outline" className="gap-1.5 font-medium">
      <Icon className="h-3 w-3 text-muted-foreground" />
      <span>{label}</span>
    </Badge>
  )
}

export function StatusBadge({ status }: { status: "active" | "pending" }) {
  const { t } = useI18n()
  const isPending = status === "pending"

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
        isPending
          ? "bg-blue-500/10 text-blue-700 dark:text-blue-400"
          : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
      }`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          isPending ? "bg-blue-500" : "bg-emerald-500"
        }`}
      />
      <span>{isPending ? t("team.status.pending") : t("team.status.active")}</span>
    </span>
  )
}
