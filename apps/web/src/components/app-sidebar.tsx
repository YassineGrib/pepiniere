"use client"

import * as React from "react"

import { navigation } from "@/config/navigation"

import { NavMain } from "@/components/nav-main"
import { NavUser } from "@/components/nav-user"
import { TeamSwitcher } from "@/components/team-switcher"

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarRail,
} from "@workspace/ui/components/sidebar"

import { ScrollArea } from "@workspace/ui/components/scroll-area"

import { SproutIcon } from "lucide-react"

import { useI18n } from "@workspace/i18n/react"

import type { Viewer } from "@/server/tenant"

export function AppSidebar({
  viewer,
  ...props
}: React.ComponentProps<typeof Sidebar> & { viewer: Viewer }) {
  const { t } = useI18n()
  // Multi-nursery switching arrives with the organization switcher (phase 1d); one nursery for now.
  const teams = [{ name: viewer.tenant.name, logo: <SproutIcon className="size-4" />, plan: t("nursery.plan") }]

  return (
    <Sidebar variant="inset" {...props} collapsible="icon">
      <SidebarHeader>
        <TeamSwitcher teams={teams} />
      </SidebarHeader>

      <SidebarContent>
        <ScrollArea className="h-full">
          <NavMain groups={navigation} permissions={viewer.permissions} />
        </ScrollArea>
      </SidebarContent>

      <SidebarFooter>
        <NavUser user={{ ...viewer.user, avatar: "" }} isPlatformAdmin={viewer.isPlatformAdmin} />
      </SidebarFooter>

      <SidebarRail className="hover:bg-transparent hover:after:bg-transparent" />
    </Sidebar>
  )
}
