import { useCallback, useEffect, useState } from "react"
import type { FormEvent } from "react"
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Laptop,
  LogOut,
  Monitor,
  ShieldCheck,
  Smartphone,
  XCircle,
} from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import { useI18n } from "@workspace/i18n/react"

import { authClient } from "@/lib/auth-client"

type SessionRecord = {
  id: string
  token?: string
  userId?: string
  expiresAt?: string | Date
  createdAt?: string | Date
  updatedAt?: string | Date
  ipAddress?: string | null
  userAgent?: string | null
}

function parseUserAgent(ua: string | null | undefined, fallback: string) {
  if (!ua) return { name: fallback, type: "desktop" as const }
  const lower = ua.toLowerCase()
  let os = "Device"
  let isMobile = false

  if (lower.includes("windows")) os = "Windows"
  else if (lower.includes("macintosh") || lower.includes("mac os")) os = "macOS"
  else if (lower.includes("android")) {
    os = "Android"
    isMobile = true
  } else if (lower.includes("iphone") || lower.includes("ipad") || lower.includes("ios")) {
    os = "iOS"
    isMobile = true
  } else if (lower.includes("linux")) os = "Linux"

  let browser = ""
  if (lower.includes("firefox")) browser = "Firefox"
  else if (lower.includes("edg")) browser = "Edge"
  else if (lower.includes("chrome")) browser = "Chrome"
  else if (lower.includes("safari")) browser = "Safari"

  const label = browser ? `${browser} (${os})` : os
  return { name: label, type: isMobile ? ("mobile" as const) : ("desktop" as const) }
}

