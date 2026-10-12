import { ProfileSettings } from "@/components/settings/profile-settings"
import type { SettingSection } from "@/components/settings/settings-sidebar"
import { SecuritySettings } from "@/components/settings/security-settings"
import { NotificationsSettings } from "@/components/settings/notifications-settings"
import { AppearanceSettings } from "@/components/settings/appearance-settings"
import { BillingSettings } from "@/components/settings/billing-settings"
import { DataSettings } from "@/components/settings/data-settings"
import { PoliciesSettings } from "@/components/settings/policies-settings"
import { SachetTypesSettings } from "@/components/settings/sachet-types-settings"

export function SettingsContent({ activeSection }: { activeSection: SettingSection }) {
  switch (activeSection) {
    case "policies":
      return <PoliciesSettings />
    case "sachet-types":
      return <SachetTypesSettings />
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
