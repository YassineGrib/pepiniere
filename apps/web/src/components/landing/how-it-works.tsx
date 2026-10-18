"use client"

import { Building2, CheckCircle2, SlidersHorizontal, UserPlus } from "lucide-react"

import { useI18n } from "@workspace/i18n/react"

import { Section } from "./section"
import { SectionHeading } from "./section-heading"
import { Item, Reveal, Stagger } from "./motion"

const STEPS = [
  {
    number: "01",
    titleKey: "landing.howItWorks.step1Title" as const,
    descKey: "landing.howItWorks.step1Desc" as const,
    icon: Building2,
  },
  {
    number: "02",
    titleKey: "landing.howItWorks.step2Title" as const,
    descKey: "landing.howItWorks.step2Desc" as const,
    icon: SlidersHorizontal,
  },
  {
    number: "03",
    titleKey: "landing.howItWorks.step3Title" as const,
    descKey: "landing.howItWorks.step3Desc" as const,
    icon: UserPlus,
  },
  {
    number: "04",
    titleKey: "landing.howItWorks.step4Title" as const,
    descKey: "landing.howItWorks.step4Desc" as const,
    icon: CheckCircle2,
  },
]

export function HowItWorks() {
  const { t } = useI18n()

  return (
    <Section id="how-it-works" className="border-t bg-muted/20">
      <Reveal>
        <SectionHeading
          eyebrow={t("landing.howItWorks.eyebrow")}
          title={t("landing.howItWorks.title")}
          description={t("landing.howItWorks.description")}
        />
      </Reveal>

      <Stagger
        delay={0.05}
        className="mt-14 grid gap-6 sm:grid-cols-2 lg:grid-cols-4"
      >
        {STEPS.map((step) => {
          const Icon = step.icon

          return (
            <Item
              key={step.number}
              className="relative flex flex-col justify-between rounded-2xl border bg-card p-6 shadow-2xs transition-all hover:border-primary/40"
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-bold text-primary">
                    <bdi dir="ltr">{step.number}</bdi>
                  </span>
                  <div className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Icon className="size-4" />
                  </div>
                </div>

                <h3 className="mt-4 text-base font-semibold tracking-tight text-foreground">
                  {t(step.titleKey)}
                </h3>

                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {t(step.descKey)}
                </p>
              </div>
            </Item>
          )
        })}
      </Stagger>
    </Section>
  )
}
