import { Lock, Unlock } from "lucide-react"

import { Badge } from "@workspace/ui/components/badge"
import { Card } from "@workspace/ui/components/card"
import { EXPENSE_CATEGORIES, formatDZD } from "@workspace/domain"
import { intlLocale  } from "@workspace/i18n"
import type {MessageKey} from "@workspace/i18n";
import { useI18n } from "@workspace/i18n/react"

import type { OverheadMonthDto } from "@/server/costing"

export function OverheadMonthCard({
  overhead,
  loading,
}: {
  overhead: OverheadMonthDto | null
  loading?: boolean
}) {
  const { t, locale } = useI18n()
  const iloc = intlLocale(locale)

  if (loading || !overhead) {
    return (
      <Card className="p-5 animate-pulse space-y-4">
        <div className="flex justify-between items-center">
          <div className="h-5 w-32 bg-muted/60 rounded" />
          <div className="h-6 w-20 bg-muted/60 rounded" />
        </div>
        <div className="h-8 w-48 bg-muted/60 rounded" />
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-10 bg-muted/40 rounded" />
          ))}
        </div>
      </Card>
    )
  }

  const isAllocated = overhead.status === "allocated"
  const poolCentimes = BigInt(overhead.pool)

  const methodLabel =
    isAllocated && overhead.method
      ? t(`costs.methods.${overhead.method}` as MessageKey)
      : overhead.policy === "none"
        ? t("costs.overhead.policyNone")
        : overhead.method
          ? t(`costs.methods.${overhead.method}` as MessageKey)
          : t(`costs.methods.${overhead.policy}` as MessageKey)

  return (
    <Card className="p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b pb-3">
        <div>
          <span className="text-xs text-muted-foreground block">{t("costs.overhead.title")}</span>
          <div className="flex items-center gap-2 mt-0.5">
            <span className="text-2xl font-bold font-mono">
              {formatDZD(poolCentimes, iloc)}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="text-xs font-normal">
            <span className="text-muted-foreground me-1">{t("costs.overhead.method")} :</span>
            <span className="font-medium">{methodLabel}</span>
          </Badge>

          {isAllocated ? (
            <Badge className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1">
              <Lock className="size-3" />
              {t("costs.overhead.allocated")}
            </Badge>
          ) : (
            <Badge variant="secondary" className="gap-1">
              <Unlock className="size-3" />
              {t("costs.overhead.open")}
            </Badge>
          )}
        </div>
      </div>

      {overhead.reopenReason && !isAllocated && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-800 dark:text-amber-300">
          <span className="font-semibold">{t("costs.overhead.reopenReason")} : </span>
          <span>{overhead.reopenReason}</span>
        </div>
      )}

      {/* Category breakdown */}
      <div className="space-y-1.5">
        <span className="text-xs font-semibold text-muted-foreground block">
          {t("costs.expenses.category")}
        </span>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
          {EXPENSE_CATEGORIES.map((cat) => {
            const amount = BigInt(overhead.byCategory[cat])
            const hasAmount = amount > 0n
            return (
              <div
                key={cat}
                className={`rounded-md border p-2 text-xs flex flex-col justify-between ${
                  hasAmount ? "bg-muted/30" : "opacity-60"
                }`}
              >
                <span className="text-[11px] text-muted-foreground truncate">
                  {t(`costs.categories.${cat}` as MessageKey)}
                </span>
                <span className="font-mono font-medium mt-1">
                  {formatDZD(amount, iloc)}
                </span>
              </div>
            )
          })}
        </div>
      </div>
    </Card>
  )
}
