import { createFileRoute, useRouteContext } from "@tanstack/react-router"

import { AttendanceSheet } from "@/components/wages/attendance-sheet"

export const Route = createFileRoute("/_admin/workers/attendance")({
  staticData: {
    title: "nav.workersAttendance",
  },
  component: WorkersAttendancePage,
})

function WorkersAttendancePage() {
  const { viewer } = useRouteContext({ from: "/_admin" })
  return <AttendanceSheet permissions={viewer.permissions} />
}
