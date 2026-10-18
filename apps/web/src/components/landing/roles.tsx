"use client"

import {
  Calculator,
  Layers,
  ShieldCheck,
  Sprout,
  Truck,
  Warehouse,
} from "lucide-react"

import { useI18n } from "@workspace/i18n/react"

import { Section } from "./section"
import { SectionHeading } from "./section-heading"
import { Item, Reveal, Stagger } from "./motion"

const ROLES_LIST = [
  {
    roleKey: "owner" as const,
    titleKey: "landing.roles.ownerTitle" as const,
    descKey: "landing.roles.ownerDesc" as const,
    icon: ShieldCheck,
    badgeColor: "bg-blue-500/10 text-blue-700 dark:text-blue-300",
  },
  {
    roleKey: "production_manager" as const,
    titleKey: "landing.roles.prodManagerTitle" as const,
    descKey: "landing.roles.prodManagerDesc" as const,
    icon: Layers,
    badgeColor: "bg-teal-500/10 text-teal-700 dark:text-teal-300",
  },
  {
    roleKey: "agronomist" as const,
    titleKey: "landing.roles.agronomistTitle" as const,
    descKey: "landing.roles.agronomistDesc" as const,
    icon: Sprout,
    badgeColor: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  },
  {
    roleKey: "stock_manager" as const,
    titleKey: "landing.roles.stockManagerTitle" as const,
    descKey: "landing.roles.stockManagerDesc" as const,
    icon: Warehouse,
    badgeColor: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  },
  {
    roleKey: "sales" as const,
    titleKey: "landing.roles.salesTitle" as const,
    descKey: "landing.roles.salesDesc" as const,
    icon: Truck,
    badgeColor: "bg-orange-500/10 text-orange-700 dark:text-orange-300",
  },
  {
    roleKey: "accountant" as const,
    titleKey: "landing.roles.accountantTitle" as const,
    descKey: "landing.roles.accountantDesc" as const,
    icon: Calculator,
    badgeColor: "bg-purple-500/10 text-purple-700 dark:text-purple-300",
  },
]

export function Roles() {
  const { t } = useI18n()

  return (
    <Section id="roles" className="border-t">
      <Reveal>
        <SectionHeading
          eyebrow={t("landing.roles.eyebrow")}
          title={t("landing.roles.title")}
          description={t("landing.roles.description")}
        />
      </Reveal>

      <Stagger
        delay={0.05}
        className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-3"
      >
        {ROLES_LIST.map((item) => {
          const Icon = item.icon

          return (
            <Item
              key={item.roleKey}
              className="flex flex-col justify-between rounded-2xl border bg-card p-6 shadow-2xs transition-all hover:border-primary/40 hover:bg-muted/20"
            >
              <div>
                <div className="flex items-center gap-3">
                  <div
                    className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${item.badgeColor}`}
                  >
                    <Icon className="size-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold tracking-tight text-foreground">
                      {t(item.titleKey)}
                    </h3>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {item.roleKey}
                    </span>
                  </div>
                </div>

                <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
                  {t(item.descKey)}
                </p>
              </div>
            </Item>
          )
        })}
      </Stagger>
    </Section>
  )
}
