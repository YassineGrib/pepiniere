import { useState } from "react"
import { CalendarCheck, Plus, Sparkles } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import { can } from "@workspace/domain"
import { useI18n } from "@workspace/i18n/react"

import { TaskList } from "./task-list"
import { RecordsList } from "./records-list"
import { RecordCareDialog } from "./record-care-dialog"
import type { CareStepType } from "@workspace/domain"
import type { CareTaskDetailDto } from "@/server/care"

export function BatchCareSection({
  batchId,
  batchNumber,
  status,
  permissions = [],
}: {
  batchId: string
  batchNumber: string
  status?: string
  permissions?: readonly string[]
}) {
  const { t } = useI18n()

  const canRecord = can(permissions, "care.record")
  const isGrowing = status === "growing"

  const [recordDialogOpen, setRecordDialogOpen] = useState(false)
  const [initialTaskId, setInitialTaskId] = useState<string | undefined>()
  const [initialType, setInitialType] = useState<CareStepType | undefined>()
  const [refreshKey, setRefreshKey] = useState(0)

  const handleOpenRecordForTask = (task: CareTaskDetailDto) => {
    setInitialTaskId(task.id)
    setInitialType(task.type)
    setRecordDialogOpen(true)
  }

  const handleOpenFreeRecord = () => {
    setInitialTaskId(undefined)
    setInitialType(undefined)
    setRecordDialogOpen(true)
  }

  return (
    <div className="space-y-6">
      {/* Top Banner / Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b pb-4">
        <div>
          <h2 className="text-lg font-bold tracking-tight">
            {t("care.batchTab.title")} — {batchNumber}
          </h2>
          <p className="text-xs text-muted-foreground">{t("care.batchTab.subtitle")}</p>
        </div>

        {canRecord && (
          <div className="flex flex-col sm:items-end gap-1">
            <Button size="sm" onClick={handleOpenFreeRecord} disabled={!isGrowing}>
              <Plus className="me-1.5 size-4" />
              {t("care.batchTab.recordCare")}
            </Button>
            {!isGrowing && (
              <p className="text-[11px] text-muted-foreground">
                {t("care.batchTab.notGrowing")}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Section 1: Tasks of this batch */}
      <div className="space-y-3">
        <h3 className="text-sm font-semibold flex items-center gap-2">
          <CalendarCheck className="size-4 text-primary" />
          <span>{t("care.batchTab.tasksTitle")}</span>
        </h3>
        <TaskList
          key={`tasks-${refreshKey}`}
          batchId={batchId}
          permissions={permissions}
          onOpenRecord={isGrowing ? handleOpenRecordForTask : undefined}
        />
      </div>

      {/* Section 2: Care Records covering this batch */}
      <div className="space-y-3 pt-4 border-t">
        <h3 className="text-sm font-semibold flex items-center gap-2">
          <Sparkles className="size-4 text-emerald-600" />
          <span>{t("care.batchTab.recordsTitle")}</span>
        </h3>
        <RecordsList key={`records-${refreshKey}`} batchId={batchId} />
      </div>

      {/* Record Care Dialog */}
      <RecordCareDialog
        open={recordDialogOpen}
        onOpenChange={setRecordDialogOpen}
        initialBatchId={isGrowing ? batchId : undefined}
        initialTaskId={initialTaskId}
        initialType={initialType}
        onSuccess={() => {
          setRefreshKey((k) => k + 1)
        }}
      />
    </div>
  )
}
