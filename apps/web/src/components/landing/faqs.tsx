"use client"

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@workspace/ui/components/accordion"
import { motion } from "motion/react"

import { useI18n } from "@workspace/i18n/react"

import { Section } from "./section"
import { SectionHeading } from "./section-heading"
import { Reveal } from "./motion"

const FAQ_KEYS = [
  { q: "landing.faqs.q1" as const, a: "landing.faqs.a1" as const },
  { q: "landing.faqs.q2" as const, a: "landing.faqs.a2" as const },
  { q: "landing.faqs.q3" as const, a: "landing.faqs.a3" as const },
  { q: "landing.faqs.q4" as const, a: "landing.faqs.a4" as const },
  { q: "landing.faqs.q5" as const, a: "landing.faqs.a5" as const },
  { q: "landing.faqs.q6" as const, a: "landing.faqs.a6" as const },
]

export function Faqs() {
  const { t } = useI18n()

  return (
    <Section id="faqs" className="border-t py-20 sm:py-24">
      <Reveal>
        <SectionHeading
          eyebrow={t("landing.faqs.eyebrow")}
          title={t("landing.faqs.title")}
          description={t("landing.faqs.description")}
        />
      </Reveal>

      <Reveal variant="scaleIn" className="mx-auto mt-14 max-w-4xl">
        <Accordion className="w-full divide-y rounded-3xl border bg-card px-6 sm:px-10 shadow-2xs">
          {FAQ_KEYS.map((faq, index) => (
            <motion.div
              key={faq.q}
              initial={{ opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "-60px" }}
              transition={{
                duration: 0.5,
                delay: index * 0.05,
                ease: [0.22, 1, 0.36, 1],
              }}
            >
              <AccordionItem value={`item-${index}`} className="border-b-0">
                <AccordionTrigger className="gap-4 py-6 text-start hover:no-underline">
                  <span className="flex items-baseline gap-4">
                    <span className="font-mono text-xs font-semibold text-primary">
                      <bdi dir="ltr">{String(index + 1).padStart(2, "0")}</bdi>
                    </span>

                    <span className="text-base font-semibold tracking-tight text-foreground">
                      {t(faq.q)}
                    </span>
                  </span>
                </AccordionTrigger>

                <AccordionContent className="pe-8 pb-6 ps-9 text-sm leading-7 text-muted-foreground">
                  {t(faq.a)}
                </AccordionContent>
              </AccordionItem>
            </motion.div>
          ))}
        </Accordion>
      </Reveal>
    </Section>
  )
}
