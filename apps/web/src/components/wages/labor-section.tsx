import { useEffect, useMemo, useState } from "react"
import { useRouteContext } from "@tanstack/react-router"
import { AlertCircle, Trash2, User, Users } from "lucide-react"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import {
  can,
  computePieceAmount,
  parseDZD,
  parseUserQuantity,
  splitTeam,
  type PayType,
} from "@workspace/domain"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { formatStockPrice } from "@/components/stock/quantity-format"
import {
  getActiveWageRules,
  getEmployees,
  type EmployeeListItemDto,
  type WageRuleDto,
} from "@/server/wages"

export type LaborTeamPayload = {
  mode: "team"
  employeeIds: string[]
  teamQty?: string
  teamAccepted?: string
}

export type LaborPerWorkerLinePayload = {
  employeeId: string
  qtyProduced: string
  qtyAccepted?: string
  bonusDzd?: string
}

export type LaborPerWorkerPayload = {
  mode: "per_worker"
  perWorker: LaborPerWorkerLinePayload[]
}

export type LaborPayload = LaborTeamPayload | LaborPerWorkerPayload

export type LaborSectionProps = {
  task: string
  defaultQtyHint?: string
  defaultQtyMilli?: bigint
  defaultAcceptedHint?: string
  defaultAcceptedMilli?: bigint
  fieldErrors?: Record<string, string>
  permissions?: readonly string[]
  onChange: (labor: LaborPayload | undefined) => void
}

type PerWorkerState = {
  employeeId: string
  qtyProduced: string
  qtyAccepted: string
  bonusDzd: string
}

