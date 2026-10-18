import { createFileRoute } from "@tanstack/react-router"

import { Navbar } from "@/components/landing/navbar"
import { Hero } from "@/components/landing/hero"
import { Features } from "@/components/landing/features"
import { HowItWorks } from "@/components/landing/how-it-works"
import { Roles } from "@/components/landing/roles"
import { Faqs } from "@/components/landing/faqs"
import { Footer } from "@/components/landing/footer"
import { getViewer } from "@/server/tenant"

export const Route = createFileRoute("/")({
  beforeLoad: async () => {
    const viewer = await getViewer()
    return { viewer }
  },
  component: HomePage,
})

function HomePage() {
  const { viewer } = Route.useRouteContext()
  const isSignedIn = viewer.status !== "anonymous"

  return (
    <div className="min-h-screen bg-background text-foreground">
      <Navbar isSignedIn={isSignedIn} />

      <main>
        <Hero isSignedIn={isSignedIn} />
        <Features />
        <HowItWorks />
        <Roles />
        <Faqs />
      </main>

      <Footer isSignedIn={isSignedIn} />
    </div>
  )
}