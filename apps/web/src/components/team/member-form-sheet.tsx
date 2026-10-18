import { useState } from "react"
import type { FormEvent } from "react"
import { Check, Copy, UserPlus } from "lucide-react"

import { ROLE_KEYS } from "@workspace/domain"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@workspace/ui/components/sheet"

interface MemberFormSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onInvite: (values: {
    email: string
    role: string
  }) => Promise<{ invitationId: string } | { error: string }>
}

const INVITE_ROLES = ROLE_KEYS.filter((role) => role !== "owner")

export function MemberFormSheet({
  open,
  onOpenChange,
  onInvite,
}: MemberFormSheetProps) {
  const { t } = useI18n()
  const [email, setEmail] = useState("")
  const [role, setRole] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState("")
  const [invitationLink, setInvitationLink] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setEmail("")
      setRole("")
      setError("")
      setInvitationLink(null)
      setCopied(false)
    }
    onOpenChange(nextOpen)
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!email.trim() || !role) {
      setError("Veuillez renseigner un email et sélectionner un rôle.")
      return
    }

    setSubmitting(true)
    setError("")
    try {
      const result = await onInvite({ email: email.trim(), role })
      if ("error" in result) {
        setError(result.error)
      } else {
        const origin =
          typeof window !== "undefined" ? window.location.origin : ""
        setInvitationLink(
          `${origin}/auth/accept-invite?id=${result.invitationId}`
        )
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("team.toasts.error"))
    } finally {
      setSubmitting(false)
    }
  }

  const handleCopy = async () => {
    if (!invitationLink) return
    try {
      await navigator.clipboard.writeText(invitationLink)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // fallback
    }
  }

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetContent className="flex !w-full flex-col sm:!w-[480px] sm:!max-w-[480px]">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <UserPlus className="h-5 w-5 text-primary" />
            <span>{t("team.inviteModal.title")}</span>
          </SheetTitle>
          <SheetDescription>
            {t("team.inviteModal.description")}
          </SheetDescription>
        </SheetHeader>

        {invitationLink ? (
          <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4">
            <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-4 text-sm text-foreground">
              <p className="font-semibold text-emerald-700 dark:text-emerald-400">
                {t("team.inviteModal.successTitle")}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {t("team.inviteModal.successMessage")}
              </p>
            </div>

            <div className="space-y-2">
              <Label className="text-xs">{t("team.inviteModal.title")}</Label>
              <div className="flex gap-2">
                <Input
                  readOnly
                  dir="ltr"
                  value={invitationLink}
                  className="font-mono text-xs select-all"
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleCopy}
                  className="shrink-0 gap-1.5"
                >
                  {copied ? (
                    <>
                      <Check className="h-4 w-4 text-emerald-500" />
                      <span>{t("team.copied")}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" />
                      <span>{t("team.copyInviteLink")}</span>
                    </>
                  )}
                </Button>
              </div>
            </div>

            <div className="rounded-md border bg-muted/50 p-3 text-xs leading-relaxed text-muted-foreground">
              <p className="mb-1 font-medium text-foreground">
                Information importante
              </p>
              {t("team.inviteModal.noEmailNotice")}
            </div>

            <div className="pt-4">
              <Button
                type="button"
                className="w-full"
                onClick={() => handleOpenChange(false)}
              >
                {t("team.inviteModal.close")}
              </Button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="flex flex-1 flex-col justify-between"
          >
            <div className="space-y-5 px-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="invite-email">
                  {t("team.inviteModal.emailLabel")}
                </Label>
                <Input
                  id="invite-email"
                  type="email"
                  dir="ltr"
                  required
                  placeholder={t("team.inviteModal.emailPlaceholder")}
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value)
                    setError("")
                  }}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="invite-role">
                  {t("team.inviteModal.roleLabel")}
                </Label>
                <select
                  id="invite-role"
                  required
                  value={role}
                  onChange={(e) => {
                    setRole(e.target.value)
                    setError("")
                  }}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs transition-colors focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                >
                  <option value="" disabled>
                    {t("team.inviteModal.rolePlaceholder")}
                  </option>
                  {INVITE_ROLES.map((roleKey) => {
                    let label: string = roleKey
                    try {
                      label = t(`team.roles.${roleKey}` as MessageKey) || roleKey
                    } catch {
                      label = roleKey
                    }
                    return (
                      <option key={roleKey} value={roleKey}>
                        {label}
                      </option>
                    )
                  })}
                </select>
              </div>

              <div className="rounded-md border bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground">
                {t("team.inviteModal.noEmailNotice")}
              </div>

              {error && (
                <p className="text-sm font-medium text-destructive">{error}</p>
              )}
            </div>

            <SheetFooter className="border-t p-4">
              <Button
                type="button"
                variant="outline"
                disabled={submitting}
                onClick={() => handleOpenChange(false)}
              >
                {t("team.changeRoleModal.cancel")}
              </Button>
              <Button type="submit" disabled={submitting || !email || !role}>
                {submitting
                  ? t("team.inviteModal.submitting")
                  : t("team.inviteModal.submit")}
              </Button>
            </SheetFooter>
          </form>
        )}
      </SheetContent>
    </Sheet>
  )
}
