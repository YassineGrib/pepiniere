import { useEffect, useState } from "react"
import type { FormEvent } from "react"
import { AlertCircle, CheckCircle2, Mail, User } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import { useI18n } from "@workspace/i18n/react"

import { authClient } from "@/lib/auth-client"

export function ProfileSettings() {
  const { t } = useI18n()
  const { data: sessionData, isPending: sessionLoading } = authClient.useSession()
  const user = sessionData?.user

  const [name, setName] = useState("")
  const [initialName, setInitialName] = useState("")
  const [pending, setPending] = useState(false)
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null)

  useEffect(() => {
    if (user?.name && !initialName) {
      setName(user.name)
      setInitialName(user.name)
    }
  }, [user?.name, initialName])

  const initials = (name || user?.name || "").trim().slice(0, 2).toUpperCase() || "?"

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return

    setPending(true)
    setFeedback(null)
    try {
      const res = await authClient.updateUser({ name: trimmed })
      if (res.error) {
        setFeedback({ type: "error", text: res.error.message ?? t("settings.profile.error") })
        return
      }
      setInitialName(trimmed)
      setFeedback({ type: "success", text: t("settings.profile.saved") })
    } catch (err) {
      setFeedback({ type: "error", text: err instanceof Error ? err.message : t("settings.profile.error") })
    } finally {
      setPending(false)
    }
  }

  const isDirty = name.trim() !== initialName

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {/* Overview Card */}
      <Card className="overflow-hidden p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <div className="flex size-16 shrink-0 items-center justify-center rounded-2xl border bg-muted text-lg font-bold text-foreground shadow-xs">
              {initials}
            </div>
            <div className="space-y-0.5">
              <h2 className="text-xl font-bold tracking-tight">{user?.name ?? t("catalogs.common.loading")}</h2>
              <p className="text-xs text-muted-foreground">{user?.email}</p>
            </div>
          </div>

          <div className="flex items-center">
            <span className="inline-flex items-center gap-1.5 rounded-full border bg-muted/50 px-3 py-1 text-xs font-medium text-muted-foreground">
              <span className="size-1.5 rounded-full bg-emerald-500" />
              {t("settings.profile.activeAccount")}
            </span>
          </div>
        </div>
      </Card>

      {/* Main Settings Form */}
      <Card className="p-6">
        <div className="mb-6">
          <h3 className="text-base font-semibold">{t("settings.profile.title")}</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">{t("settings.profile.subtitle")}</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="full-name" className="text-xs font-medium">
                {t("settings.profile.fullName")}
              </Label>
              <div className="relative">
                <User className="absolute top-2.5 start-3 size-4 text-muted-foreground" />
                <Input
                  id="full-name"
                  name="fullName"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value)
                    setFeedback(null)
                  }}
                  placeholder={t("settings.profile.fullNamePlaceholder")}
                  className="ps-9 text-xs"
                  required
                  disabled={sessionLoading}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="profile-email" className="text-xs font-medium">
                {t("settings.profile.email")}
              </Label>
              <div className="relative">
                <Mail className="absolute top-2.5 start-3 size-4 text-muted-foreground" />
                <Input
                  id="profile-email"
                  name="email"
                  type="email"
                  dir="ltr"
                  value={user?.email ?? ""}
                  readOnly
                  disabled
                  className="ps-9 text-xs bg-muted/40 cursor-not-allowed opacity-80"
                />
              </div>
              <p className="text-[11px] text-muted-foreground">{t("settings.profile.emailHelp")}</p>
            </div>
          </div>

          {feedback && (
            <div
              className={`flex items-center gap-2 rounded-lg p-3 text-xs ${
                feedback.type === "error"
                  ? "bg-destructive/10 text-destructive"
                  : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
              }`}
            >
              {feedback.type === "error" ? (
                <AlertCircle className="size-4 shrink-0" />
              ) : (
                <CheckCircle2 className="size-4 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          <div className="flex justify-end pt-2">
            <Button
              type="submit"
              size="sm"
              disabled={pending || sessionLoading || !isDirty}
              className="text-xs"
            >
              {pending ? t("settings.profile.saving") : t("settings.profile.save")}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  )
}