function formatSessionDate(dateValue: string | Date | undefined, locale: string): string {
  if (!dateValue) return ""
  try {
    const d = new Date(dateValue)
    return new Intl.DateTimeFormat(locale === "ar" ? "ar-DZ" : "fr-DZ", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(d)
  } catch {
    return String(dateValue)
  }
}

export function SecuritySettings() {
  const { t, locale } = useI18n()
  const { data: currentSessionData } = authClient.useSession()

  // Password state
  const [currentPassword, setCurrentPassword] = useState("")
  const [newPassword, setNewPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [revokeOtherSessions, setRevokeOtherSessions] = useState(false)
  const [showCurrentPassword, setShowCurrentPassword] = useState(false)
  const [showNewPassword, setShowNewPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [updatingPassword, setUpdatingPassword] = useState(false)
  const [passwordFeedback, setPasswordFeedback] = useState<{
    type: "success" | "error"
    text: string
  } | null>(null)

  // Sessions state
  const [sessions, setSessions] = useState<SessionRecord[]>([])
  const [loadingSessions, setLoadingSessions] = useState(true)
  const [revoking, setRevoking] = useState(false)
  const [confirmSignOutAll, setConfirmSignOutAll] = useState(false)
  const [sessionFeedback, setSessionFeedback] = useState<{
    type: "success" | "error"
    text: string
  } | null>(null)

  const loadSessions = useCallback(async () => {
    setLoadingSessions(true)
    try {
      const res = await authClient.listSessions()
      if (res.data) {
        setSessions(res.data)
      }
    } catch {
      // Keep existing
    } finally {
      setLoadingSessions(false)
    }
  }, [])

  useEffect(() => {
    void loadSessions()
  }, [loadSessions])

  const currentSessionId = currentSessionData?.session.id
  const currentSessionToken = currentSessionData?.session.token

  const isCurrentSession = (s: SessionRecord) =>
    (currentSessionId && s.id === currentSessionId) ||
    (currentSessionToken && s.token === currentSessionToken)

  const otherSessionsCount = sessions.filter((s) => !isCurrentSession(s)).length

  const handlePasswordSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (newPassword.length < 8) {
      setPasswordFeedback({ type: "error", text: t("settings.security.passwordTooShort") })
      return
    }
    if (newPassword !== confirmPassword) {
      setPasswordFeedback({ type: "error", text: t("settings.security.passwordMismatch") })
      return
    }

    setUpdatingPassword(true)
    setPasswordFeedback(null)
    try {
      const res = await authClient.changePassword({
        currentPassword,
        newPassword,
        revokeOtherSessions,
      })
      if (res.error) {
        setPasswordFeedback({
          type: "error",
          text: res.error.message ?? t("settings.security.passwordError"),
        })
        return
      }
      setPasswordFeedback({ type: "success", text: t("settings.security.passwordUpdated") })
      setCurrentPassword("")
      setNewPassword("")
      setConfirmPassword("")
      if (revokeOtherSessions) {
        await loadSessions()
      }
    } catch (err) {
      setPasswordFeedback({
        type: "error",
        text: err instanceof Error ? err.message : t("settings.security.passwordError"),
      })
    } finally {
      setUpdatingPassword(false)
    }
  }

  const handleRevokeOthers = async () => {
    setRevoking(true)
    setSessionFeedback(null)
    try {
      const res = await authClient.revokeOtherSessions()
      if (res.error) {
        setSessionFeedback({
          type: "error",
          text: res.error.message ?? t("settings.security.revokeError"),
        })
      } else {
        setSessionFeedback({ type: "success", text: t("settings.security.sessionsRevoked") })
        await loadSessions()
      }
    } catch (err) {
      setSessionFeedback({
        type: "error",
        text: err instanceof Error ? err.message : t("settings.security.revokeError"),
      })
    } finally {
      setRevoking(false)
      setConfirmSignOutAll(false)
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {/* Header */}
      <div>
        <h2 className="text-xl font-bold tracking-tight">{t("settings.security.title")}</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">{t("settings.security.subtitle")}</p>
      </div>

      {/* Password Management */}
      <Card className="overflow-hidden">
        <div className="flex items-center gap-3 border-b p-5">
          <div className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <KeyRound className="size-5" />
          </div>
          <div>
            <h3 className="text-sm font-semibold">{t("settings.security.passwordTitle")}</h3>
            <p className="text-xs text-muted-foreground">{t("settings.security.passwordSubtitle")}</p>
          </div>
        </div>

        <form onSubmit={handlePasswordSubmit} className="space-y-4 p-5">
          <div className="space-y-1.5">
            <Label htmlFor="current-password" className="text-xs font-medium">
              {t("settings.security.currentPassword")}
            </Label>
            <div className="relative">
              <Input
                id="current-password"
                name="currentPassword"
                type={showCurrentPassword ? "text" : "password"}
                dir="ltr"
                placeholder={t("settings.security.currentPasswordPlaceholder")}
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => {
                  setCurrentPassword(e.target.value)
                  setPasswordFeedback(null)
                }}
                required
                className="pe-10 text-xs"
              />
              <button
                type="button"
                onClick={() => setShowCurrentPassword((prev) => !prev)}
                className="absolute inset-y-0 end-0 flex items-center px-3 text-muted-foreground transition-colors hover:text-foreground"
              >
                {showCurrentPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="new-password" className="text-xs font-medium">
                {t("settings.security.newPassword")}
              </Label>
              <div className="relative">
                <Input
                  id="new-password"
                  name="newPassword"
                  type={showNewPassword ? "text" : "password"}
                  dir="ltr"
                  placeholder={t("settings.security.newPasswordPlaceholder")}
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value)
                    setPasswordFeedback(null)
                  }}
                  autoComplete="new-password"
                  minLength={8}
                  required
                  className="pe-10 text-xs"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword((prev) => !prev)}
                  className="absolute inset-y-0 end-0 flex items-center px-3 text-muted-foreground transition-colors hover:text-foreground"
                >
                  {showNewPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="confirm-password" className="text-xs font-medium">
                {t("settings.security.confirmPassword")}
              </Label>
              <div className="relative">
                <Input
                  id="confirm-password"
                  name="confirmPassword"
                  type={showConfirmPassword ? "text" : "password"}
                  dir="ltr"
                  placeholder={t("settings.security.confirmPasswordPlaceholder")}
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value)
                    setPasswordFeedback(null)
                  }}
                  autoComplete="new-password"
                  minLength={8}
                  required
                  className="pe-10 text-xs"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((prev) => !prev)}
                  className="absolute inset-y-0 end-0 flex items-center px-3 text-muted-foreground transition-colors hover:text-foreground"
                >
                  {showConfirmPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 pt-1">
            <input
              id="revoke-others"
              type="checkbox"
              checked={revokeOtherSessions}
              onChange={(e) => setRevokeOtherSessions(e.target.checked)}
              className="size-4 rounded border-input text-primary focus:ring-primary"
            />
            <Label htmlFor="revoke-others" className="text-xs cursor-pointer text-muted-foreground hover:text-foreground">
              {t("settings.security.revokeOthers")}
            </Label>
          </div>

          {passwordFeedback && (
            <div
              className={`flex items-center gap-2 rounded-lg p-3 text-xs ${
                passwordFeedback.type === "error"
                  ? "bg-destructive/10 text-destructive"
                  : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
              }`}
            >
              {passwordFeedback.type === "error" ? (
                <XCircle className="size-4 shrink-0" />
              ) : (
                <CheckCircle2 className="size-4 shrink-0" />
              )}
              <span>{passwordFeedback.text}</span>
            </div>
          )}

          <div className="flex justify-end pt-2">
            <Button type="submit" size="sm" disabled={updatingPassword} className="text-xs">
              {updatingPassword
                ? t("settings.security.updatingPassword")
                : t("settings.security.updatePassword")}
            </Button>
          </div>
        </form>
      </Card>

      {/* Active Sessions */}
      <Card className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4">
          <div className="flex items-center gap-3">
            <div className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <ShieldCheck className="size-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold">{t("settings.security.sessionsTitle")}</h3>
              <p className="mt-0.5 text-xs text-muted-foreground">{t("settings.security.sessionsSubtitle")}</p>
            </div>
          </div>

          {otherSessionsCount > 0 && !confirmSignOutAll && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={revoking}
              onClick={() => setConfirmSignOutAll(true)}
              className="text-xs"
            >
              <LogOut className="me-2 size-3.5" />
              {t("settings.security.signOutOthers")}
            </Button>
          )}
        </div>

        {sessionFeedback && (
          <div
            className={`flex items-center gap-2 rounded-md p-2.5 text-xs ${
              sessionFeedback.type === "error"
                ? "bg-destructive/10 text-destructive"
                : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
            }`}
          >
            {sessionFeedback.type === "error" ? (
              <XCircle className="size-4 shrink-0" />
            ) : (
              <CheckCircle2 className="size-4 shrink-0" />
            )}
            <span>{sessionFeedback.text}</span>
          </div>
        )}

        {confirmSignOutAll && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-lg border border-destructive/20 bg-destructive/5 p-3.5">
            <div className="flex items-start gap-2.5 text-xs text-destructive">
              <AlertTriangle className="size-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-medium">{t("settings.security.confirmSignOutTitle")}</p>
                <p className="text-muted-foreground mt-0.5">{t("settings.security.confirmSignOutDesc")}</p>
              </div>
            </div>
            <div className="flex items-center gap-2 self-end sm:self-auto">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 text-xs"
                disabled={revoking}
                onClick={() => setConfirmSignOutAll(false)}
              >
                {t("settings.security.cancel")}
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                className="h-8 text-xs"
                disabled={revoking}
                onClick={handleRevokeOthers}
              >
                {revoking ? t("settings.security.signingOutOthers") : t("settings.security.confirm")}
              </Button>
            </div>
          </div>
        )}

        {loadingSessions ? (
          <div className="py-6 text-center text-xs text-muted-foreground">
            {t("catalogs.common.loading")}
          </div>
        ) : sessions.length === 0 ? (
          <div className="py-6 text-center text-xs text-muted-foreground">
            {t("settings.security.noOtherSessions")}
          </div>
        ) : (
          <div className="divide-y">
            {sessions.map((session) => {
              const current = isCurrentSession(session)
              const info = parseUserAgent(session.userAgent, t("settings.security.deviceUnknown"))
              const DeviceIcon = info.type === "mobile" ? Smartphone : session.userAgent?.toLowerCase().includes("mac") || session.userAgent?.toLowerCase().includes("laptop") ? Laptop : Monitor
              const formattedDate = formatSessionDate(session.updatedAt || session.createdAt, locale)

              return (
                <div
                  key={session.id}
                  className="flex items-center justify-between gap-4 py-3.5 first:pt-0 last:pb-0"
                >
                  <div className="flex min-w-0 items-center gap-3.5">
                    <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-muted/40">
                      <DeviceIcon className="size-4 text-muted-foreground" />
                    </div>

                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-xs font-semibold">{info.name}</p>
                        {current && (
                          <span className="inline-flex items-center rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                            {t("settings.security.currentSession")}
                          </span>
                        )}
                      </div>
                      <p className="truncate text-[11px] text-muted-foreground" dir="ltr">
                        {session.ipAddress ? `IP: ${session.ipAddress}` : ""}
                      </p>
                      {formattedDate && (
                        <p className="text-[10px] text-muted-foreground/80">
                          {t("settings.security.lastActive", { date: formattedDate })}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </Card>
    </div>
  )
}
