import { useState } from "react"
import type { FormEvent } from "react"
import { Link, useNavigate } from "@tanstack/react-router"
import { AnimatePresence, motion } from "motion/react"

import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import { useI18n } from "@workspace/i18n/react"

import { authClient } from "@/lib/auth-client"
import { nurserySlug } from "@/lib/slug"
import { getViewer } from "@/server/tenant"

import { pressable } from "../landing/motion"
import { AuthMessage, AuthShell, PasswordToggle } from "./auth-shell"

const STRENGTH = [
  { key: "auth.strength.tooWeak", color: "bg-rose-500" },
  { key: "auth.strength.weak", color: "bg-rose-500" },
  { key: "auth.strength.fair", color: "bg-amber-500" },
  { key: "auth.strength.good", color: "bg-blue-500" },
  { key: "auth.strength.strong", color: "bg-emerald-500" },
] as const

const linkClass = "font-medium text-foreground underline underline-offset-4 hover:text-primary"
const legalLink = "underline underline-offset-2 hover:text-foreground"

const getScore = (p: string) =>
  [p.length >= 8, /[a-z]/.test(p) && /[A-Z]/.test(p), /\d/.test(p), /[^A-Za-z0-9]/.test(p)].filter(Boolean).length

export function Register() {
  const { t } = useI18n()
  const navigate = useNavigate()
  const [showPassword, setShowPassword] = useState(false)
  const [password, setPassword] = useState("")
  const [message, setMessage] = useState("")
  const [pending, setPending] = useState(false)

  const strength = STRENGTH[getScore(password)] ?? STRENGTH[0]
  const score = Math.max(getScore(password), 1)

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = e.currentTarget
    const field = (id: string) => (form.elements.namedItem(id) as HTMLInputElement).value.trim()
    setPending(true)
    try {
      const signUp = await authClient.signUp.email({ name: field("name"), email: field("email"), password })
      if (signUp.error) throw new Error(signUp.error.message ?? t("auth.register.failed"))
      // Account exists from here on. If the nursery step fails, onboarding lets the user retry.
      const nursery = await authClient.organization.create({
        name: field("nursery"),
        slug: nurserySlug(field("nursery")),
      })
      if (nursery.error) {
        await navigate({ to: "/onboarding/nursery" })
      } else {
        const viewer = await getViewer()
        const canManage = viewer.status === "ready" && viewer.permissions.includes("settings.manage")
        await navigate({ to: canManage ? "/onboarding/questionnaire" : "/dashboard" })
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : t("auth.register.failed"))
    } finally {
      setPending(false)
    }
  }

  return (
    <AuthShell
      aside={
        <>
          {t("auth.register.haveAccount")}{" "}
          <Link to="/auth/login" className={linkClass}>
            {t("auth.register.login")}
          </Link>
        </>
      }
    >
      <h2 className="text-xl font-semibold tracking-tight">{t("auth.register.title")}</h2>
      <p className="mt-1.5 mb-7 text-sm text-muted-foreground">{t("auth.register.subtitle")}</p>

      <form className="grid gap-5" onSubmit={handleSubmit} onChange={() => setMessage("")}>
        <div className="grid gap-2">
          <Label htmlFor="name">{t("auth.register.fullName")}</Label>
          <Input id="name" placeholder={t("auth.register.fullNamePlaceholder")} autoComplete="name" required />
        </div>

        <div className="grid gap-2">
          <Label htmlFor="nursery">{t("auth.register.nurseryName")}</Label>
          <Input
            id="nursery"
            placeholder={t("auth.register.nurseryPlaceholder")}
            autoComplete="organization"
            required
          />
        </div>

        <div className="grid gap-2">
          <Label htmlFor="email">{t("auth.register.email")}</Label>
          <Input
            id="email"
            type="email"
            dir="ltr"
            placeholder={t("auth.login.emailPlaceholder")}
            autoComplete="email"
            required
          />
        </div>

        <div className="grid gap-2">
          <Label htmlFor="password">{t("auth.register.password")}</Label>
          <div className="relative">
            <Input
              id="password"
              type={showPassword ? "text" : "password"}
              placeholder={t("auth.register.passwordPlaceholder")}
              autoComplete="new-password"
              className="pe-10"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength={8}
              required
            />
            <PasswordToggle visible={showPassword} onToggle={() => setShowPassword((v) => !v)} />
          </div>

          <AnimatePresence mode="wait" initial={false}>
            {password ? (
              <motion.div
                key="meter"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.15 }}
                className="flex items-center gap-3"
              >
                <div className="flex flex-1 gap-1.5">
                  {[1, 2, 3, 4].map((i) => (
                    <div
                      key={i}
                      className={`h-1 flex-1 rounded-full transition-colors duration-300 ${i <= score ? strength.color : "bg-muted"}`}
                    />
                  ))}
                </div>
                <span className="w-20 text-end text-xs font-medium text-muted-foreground">{t(strength.key)}</span>
              </motion.div>
            ) : (
              <motion.p
                key="hint"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.15 }}
                className="text-xs text-muted-foreground"
              >
                {t("auth.register.passwordHint")}
              </motion.p>
            )}
          </AnimatePresence>
        </div>

        <label className="flex items-start gap-2.5 text-xs leading-relaxed text-muted-foreground">
          <input type="checkbox" required className="mt-0.5 size-4 accent-primary" />
          <span>
            {t("auth.legal.signUp")}{" "}
            <a href="#" className={legalLink}>
              {t("auth.legal.terms")}
            </a>{" "}
            {t("auth.legal.and")}{" "}
            <a href="#" className={legalLink}>
              {t("auth.legal.privacy")}
            </a>
            .
          </span>
        </label>

        <motion.div {...pressable}>
          <Button type="submit" className="w-full" disabled={pending}>
            {t("auth.register.submit")}
          </Button>
        </motion.div>

        <AuthMessage message={message} />
      </form>

      <p className="mt-4 text-center text-sm text-muted-foreground sm:hidden">
        {t("auth.register.haveAccount")}{" "}
        <Link to="/auth/login" className={linkClass}>
          {t("auth.register.login")}
        </Link>
      </p>
    </AuthShell>
  )
}
