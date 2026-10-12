import { useState } from "react"
import type { FormEvent } from "react"
import { Link, useNavigate } from "@tanstack/react-router"
import { motion } from "motion/react"

import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import { useI18n } from "@workspace/i18n/react"

import { authClient } from "@/lib/auth-client"

import { pressable } from "../landing/motion"
import { AuthMessage, AuthShell, PasswordToggle } from "./auth-shell"

const linkClass = "font-medium text-foreground underline underline-offset-4 hover:text-primary"
const legalLink = "underline underline-offset-2 hover:text-foreground"

export function Login() {
  const { t } = useI18n()
  const navigate = useNavigate()
  const [showPassword, setShowPassword] = useState(false)
  const [message, setMessage] = useState("")
  const [pending, setPending] = useState(false)

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = e.currentTarget
    const field = (id: string) => (form.elements.namedItem(id) as HTMLInputElement).value
    setPending(true)
    const { error } = await authClient.signIn.email({ email: field("email"), password: field("password") })
    setPending(false)
    if (error) {
      setMessage(error.message ?? t("auth.login.failed"))
      return
    }
    await navigate({ to: "/dashboard" })
  }

  return (
    <AuthShell
      aside={
        <>
          {t("auth.login.noAccount")}{" "}
          <Link to="/auth/register" className={linkClass}>
            {t("auth.login.register")}
          </Link>
        </>
      }
    >
      <h2 className="text-xl font-semibold tracking-tight">{t("auth.login.title")}</h2>
      <p className="mt-1.5 mb-7 text-sm text-muted-foreground">{t("auth.login.subtitle")}</p>

      <form className="grid gap-5" onSubmit={handleSubmit} onChange={() => setMessage("")}>
        <div className="grid gap-2">
          <Label htmlFor="email">{t("auth.login.email")}</Label>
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
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="password">{t("auth.login.password")}</Label>
            <Link
              to="/auth/forgot-password"
              className="text-xs font-medium text-primary underline-offset-4 hover:underline"
            >
              {t("auth.login.forgot")}
            </Link>
          </div>
          <div className="relative">
            <Input
              id="password"
              type={showPassword ? "text" : "password"}
              placeholder={t("auth.login.passwordPlaceholder")}
              autoComplete="current-password"
              className="pe-10"
              minLength={8}
              required
            />
            <PasswordToggle visible={showPassword} onToggle={() => setShowPassword((v) => !v)} />
          </div>
          <p className="text-xs text-muted-foreground">{t("auth.passwordHint")}</p>
        </div>

        <motion.div {...pressable}>
          <Button type="submit" className="w-full" disabled={pending}>
            {t("auth.login.submit")}
          </Button>
        </motion.div>

        <AuthMessage message={message} />
      </form>

      <p className="mt-6 text-center text-xs leading-relaxed text-muted-foreground">
        {t("auth.legal.signIn")}{" "}
        <a href="#" className={legalLink}>
          {t("auth.legal.terms")}
        </a>{" "}
        {t("auth.legal.and")}{" "}
        <a href="#" className={legalLink}>
          {t("auth.legal.privacy")}
        </a>
        .
      </p>

      <p className="mt-4 text-center text-sm text-muted-foreground sm:hidden">
        {t("auth.login.noAccount")}{" "}
        <Link to="/auth/register" className={linkClass}>
          {t("auth.login.register")}
        </Link>
      </p>
    </AuthShell>
  )
}
