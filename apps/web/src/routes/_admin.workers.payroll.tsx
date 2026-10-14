import { createFileRoute, useRouteContext } from "@tanstack/react-router"

import { PayrollClosing } from "@/components/wages/payroll-closing"

export const Route = createFileRoute("/_admin/workers/payroll")({
  staticData: {
    title: "nav.workersPayroll",
  },
  component: WorkersPayrollPage,
})

function WorkersPayrollPage() {
  const { viewer } = useRouteContext({ from: "/_admin" })
  return <PayrollClosing permissions={viewer.permissions} />
}
