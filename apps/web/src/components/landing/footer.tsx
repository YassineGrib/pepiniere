"use client"

import { Link } from "@tanstack/react-router"
import { ArrowRight, ArrowUp, Sprout } from "lucide-react"

import { buttonVariants } from "@workspace/ui/components/button"
import { useI18n } from "@workspace/i18n/react"

import { Reveal } from "./motion"

export function Footer({ isSignedIn = false }: { isSignedIn?: boolean }) {
  const { t } = useI18n()
  const currentYear = new Date().getFullYear()

  return (
    <footer className="relative overflow-hidden border-t bg-background">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* Final CTA Band */}
        <Reveal variant="scaleIn" className="pt-12 sm:pt-16">
          <div className="relative overflow-hidden rounded-3xl bg-foreground px-8 py-12 text-background shadow-xl sm:px-12 sm:py-16">
            <div
              aria-hidden
              className="pointer-events-none absolute -top-24 -end-24 size-80 rounded-full bg-primary/20 blur-3xl"
            />
            <div
              aria-hidden
              className="pointer-events-none absolute -bottom-28 -start-20 size-96 rounded-full bg-emerald-500/20 blur-3xl"
            />
            {/* Dot grid texture, fading toward the edges */}
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 text-background/15 [background-image:radial-gradient(currentColor_1px,transparent_1px)] [background-size:18px_18px] [mask-image:radial-gradient(ellipse_at_center,white_35%,transparent_75%)]"
            />
            {/* Contour lines, like a nursery terrain map */}
            <svg
              aria-hidden
              className="pointer-events-none absolute inset-x-0 bottom-0 h-40 w-full text-background/10"
              viewBox="0 0 800 160"
              preserveAspectRatio="none"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
            >
              <path d="M0 120 C 120 80, 240 150, 400 110 S 680 70, 800 110" />
              <path d="M0 140 C 140 105, 260 165, 420 130 S 700 95, 800 132" />
              <path d="M0 100 C 100 60, 260 125, 380 90 S 660 45, 800 88" />
            </svg>
            {/* Seedling and pine outlines */}
            <svg
              aria-hidden
              className="pointer-events-none absolute -bottom-4 start-6 h-36 w-36 text-background/10 sm:start-12"
              viewBox="0 0 64 64"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M32 60V30" />
              <path d="M32 38c0-8 6-14 16-14 0 9-6 14-16 14z" />
              <path d="M32 30c0-8-6-14-16-14 0 9 6 14 16 14z" />
            </svg>
            <svg
              aria-hidden
              className="pointer-events-none absolute -top-2 end-8 h-32 w-24 text-background/10 sm:end-16"
              viewBox="0 0 48 64"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinejoin="round"
            >
              <path d="M24 4 12 22h7L9 36h8L6 50h36L31 36h8L29 22h7L24 4z" />
              <path d="M24 50v10" />
            </svg>

            <div className="relative mx-auto max-w-3xl text-center">
              <h2 className="text-3xl font-bold tracking-tight text-balance sm:text-4xl">
                {t("landing.cta.title")}
              </h2>

              <p className="mt-4 text-base leading-relaxed text-background/75 sm:text-lg">
                {t("landing.cta.description")}
              </p>

              <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
                {isSignedIn ? (
                  <Link
                    to="/dashboard"
                    className={`${buttonVariants({ size: "lg", variant: "secondary" })} h-12 gap-2 px-8 text-sm font-semibold`}
                  >
                    {t("landing.cta.dashboard")}
                    <ArrowRight className="rtl:-scale-x-100 size-4" />
                  </Link>
                ) : (
                  <>
                    <Link
                      to="/auth/register"
                      className={`${buttonVariants({ size: "lg", variant: "secondary" })} h-12 gap-2 px-8 text-sm font-semibold`}
                    >
                      {t("landing.cta.register")}
                      <ArrowRight className="rtl:-scale-x-100 size-4" />
                    </Link>

                    <Link
                      to="/auth/login"
                      className="inline-flex h-12 items-center justify-center rounded-md border border-background/25 bg-background/10 px-8 text-sm font-medium text-background transition-colors hover:bg-background/20"
                    >
                      {t("landing.cta.login")}
                    </Link>
                  </>
                )}
              </div>
            </div>
          </div>
        </Reveal>

        {/* Main Footer Info */}
        <div className="grid gap-10 py-12 sm:py-16 lg:grid-cols-12">
          {/* Brand & description */}
          <div className="lg:col-span-6">
            <Link to="/" className="inline-flex items-center gap-2.5">
              <span className="flex size-9 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
                <Sprout className="size-5" />
              </span>
              <span className="text-lg font-bold tracking-tight">
                {t("app.name")}
              </span>
            </Link>

            <p className="mt-4 max-w-md text-sm leading-relaxed text-muted-foreground">
              {t("landing.footer.description")}
            </p>
          </div>

          {/* Navigation links */}
          <div className="grid grid-cols-2 gap-8 sm:grid-cols-2 lg:col-span-6 lg:ps-12">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-foreground">
                {t("landing.footer.navigation")}
              </h3>
              <ul className="mt-4 space-y-2.5">
                <li>
                  <a
                    href="#features"
                    className="text-sm text-muted-foreground transition-colors hover:text-foreground"
                  >
                    {t("landing.nav.features")}
                  </a>
                </li>
                <li>
                  <a
                    href="#how-it-works"
                    className="text-sm text-muted-foreground transition-colors hover:text-foreground"
                  >
                    {t("landing.nav.howItWorks")}
                  </a>
                </li>
                <li>
                  <a
                    href="#roles"
                    className="text-sm text-muted-foreground transition-colors hover:text-foreground"
                  >
                    {t("landing.nav.roles")}
                  </a>
                </li>
                <li>
                  <a
                    href="#faqs"
                    className="text-sm text-muted-foreground transition-colors hover:text-foreground"
                  >
                    {t("landing.nav.faqs")}
                  </a>
                </li>
              </ul>
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-foreground">
                {t("landing.footer.links")}
              </h3>
              <ul className="mt-4 space-y-2.5">
                {isSignedIn ? (
                  <li>
                    <Link
                      to="/dashboard"
                      className="text-sm text-muted-foreground transition-colors hover:text-foreground"
                    >
                      {t("landing.nav.dashboard")}
                    </Link>
                  </li>
                ) : (
                  <>
                    <li>
                      <Link
                        to="/auth/login"
                        className="text-sm text-muted-foreground transition-colors hover:text-foreground"
                      >
                        {t("landing.nav.login")}
                      </Link>
                    </li>
                    <li>
                      <Link
                        to="/auth/register"
                        className="text-sm text-muted-foreground transition-colors hover:text-foreground"
                      >
                        {t("landing.nav.register")}
                      </Link>
                    </li>
                  </>
                )}
              </ul>
            </div>
          </div>
        </div>

        {/* Bottom Bar */}
        <div className="flex flex-col gap-4 border-t py-6 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-muted-foreground">
            {t("landing.footer.copyright", { year: String(currentYear) })}
          </p>

          <button
            type="button"
            onClick={() =>
              window.scrollTo({
                top: 0,
                behavior: "smooth",
              })
            }
            className="inline-flex h-8 items-center gap-1.5 self-start sm:self-auto rounded-lg border bg-card px-3 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground active:scale-95"
          >
            {t("landing.footer.backToTop")}
            <ArrowUp className="size-3.5" />
          </button>
        </div>
      </div>

      {/* Decorative Brand Wordmark */}
      <div
        aria-hidden
        className="pointer-events-none -mb-[0.16em] text-center text-[18vw] leading-none font-bold tracking-tighter text-transparent select-none lg:text-[200px]"
      >
        <span className="bg-gradient-to-b from-foreground/10 to-transparent bg-clip-text">
          Pépinière ERP
        </span>
      </div>
    </footer>
  )
}
