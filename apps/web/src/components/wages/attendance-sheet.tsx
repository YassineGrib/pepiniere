import { useCallback, useEffect, useState } from "react"
import { AlertCircle, Check, CheckCircle2, Lock, RotateCcw, Save, Users } from "lucide-react"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"
import { can, todayInAlgeria  } from "@workspace/domain"
import type {AttendanceStatus} from "@workspace/domain";
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { callAction, rejectionKey } from "@/lib/call-action"
import {
  getAttendanceSheetFn,
  setAttendanceFn
  
} from "@/server/wages"
import type {AttendanceSheetItemDto} from "@/server/wages";

export function AttendanceSheet({
  permissions = [],
}: {
  permissions?: readonly string[]
}) {
  const { t } = useI18n()
  const canRecord = can(permissions, "wages.record")
  const today = todayInAlgeria()

  const [date, setDate] = useState(today)
  const [rows, setRows] = useState<AttendanceSheetItemDto[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<MessageKey | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveSuccess, setSaveSuccess] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  const fetchSheet = useCallback((selectedDate: string) => {
    setLoading(true)
    setLoadError(null)
    setSaveSuccess(false)
    setSaveError(null)

    getAttendanceSheetFn({ data: { date: selectedDate } })
      .then((res) => {
        setRows(res.sheet.rows)
        setLoading(false)
      })
      .catch((err) => {
        setLoadError(rejectionKey(err))
        setLoading(false)
      })
  }, [])

  useEffect(() => {
    fetchSheet(date)
  }, [date, fetchSheet])

  const handleStatusChange = (employeeId: string, status: AttendanceStatus) => {
    setSaveSuccess(false)
    setSaveError(null)
    setRows((prev) =>
      prev.map((r) => (r.employeeId === employeeId ? { ...r, status } : r))
    )
  }

  const handleAllPresent = () => {
    setSaveSuccess(false)
    setSaveError(null)
    setRows((prev) =>
      prev.map((r) => (r.monthClosed ? r : { ...r, status: "present" }))
    )
  }

  const handleSave = async () => {
    const openRows = rows.filter((r) => !r.monthClosed)
    if (openRows.length === 0) return

    setSaving(true)
    setSaveSuccess(false)
    setSaveError(null)

    const result = await callAction(() =>
      setAttendanceFn({
        data: {
          date,
          rows: openRows.map((r) => ({
            employeeId: r.employeeId,
            status: r.status,
          })),
        },
      })
    )

    setSaving(false)

    if (result.ok) {
      setRows(result.data.rows)
      setSaveSuccess(true)
    } else {
      setSaveError(t(result.error.key as MessageKey, result.error.params))
    }
  }

  if (loadError === "errors.permission") {
    return (
      <Card className="flex flex-col items-center justify-center p-8 text-center space-y-3">
        <div className="flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <Lock className="size-6" />
        </div>
        <h3 className="text-lg font-semibold">{t("stock.noAccess")}</h3>
        <p className="text-sm text-muted-foreground max-w-md">
          {t("stock.noAccessDescription")}
        </p>
      </Card>
    )
  }

  if (loadError) {
    return (
      <Card className="flex flex-col items-center justify-center p-8 text-center space-y-3">
        <div className="flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <AlertCircle className="size-6" />
        </div>
        <h3 className="text-lg font-semibold">{t("wages.errorTitle")}</h3>
        <p className="text-sm text-muted-foreground">{t(loadError)}</p>
        <Button onClick={() => fetchSheet(date)} variant="outline" className="gap-2">
          <RotateCcw className="size-4" />
          {t("stock.actions.retry")}
        </Button>
      </Card>
    )
  }

  const allClosed = rows.length > 0 && rows.every((r) => r.monthClosed)

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">{t("wages.attendance.title")}</h2>
          <p className="text-sm text-muted-foreground">{t("wages.attendance.subtitle")}</p>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <Label htmlFor="attendanceDate" className="text-sm shrink-0">
              {t("wages.attendance.date")}:
            </Label>
            <Input
              id="attendanceDate"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-auto"
            />
          </div>

          {canRecord && (
            <Button
              onClick={handleAllPresent}
              variant="outline"
              disabled={loading || allClosed || rows.length === 0}
              className="gap-2 shrink-0"
            >
              <Check className="size-4" />
              {t("wages.attendance.allPresent")}
            </Button>
          )}
        </div>
      </div>

      {allClosed && (
        <div
          role="note"
          className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-400"
        >
          <Lock className="size-4 shrink-0 mt-0.5" />
          <span>{t("wages.attendance.readOnlyNotice")}</span>
        </div>
      )}

      {saveSuccess && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-400"
        >
          <CheckCircle2 className="size-4 shrink-0" />
          <span>{t("wages.attendance.saved")}</span>
        </div>
      )}

      {saveError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
        >
          <AlertCircle className="size-4 shrink-0 mt-0.5" />
          <span>{saveError}</span>
        </div>
      )}

      <Card className="p-4 space-y-4">
        {loading ? (
          <div className="space-y-2 py-4">
            <div className="h-12 animate-pulse rounded bg-muted/40" />
            <div className="h-12 animate-pulse rounded bg-muted/40" />
            <div className="h-12 animate-pulse rounded bg-muted/40" />
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-8 text-center space-y-2">
            <Users className="size-8 text-muted-foreground/50" />
            <p className="text-sm text-muted-foreground">{t("wages.attendance.empty")}</p>
          </div>
        ) : (
          <div className="rounded-md border overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-1/3">{t("wages.attendance.worker")}</TableHead>
                  <TableHead className="w-1/3">{t("wages.attendance.status")}</TableHead>
                  <TableHead className="text-right rtl:text-left">{t("wages.workers.columns.status")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.employeeId}>
                    <TableCell className="font-medium text-base">
                      {row.employeeName}
                    </TableCell>

                    <TableCell>
                      {/* 3-way toggle button group */}
                      <div className="inline-flex rounded-md border p-1 bg-muted/30 gap-1">
                        <Button
                          type="button"
                          size="sm"
                          variant={row.status === "present" ? "default" : "ghost"}
                          className={
                            row.status === "present"
                              ? "bg-emerald-600 hover:bg-emerald-700 text-white font-medium shadow-none h-8 px-3"
                              : "h-8 px-3"
                          }
                          disabled={!canRecord || row.monthClosed || saving}
                          onClick={() => handleStatusChange(row.employeeId, "present")}
                        >
                          {t("wages.attendanceStatuses.present")}
                        </Button>

                        <Button
                          type="button"
                          size="sm"
                          variant={row.status === "half_absent" ? "default" : "ghost"}
                          className={
                            row.status === "half_absent"
                              ? "bg-amber-600 hover:bg-amber-700 text-white font-medium shadow-none h-8 px-3"
                              : "h-8 px-3"
                          }
                          disabled={!canRecord || row.monthClosed || saving}
                          onClick={() => handleStatusChange(row.employeeId, "half_absent")}
                        >
                          {t("wages.attendanceStatuses.half_absent")}
                        </Button>

                        <Button
                          type="button"
                          size="sm"
                          variant={row.status === "absent" ? "default" : "ghost"}
                          className={
                            row.status === "absent"
                              ? "bg-destructive hover:bg-destructive text-white font-medium shadow-none h-8 px-3"
                              : "h-8 px-3"
                          }
                          disabled={!canRecord || row.monthClosed || saving}
                          onClick={() => handleStatusChange(row.employeeId, "absent")}
                        >
                          {t("wages.attendanceStatuses.absent")}
                        </Button>
                      </div>
                    </TableCell>

                    <TableCell className="text-right rtl:text-left">
                      {row.monthClosed ? (
                        <Badge variant="outline" className="border-amber-500/30 text-amber-600">
                          <Lock className="size-3 mr-1 rtl:mr-0 rtl:ml-1 inline" />
                          {t("wages.attendance.readOnly")}
                        </Badge>
                      ) : (
                        <Badge variant="secondary" className="bg-emerald-500/10 text-emerald-600">
                          {t("wages.payrollStatuses.open")}
                        </Badge>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}

        {canRecord && rows.length > 0 && !allClosed && (
          <div className="flex justify-end pt-2">
            <Button
              onClick={handleSave}
              disabled={saving || loading}
              className="gap-2"
            >
              <Save className="size-4" />
              {saving ? t("wages.attendance.saving") : t("wages.attendance.save")}
            </Button>
          </div>
        )}
      </Card>
    </div>
  )
}
