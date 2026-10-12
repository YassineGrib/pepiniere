import { createFileRoute, redirect } from "@tanstack/react-router"

import { Register } from "@/components/auth/register"
import { getViewer } from "@/server/tenant"

export const Route = createFileRoute("/auth/register")({
  // Already signed in: go to the app (or finish onboarding) instead of showing the form again.
  beforeLoad: async () => {
    const viewer = await getViewer()
    if (viewer.status === "ready") throw redirect({ to: "/dashboard" })
    if (viewer.status === "needs-nursery") throw redirect({ to: "/onboarding/nursery" })
  },
  component: AuthRegisterPage,
})

function AuthRegisterPage() {
  return <Register />
}
