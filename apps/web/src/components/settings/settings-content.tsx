import { ProfileSettings } from "@/components/settings/profile-settings"
import type { SettingSection } from "@/components/settings/settings-sidebar"
import { SecuritySettings } from "@/components/settings/security-settings"
import { NotificationsSettings } from "@/components/settings/notifications-settings"
import { AppearanceSettings } from "@/components/settings/appearance-settings"
import { BillingSettings } from "@/components/settings/billing-settings"
import { DataSettings } from "@/components/settings/data-settings"
import { PoliciesSettings } from "@/components/settings/policies-settings"
import { SachetTypesSettings } from "@/components/settings/sachet-types-settings"
import { CatalogSettings } from "@/components/settings/catalog-settings"

export function SettingsContent({ activeSection }: { activeSection: SettingSection }) {
  switch (activeSection) {
    case "policies":
      return <PoliciesSettings />
    case "sachet-types":
      return <SachetTypesSettings />
    case "materials":
      return <CatalogSettings key="materials" catalog="materials" />
    case "species":
      return <CatalogSettings key="tree_species" catalog="tree_species" />
    case "seed-profiles":
      return <CatalogSettings key="seed_profiles" catalog="seed_profiles" />
    case "wage-rules":
      return <CatalogSettings key="wage_rules" catalog="wage_rules" />
    case "locations":
      return <CatalogSettings key="stock_locations" catalog="stock_locations" />
    case "profile":
      return <ProfileSettings />
    case "security":
      return <SecuritySettings />
    case "notifications":
      return <NotificationsSettings />
    case "appearance":
      return <AppearanceSettings />
    case "billing":
      return <BillingSettings />
    case "data":
      return <DataSettings />
  }
}
