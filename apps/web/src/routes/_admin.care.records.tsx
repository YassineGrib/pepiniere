import { useState } from "react"
import { createFileRoute, useSearch } from "@tanstack/react-router"
import { Plus } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import { can } from "@workspace/domain"
import { useI18n } from "@workspace/i18n/react"

import { RecordCareDialog } from "@/components/care/record-care-dialog"
import { RecordsList } from "@/components/care/records-list"

type CareRecordsSearch = {
  recordId?: string
}

export const Route = createFileRoute("/_admin/care/records")({
  validateSearch: (search: Record<string, unknown>): CareRecordsSearch => {
    return {
      recordId: typeof search.recordId === "string" ? search.recordId : undefined,
    }
  },
  staticData: {
    title: "nav.careRecords",
  },
  component: CareRecordsPage,
})

function CareRecordsPage() {
  const { t } = useI18n()
  const search = useSearch({ from: "/_admin/care/records" })
  const { viewer } = Route.useRouteContext()

  const canRecord =
    can(viewer.permissions, "care.record") || can(viewer.permissions, "batch.create")

  const [recordDialogOpen, setRecordDialogOpen] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)

  return (
    <div className="flex flex-1 flex-col gap-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t("care.records.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("care.records.subtitle")}</p>
        </div>

        {canRecord && (
          <Button onClick={() => setRecordDialogOpen(true)}>
            <Plus className="me-1.5 size-4" />
            {t("care.tasks.actions.record")}
          </Button>
        )}
      </div>

      {/* Records List */}
      <RecordsList
        key={refreshKey}
        selectedRecordId={search.recordId}
        onOpenRecordDialog={() => setRecordDialogOpen(true)}
      />

      {/* Record Care Dialog */}
      <RecordCareDialog
        open={recordDialogOpen}
        onOpenChange={setRecordDialogOpen}
        onSuccess={() => {
          setRefreshKey((k) => k + 1)
        }}
      />
    </div>
  )
}