export function LaborSection({
  task,
  defaultQtyHint,
  defaultQtyMilli,
  defaultAcceptedHint,
  defaultAcceptedMilli,
  fieldErrors = {},
  permissions,
  onChange,
}: LaborSectionProps) {
  const { t, locale } = useI18n()

  // Determine permissions
  const routeContext = useRouteContext({ strict: false }) as
    | { viewer?: { permissions?: string[] } }
    | undefined
  const effectivePermissions = permissions ?? routeContext?.viewer?.permissions ?? []
  const hasWagesView = can(effectivePermissions, "wages.view")

  const [activeEmployees, setActiveEmployees] = useState<EmployeeListItemDto[]>([])
  const [activeRules, setActiveRules] = useState<WageRuleDto[]>([])
  const [loading, setLoading] = useState(true)

  const [mode, setMode] = useState<"team" | "per_worker">("team")
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [teamQty, setTeamQty] = useState("")
  const [teamAccepted, setTeamAccepted] = useState("")
  const [perWorkerList, setPerWorkerList] = useState<PerWorkerState[]>([])

  // Load employees & rules
  useEffect(() => {
    let mounted = true
    async function load() {
      try {
        const empPromise = getEmployees({ data: { active: true } })
        const rulesPromise = hasWagesView ? getActiveWageRules() : Promise.resolve({ rules: [] })
        const [empRes, rulesRes] = await Promise.all([empPromise, rulesPromise])
        if (mounted) {
          setActiveEmployees(empRes.rows ?? [])
          setActiveRules(rulesRes.rules ?? [])
          setLoading(false)
        }
      } catch {
        if (mounted) setLoading(false)
      }
    }
    void load()
    return () => {
      mounted = false
    }
  }, [hasWagesView])

  const employeeMap = useMemo(() => {
    return new Map(activeEmployees.map((e) => [e.id, e]))
  }, [activeEmployees])

  const taskRule = useMemo(() => {
    return activeRules.find((r) => r.task === task && r.active) ?? null
  }, [activeRules, task])

  // Sync state to parent payload
  useEffect(() => {
    if (selectedIds.length === 0) {
      onChange(undefined)
      return
    }

    if (mode === "team") {
      const payload: LaborTeamPayload = {
        mode: "team",
        employeeIds: selectedIds,
        teamQty: teamQty.trim() !== "" ? teamQty.trim() : undefined,
        teamAccepted:
          task === "filling" && teamAccepted.trim() !== "" ? teamAccepted.trim() : undefined,
      }
      onChange(payload)
    } else {
      const payload: LaborPerWorkerPayload = {
        mode: "per_worker",
        perWorker: perWorkerList.map((w) => ({
          employeeId: w.employeeId,
          qtyProduced: w.qtyProduced.trim(),
          qtyAccepted:
            task === "filling" && w.qtyAccepted.trim() !== "" ? w.qtyAccepted.trim() : undefined,
          bonusDzd: w.bonusDzd.trim() !== "" ? w.bonusDzd.trim() : undefined,
        })),
      }
      onChange(payload)
    }
  }, [mode, selectedIds, teamQty, teamAccepted, perWorkerList, task, onChange])

  const addWorker = (id: string) => {
    if (!id || selectedIds.includes(id)) return
    setSelectedIds((prev) => [...prev, id])
    setPerWorkerList((prev) => [
      ...prev,
      {
        employeeId: id,
        qtyProduced: "",
        qtyAccepted: "",
        bonusDzd: "",
      },
    ])
  }

  const removeWorker = (id: string) => {
    setSelectedIds((prev) => prev.filter((i) => i !== id))
    setPerWorkerList((prev) => prev.filter((w) => w.employeeId !== id))
  }

  const updateWorkerLine = (id: string, patch: Partial<PerWorkerState>) => {
    setPerWorkerList((prev) =>
      prev.map((line) => (line.employeeId === id ? { ...line, ...patch } : line))
    )
  }

  // Live estimate for team mode
  const teamEstimates = useMemo(() => {
    if (!hasWagesView || !taskRule || selectedIds.length === 0) return null

    let totalMilli: bigint | null = null
    if (teamQty.trim() !== "") {
      try {
        totalMilli = parseUserQuantity(teamQty.trim(), 3)
      } catch {
        // ignore parsing error during typing
      }
    } else if (defaultQtyMilli !== undefined) {
      totalMilli = defaultQtyMilli
    }

    let acceptedMilli: bigint | null = null
    if (task === "filling") {
      if (teamAccepted.trim() !== "") {
        try {
          acceptedMilli = parseUserQuantity(teamAccepted.trim(), 3)
        } catch {
          // ignore
        }
      } else if (defaultAcceptedMilli !== undefined) {
        acceptedMilli = defaultAcceptedMilli
      }
    }

    if (totalMilli === null || totalMilli < 0n) return null

    try {
      const producedShares = splitTeam(totalMilli, selectedIds.length)
      const acceptedShares =
        acceptedMilli !== null && acceptedMilli >= 0n
          ? splitTeam(acceptedMilli, selectedIds.length)
          : null

      const map = new Map<string, string | null>()
      for (let i = 0; i < selectedIds.length; i++) {
        const empId = selectedIds[i]
        const emp = empId ? employeeMap.get(empId) : undefined
        if (!empId || emp?.payType !== "piece") {
          if (empId) map.set(empId, null)
          continue
        }
        const prod = producedShares[i]
        if (prod === undefined) continue
        const acc = acceptedShares ? (acceptedShares[i] ?? null) : null
        const amt = computePieceAmount(
          {
            basis: taskRule.basis,
            rateCentimes: taskRule.rate ? BigInt(taskRule.rate) : undefined,
            payOn: taskRule.payOn,
            minDailyCentimes: taskRule.minDaily ? BigInt(taskRule.minDaily) : undefined,
          },
          prod,
          acc,
          0n
        )
        map.set(empId, formatStockPrice(amt, locale))
      }
      return map
    } catch {
      return null
    }
  }, [
    hasWagesView,
    taskRule,
    selectedIds,
    teamQty,
    teamAccepted,
    defaultQtyMilli,
    defaultAcceptedMilli,
    employeeMap,
    locale,
    task,
  ])

  // Helper for per-worker live estimate
  const getWorkerEstimate = (w: PerWorkerState) => {
    if (!hasWagesView || !taskRule) return null
    const emp = employeeMap.get(w.employeeId)
    if (emp?.payType !== "piece") return null

    try {
      const prod = parseUserQuantity(w.qtyProduced.trim(), 3)
      const acc =
        task === "filling" && w.qtyAccepted.trim() !== ""
          ? parseUserQuantity(w.qtyAccepted.trim(), 3)
          : null
      const bonus = w.bonusDzd.trim() !== "" ? parseDZD(w.bonusDzd.trim()) : 0n

      const amt = computePieceAmount(
        {
          basis: taskRule.basis,
          rateCentimes: taskRule.rate ? BigInt(taskRule.rate) : undefined,
          payOn: taskRule.payOn,
          minDailyCentimes: taskRule.minDaily ? BigInt(taskRule.minDaily) : undefined,
        },
        prod,
        acc,
        bonus
      )
      return formatStockPrice(amt, locale)
    } catch {
      return null
    }
  }

  const getPayTypeBadge = (payType: PayType | null | undefined) => {
    switch (payType) {
      case "piece":
        return <Badge variant="secondary">{t("wages.payTypes.piece")}</Badge>
      case "contract":
        return <Badge variant="outline">{t("wages.payTypes.contract")}</Badge>
      case "monthly":
        return <Badge variant="outline">{t("wages.payTypes.monthly")}</Badge>
      default:
        return <Badge variant="outline">—</Badge>
    }
  }

  const getErrorForField = (field: string): string | undefined => {
    return (
      fieldErrors[field] ??
      fieldErrors[`labor.${field}`] ??
      fieldErrors[`labor.${field}.0`]
    )
  }

  const laborMainError = fieldErrors.labor ?? fieldErrors["labor.workers"] ?? fieldErrors.workers

  return (
    <Card className="p-5 space-y-4 border-dashed">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b pb-3">
        <div>
          <h2 className="text-base font-semibold flex items-center gap-2">
            <Users className="size-4 text-primary" />
            {t("wages.laborSection.title")}
          </h2>
          <p className="text-xs text-muted-foreground">
            {t("wages.laborSection.subtitle")}
          </p>
        </div>

        {/* Mode selector */}
        <div className="flex items-center gap-1 bg-muted p-1 rounded-lg text-xs self-start sm:self-auto">
          <Button
            type="button"
            size="sm"
            variant={mode === "team" ? "default" : "ghost"}
            className="h-7 text-xs px-2.5"
            onClick={() => setMode("team")}
          >
            <Users className="me-1.5 size-3.5" />
            {t("wages.laborSection.modeTeam")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={mode === "per_worker" ? "default" : "ghost"}
            className="h-7 text-xs px-2.5"
            onClick={() => setMode("per_worker")}
          >
            <User className="me-1.5 size-3.5" />
            {t("wages.laborSection.modePerWorker")}
          </Button>
        </div>
      </div>

      {laborMainError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-2.5 text-xs text-destructive"
        >
          <AlertCircle className="size-4 shrink-0" />
          <span>{t(laborMainError as MessageKey)}</span>
        </div>
      )}

      {/* Worker selection */}
      <div className="space-y-2">
        <div className="flex flex-col sm:flex-row gap-2">
          <Select
            value=""
            onValueChange={(val) => {
              if (val) addWorker(val)
            }}
            disabled={loading}
          >
            <SelectTrigger className="sm:max-w-xs">
              <SelectValue placeholder={t("wages.laborSection.selectPlaceholder")} />
            </SelectTrigger>
            <SelectContent>
              {activeEmployees
                .filter((e) => !selectedIds.includes(e.id))
                .map((e) => (
                  <SelectItem key={e.id} value={e.id}>
                    <div className="flex items-center gap-2">
                      <span>{e.name}</span>
                      <span className="text-xs text-muted-foreground">
                        ({e.payType ? t(`wages.payTypes.${e.payType}` as MessageKey) : "—"})
                      </span>
                    </div>
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>

          {selectedIds.length > 0 && (
            <p className="text-xs text-muted-foreground self-center">
              {t("wages.labor.approveSelected", { count: selectedIds.length })}
            </p>
          )}
        </div>
        {getErrorForField("employeeIds") && (
          <p className="text-xs text-destructive">
            {t(getErrorForField("employeeIds") as MessageKey)}
          </p>
        )}
      </div>

      {/* Selected Workers Content */}
      {selectedIds.length > 0 && (
        <div className="space-y-4 pt-1">
          {mode === "team" ? (
            <div className="space-y-4">
              {/* Team Quantities */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 bg-muted/20 rounded-lg border">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="team-qty" className="text-xs">
                      {t("wages.laborSection.teamQty")}
                    </Label>
                    {defaultQtyHint && (
                      <span className="text-xs text-muted-foreground">
                        {t("wages.laborSection.teamQtyHint", { qty: defaultQtyHint })}
                      </span>
                    )}
                  </div>
                  <Input
                    id="team-qty"
                    placeholder={defaultQtyHint ?? "ex. 1200"}
                    value={teamQty}
                    onChange={(e) => setTeamQty(e.target.value)}
                    aria-invalid={Boolean(getErrorForField("teamQty"))}
                  />
                  {getErrorForField("teamQty") && (
                    <p className="text-xs text-destructive">
                      {t(getErrorForField("teamQty") as MessageKey)}
                    </p>
                  )}
                </div>

                {task === "filling" && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="team-accepted" className="text-xs">
                        {t("wages.laborSection.teamAccepted")}
                      </Label>
                      {defaultAcceptedHint && (
                        <span className="text-xs text-muted-foreground">
                          {t("wages.laborSection.teamAcceptedHint", { qty: defaultAcceptedHint })}
                        </span>
                      )}
                    </div>
                    <Input
                      id="team-accepted"
                      placeholder={defaultAcceptedHint ?? "ex. 1000"}
                      value={teamAccepted}
                      onChange={(e) => setTeamAccepted(e.target.value)}
                      aria-invalid={Boolean(getErrorForField("teamAccepted"))}
                    />
                    {getErrorForField("teamAccepted") && (
                      <p className="text-xs text-destructive">
                        {t(getErrorForField("teamAccepted") as MessageKey)}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Workers chips in team */}
              <div className="space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                  {selectedIds.map((id) => {
                    const emp = employeeMap.get(id)
                    const isPiece = emp?.payType === "piece"
                    const estimate = teamEstimates?.get(id)

                    return (
                      <div
                        key={id}
                        className="flex items-center justify-between p-2.5 rounded-lg border bg-card text-xs gap-2"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-1.5 font-medium truncate">
                            <span className="truncate">{emp?.name ?? id}</span>
                            {getPayTypeBadge(emp?.payType)}
                          </div>
                          {!isPiece ? (
                            <span className="text-xs text-muted-foreground block">
                              {t("wages.laborSection.unpaidNotice")}
                            </span>
                          ) : estimate ? (
                            <span className="text-xs text-emerald-600 dark:text-emerald-400 font-mono block">
                              {t("wages.laborSection.estimatedWages", { amount: estimate })}
                            </span>
                          ) : null}
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-7 text-muted-foreground hover:text-destructive shrink-0"
                          onClick={() => removeWorker(id)}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    )
                  })}
                </div>
              </div>
            </div>
          ) : (
            /* Per-Worker Mode */
            <div className="space-y-3">
              {perWorkerList.map((w, idx) => {
                const emp = employeeMap.get(w.employeeId)
                const isPiece = emp?.payType === "piece"
                const estimate = getWorkerEstimate(w)
                const workerErr =
                  getErrorForField(`perWorker.${idx}.qtyProduced`) ??
                  getErrorForField(`workers.${idx}.qtyProduced`)

                return (
                  <div
                    key={w.employeeId}
                    className="p-3 rounded-lg border bg-muted/20 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-sm">{emp?.name ?? w.employeeId}</span>
                        {getPayTypeBadge(emp?.payType)}
                        {!isPiece && (
                          <span className="text-xs text-muted-foreground">
                            {t("wages.laborSection.unpaidNotice")}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        {isPiece && estimate && (
                          <span className="text-xs text-emerald-600 dark:text-emerald-400 font-mono">
                            {t("wages.laborSection.estimatedWages", { amount: estimate })}
                          </span>
                        )}
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-7 text-muted-foreground hover:text-destructive"
                          onClick={() => removeWorker(w.employeeId)}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                      <div className="space-y-1">
                        <Label className="text-xs">
                          {t("wages.laborSection.produced")}
                          <span className="text-destructive"> *</span>
                        </Label>
                        <Input
                          placeholder="ex. 300"
                          value={w.qtyProduced}
                          onChange={(e) => updateWorkerLine(w.employeeId, { qtyProduced: e.target.value })}
                          aria-invalid={Boolean(workerErr)}
                        />
                        {workerErr && (
                          <p className="text-xs text-destructive">{t(workerErr as MessageKey)}</p>
                        )}
                      </div>

                      {task === "filling" && (
                        <div className="space-y-1">
                          <Label className="text-xs">{t("wages.laborSection.accepted")}</Label>
                          <Input
                            placeholder="ex. 290"
                            value={w.qtyAccepted}
                            onChange={(e) => updateWorkerLine(w.employeeId, { qtyAccepted: e.target.value })}
                          />
                        </div>
                      )}

                      <div className="space-y-1">
                        <Label className="text-xs">{t("wages.laborSection.workerBonus")}</Label>
                        <Input
                          placeholder="ex. 500"
                          value={w.bonusDzd}
                          onChange={(e) => updateWorkerLine(w.employeeId, { bonusDzd: e.target.value })}
                        />
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}
    </Card>
  )
}
