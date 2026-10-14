import { useState } from "react"
import { createFileRoute, useNavigate, useSearch } from "@tanstack/react-router"
import { Plus } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import {
  Tabs,
  TabsList,
  TabsTrigger,
} from "@workspace/ui/components/tabs"
import { can } from "@workspace/domain"
import { useI18n } from "@workspace/i18n/react"

import { RecordCareDialog } from "@/components/care/record-care-dialog"
import { TaskList } from "@/components/care/task-list"
import type { CareTaskDetailDto } from "@/server/care"

type CareTasksSearch = {
  view?: "today" | "late" | "upcoming"
}

export const Route = createFileRoute("/_admin/care/")({
  validateSearch: (search: Record<string, unknown>): CareTasksSearch => {
    const rawView = typeof search.view === "string" ? search.view : undefined
    if (rawView === "late" || rawView === "upcoming" || rawView === "today") {
      return { view: rawView }
    }
    return { view: "today" }
  },
  staticData: {
    title: "nav.careTasks",
  },
  component: CareTasksPage,
})

function CareTasksPage() {
  const { t } = useI18n()
  const search = useSearch({ from: "/_admin/care/" })
  const navigate = useNavigate()
  const { viewer } = Route.useRouteContext()

  const currentTab = search.view ?? "today"
  const canRecord =
    can(viewer.permissions, "care.record") || can(viewer.permissions, "batch.create")

  const [recordDialogOpen, setRecordDialogOpen] = useState(false)
  const [initialTask, setInitialTask] = useState<CareTaskDetailDto | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)

  const handleTabChange = (val: string) => {
    void navigate({
      to: "/care",
      search: { view: val as "today" | "late" | "upcoming" },
      replace: true,
    })
  }

  const handleOpenRecord = (task?: CareTaskDetailDto) => {
    setInitialTask(task ?? null)
    setRecordDialogOpen(true)
  }

  return (
    <div className="flex flex-1 flex-col gap-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t("care.tasks.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("care.tasks.subtitle")}</p>
        </div>

        {canRecord && (
          <Button onClick={() => handleOpenRecord()}>
            <Plus className="me-1.5 size-4" />
            {t("care.tasks.actions.record")}
          </Button>
        )}
      </div>

      {/* Tabs */}
      <Tabs value={currentTab} onValueChange={handleTabChange} className="w-full">
        <TabsList>
          <TabsTrigger value="today">{t("care.tasks.tabs.today")}</TabsTrigger>
          <TabsTrigger value="late">{t("care.tasks.tabs.late")}</TabsTrigger>
          <TabsTrigger value="upcoming">{t("care.tasks.tabs.upcoming")}</TabsTrigger>
        </TabsList>
      </Tabs>

      {/* Task List */}
      <TaskList
        key={`${currentTab}-${refreshKey}`}
        view={currentTab}
        onOpenRecord={handleOpenRecord}
      />

      {/* Record Care Dialog */}
      <RecordCareDialog
        open={recordDialogOpen}
        onOpenChange={(open) => {
          setRecordDialogOpen(open)
          if (!open) setInitialTask(null)
        }}
        initialTaskId={initialTask?.id}
        initialBatchId={initialTask?.batchId}
        initialType={initialTask?.type}
        onSuccess={() => {
          setRefreshKey((k) => k + 1)
        }}
      />
    </div>
  )
}
