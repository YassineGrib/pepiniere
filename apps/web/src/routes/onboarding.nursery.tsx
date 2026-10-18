import { useState  } from "react"
import type {FormEvent} from "react";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router"
import { SproutIcon } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import { useI18n } from "@workspace/i18n/react"

import { LocaleSwitcher } from "@/components/locale-switcher"
import { authClient } from "@/lib/auth-client"
import { nurserySlug } from "@/lib/slug"
import { getViewer } from "@/server/tenant"

export const Route = createFileRoute("/onboarding/nursery")({
  beforeLoad: async () => {
    const viewer = await getViewer()
    if (viewer.status === "anonymous") throw redirect({ to: "/auth/login" })
    if (viewer.status === "ready") throw redirect({ to: "/dashboard" })
    return { user: viewer.user }
  },
  component: CreateNurseryPage,
})

/** Recovery step for a signed-in user without a nursery (e.g. registration interrupted). */
function CreateNurseryPage() {
  const { user } = Route.useRouteContext()
  const { t } = useI18n()
  const navigate = useNavigate()
  const [message, setMessage] = useState("")
  const [pending, setPending] = useState(false)

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const name = (e.currentTarget.elements.namedItem("nursery") as HTMLInputElement).value.trim()
    setPending(true)
    const { error } = await authClient.organization.create({ name, slug: nurserySlug(name) })
    setPending(false)
    if (error) {
      setMessage(error.message ?? t("auth.onboarding.failed"))
      return
    }
    const viewer = await getViewer()
    const canManage = viewer.status === "ready" && viewer.permissions.includes("settings.manage")
    await navigate({ to: canManage ? "/onboarding/questionnaire" : "/dashboard" })
  }

  const signOut = async () => {
    await authClient.signOut()
    await navigate({ to: "/auth/login" })
  }

  return (
    <main className="relative flex min-h-svh items-center justify-center bg-background px-6">
      <LocaleSwitcher className="absolute top-6 end-6" />
      <div className="w-full max-w-sm rounded-2xl border bg-background p-7 shadow-xl">
        <div className="mb-5 flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <SproutIcon className="size-5" />
        </div>
        <h1 className="text-xl font-semibold tracking-tight">{t("auth.onboarding.title")}</h1>
        <p className="mt-1.5 mb-6 text-sm text-muted-foreground">
          {t("auth.onboarding.subtitle", { email: user.email })}
        </p>
        <form className="grid gap-5" onSubmit={handleSubmit} onChange={() => setMessage("")}>
          <div className="grid gap-2">
            <Label htmlFor="nursery">{t("auth.register.nurseryName")}</Label>
            <Input id="nursery" placeholder={t("auth.register.nurseryPlaceholder")} autoComplete="organization" required />
          </div>
          {message && <p className="text-sm text-destructive">{message}</p>}
          <Button type="submit" disabled={pending}>
            {t("auth.onboarding.submit")}
          </Button>
          <Button type="button" variant="ghost" onClick={signOut}>
            {t("auth.onboarding.signOut")}
          </Button>
        </form>
      </div>
    </main>
  )
}
