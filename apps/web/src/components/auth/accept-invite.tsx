import { useState } from "react"
import type { FormEvent } from "react"
import { Link, useNavigate } from "@tanstack/react-router"
import { AnimatePresence, motion } from "motion/react"
import { UserPlus } from "lucide-react"

import { Button, buttonVariants } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { authClient } from "@/lib/auth-client"

import { pressable } from "../landing/motion"
import { AuthMessage, AuthShell, PasswordToggle } from "./auth-shell"

const linkClass = "font-medium text-foreground underline underline-offset-4 hover:text-primary"

const STRENGTH: readonly { key: MessageKey; color: string }[] = [
  { key: "auth.strength.tooWeak", color: "bg-rose-500" },
  { key: "auth.strength.weak", color: "bg-rose-500" },
  { key: "auth.strength.fair", color: "bg-amber-500" },
  { key: "auth.strength.good", color: "bg-blue-500" },
  { key: "auth.strength.strong", color: "bg-emerald-500" },
]

const getScore = (p: string) =>
  [p.length >= 8, /[a-z]/.test(p) && /[A-Z]/.test(p), /\d/.test(p), /[^A-Za-z0-9]/.test(p)].filter(Boolean).length

function mapInvitationError(
  err: { message?: string; code?: string } | null | undefined,
  t: (key: MessageKey, params?: Record<string, string | number>) => string,
  userEmail?: string,
): string {
  if (!err) return t("auth.invite.errors.failed")
  const msg = (err.message ?? "").toLowerCase()
  const code = (err.code ?? "").toUpperCase()

  if (
    code.includes("RECIPIENT") ||
    msg.includes("recipient") ||
    msg.includes("not for you") ||
    msg.includes("destinataire")
  ) {
    return t("auth.invite.errors.wrongEmail", { email: userEmail ?? "" })
  }
  if (
    code.includes("EXPIRED") ||
    code.includes("NOT_FOUND") ||
    code.includes("CANCEL") ||
    msg.includes("expired") ||
    msg.includes("not found") ||
    msg.includes("invalid") ||
    msg.includes("expiré")
  ) {
    return t("auth.invite.errors.expired")
  }
  if (
    code.includes("ALREADY_A_MEMBER") ||
    code.includes("ALREADY_MEMBER") ||
    msg.includes("already a member") ||
    msg.includes("déjà membre")
  ) {
    return t("auth.invite.errors.alreadyMember")
  }
  return err.message ?? t("auth.invite.errors.failed")
}

