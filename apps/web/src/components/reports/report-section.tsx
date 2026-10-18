import * as React from "react"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

export type ReportSectionProps = {
  titleKey?: MessageKey
  title?: string | React.ReactNode
  children: React.ReactNode
  className?: string
}

export function ReportSection({
  titleKey,
  title,
  children,
  className,
}: ReportSectionProps) {
  const { t } = useI18n()
  const heading = title ?? (titleKey ? t(titleKey) : null)

  return (
    <section className={className ? `space-y-4 ${className}` : "space-y-4"}>
      {heading ? (
        <h2 className="text-lg font-semibold tracking-tight text-foreground">
          {heading}
        </h2>
      ) : null}
      {children}
    </section>
  )
}
