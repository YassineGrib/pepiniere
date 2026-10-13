"use client"

import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@workspace/ui/components/avatar"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu"

import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@workspace/ui/components/sidebar"

import {
  ChevronsUpDownIcon,
  SparklesIcon,
  BadgeCheckIcon,
  CreditCardIcon,
  BellIcon,
  SettingsIcon,
  LogOutIcon,
  ShieldCheckIcon,
} from "lucide-react"

import { ThemeToggle } from "@workspace/ui/components/theme-toggle"
import { useNavigate } from "@tanstack/react-router"
import { useI18n } from "@workspace/i18n/react"

import { authClient } from "@/lib/auth-client"

export function NavUser({
  user,
  isPlatformAdmin = false,
}: {
  user: {
    name: string
    email: string
    avatar: string
  }
  isPlatformAdmin?: boolean
}) {
  const { isMobile } = useSidebar()

  const navigate = useNavigate()
  const { t } = useI18n()
  const initials = user.name.trim().slice(0, 1).toUpperCase() || "?"

  const handleLogout = async () => {
    await authClient.signOut()
    await navigate({ to: "/auth/login" })
  }

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <SidebarMenuButton
                size="lg"
                className="
                border border-border
                bg-background
                hover:bg-muted

                group-data-[collapsible=icon]:border-0
                group-data-[collapsible=icon]:bg-transparent
                group-data-[collapsible=icon]:!p-0
              "
              />
            }
          >
            <Avatar>
              <AvatarImage src={user.avatar} alt={user.name}/>
              <AvatarFallback>{initials}</AvatarFallback>
            </Avatar>

            <div className="grid flex-1 text-start text-sm leading-tight">
              <span className="truncate font-medium">
                {user.name}
              </span>

              <span className="truncate text-xs text-muted-foreground">
                {user.email}
              </span>
            </div>

            <ChevronsUpDownIcon className="ms-auto size-4 text-muted-foreground" />
          </DropdownMenuTrigger>

          <DropdownMenuContent
            className="w-56 p-2"
            side={isMobile ? "bottom" : "inline-end"}
            align="end"
            sideOffset={4}
          >
            {/* User Info */}
            <DropdownMenuGroup>
              <DropdownMenuLabel className="p-0 font-normal">
                <div className="flex items-center gap-2 px-1 py-1.5 text-start text-sm">
                  <Avatar>
                    <AvatarImage
                      src={user.avatar}
                      alt={user.name}
                    />
                    <AvatarFallback>{initials}</AvatarFallback>
                  </Avatar>

                  <div className="grid flex-1 text-start text-sm leading-tight">
                    <span className="truncate font-medium">
                      {user.name}
                    </span>

                    <span className="truncate text-xs text-muted-foreground">
                      {user.email}
                    </span>
                  </div>
                </div>
              </DropdownMenuLabel>
            </DropdownMenuGroup>

            <DropdownMenuSeparator />

            {/* Theme */}
            <DropdownMenuGroup>
              <ThemeToggle />
            </DropdownMenuGroup>

            {/* Upgrade */}
            <DropdownMenuGroup>
              <DropdownMenuItem>
                <SparklesIcon />
                {t("user.upgrade")}
              </DropdownMenuItem>
            </DropdownMenuGroup>

            {isPlatformAdmin && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuItem onClick={() => navigate({ to: "/platform/questionnaire" })}>
                    <ShieldCheckIcon />
                    {t("platform.title")}
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </>
            )}

            <DropdownMenuSeparator />

            {/* Account */}
            <DropdownMenuGroup>
              <DropdownMenuItem>
                <BadgeCheckIcon />
                {t("user.account")}
              </DropdownMenuItem>

              <DropdownMenuItem>
                <CreditCardIcon />
                {t("user.billing")}
              </DropdownMenuItem>

              <DropdownMenuItem>
                <BellIcon />
                {t("user.notifications")}
              </DropdownMenuItem>

              <DropdownMenuItem>
                <SettingsIcon />
                {t("user.settings")}
              </DropdownMenuItem>
            </DropdownMenuGroup>

            <DropdownMenuSeparator />

            {/* Logout */}
            <DropdownMenuItem
              variant="destructive"
              onClick={handleLogout}
            >
              <LogOutIcon />
              {t("user.logout")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}