export function AcceptInvite({ invitationId: propInvitationId }: { invitationId?: string }) {
  const { t } = useI18n()
  const navigate = useNavigate()
  const { data: sessionData, isPending: sessionLoading } = authClient.useSession()

  const [mode, setMode] = useState<"register" | "login">("register")
  const [showPassword, setShowPassword] = useState(false)
  const [password, setPassword] = useState("")
  const [message, setMessage] = useState("")
  const [pending, setPending] = useState(false)

  // Fallback to window search param if not supplied via props
  const invitationId =
    propInvitationId ||
    (typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("id") ?? undefined : undefined)

  const score = Math.max(getScore(password), 1)
  const strength = STRENGTH[getScore(password)] ?? STRENGTH[0]

  const completeAcceptance = async (targetInvitationId: string, currentEmail?: string) => {
    const res = await authClient.organization.acceptInvitation({ invitationId: targetInvitationId })
    if (res.error) {
      setMessage(mapInvitationError(res.error, t, currentEmail))
      return false
    }

    const orgId =
      (res.data as { organizationId?: string } | null | undefined)?.organizationId ??
      (res.data as { member?: { organizationId?: string } } | null | undefined)?.member?.organizationId ??
      (res.data as { invitation?: { organizationId?: string } } | null | undefined)?.invitation?.organizationId

    if (orgId) {
      try {
        await authClient.organization.setActive({ organizationId: orgId })
      } catch {
        // Continue even if setActive was already applied
      }
    }

    await navigate({ to: "/dashboard" })
    return true
  }

  const handleAcceptSignedIn = async () => {
    if (!invitationId) {
      setMessage(t("auth.invite.missingId"))
      return
    }
    setPending(true)
    setMessage("")
    try {
      await completeAcceptance(invitationId, sessionData?.user.email)
    } finally {
      setPending(false)
    }
  }

  const handleSwitchAccount = async () => {
    setPending(true)
    try {
      await authClient.signOut()
      setMessage("")
    } finally {
      setPending(false)
    }
  }

  const handleRegisterSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!invitationId) {
      setMessage(t("auth.invite.missingId"))
      return
    }
    const form = e.currentTarget
    const field = (id: string) => (form.elements.namedItem(id) as HTMLInputElement).value.trim()
    const name = field("name")
    const email = field("email")

    setPending(true)
    setMessage("")
    try {
      const signUp = await authClient.signUp.email({ name, email, password })
      if (signUp.error) {
        setMessage(signUp.error.message ?? t("auth.register.failed"))
        return
      }
      await completeAcceptance(invitationId, email)
    } catch (err) {
      setMessage(err instanceof Error ? err.message : t("auth.register.failed"))
    } finally {
      setPending(false)
    }
  }

  const handleLoginSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!invitationId) {
      setMessage(t("auth.invite.missingId"))
      return
    }
    const form = e.currentTarget
    const field = (id: string) => (form.elements.namedItem(id) as HTMLInputElement).value.trim()
    const email = field("email")
    const loginPassword = field("password")

    setPending(true)
    setMessage("")
    try {
      const signIn = await authClient.signIn.email({ email, password: loginPassword })
      if (signIn.error) {
        setMessage(signIn.error.message ?? t("auth.login.failed"))
        return
      }
      await completeAcceptance(invitationId, email)
    } catch (err) {
      setMessage(err instanceof Error ? err.message : t("auth.login.failed"))
    } finally {
      setPending(false)
    }
  }

  const asideContent = sessionData?.user ? (
    <span>{t("auth.invite.signedInAs", { email: sessionData.user.email })}</span>
  ) : mode === "register" ? (
    <>
      {t("auth.invite.haveAccount")}{" "}
      <button
        type="button"
        onClick={() => {
          setMode("login")
          setMessage("")
        }}
        className={linkClass}
      >
        {t("auth.invite.loginTab")}
      </button>
    </>
  ) : (
    <>
      {t("auth.invite.needAccount")}{" "}
      <button
        type="button"
        onClick={() => {
          setMode("register")
          setMessage("")
        }}
        className={linkClass}
      >
        {t("auth.invite.registerTab")}
      </button>
    </>
  )

  return (
    <AuthShell aside={asideContent}>
      <div className="mb-6 flex size-12 items-center justify-center rounded-xl border bg-muted/50">
        <UserPlus className="size-5" />
      </div>

      <div className="mb-6">
        <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border bg-muted/40 px-2.5 py-0.5 text-xs text-muted-foreground">
          <span className="size-1.5 rounded-full bg-primary" />
          {t("auth.invite.badge")}
        </div>
        <h2 className="text-xl font-semibold tracking-tight">{t("auth.invite.title")}</h2>
        <p className="mt-1.5 text-sm text-muted-foreground">{t("auth.invite.subtitle")}</p>
      </div>

      {!invitationId ? (
        <div className="grid gap-5">
          <div className="rounded-xl border border-destructive/20 bg-destructive/5 p-4 text-center">
            <p className="text-sm text-destructive">{t("auth.invite.missingId")}</p>
          </div>
          <motion.div {...pressable}>
            <Link to="/auth/login" className={buttonVariants({ className: "w-full" })}>
              {t("auth.login.submit")}
            </Link>
          </motion.div>
        </div>
      ) : sessionLoading ? (
        <div className="py-8 text-center text-sm text-muted-foreground">{t("catalogs.common.loading")}</div>
      ) : sessionData?.user ? (
        <div className="grid gap-5">
          <div className="rounded-xl border bg-muted/30 p-4 text-center">
            <p className="text-sm font-medium text-foreground">
              {t("auth.invite.signedInAs", { email: sessionData.user.email })}
            </p>
          </div>

          <motion.div {...pressable}>
            <Button
              type="button"
              className="w-full"
              disabled={pending}
              onClick={handleAcceptSignedIn}
            >
              {pending ? t("auth.invite.joining") : t("auth.invite.joinButton")}
            </Button>
          </motion.div>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="w-full text-xs text-muted-foreground hover:text-foreground"
            disabled={pending}
            onClick={handleSwitchAccount}
          >
            {t("auth.invite.switchAccount")}
          </Button>

          <AuthMessage message={message} />
        </div>
      ) : (
        <div>
          <div className="mb-6 flex rounded-lg border bg-muted/40 p-1">
            <button
              type="button"
              onClick={() => {
                setMode("register")
                setMessage("")
              }}
              className={`flex-1 rounded-md py-1.5 text-xs font-medium transition-all ${
                mode === "register" ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {t("auth.invite.registerTab")}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("login")
                setMessage("")
              }}
              className={`flex-1 rounded-md py-1.5 text-xs font-medium transition-all ${
                mode === "login" ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {t("auth.invite.loginTab")}
            </button>
          </div>

          {mode === "register" ? (
            <form className="grid gap-5" onSubmit={handleRegisterSubmit} onChange={() => setMessage("")}>
              <div className="grid gap-2">
                <Label htmlFor="name">{t("auth.register.fullName")}</Label>
                <Input
                  id="name"
                  name="name"
                  autoComplete="name"
                  placeholder={t("auth.register.fullNamePlaceholder")}
                  required
                />
              </div>

              <div className="grid gap-2">
                <Label htmlFor="email">{t("auth.register.email")}</Label>
                <Input
                  id="email"
                  name="email"
                  type="email"
                  dir="ltr"
                  autoComplete="email"
                  placeholder="vous@exemple.com"
                  required
                />
              </div>

              <div className="grid gap-2">
                <Label htmlFor="password">{t("auth.register.password")}</Label>
                <div className="relative">
                  <Input
                    id="password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    dir="ltr"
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
                            className={`h-1 flex-1 rounded-full transition-colors duration-300 ${
                              i <= score ? strength.color : "bg-muted"
                            }`}
                          />
                        ))}
                      </div>
                      <span className="w-16 text-end text-xs font-medium text-muted-foreground">
                        {t(strength.key)}
                      </span>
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

              <motion.div {...pressable}>
                <Button type="submit" className="w-full" disabled={pending}>
                  {pending ? t("catalogs.common.loading") : t("auth.invite.submitRegister")}
                </Button>
              </motion.div>

              <AuthMessage message={message} />
            </form>
          ) : (
            <form className="grid gap-5" onSubmit={handleLoginSubmit} onChange={() => setMessage("")}>
              <div className="grid gap-2">
                <Label htmlFor="email">{t("auth.login.email")}</Label>
                <Input
                  id="email"
                  name="email"
                  type="email"
                  dir="ltr"
                  autoComplete="email"
                  placeholder={t("auth.login.emailPlaceholder")}
                  required
                />
              </div>

              <div className="grid gap-2">
                <Label htmlFor="password">{t("auth.login.password")}</Label>
                <div className="relative">
                  <Input
                    id="password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    dir="ltr"
                    placeholder={t("auth.login.passwordPlaceholder")}
                    autoComplete="current-password"
                    className="pe-10"
                    required
                  />
                  <PasswordToggle visible={showPassword} onToggle={() => setShowPassword((v) => !v)} />
                </div>
              </div>

              <motion.div {...pressable}>
                <Button type="submit" className="w-full" disabled={pending}>
                  {pending ? t("catalogs.common.loading") : t("auth.invite.submitLogin")}
                </Button>
              </motion.div>

              <AuthMessage message={message} />
            </form>
          )}
        </div>
      )}
    </AuthShell>
  )
}
