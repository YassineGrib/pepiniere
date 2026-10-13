"use client"

import { useLocation } from "@tanstack/react-router"

import { SidebarTrigger } from "@workspace/ui/components/sidebar"
import { useI18n } from "@workspace/i18n/react"

import { navigation } from "@/config/navigation"
import { LocaleSwitcher } from "@/components/locale-switcher"

import { HeaderNotifications } from "@/components/header-notifications"
import { HeaderCreate } from "@/components/header-create"
import { HeaderSearch } from "@/components/header-search"

function useCurrentTitle() {
  const { pathname } = useLocation()
  const { t } = useI18n()
  const item = navigation
    .flatMap((group) => group.items)
    .find((entry) => pathname === entry.url || pathname.startsWith(`${entry.url}/`))
  return item ? t(item.title) : t("app.name")
}

export function AppHeader() {
  const title = useCurrentTitle()
  return (
    <header className="flex h-14 shrink-0 items-center border-b">
      <div className="flex w-full items-center gap-3 px-4">
        {/* Sidebar */}
        <SidebarTrigger className="size-8 shrink-0" />

        {/* Divider */}
        <div className="h-5 w-px bg-border" />

        {/* Page title */}
        <div className="flex min-w-0 items-center">
          <h1 className="truncate text-sm font-medium">{title}</h1>
        </div>

        {/* End actions */}
        <div className="ms-auto flex items-center gap-2">
          {/* Search */}
          <HeaderSearch />

          <LocaleSwitcher />

          {/* Notifications */}
          <HeaderNotifications />
          <HeaderCreate />
        </div>
      </div>
    </header>
  )
}