import { Link, useRouteContext } from "@tanstack/react-router"
import {
  BadgeCheck,
  Bell,
  Boxes,
  HandCoins,
  MapPin,
  Sprout,
  TreePine,
  ChevronRight,
  CreditCard,
  Database,
  Droplets,
  FlaskConical,
  FlaskRound,
  Package,
  Palette,
  ShieldCheck,
  SlidersHorizontal,
  Tags,
  UserRound,
  ClipboardList
  
} from "lucide-react"
import type {LucideIcon} from "lucide-react";

import { CATALOGS, can  } from "@workspace/domain"
import type {CatalogName} from "@workspace/domain";
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

export const SETTING_SECTIONS = [
  "policies",
  "sachet-types",
  "materials",
  "species",
  "seed-profiles",
  "quality-criteria",
  "treatments",
  "recipes",
  "care-programs",
  "wage-rules",
  "locations",
  "price-lists",
  "profile",
  "security",
  "notifications",
  "appearance",
  "billing",
  "data",
  "questionnaire",
] as const

export type SettingSection = (typeof SETTING_SECTIONS)[number]

export const SECTION_CATALOG: Partial<Record<SettingSection, CatalogName>> = {
  materials: "materials",
  species: "tree_species",
  "seed-profiles": "seed_profiles",
  "quality-criteria": "quality_criteria",
  treatments: "treatment_protocols",
  "wage-rules": "wage_rules",
  locations: "stock_locations",
  "price-lists": "price_lists",
}

export function isSettingSection(value: string): value is SettingSection {
  return (SETTING_SECTIONS as readonly string[]).includes(value)
}

interface NavItem {
  id: SettingSection
  label: MessageKey
  icon: LucideIcon
}

interface NavGroup {
  groupLabel: MessageKey
  items: NavItem[]
}

const navGroups: NavGroup[] = [
  {
    groupLabel: "settings.groups.nursery",
    items: [{ id: "policies", label: "settings.sections.policies", icon: SlidersHorizontal }],
  },
  {
    groupLabel: "settings.groups.production",
    items: [
      { id: "sachet-types", label: "settings.sections.sachetTypes", icon: Package },
      { id: "materials", label: "settings.sections.materials", icon: Boxes },
      { id: "species", label: "settings.sections.species", icon: TreePine },
      { id: "seed-profiles", label: "settings.sections.seedProfiles", icon: Sprout },
      { id: "quality-criteria", label: "settings.sections.qualityCriteria", icon: BadgeCheck },
      { id: "treatments", label: "settings.sections.treatments", icon: FlaskConical },
      { id: "recipes", label: "settings.sections.recipes", icon: FlaskRound },
      { id: "care-programs", label: "settings.sections.carePrograms", icon: Droplets },
    ],
  },
  {
    groupLabel: "settings.groups.workforce",
    items: [{ id: "wage-rules", label: "settings.sections.wageRules", icon: HandCoins }],
  },
  {
    groupLabel: "settings.groups.commerce",
    items: [
      { id: "locations", label: "settings.sections.locations", icon: MapPin },
      { id: "price-lists", label: "settings.sections.priceLists", icon: Tags },
    ],
  },
  {
    groupLabel: "settings.groups.account",
    items: [
      { id: "profile", label: "settings.sections.profile", icon: UserRound },
      { id: "security", label: "settings.sections.security", icon: ShieldCheck },
      { id: "notifications", label: "settings.sections.notifications", icon: Bell },
      { id: "appearance", label: "settings.sections.appearance", icon: Palette },
    ],
  },
  {
    groupLabel: "settings.groups.workspace",
    items: [
      { id: "questionnaire", label: "settings.sections.questionnaire", icon: ClipboardList },
      { id: "billing", label: "settings.sections.billing", icon: CreditCard },
      { id: "data", label: "settings.sections.data", icon: Database },
    ],
  },
]

export function SettingsSidebar({ activeSection }: { activeSection: SettingSection }) {
  const { t } = useI18n()
  const { viewer } = useRouteContext({ from: "/_admin" })

  return (
    <nav
      aria-label={t("settings.title")}
      className="w-full shrink-0 overflow-x-auto rounded-xl border p-4 sm:w-64 sm:overflow-visible"
    >
      <div className="flex flex-row gap-1 border-b pb-2 sm:flex-col sm:gap-6 sm:border-none sm:pb-0">
        {navGroups.map((group) => {
          const visibleItems = group.items.filter((item) => {
            if (item.id === "questionnaire") {
              return viewer.permissions.includes("settings.manage")
            }
            const catalog = SECTION_CATALOG[item.id]
            if (!catalog) return true
            const spec = CATALOGS[catalog]
            return !spec.readPermission || can(viewer.permissions, spec.readPermission)
          })
          if (visibleItems.length === 0) return null

          return (
            <div key={group.groupLabel} className="flex flex-row gap-1 sm:flex-col sm:gap-1">
              <p className="hidden px-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/80 sm:block">
                {t(group.groupLabel)}
              </p>

              <div className="flex flex-row gap-1 sm:flex-col sm:gap-0.5">
                {visibleItems.map((item) => {
                  const Icon = item.icon
                  const isActive = activeSection === item.id

                  return (
                    <Link
                      key={item.id}
                      to="/settings/$section"
                      params={{ section: item.id }}
                      aria-current={isActive ? "page" : undefined}
                      className={`group relative flex items-center gap-2.5 rounded-lg px-2 py-1 text-start text-xs font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 sm:text-sm ${
                        isActive
                          ? "bg-primary/10 text-primary dark:bg-primary/20"
                          : "text-muted-foreground hover:bg-muted/70 hover:text-foreground"
                      }`}
                    >
                      <Icon
                        className={`size-4 shrink-0 transition-colors ${
                          isActive ? "text-primary" : "text-muted-foreground group-hover:text-foreground"
                        }`}
                      />

                      <span className="whitespace-nowrap">{t(item.label)}</span>

                      <ChevronRight
                        className={`rtl:-scale-x-100 ms-auto hidden size-3.5 shrink-0 transition-transform sm:block ${
                          isActive ? "translate-x-0 text-primary opacity-100" : "-translate-x-1 rtl:translate-x-1 opacity-0 group-hover:opacity-40"
                        }`}
                      />
                    </Link>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>
    </nav>
  )
}
