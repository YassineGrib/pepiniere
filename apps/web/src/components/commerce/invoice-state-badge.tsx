import { Badge } from "@workspace/ui/components/badge"
import type { InvoicePayState } from "@workspace/domain"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

export function InvoiceStateBadge({
  state,
  className,
}: {
  state: InvoicePayState
  className?: string
}) {
  const { t } = useI18n()

  const colorStyles: Record<
    InvoicePayState,
    {
      variant: "default" | "secondary" | "destructive" | "outline"
      extraClass?: string
    }
  > = {
    paid: {
      variant: "outline",
      extraClass:
        "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400",
    },
    partially_paid: {
      variant: "outline",
      extraClass:
        "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-400",
    },
    overdue: {
      variant: "destructive",
    },
    unpaid: {
      variant: "secondary",
    },
    cancelled: {
      variant: "outline",
      extraClass: "text-muted-foreground line-through opacity-70",
    },
  }

  const conf = colorStyles[state] ?? { variant: "outline" }

  return (
    <Badge
      variant={conf.variant}
      className={conf.extraClass ? `${conf.extraClass} ${className ?? ""}` : className}
    >
      {t(`sales.invoiceStates.${state}` as MessageKey)}
    </Badge>
  )
}
