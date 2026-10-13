"use client"

import { PlusIcon } from "lucide-react"
import { useI18n } from "@workspace/i18n/react"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu"

import { Button } from "@workspace/ui/components/button"

export function HeaderCreate() {
  const { t } = useI18n()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button size="sm" className="gap-1.5 rounded-full px-4">
            <PlusIcon className="size-4" />
            <span>{t("header.create")}</span>
          </Button>
        }
      />

      <DropdownMenuContent align="end" className="w-52 p-2" sideOffset={6}>
        <DropdownMenuItem disabled className="gap-2">
          <PlusIcon className="size-4" />
          <span>{t("app.comingSoon")}</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
