import { Link, Outlet, createFileRoute, redirect } from "@tanstack/react-router"
import { ArrowLeftIcon, ArrowRightIcon, ShieldCheckIcon } from "lucide-react"

import { dirOf } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"
import { buttonVariants } from "@workspace/ui/components/button"
import { ThemeToggle } from "@workspace/ui/components/theme-toggle"

import { LocaleSwitcher } from "@/components/locale-switcher"
import { getViewer } from "@/server/tenant"

export const Route = createFileRoute("/platform")({
  beforeLoad: async () => {
    const viewer = await getViewer()
    if (viewer.status === "anonymous") {
      throw redirect({ to: "/auth/login" })
    }
    if (!viewer.isPlatformAdmin) {
      throw redirect({ to: "/dashboard" })
    }
    return { viewer }
  },
  component: PlatformLayout,
})

function PlatformLayout() {
  const { t, locale } = useI18n()
  const isRtl = dirOf(locale) === "rtl"

  return (
    <div className="flex min-h-svh flex-col bg-background text-foreground">
      <header className="border-b bg-card px-4 py-3 sm:px-6">
        <div className="container mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link
              to="/dashboard"
              className={buttonVariants({ variant: "ghost", size: "sm", className: "gap-1.5" })}
            >
              {isRtl ? <ArrowRightIcon className="size-4" /> : <ArrowLeftIcon className="size-4" />}
              <span>{t("platform.backToDashboard")}</span>
            </Link>

            <div className="h-4 w-px bg-border" />

            <div className="flex items-center gap-2">
              <ShieldCheckIcon className="size-5 text-primary" />
              <span className="font-semibold">{t("platform.title")}</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <LocaleSwitcher />
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="container mx-auto flex-1 p-4 sm:p-6">
        <Outlet />
      </main>
    </div>
  )
}
