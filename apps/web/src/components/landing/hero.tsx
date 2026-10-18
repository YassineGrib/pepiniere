"use client"

import { Link } from "@tanstack/react-router"
import { motion } from "motion/react"
import {
  ArrowRight,
  CheckCircle2,
  Layers,
  Sprout,
  TrendingUp,
  Truck,
} from "lucide-react"

import { buttonVariants } from "@workspace/ui/components/button"
import { useI18n } from "@workspace/i18n/react"

import { formatStockNumber } from "@/components/stock/quantity-format"
import { HeroBackground } from "./hero-background"
import { pressable, step } from "./motion"

export function Hero({ isSignedIn = false }: { isSignedIn?: boolean }) {
  const { t, locale } = useI18n()

  return (
    <section id="home" className="relative isolate overflow-hidden">
      <HeroBackground />

      <div className="mx-auto max-w-7xl px-4 pt-28 sm:px-6 sm:pt-32 lg:px-8 lg:pt-36">
        <div className="mx-auto max-w-4xl text-center">
          {/* Eyebrow badge */}
          <div className="hero-in" style={step(0)}>
            <div className="mb-6 inline-flex items-center gap-2 rounded-full border bg-background/80 py-1 pe-4 ps-1.5 text-xs font-medium shadow-xs backdrop-blur-md">
              <span className="flex items-center gap-1.5 rounded-full bg-primary px-2.5 py-1 text-primary-foreground font-semibold">
                <Sprout className="size-3.5" />
                {t("landing.preview.algeriaBadge")}
              </span>
              <span className="text-muted-foreground">
                {t("landing.hero.badge")}
              </span>
            </div>
          </div>

          {/* Headline */}
          <h1
            className="hero-in text-4xl leading-[1.08] font-bold tracking-[-0.035em] text-balance sm:text-5xl lg:text-6xl"
            style={step(1)}
          >
            {t("landing.hero.title")}
            <br />
            <span className="bg-gradient-to-r from-emerald-600 via-teal-500 to-green-600 bg-clip-text text-transparent dark:from-emerald-400 dark:via-teal-300 dark:to-green-400">
              {t("landing.hero.titleHighlight")}
            </span>
          </h1>

          {/* Subtitle */}
          <p
            className="hero-in mx-auto mt-6 max-w-3xl text-base leading-relaxed text-pretty text-muted-foreground sm:text-lg"
            style={step(2)}
          >
            {t("landing.hero.description")}
          </p>

          {/* CTAs */}
          <div
            className="hero-in mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row"
            style={step(3)}
          >
            {isSignedIn ? (
              <motion.div {...pressable}>
                <Link
                  to="/dashboard"
                  className={`${buttonVariants({ size: "lg" })} h-12 gap-2 px-7 text-sm font-semibold shadow-lg shadow-primary/20`}
                >
                  {t("landing.hero.ctaDashboard")}
                  <ArrowRight className="rtl:-scale-x-100 size-4" />
                </Link>
              </motion.div>
            ) : (
              <>
                <motion.div {...pressable}>
                  <Link
                    to="/auth/register"
                    className={`${buttonVariants({ size: "lg" })} h-12 gap-2 px-7 text-sm font-semibold shadow-lg shadow-primary/20`}
                  >
                    {t("landing.hero.ctaRegister")}
                    <ArrowRight className="rtl:-scale-x-100 size-4" />
                  </Link>
                </motion.div>
                <motion.div {...pressable}>
                  <Link
                    to="/auth/login"
                    className={`${buttonVariants({ size: "lg", variant: "outline" })} h-12 gap-2 border-foreground/15 bg-background px-7 text-sm font-semibold shadow-sm hover:border-foreground/25 hover:bg-muted`}
                  >
                    {t("landing.hero.ctaLogin")}
                  </Link>
                </motion.div>
              </>
            )}
          </div>
        </div>

        {/* Dashboard preview frame */}
        <div
          className="hero-in mx-auto mt-12 max-w-6xl pb-20 sm:mt-16 sm:pb-24"
          style={step(5)}
        >
          <div className="overflow-hidden rounded-2xl border bg-background shadow-2xl ring-1 ring-foreground/5">
            {/* Window chrome */}
            <div className="flex h-11 items-center justify-between border-b bg-muted/40 px-4">
              <div className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-full bg-rose-400/80" />
                <span className="size-2.5 rounded-full bg-amber-400/80" />
                <span className="size-2.5 rounded-full bg-emerald-400/80" />
              </div>
              <div className="mx-auto hidden h-6 w-80 items-center justify-center rounded-md border bg-background text-[11px] font-mono text-muted-foreground sm:flex">
                <bdi dir="ltr">{t("landing.preview.url")}</bdi>
              </div>
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="size-3.5" />
                {t("landing.preview.live")}
              </span>
            </div>

            {/* Dashboard content preview */}
            <div className="p-4 sm:p-6 lg:p-8 bg-muted/15">
              {/* Header preview row */}
              <div className="mb-6 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b pb-4">
                <div className="flex items-center gap-3">
                  <div className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <Sprout className="size-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-semibold leading-tight">
                      {t("landing.preview.nurseryName")}
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      {t("landing.preview.campaignSubtitle")}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center rounded-md bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                    {t("landing.preview.activeSeason")}
                  </span>
                </div>
              </div>

              {/* 4 Dashboard KPIs */}
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {/* KPI 1: Plants prêts */}
                <div className="rounded-xl border bg-card p-4 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-muted-foreground">
                      {t("landing.preview.kpiReadySeedlings")}
                    </span>
                    <div className="flex size-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                      <Sprout className="size-4" />
                    </div>
                  </div>
                  <div className="mt-2 text-2xl font-bold tracking-tight">
                    <bdi dir="ltr">{formatStockNumber(142500, locale)}</bdi>
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span className="font-medium text-emerald-600 dark:text-emerald-400">
                      <bdi dir="ltr">+{formatStockNumber(14, locale)}%</bdi>
                    </span>
                    <span>{t("landing.preview.kpiReadySeedlingsUnit")}</span>
                  </div>
                </div>

                {/* KPI 2: Lots en élevage */}
                <div className="rounded-xl border bg-card p-4 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-muted-foreground">
                      {t("landing.preview.kpiBatchesInRearing")}
                    </span>
                    <div className="flex size-8 items-center justify-center rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400">
                      <Layers className="size-4" />
                    </div>
                  </div>
                  <div className="mt-2 text-2xl font-bold tracking-tight">
                    <bdi dir="ltr">{formatStockNumber(18, locale)}</bdi>
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span className="font-medium text-blue-600 dark:text-blue-400">
                      <bdi dir="ltr">{formatStockNumber(4, locale)}</bdi> {t("landing.preview.essences")}
                    </span>
                    <span>{t("landing.preview.kpiBatchesInRearingUnit")}</span>
                  </div>
                </div>

                {/* KPI 3: Commandes à livrer */}
                <div className="rounded-xl border bg-card p-4 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-muted-foreground">
                      {t("landing.preview.kpiOrdersToDeliver")}
                    </span>
                    <div className="flex size-8 items-center justify-center rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400">
                      <Truck className="size-4" />
                    </div>
                  </div>
                  <div className="mt-2 text-2xl font-bold tracking-tight">
                    <bdi dir="ltr">{formatStockNumber(7, locale)}</bdi>
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span className="font-medium text-amber-600 dark:text-amber-400">
                      <bdi dir="ltr">{formatStockNumber(38000, locale)}</bdi> {t("landing.preview.plants")}
                    </span>
                    <span>{t("landing.preview.kpiOrdersToDeliverUnit")}</span>
                  </div>
                </div>

                {/* KPI 4: Ventes du mois */}
                <div className="rounded-xl border bg-card p-4 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-muted-foreground">
                      {t("landing.preview.kpiMonthlySales")}
                    </span>
                    <div className="flex size-8 items-center justify-center rounded-lg bg-violet-500/10 text-violet-600 dark:text-violet-400">
                      <TrendingUp className="size-4" />
                    </div>
                  </div>
                  <div className="mt-2 text-2xl font-bold tracking-tight">
                    <bdi dir="ltr">{formatStockNumber(4250000, locale)}</bdi>
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span className="font-semibold text-foreground">
                      {t("landing.preview.kpiMonthlySalesUnit")}
                    </span>
                    <span>
                      · <bdi dir="ltr">{formatStockNumber(6, locale)}</bdi> {t("landing.preview.deliveries")}
                    </span>
                  </div>
                </div>
              </div>

              {/* Mini batches table */}
              <div className="mt-5 rounded-xl border bg-card overflow-hidden shadow-2xs">
                <div className="border-b px-4 py-3 bg-muted/30">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {t("landing.preview.recentBatches")}
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-start text-xs">
                    <thead>
                      <tr className="border-b bg-muted/10 text-muted-foreground">
                        <th className="px-4 py-2.5 font-medium text-start">
                          {t("landing.preview.batchNumber")}
                        </th>
                        <th className="px-4 py-2.5 font-medium text-start">
                          {t("landing.preview.species")}
                        </th>
                        <th className="px-4 py-2.5 font-medium text-start">
                          {t("landing.preview.stage")}
                        </th>
                        <th className="px-4 py-2.5 font-medium text-start">
                          {t("landing.preview.germination")}
                        </th>
                        <th className="px-4 py-2.5 font-medium text-start">
                          {t("landing.preview.health")}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      <tr>
                        <td className="px-4 py-2.5 font-mono font-medium">
                          <bdi dir="ltr">#2026-PIN-04</bdi>
                        </td>
                        <td className="px-4 py-2.5 font-medium">
                          {t("landing.preview.batch1Species")}
                        </td>
                        <td className="px-4 py-2.5">
                          <span className="inline-flex rounded-full bg-blue-500/10 px-2 py-0.5 text-[11px] font-medium text-blue-700 dark:text-blue-300">
                            {t("landing.preview.batch1Stage")}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 font-semibold text-emerald-600 dark:text-emerald-400">
                          <bdi dir="ltr">{formatStockNumber(89, locale)} %</bdi>
                        </td>
                        <td className="px-4 py-2.5 text-muted-foreground">
                          {t("landing.preview.statusGood")}
                        </td>
                      </tr>
                      <tr>
                        <td className="px-4 py-2.5 font-mono font-medium">
                          <bdi dir="ltr">#2026-CED-02</bdi>
                        </td>
                        <td className="px-4 py-2.5 font-medium">
                          {t("landing.preview.batch2Species")}
                        </td>
                        <td className="px-4 py-2.5">
                          <span className="inline-flex rounded-full bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                            {t("landing.preview.batch2Stage")}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 font-semibold text-emerald-600 dark:text-emerald-400">
                          <bdi dir="ltr">{formatStockNumber(84, locale)} %</bdi>
                        </td>
                        <td className="px-4 py-2.5 text-muted-foreground">
                          {t("landing.preview.statusGood")}
                        </td>
                      </tr>
                      <tr>
                        <td className="px-4 py-2.5 font-mono font-medium">
                          <bdi dir="ltr">#2026-CAR-01</bdi>
                        </td>
                        <td className="px-4 py-2.5 font-medium">
                          {t("landing.preview.batch3Species")}
                        </td>
                        <td className="px-4 py-2.5">
                          <span className="inline-flex rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                            {t("landing.preview.batch3Stage")}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 font-semibold text-emerald-600 dark:text-emerald-400">
                          <bdi dir="ltr">{formatStockNumber(92, locale)} %</bdi>
                        </td>
                        <td className="px-4 py-2.5 text-muted-foreground">
                          {t("landing.preview.statusGood")}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
