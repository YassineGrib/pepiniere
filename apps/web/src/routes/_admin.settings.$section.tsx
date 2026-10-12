import { createFileRoute, notFound } from "@tanstack/react-router"

import { Settings } from "@/components/settings/settings"
import { isSettingSection } from "@/components/settings/settings-sidebar"

export const Route = createFileRoute("/_admin/settings/$section")({
  beforeLoad: ({ params }) => {
    if (!isSettingSection(params.section)) throw notFound()
  },
  component: SettingsPage,
})

function SettingsPage() {
  const { section } = Route.useParams()
  return <Settings section={isSettingSection(section) ? section : "policies"} />
}
