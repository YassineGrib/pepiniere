import { Link } from "@tanstack/react-router"
import { motion } from "motion/react"
import { KeyRound } from "lucide-react"

import { buttonVariants } from "@workspace/ui/components/button"
import { useI18n } from "@workspace/i18n/react"

import { pressable } from "../landing/motion"
import { AuthShell } from "./auth-shell"

const linkClass = "font-medium text-foreground underline underline-offset-4 hover:text-primary"

export function ForgotPassword() {
  const { t } = useI18n()

  return (
    <AuthShell
      aside={
        <Link to="/auth/login" className={linkClass}>
          {t("auth.forgotPassword.backToLogin")}
        </Link>
      }
    >
      <div className="mb-6 flex size-12 items-center justify-center rounded-xl border bg-muted/50">
        <KeyRound className="size-5" />
      </div>

      <div className="mb-6">
        <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border bg-muted/40 px-2.5 py-0.5 text-xs text-muted-foreground">
          <span className="size-1.5 rounded-full bg-primary" />
          {t("auth.forgotPassword.badge")}
        </div>
        <h2 className="text-xl font-semibold tracking-tight">{t("auth.forgotPassword.title")}</h2>
      </div>

      <div className="grid gap-6">
        <div className="rounded-xl border border-muted bg-muted/30 p-4 text-sm leading-relaxed text-muted-foreground">
          {t("auth.forgotPassword.notice")}
        </div>

        <motion.div {...pressable}>
          <Link to="/auth/login" className={buttonVariants({ className: "w-full" })}>
            {t("auth.forgotPassword.backToLogin")}
          </Link>
        </motion.div>
      </div>
    </AuthShell>
  )
}
