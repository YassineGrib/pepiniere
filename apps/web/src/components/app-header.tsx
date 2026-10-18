"use client"

import { useLocation, useMatches } from "@tanstack/react-router"

import { SidebarTrigger } from "@workspace/ui/components/sidebar"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { navigation } from "@/config/navigation"
import { LocaleSwitcher } from "@/components/locale-switcher"

import { HeaderNotifications } from "@/components/header-notifications"
import { HeaderCreate } from "@/components/header-create"
import { HeaderSearch } from "@/components/header-search"

function useCurrentTitle() {
  const { pathname } = useLocation()
  const matches = useMatches()
  const { t } = useI18n()

  // 1. Check if any matched route specifies staticData.title
  for (let i = matches.length - 1; i >= 0; i--) {
    const match = matches[i]
    const titleKey = (match.staticData as { title?: MessageKey } | undefined)?.title
    if (titleKey) return t(titleKey)
  }

  // 2. Exact match in navigation items
  const entries = navigation.flatMap((group) => group.items)
  const exact = entries.find((entry) => pathname === entry.url)
  if (exact) return t(exact.title)

  // 3. Longest prefix match in navigation items
  const prefixMatch = entries
    .filter((entry) => pathname.startsWith(`${entry.url}/`))
    .sort((a, b) => b.url.length - a.url.length)
    .at(0)
  if (prefixMatch) return t(prefixMatch.title)

  return t("app.name")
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