import { useCallback, useEffect, useState } from "react"
import { AlertCircle, AlertTriangle, ArrowRight, CheckCircle2, RotateCcw } from "lucide-react"
import { Link } from "@tanstack/react-router"

import { Card, CardContent, CardHeader, CardTitle } from "@workspace/ui/components/card"
import { Button, buttonVariants } from "@workspace/ui/components/button"
import { Badge } from "@workspace/ui/components/badge"
import { todayInAlgeria } from "@workspace/domain"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { listCareTasksFn  } from "@/server/care"
import type {CareTaskDetailDto} from "@/server/care";

function calculateDaysLate(dueDate: string, today: string): number {
  const t1 = new Date(`${dueDate}T00:00:00Z`).getTime()
  const t2 = new Date(`${today}T00:00:00Z`).getTime()
  const diffDays = Math.floor((t2 - t1) / (1000 * 60 * 60 * 24))
  return diffDays > 0 ? diffDays : 0
}

export function LateCareCard() {
  const { t, locale } = useI18n()
  const [tasks, setTasks] = useState<CareTaskDetailDto[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<MessageKey | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await listCareTasksFn({
        data: {
          view: "late",
        },
      })
      // Sort oldest due date first (most late)
      const sorted = [...res.tasks].sort((a, b) => a.dueDate.localeCompare(b.dueDate))
      setTasks(sorted)
    } catch (err) {
      setError(err instanceof Error ? (err.message as MessageKey) : "errors.unexpected")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const today = todayInAlgeria()
  const topTasks = tasks.slice(0, 5)

  if (loading) {
    return (
      <Card className="min-h-[220px] flex items-center justify-center p-6">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <span className="size-4 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-foreground" />
          <span>{t("care.tasks.actions.refresh")}...</span>
        </div>
      </Card>
    )
  }

  if (error) {
    return (
      <Card className="min-h-[220px] flex flex-col items-center justify-center p-6 text-center space-y-3">
        <div className="flex size-10 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <AlertCircle className="size-5" />
        </div>
        <p className="text-sm text-destructive">{t(error)}</p>
        <Button variant="outline" size="sm" onClick={() => void load()}>
          <RotateCcw className="me-1.5 size-3.5" />
          {t("care.tasks.actions.refresh")}
        </Button>
      </Card>
    )
  }

  return (
    <Card className="flex flex-col justify-between">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <CardTitle className="text-sm font-semibold flex items-center gap-2">
            <AlertTriangle className="size-4 text-destructive" />
            <span>{t("care.dashboard.title")}</span>
          </CardTitle>
          {tasks.length > 0 && (
            <Badge variant="destructive" className="font-mono text-xs">
              {tasks.length}
            </Badge>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-3">
        {tasks.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-6 text-center text-muted-foreground space-y-2">
            <CheckCircle2 className="size-8 text-emerald-500/80" />
            <p className="text-sm font-medium">{t("care.dashboard.empty")}</p>
          </div>
        ) : (
          <div className="space-y-2">
            {topTasks.map((task) => {
              const daysLate = calculateDaysLate(task.dueDate, today)
              return (
                <div
                  key={task.id}
                  className="flex items-center justify-between p-2 rounded-lg border bg-card hover:bg-muted/50 transition-colors text-xs"
                >
                  <div className="space-y-0.5 truncate pe-2">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono font-bold">{task.batchNumber}</span>
                      <Badge variant="secondary" className="text-[10px] py-0">
                        {t(`care.types.${task.type}` as MessageKey)}
                      </Badge>
                    </div>
                    <span className="text-[11px] text-muted-foreground truncate block">
                      {locale === "ar" ? task.speciesNameAr : task.speciesNameFr} • {task.programName}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <Badge variant="destructive" className="text-[10px] font-mono">
                      {t("care.dashboard.daysLate", { days: daysLate })}
                    </Badge>
                  </div>
                </div>
              )
            })}
          </div>
        )}

        {tasks.length > 0 && (
          <div className="border-t pt-2 flex justify-end">
            <Link
              to="/care"
              search={{ view: "late" }}
              className={buttonVariants({ variant: "ghost", size: "sm", className: "text-xs" })}
            >
              <span>
                {tasks.length === 1
                  ? t("care.dashboard.viewAllOne", { count: 1 })
                  : t("care.dashboard.viewAllOther", { count: tasks.length })}
              </span>
              <ArrowRight className="ms-1.5 size-3.5" />
            </Link>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
