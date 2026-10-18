import { Badge } from "@workspace/ui/components/badge"
import { type OrderStatus } from "@workspace/domain"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  const { t } = useI18n()
  const label = t(`sales.orderStatuses.${status}` as MessageKey)

  switch (status) {
    case "draft":
      return <Badge variant="secondary">{label}</Badge>
    case "confirmed":
      return (
        <Badge className="bg-sky-600 text-white dark:bg-sky-600 dark:text-white">
          {label}
        </Badge>
      )
    case "partially_delivered":
      return (
        <Badge className="bg-amber-600 text-white dark:bg-amber-600 dark:text-white">
          {label}
        </Badge>
      )
    case "delivered":
      return (
        <Badge className="bg-emerald-600 text-white dark:bg-emerald-600 dark:text-white">
          {label}
        </Badge>
      )
    case "cancelled":
      return (
        <Badge variant="outline" className="text-muted-foreground">
          {label}
        </Badge>
      )
    default:
      return <Badge variant="outline">{label}</Badge>
  }
}
