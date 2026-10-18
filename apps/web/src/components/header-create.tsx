"use client"

import { useNavigate, useRouteContext } from "@tanstack/react-router"
import { ListChecks, PlusIcon, ShoppingBag, ShoppingCart, Sprout } from "lucide-react"
import type { LucideIcon } from "lucide-react"

import { can } from "@workspace/domain"
import type { Permission } from "@workspace/domain"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu"
import { Button } from "@workspace/ui/components/button"

interface CreateAction {
  label: MessageKey
  icon: LucideIcon
  permission: Permission
  onSelect: () => void
}

export function HeaderCreate() {
  const { t } = useI18n()
  const navigate = useNavigate()
  const { viewer } = useRouteContext({ from: "/_admin" })

  const actions: CreateAction[] = [
    {
      label: "production.batches.newBatch",
      icon: Sprout,
      permission: "batch.create",
      onSelect: () => void navigate({ to: "/production/batches/$id", params: { id: "new" } }),
    },
    {
      label: "purchasing.newPurchase",
      icon: ShoppingCart,
      permission: "stock.receive",
      onSelect: () => void navigate({ to: "/stock/purchases/$id", params: { id: "new" } }),
    },
    {
      label: "sales.orders.new",
      icon: ShoppingBag,
      permission: "sales.create",
      onSelect: () => void navigate({ to: "/sales/orders/$id", params: { id: "new" } }),
    },
    {
      label: "care.batchTab.recordCare",
      icon: ListChecks,
      permission: "care.record",
      onSelect: () => void navigate({ to: "/care/records" }),
    },
  ]

  const visibleActions = actions.filter((action) => can(viewer.permissions, action.permission))

  if (visibleActions.length === 0) {
    return null
  }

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

      <DropdownMenuContent align="end" className="w-56 p-2" sideOffset={6}>
        {visibleActions.map((action) => {
          const Icon = action.icon
          return (
            <DropdownMenuItem
              key={action.label}
              onClick={action.onSelect}
              className="gap-2 cursor-pointer"
            >
              <Icon className="size-4" />
              <span>{t(action.label)}</span>
            </DropdownMenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
