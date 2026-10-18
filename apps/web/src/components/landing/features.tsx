"use client"

import {
  BarChart3,
  Calculator,
  CheckCircle2,
  Droplets,
  Layers,
  Truck,
  Users,
  Warehouse,
} from "lucide-react"

import { useI18n } from "@workspace/i18n/react"

import { Section } from "./section"
import { SectionHeading } from "./section-heading"
import { Item, Reveal, Stagger } from "./motion"

const FEATURE_MODULES = [
  {
    key: "stock" as const,
    icon: Warehouse,
    iconBg: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  },
  {
    key: "production" as const,
    icon: Layers,
    iconBg: "bg-teal-500/10 text-teal-600 dark:text-teal-400",
  },
  {
    key: "labor" as const,
    icon: Users,
    iconBg: "bg-blue-500/10 text-blue-600 dark:text-blue-400",
  },
  {
    key: "care" as const,
    icon: Droplets,
    iconBg: "bg-cyan-500/10 text-cyan-600 dark:text-cyan-400",
  },
  {
    key: "quality" as const,
    icon: CheckCircle2,
    iconBg: "bg-green-500/10 text-green-600 dark:text-green-400",
  },
  {
    key: "sales" as const,
    icon: Truck,
    iconBg: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
  },
  {
    key: "costs" as const,
    icon: Calculator,
    iconBg: "bg-purple-500/10 text-purple-600 dark:text-purple-400",
  },
  {
    key: "reports" as const,
    icon: BarChart3,
    iconBg: "bg-rose-500/10 text-rose-600 dark:text-rose-400",
  },
]

export function Features() {
  const { t } = useI18n()

  return (
    <Section id="features" className="border-t">
      {/* Section Heading */}
      <Reveal>
        <SectionHeading
          eyebrow={t("landing.features.eyebrow")}
          title={t("landing.features.title")}
          description={t("landing.features.description")}
        />
      </Reveal>

      {/* Feature Grid: 8 cards */}
      <Stagger
        delay={0.05}
        className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        {FEATURE_MODULES.map((item) => {
          const Icon = item.icon
          const title = t(`landing.features.${item.key}.title`)
          const description = t(`landing.features.${item.key}.description`)

          return (
            <Item
              key={item.key}
              className="flex flex-col justify-between rounded-2xl border bg-card p-6 shadow-2xs transition-all hover:border-primary/40 hover:bg-muted/30"
            >
              <div>
                <div
                  className={`flex size-11 items-center justify-center rounded-xl ${item.iconBg}`}
                >
                  <Icon className="size-5" />
                </div>

                <h3 className="mt-4 text-base font-semibold tracking-tight text-foreground">
                  {title}
                </h3>

                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {description}
                </p>
              </div>
            </Item>
          )
        })}
      </Stagger>
    </Section>
  )
}