import {
  Outlet,
  createFileRoute,
  redirect,
} from "@tanstack/react-router"

import {
  SidebarInset,
  SidebarProvider,
} from "@workspace/ui/components/sidebar"

import { AppSidebar } from "@/components/app-sidebar"
import { AppHeader } from "@/components/app-header"
import { getViewer } from "@/server/tenant"

export const Route = createFileRoute("/_admin")({
  beforeLoad: async () => {
    const viewer = await getViewer()
    if (viewer.status === "anonymous") throw redirect({ to: "/auth/login" })
    if (viewer.status === "needs-nursery") throw redirect({ to: "/onboarding/nursery" })
    return { viewer }
  },
  component: AdminLayout,
})

function AdminLayout() {
  const { viewer } = Route.useRouteContext()

  return (
    <SidebarProvider className="h-svh overflow-hidden">
      <AppSidebar viewer={viewer} />

      <SidebarInset className="overflow-hidden">
        <AppHeader />

        <main className="min-h-0 flex-1 overflow-y-auto p-4">
          <Outlet />
        </main>
      </SidebarInset>
    </SidebarProvider>
  )
}
