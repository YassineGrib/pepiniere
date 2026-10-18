import { CircleDot, LayoutGrid, List, Search, Shield, X } from "lucide-react"

import { ROLE_KEYS } from "@workspace/domain"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Tabs, TabsList, TabsTrigger } from "@workspace/ui/components/tabs"

import { TeamFilterMenu } from "./team-filter-menu"
import type { TeamView } from "./team-types"
import type { TeamFilters } from "./team-utils"

interface TeamToolbarProps {
  search: string
  onSearchChange: (value: string) => void
  filters: TeamFilters
  onFiltersChange: (filters: TeamFilters) => void
  hasActiveFilters: boolean
  onClearFilters: () => void
  view: TeamView
  onViewChange: (view: TeamView) => void
}

export function TeamToolbar({
  search,
  onSearchChange,
  filters,
  onFiltersChange,
  hasActiveFilters,
  onClearFilters,
  view,
  onViewChange,
}: TeamToolbarProps) {
  const { t } = useI18n()

  const roleOptions = [
    { value: "all", label: t("team.allRoles") },
    ...ROLE_KEYS.map((key) => {
      let label: string = key
      try {
        label = t(`team.roles.${key}` as MessageKey) || key
      } catch {
        label = key
      }
      return { value: key, label }
    }),
  ]

  const statusOptions = [
    { value: "all", label: t("team.allStatuses") },
    { value: "active", label: t("team.status.active") },
    { value: "pending", label: t("team.status.pending") },
  ]

  return (
    <div className="flex flex-col gap-3 border-b pb-4 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex flex-1 flex-wrap items-center gap-2">
        <div className="relative w-full max-w-xs">
          <Search className="absolute top-2.5 start-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            type="search"
            placeholder={t("team.searchPlaceholder")}
            className="h-9 w-full bg-background ps-9"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
          />
        </div>

        <TeamFilterMenu
          label={t("team.roleFilter")}
          icon={Shield}
          value={filters.role}
          options={roleOptions}
          onChange={(value) => onFiltersChange({ ...filters, role: value })}
        />
        <TeamFilterMenu
          label={t("team.statusFilter")}
          icon={CircleDot}
          value={filters.status}
          options={statusOptions}
          onChange={(value) =>
            onFiltersChange({
              ...filters,
              status: value as "all" | "active" | "pending",
            })
          }
        />

        {hasActiveFilters && (
          <Button
            variant="ghost"
            size="sm"
            className="h-9 gap-1.5 text-muted-foreground"
            onClick={onClearFilters}
          >
            <X className="h-4 w-4" />
            <span>{t("team.clearFilters")}</span>
          </Button>
        )}
      </div>

      <Tabs value={view} onValueChange={(v) => onViewChange(v as TeamView)}>
        <TabsList className="grid h-9 w-[120px] grid-cols-2">
          <TabsTrigger value="grid" className="px-2" aria-label="Grid view">
            <LayoutGrid className="h-4 w-4" />
          </TabsTrigger>
          <TabsTrigger value="list" className="px-2" aria-label="List view">
            <List className="h-4 w-4" />
          </TabsTrigger>
        </TabsList>
      </Tabs>
    </div>
  )
}
