"use client"

import { useEffect, useState } from "react"
import type { CSSProperties } from "react"
import { AnimatePresence, motion, useScroll, useSpring } from "motion/react"
import { ArrowUpRight, Menu, Sprout, X } from "lucide-react"
import { Link } from "@tanstack/react-router"

import { Button, buttonVariants } from "@workspace/ui/components/button"
import { ThemeToggle } from "@workspace/ui/components/theme-toggle"
import { useI18n } from "@workspace/i18n/react"

import { LocaleSwitcher } from "@/components/locale-switcher"
import { EASE, pressable } from "./motion"

const NAV_ANCHORS = [
  { key: "landing.nav.features" as const, href: "#features" },
  { key: "landing.nav.howItWorks" as const, href: "#how-it-works" },
  { key: "landing.nav.roles" as const, href: "#roles" },
  { key: "landing.nav.faqs" as const, href: "#faqs" },
]

const menuItem = {
  hidden: { opacity: 0, x: -8 },
  show: { opacity: 1, x: 0, transition: { duration: 0.25, ease: EASE } },
}

const step = (i: number) => ({ "--i": i }) as CSSProperties

export function Navbar({ isSignedIn = false }: { isSignedIn?: boolean }) {
  const { t } = useI18n()
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const [activeSection, setActiveSection] = useState("")

  const { scrollYProgress } = useScroll()
  const progress = useSpring(scrollYProgress, {
    stiffness: 120,
    damping: 30,
    restDelta: 0.001,
  })

  useEffect(() => {
    const sections = NAV_ANCHORS.map((item) =>
      document.querySelector(item.href)
    ).filter((el): el is HTMLElement => el !== null)

    const handleScroll = () => {
      const scrollTop = window.scrollY
      setScrolled(scrollTop > 20)

      if (scrollTop < 100) {
        setActiveSection("")
        return
      }

      const position = scrollTop + 140
      let current = ""

      for (const section of sections) {
        if (section.offsetTop <= position) {
          current = section.id
        }
      }

      setActiveSection(current)
    }

    handleScroll()
    window.addEventListener("scroll", handleScroll, { passive: true })
    window.addEventListener("resize", handleScroll)

    return () => {
      window.removeEventListener("scroll", handleScroll)
      window.removeEventListener("resize", handleScroll)
    }
  }, [])

  const closeMobileMenu = () => setMobileMenuOpen(false)

  return (
    <header
      className={[
        "inset-x-0 top-0 z-50 transition-colors duration-300",
        scrolled ? "fixed" : "absolute",
        scrolled
          ? "border-b bg-background/85 shadow-sm backdrop-blur-xl"
          : "bg-transparent",
      ].join(" ")}
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        {/* Logo */}
        <Link
          to="/"
          onClick={closeMobileMenu}
          className="nav-in flex items-center gap-2.5"
          style={step(0)}
        >
          <div className="flex size-9 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
            <Sprout className="size-5" />
          </div>
          <span className="text-lg font-semibold tracking-tight">
            {t("app.name")}
          </span>
        </Link>

        {/* Desktop Navigation */}
        <nav
          className="nav-in hidden items-center gap-1 rounded-full border bg-background/60 px-2 py-1.5 shadow-sm backdrop-blur-md lg:flex"
          style={step(1)}
        >
          {NAV_ANCHORS.map((item) => {
            const isActive = activeSection === item.href.slice(1)

            return (
              <a
                key={item.href}
                href={item.href}
                className={[
                  "relative rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors",
                  isActive
                    ? "text-background"
                    : "text-muted-foreground hover:bg-muted/70 hover:text-foreground",
                ].join(" ")}
              >
                {isActive && (
                  <motion.span
                    layoutId="nav-pill"
                    transition={{ type: "spring", bounce: 0.2, duration: 0.5 }}
                    className="absolute inset-0 rounded-full bg-foreground shadow-sm"
                  />
                )}
                <span className="relative">{t(item.key)}</span>
              </a>
            )
          })}
        </nav>

        {/* Desktop Actions */}
        <div
          className="nav-in hidden items-center gap-2 md:flex"
          style={step(2)}
        >
          <LocaleSwitcher />
          <ThemeToggle compact />

          {isSignedIn ? (
            <motion.div {...pressable}>
              <Link
                to="/dashboard"
                className={`${buttonVariants({ size: "sm" })} gap-1.5`}
              >
                {t("landing.nav.dashboard")}
                <ArrowUpRight className="rtl:-scale-x-100 size-4" />
              </Link>
            </motion.div>
          ) : (
            <>
              <motion.div {...pressable}>
                <Link
                  to="/auth/login"
                  className={buttonVariants({ variant: "ghost", size: "sm" })}
                >
                  {t("landing.nav.login")}
                </Link>
              </motion.div>

              <motion.div {...pressable}>
                <Link
                  to="/auth/register"
                  className={`${buttonVariants({ size: "sm" })} gap-1.5 shadow-xs`}
                >
                  {t("landing.nav.register")}
                  <ArrowUpRight className="rtl:-scale-x-100 size-4" />
                </Link>
              </motion.div>
            </>
          )}
        </div>

        {/* Mobile Menu Button */}
        <div className="flex items-center gap-1 md:hidden">
          <LocaleSwitcher />
          <Button
            variant="outline"
            size="icon"
            className="nav-in border bg-background/70 backdrop-blur-md"
            style={step(2)}
            onClick={() => setMobileMenuOpen((open) => !open)}
            aria-expanded={mobileMenuOpen}
            aria-label={mobileMenuOpen ? "Close navigation" : "Open navigation"}
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={mobileMenuOpen ? "close" : "open"}
                initial={{ rotate: -90, opacity: 0 }}
                animate={{ rotate: 0, opacity: 1 }}
                exit={{ rotate: 90, opacity: 0 }}
                transition={{ duration: 0.15 }}
                className="inline-flex"
              >
                {mobileMenuOpen ? (
                  <X className="size-5" />
                ) : (
                  <Menu className="size-5" />
                )}
              </motion.span>
            </AnimatePresence>
          </Button>
        </div>
      </div>

      {/* Mobile Navigation */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            initial={{ opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.2, ease: EASE }}
            className="absolute inset-x-4 top-[68px] origin-top overflow-hidden rounded-2xl border bg-background/95 shadow-xl backdrop-blur-xl md:hidden"
          >
            <motion.nav
              initial="hidden"
              animate="show"
              variants={{
                show: {
                  transition: { staggerChildren: 0.04, delayChildren: 0.05 },
                },
              }}
              className="p-3"
            >
              <div className="flex flex-col">
                {NAV_ANCHORS.map((item) => {
                  const isActive = activeSection === item.href.slice(1)

                  return (
                    <motion.a
                      key={item.href}
                      href={item.href}
                      variants={menuItem}
                      onClick={closeMobileMenu}
                      className={[
                        "rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
                        isActive
                          ? "bg-muted text-foreground"
                          : "text-muted-foreground hover:bg-muted hover:text-foreground",
                      ].join(" ")}
                    >
                      {t(item.key)}
                    </motion.a>
                  )
                })}
              </div>

              <motion.div
                variants={menuItem}
                className="mt-2 flex flex-col gap-2 border-t pt-3"
              >
                <div className="flex items-center justify-between px-2 py-1">
                  <span className="text-xs text-muted-foreground">
                    {t("settings.sections.appearance")}
                  </span>
                  <ThemeToggle compact />
                </div>

                {isSignedIn ? (
                  <Link
                    to="/dashboard"
                    onClick={closeMobileMenu}
                    className={`${buttonVariants({ size: "default" })} w-full justify-center gap-1.5`}
                  >
                    {t("landing.nav.dashboard")}
                    <ArrowUpRight className="rtl:-scale-x-100 size-4" />
                  </Link>
                ) : (
                  <div className="flex gap-2">
                    <Link
                      to="/auth/login"
                      onClick={closeMobileMenu}
                      className={`${buttonVariants({ variant: "outline", size: "default" })} flex-1 justify-center`}
                    >
                      {t("landing.nav.login")}
                    </Link>
                    <Link
                      to="/auth/register"
                      onClick={closeMobileMenu}
                      className={`${buttonVariants({ size: "default" })} flex-1 justify-center gap-1.5`}
                    >
                      {t("landing.nav.register")}
                      <ArrowUpRight className="rtl:-scale-x-100 size-4" />
                    </Link>
                  </div>
                )}
              </motion.div>
            </motion.nav>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Scroll Progress */}
      <motion.div
        aria-hidden
        style={{ scaleX: progress }}
        className="absolute bottom-0 start-0 h-[2px] w-full origin-start bg-primary"
      />
    </header>
  )
}
