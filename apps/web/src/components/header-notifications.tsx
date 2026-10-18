"use client"

import { useEffect, useState } from "react"
import { useNavigate, useRouteContext } from "@tanstack/react-router"
import {
  Bell,
  Boxes,
  CheckCircle2,
  ChevronRight,
  ListChecks,
} from "lucide-react"

import { can, todayInAlgeria } from "@workspace/domain"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"
import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu"
import { ScrollArea } from "@workspace/ui/components/scroll-area"

import { listCareTasksFn } from "@/server/care"
import type { CareTaskDetailDto } from "@/server/care"
import { getStockAlerts } from "@/server/stock"
import type { LowStockAlertDto } from "@/server/stock"

function calculateDaysLate(dueDate: string, today: string): number {
  const t1 = new Date(`${dueDate}T00:00:00Z`).getTime()
  const t2 = new Date(`${today}T00:00:00Z`).getTime()
  const diffDays = Math.floor((t2 - t1) / (1000 * 60 * 60 * 24))
  return diffDays > 0 ? diffDays : 0
}

export function HeaderNotifications() {
  const { t, locale } = useI18n()
  const navigate = useNavigate()
  const { viewer } = useRouteContext({ from: "/_admin" })

  const canViewCare =
    can(viewer.permissions, "care.schedule") ||
    can(viewer.permissions, "care.record") ||
    can(viewer.permissions, "batch.create") ||
    can(viewer.permissions, "reports.view.agronomy")

  const canViewStock =
    can(viewer.permissions, "stock.issue") ||
    can(viewer.permissions, "stock.receive") ||
    can(viewer.permissions, "stock.adjust") ||
    can(viewer.permissions, "reports.view.stock")

  const [lateTasks, setLateTasks] = useState<CareTaskDetailDto[]>([])
  const [lowStock, setLowStock] = useState<LowStockAlertDto[]>([])

  useEffect(() => {
    if (!canViewCare && !canViewStock) return

    let cancelled = false

    if (canViewCare) {
      listCareTasksFn({ data: { view: "late" } })
        .then((res) => {
          if (!cancelled) setLateTasks(res.tasks)
        })
        .catch(() => {
          if (!cancelled) setLateTasks([])
        })
    }
    if (canViewStock) {
      getStockAlerts()
        .then((res) => {
          if (!cancelled) setLowStock(res.lowStock)
        })
        .catch(() => {
          if (!cancelled) setLowStock([])
        })
    }

    return () => {
      cancelled = true
    }
  }, [canViewCare, canViewStock])

  if (!canViewCare && !canViewStock) {
    return null
  }

  const totalCount = lateTasks.length + lowStock.length
  const today = todayInAlgeria()

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            className="relative size-8"
            aria-label={t("header.notifications")}
          >
            <Bell className="size-4" />
            {totalCount > 0 && (
              <span className="absolute end-1.5 top-1.5 size-2 rounded-full bg-destructive ring-2 ring-background" />
            )}
          </Button>
        }
      />

      <DropdownMenuContent align="end" className="w-80 p-0" sideOffset={6}>
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex items-center justify-between px-3 py-2.5">
            <span className="text-sm font-semibold">{t("header.notifications")}</span>
            {totalCount > 0 && (
              <Badge variant="destructive" className="font-mono text-xs">
                {totalCount}
              </Badge>
            )}
          </DropdownMenuLabel>
        </DropdownMenuGroup>

        <DropdownMenuSeparator className="m-0" />

        <ScrollArea className="max-h-[380px]">
          {totalCount === 0 ? (
            <div className="flex flex-col items-center justify-center py-8 text-center text-muted-foreground">
              <CheckCircle2 className="mb-2 size-8 text-emerald-500" />
              <p className="text-sm font-medium">{t("care.dashboard.empty")}</p>
            </div>
          ) : (
            <div className="divide-y divide-border">
              {lateTasks.map((task) => {
                const daysLate = calculateDaysLate(task.dueDate, today)
                const speciesName = locale === "ar" ? task.speciesNameAr : task.speciesNameFr

                return (
                  <DropdownMenuItem
                    key={`care-${task.id}`}
                    onClick={() => void navigate({ to: "/care", search: { view: "late" } })}
                    className="flex w-full items-start gap-2.5 p-3 text-start hover:bg-muted/50 cursor-pointer"
                  >
                    <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-amber-500/10 text-amber-600 mt-0.5">
                      <ListChecks className="size-3.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-mono text-xs font-semibold">{task.batchNumber}</span>
                        <Badge variant="destructive" className="font-mono text-[10px] px-1 py-0">
                          {t("care.dashboard.daysLate", { days: daysLate })}
                        </Badge>
                      </div>
                      <p className="truncate text-xs text-muted-foreground mt-0.5">
                        {speciesName} • {t(`care.types.${task.type}` as MessageKey)}
                      </p>
                    </div>
                  </DropdownMenuItem>
                )
              })}

              {lowStock.map((item) => (
                <DropdownMenuItem
                  key={`stock-${item.materialId}`}
                  onClick={() => void navigate({ to: "/stock" })}
                  className="flex w-full items-start gap-2.5 p-3 text-start hover:bg-muted/50 cursor-pointer"
                >
                  <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-destructive/10 text-destructive mt-0.5">
                    <Boxes className="size-3.5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="truncate text-xs font-semibold">{item.materialName}</span>
                      <Badge variant="destructive" className="text-[10px] px-1 py-0">
                        {t("dashboard.stockAlerts.lowStockTitle")}
                      </Badge>
                    </div>
                    <p className="truncate font-mono text-[11px] text-muted-foreground mt-0.5">
                      {item.onHand} / {item.minStock} {item.baseUnit}
                    </p>
                  </div>
                </DropdownMenuItem>
              ))}
            </div>
          )}
        </ScrollArea>

        {canViewCare && lateTasks.length > 0 && (
          <>
            <DropdownMenuSeparator className="m-0" />
            <DropdownMenuItem
              onClick={() => void navigate({ to: "/care", search: { view: "late" } })}
              className="flex w-full items-center justify-center gap-1 py-2 text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <span>{t("care.dashboard.title")}</span>
              <ChevronRight className="size-3 rtl:rotate-180" />
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}