import { ProfileSettings } from "@/components/settings/profile-settings"
import { SECTION_CATALOG  } from "@/components/settings/settings-sidebar"
import type {SettingSection} from "@/components/settings/settings-sidebar";
import { SecuritySettings } from "@/components/settings/security-settings"
import { NotificationsSettings } from "@/components/settings/notifications-settings"
import { AppearanceSettings } from "@/components/settings/appearance-settings"
import { BillingSettings } from "@/components/settings/billing-settings"
import { DataSettings } from "@/components/settings/data-settings"
import { PoliciesSettings } from "@/components/settings/policies-settings"
import { SachetTypesSettings } from "@/components/settings/sachet-types-settings"
import { RecipesSettings } from "@/components/settings/recipes-settings"
import { CareProgramsSettings } from "@/components/settings/care-programs-settings"
import { CatalogSettings } from "@/components/settings/catalog-settings"
import { QuestionnaireSettings } from "@/components/settings/questionnaire-settings"

export function SettingsContent({ activeSection }: { activeSection: SettingSection }) {
  const catalog = SECTION_CATALOG[activeSection]
  if (catalog) {
    return <CatalogSettings key={catalog} catalog={catalog} />
  }

  switch (activeSection) {
    case "policies":
      return <PoliciesSettings />
    case "sachet-types":
      return <SachetTypesSettings />
    case "recipes":
      return <RecipesSettings />
    case "care-programs":
      return <CareProgramsSettings />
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
    case "questionnaire":
      return <QuestionnaireSettings />
  }
}
