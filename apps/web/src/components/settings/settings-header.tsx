import { useEffect, useState } from "react"
import { Link, useRouteContext } from "@tanstack/react-router"
import { ArrowLeft, ArrowRight, ClipboardList, SlidersHorizontal } from "lucide-react"

import { dirOf } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { getQuestionnaireFn  } from "@/server/questionnaire"
import type {QuestionnaireData} from "@/server/questionnaire";

let bannerVisitCache: {
  tenantId: string
  show: boolean
} | null = null

export function SettingsHeader() {
  const { t, locale } = useI18n()
  const { viewer } = useRouteContext({ from: "/_admin" })
  const isRtl = dirOf(locale) === "rtl"

  const canManage = viewer.permissions.includes("settings.manage")
  const [showBanner, setShowBanner] = useState<boolean>(() => {
    if (bannerVisitCache && bannerVisitCache.tenantId === viewer.tenant.id) {
      return bannerVisitCache.show
    }
    return false
  })

  useEffect(() => {
    if (!canManage) return
    if (bannerVisitCache && bannerVisitCache.tenantId === viewer.tenant.id) {
      setShowBanner(bannerVisitCache.show)
      return
    }

    let cancelled = false
    getQuestionnaireFn()
      .then((data: QuestionnaireData) => {
        if (cancelled) return
        const shouldShow = data.response.status !== "applied" || !data.response.appliedAt
        bannerVisitCache = { tenantId: viewer.tenant.id, show: shouldShow }
        setShowBanner(shouldShow)
      })
      .catch((err) => {
        console.error("[settings-header] questionnaire check failed:", err)
        bannerVisitCache = { tenantId: viewer.tenant.id, show: false }
        setShowBanner(false)
      })

    return () => {
      cancelled = true
    }
  }, [canManage, viewer.tenant.id])

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="size-5 text-muted-foreground" />
          <h1 className="text-2xl font-semibold tracking-tight">{t("settings.title")}</h1>
        </div>
        <p className="text-sm text-muted-foreground">{t("settings.subtitle")}</p>
      </div>

      {showBanner && (
        <div className="flex flex-col gap-3 rounded-xl border border-primary/30 bg-primary/5 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <ClipboardList className="size-5" />
            </div>
            <div>
              <p className="text-sm font-medium text-foreground">
                {t("questionnaire.banner.text")}
              </p>
            </div>
          </div>

          <Link
            to="/onboarding/questionnaire"
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground shadow transition-colors hover:bg-primary/90"
          >
            <span>{t("questionnaire.banner.link")}</span>
            {isRtl ? <ArrowLeft className="size-3.5" /> : <ArrowRight className="size-3.5" />}
          </Link>
        </div>
      )}
    </div>
  )
}
