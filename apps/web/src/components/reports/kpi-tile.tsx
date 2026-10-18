import * as React from "react"
import { Card } from "@workspace/ui/components/card"

export type KpiTileTone = "default" | "success" | "warning" | "destructive" | "info"

export type KpiTileProps = {
  label: string | React.ReactNode
  value: string | number | React.ReactNode
  hint?: string | React.ReactNode
  tone?: KpiTileTone
  className?: string
}

function toneClass(tone: KpiTileTone = "default"): string {
  switch (tone) {
    case "success":
      return "text-emerald-600 dark:text-emerald-400"
    case "warning":
      return "text-amber-600 dark:text-amber-400"
    case "destructive":
      return "text-destructive"
    case "info":
      return "text-sky-600 dark:text-sky-400"
    case "default":
    default:
      return "text-foreground"
  }
}

export function KpiTile({
  label,
  value,
  hint,
  tone = "default",
  className,
}: KpiTileProps) {
  return (
    <Card className={className ? `p-4 flex flex-col gap-1.5 ${className}` : "p-4 flex flex-col gap-1.5"}>
      <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
        {label}
      </span>
      <div className={`text-2xl font-bold tracking-tight tabular-nums ${toneClass(tone)}`}>
        {value}
      </div>
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </Card>
  )
}
