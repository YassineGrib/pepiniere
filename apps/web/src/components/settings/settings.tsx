import { SettingsContent } from "@/components/settings/settings-content"
import { SettingsHeader } from "@/components/settings/settings-header"
import { SettingsSidebar  } from "@/components/settings/settings-sidebar"
import type {SettingSection} from "@/components/settings/settings-sidebar";

export function Settings({ section }: { section: SettingSection }) {
  return (
    <div className="mx-auto w-full max-w-7xl space-y-6">
      <SettingsHeader />

      {/* Responsive layout: stacked on mobile, sidebar + main grid on desktop */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
        <aside className="w-full shrink-0 lg:sticky lg:top-6 lg:w-64">
          <SettingsSidebar activeSection={section} />
        </aside>

        <main className="min-w-0 flex-1">
          <SettingsContent activeSection={section} />
        </main>
      </div>
    </div>
  )
}
