import { createFileRoute, useRouteContext } from "@tanstack/react-router"

import { PaymentsList } from "@/components/wages/payments-list"

export const Route = createFileRoute("/_admin/workers/payments")({
  staticData: {
    title: "nav.workersPayments",
  },
  component: WorkersPaymentsPage,
})

function WorkersPaymentsPage() {
  const { viewer } = useRouteContext({ from: "/_admin" })
  return <PaymentsList permissions={viewer.permissions} />
}
