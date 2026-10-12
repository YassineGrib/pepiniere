import type { ReactNode } from "react"
import { Link } from "@tanstack/react-router"
import { Check, Eye, EyeOff, SproutIcon } from "lucide-react"
import { AnimatePresence, motion } from "motion/react"

import { useI18n } from "@workspace/i18n/react"

import { LocaleSwitcher } from "@/components/locale-switcher"

import { step } from "../landing/motion"

const BENEFITS = [
  "auth.hero.benefitBatches",
  "auth.hero.benefitStock",
  "auth.hero.benefitWages",
  "auth.hero.benefitCosts",
] as const

/** Shared frame of the auth screens: brand, alternate action, hero, language switch, footer. */
export function AuthShell({
  aside,
  children,
}: {
  /** e.g. "No account? Create one" link shown at the top end. */
  aside: ReactNode
  /** The form card. */
  children: ReactNode
}) {
  const { t } = useI18n()

  return (
    <div className="relative flex min-h-svh flex-col overflow-hidden bg-background">
      {/* Dot pattern */}
      <div className="pointer-events-none absolute inset-0 [background-image:radial-gradient(currentColor_1px,transparent_1px)] [mask-image:radial-gradient(700px_circle_at_center,white,transparent)] [background-size:16px_16px] text-neutral-400/70" />

      <header className="relative z-20 flex h-20 items-center justify-between gap-4 px-6 lg:px-12">
        <Link to="/" className="hero-in flex items-center gap-2 text-sm font-semibold" style={step(0)}>
          <div className="flex size-8 items-center justify-center rounded-lg bg-foreground text-background">
            <SproutIcon className="size-4" />
          </div>
          {t("app.name")}
        </Link>
        <div className="hero-in flex items-center gap-3 text-sm text-muted-foreground" style={step(1)}>
          <p className="hidden sm:block">{aside}</p>
          <LocaleSwitcher />
        </div>
      </header>

      <main className="relative z-10 flex flex-1 items-center justify-center px-6 py-8">
        <div className="grid w-full max-w-5xl items-center gap-12 lg:grid-cols-[1fr_380px] lg:gap-16">
          <section className="hidden lg:block">
            <div
              className="hero-in mb-5 inline-flex items-center gap-2 rounded-full border bg-background/70 px-3 py-1.5 text-xs text-muted-foreground backdrop-blur-sm"
              style={step(1)}
            >
              <span className="size-1.5 rounded-full bg-primary" />
              {t("auth.hero.badge")}
            </div>
            <h1 className="hero-in max-w-xl text-4xl font-semibold tracking-tight xl:text-5xl" style={step(2)}>
              {t("auth.hero.title")} <span className="text-primary">{t("auth.hero.highlight")}</span>
            </h1>
            <p className="hero-in mt-6 max-w-lg text-base leading-7 text-muted-foreground" style={step(3)}>
              {t("auth.hero.body")}
            </p>
            <ul className="mt-8 grid gap-4">
              {BENEFITS.map((key, i) => (
                <li key={key} className="hero-in flex items-center gap-3 text-sm" style={step(i + 4)}>
                  <span className="flex size-5 items-center justify-center rounded-full bg-primary/10 text-primary">
                    <Check className="size-3" />
                  </span>
                  {t(key)}
                </li>
              ))}
            </ul>
          </section>

          <div
            className="hero-in w-full rounded-2xl border bg-background/90 p-7 shadow-xl backdrop-blur-md sm:p-8"
            style={step(2)}
          >
            {children}
          </div>
        </div>
      </main>

      <footer
        className="hero-in relative z-20 flex items-center justify-center px-6 pt-4 pb-6 text-xs text-muted-foreground"
        style={step(8)}
      >
        <p>{t("auth.footer", { year: new Date().getFullYear() })}</p>
      </footer>
    </div>
  )
}

/** Animated status line under auth forms. */
export function AuthMessage({ message }: { message: string }) {
  return (
    <AnimatePresence>
      {message && (
        <motion.p
          key={message}
          role="status"
          aria-live="polite"
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.2 }}
          className="text-center text-sm text-muted-foreground"
        >
          {message}
        </motion.p>
      )}
    </AnimatePresence>
  )
}

/** Show/hide toggle placed at the inline end of a password input. */
export function PasswordToggle({ visible, onToggle }: { visible: boolean; onToggle: () => void }) {
  const { t } = useI18n()
  return (
    <button
      type="button"
      onClick={onToggle}
      className="absolute top-1/2 end-3 -translate-y-1/2 text-muted-foreground transition-colors hover:text-foreground"
      aria-label={visible ? t("auth.hidePassword") : t("auth.showPassword")}
      aria-pressed={visible}
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={visible ? "hide" : "show"}
          initial={{ opacity: 0, scale: 0.8 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.8 }}
          transition={{ duration: 0.12 }}
          className="flex"
        >
          {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </motion.span>
      </AnimatePresence>
    </button>
  )
}
