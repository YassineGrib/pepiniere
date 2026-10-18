import { useEffect, useState } from "react"
import { useRouteContext } from "@tanstack/react-router"
import { Coins, Factory, Hash, Package, ShieldCheck, ShoppingCart, Users  } from "lucide-react"
import type {LucideIcon} from "lucide-react";

import { Card } from "@workspace/ui/components/card"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@workspace/ui/components/select"
import { Switch } from "@workspace/ui/components/switch"
import { Textarea } from "@workspace/ui/components/textarea"
import { parseDZD    } from "@workspace/domain"
import type {Policies, PolicyKey, StampDutyPolicy} from "@workspace/domain";
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { callAction, rejectionKey } from "@/lib/call-action"
import { getPolicies, savePolicy } from "@/server/settings"

/** UI description of each policy control. Values mirror POLICY_DEFINITIONS (spec §5.2). */
type Control =
  | { kind: "select"; options: readonly string[] }
  | { kind: "switch" }
  | { kind: "countMethod" }
  | { kind: "pattern" }
  | { kind: "tvaRate" }
  | { kind: "stampDuty" }
  | { kind: "headerText" }

const CONTROLS: Record<PolicyKey, Control> = {
  "costing.valuation": { kind: "select", options: ["weighted_average", "fifo"] },
  "costing.include_transport_in_material": { kind: "switch" },
  "costing.overhead_allocation": { kind: "select", options: ["per_sachet", "per_batch_days", "none"] },
  "stock.allow_negative": { kind: "select", options: ["false", "with_permission"] },
  "production.over_consumption": { kind: "select", options: ["needs_approval", "allow", "block"] },
  "production.base_unit_of_output": { kind: "select", options: ["healthy_seedling", "sown_sachet", "ready_seedling"] },
  "wages.pay_period": { kind: "select", options: ["weekly", "daily", "monthly"] },
  "wages.require_supervisor_approval": { kind: "switch" },
  "wages.daily_rate_divisor": { kind: "select", options: ["fixed_30", "calendar_days"] },
  "quality.count_method": { kind: "countMethod" },
  "sales.reserve_on": { kind: "select", options: ["confirmation", "manual"] },
  "sales.returns_go_to": { kind: "select", options: ["quality_review", "stock"] },
  "sales.tva_rate_bp": { kind: "tvaRate" },
  "sales.stamp_duty": { kind: "stampDuty" },
  "sales.invoice_header": { kind: "headerText" },
  "numbering.batch_format": { kind: "pattern" },
  "numbering.purchase_format": { kind: "pattern" },
  "numbering.order_format": { kind: "pattern" },
  "numbering.delivery_format": { kind: "pattern" },
  "numbering.invoice_format": { kind: "pattern" },
  "locale.default_language": { kind: "select", options: ["ar", "fr"] },
  "display.weight_unit": { kind: "select", options: ["ton", "kg"] },
}

const GROUPS: { key: MessageKey; icon: LucideIcon; policies: PolicyKey[] }[] = [
  {
    key: "settings.policyGroups.costing",
    icon: Coins,
    policies: ["costing.valuation", "costing.include_transport_in_material", "costing.overhead_allocation"],
  },
  { key: "settings.policyGroups.stock", icon: Package, policies: ["stock.allow_negative"] },
  {
    key: "settings.policyGroups.production",
    icon: Factory,
    policies: ["production.over_consumption", "production.base_unit_of_output"],
  },
  { key: "settings.policyGroups.wages", icon: Users, policies: ["wages.pay_period", "wages.require_supervisor_approval", "wages.daily_rate_divisor"] },
  { key: "settings.policyGroups.quality", icon: ShieldCheck, policies: ["quality.count_method"] },
  {
    key: "settings.policyGroups.sales",
    icon: ShoppingCart,
    policies: [
      "sales.reserve_on",
      "sales.returns_go_to",
      "sales.tva_rate_bp",
      "sales.stamp_duty",
      "sales.invoice_header",
    ],
  },
  {
    key: "settings.policyGroups.general",
    icon: Hash,
    policies: [
      "numbering.batch_format",
      "numbering.purchase_format",
      "numbering.order_format",
      "numbering.delivery_format",
      "numbering.invoice_format",
      "locale.default_language",
      "display.weight_unit",
    ],
  },
]

/** `stock.allow_negative` stores the literal false; selects need strings. */
const toOption = (value: unknown) => String(value)
const fromOption = (key: PolicyKey, option: string): unknown =>
  key === "stock.allow_negative" && option === "false" ? false : option

type Status = { key: PolicyKey; state: "saving" | "saved" | "error"; message?: MessageKey } | null

export function PoliciesSettings() {
  const { t } = useI18n()
  const { viewer } = useRouteContext({ from: "/_admin" })
  const canEdit = viewer.permissions.includes("settings.manage")
  const [policies, setPolicies] = useState<Policies | null>(null)
  const [status, setStatus] = useState<Status>(null)
  const [loadError, setLoadError] = useState<MessageKey | null>(null)

  useEffect(() => {
    getPolicies()
      .then(setPolicies)
      .catch((error: unknown) => setLoadError(rejectionKey(error)))
  }, [])

  const save = async (key: PolicyKey, value: unknown) => {
    setStatus({ key, state: "saving" })
    const result = await callAction(() => savePolicy({ data: { key, value } }))
    if (result.ok) {
      setPolicies(result.data)
      setStatus({ key, state: "saved" })
    } else {
      setStatus({ key, state: "error", message: result.error.key as MessageKey })
    }
  }

  const label = (key: PolicyKey, suffix: "label" | "help") => t(`settings.policies.${key}.${suffix}` as MessageKey)
  const optionLabel = (key: PolicyKey, option: string) => t(`settings.policies.${key}.options.${option}` as MessageKey)

  if (loadError) return <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{t(loadError)}</p>
  if (!policies) return <div className="h-40 animate-pulse rounded-xl border bg-muted/30" />

  return (
    <div className="space-y-4">
      {!canEdit && <p className="rounded-lg border bg-muted/40 p-3 text-sm text-muted-foreground">{t("settings.readOnly")}</p>}

      {GROUPS.map(({ key: groupKey, icon: Icon, policies: keys }) => (
        <Card key={groupKey} className="gap-0 border py-0 shadow-xs ring-0">
          <div className="flex items-center gap-3 border-b p-5">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-muted/50 text-muted-foreground">
              <Icon className="size-4" />
            </div>
            <h3 className="text-base font-semibold leading-tight">{t(groupKey)}</h3>
          </div>

          <div className="divide-y">
            {keys.map((key) => {
              const control = CONTROLS[key]
              const value = policies[key]
              const id = `policy-${key}`
              const keyStatus = status?.key === key ? status : null
              return (
                <div key={key} className="flex flex-col gap-3 p-5 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <Label htmlFor={id}>{label(key, "label")}</Label>
                    <p className="text-xs text-muted-foreground">{label(key, "help")}</p>
                    {keyStatus && (
                      <p
                        role="status"
                        className={`text-xs ${keyStatus.state === "error" ? "text-destructive" : "text-muted-foreground"}`}
                      >
                        {keyStatus.state === "saving"
                          ? t("settings.saving")
                          : keyStatus.state === "saved"
                            ? t("settings.saved")
                            : t(keyStatus.message ?? "errors.unexpected")}
                      </p>
                    )}
                  </div>

                  <div className="w-full shrink-0 sm:w-64">
                    {control.kind === "switch" && (
                      <Switch
                        id={id}
                        checked={value === true}
                        disabled={!canEdit}
                        onCheckedChange={(checked) => void save(key, checked)}
                      />
                    )}

                    {control.kind === "select" && (
                      <Select
                        value={toOption(value)}
                        items={control.options.map((option) => ({ value: option, label: optionLabel(key, option) }))}
                        disabled={!canEdit}
                        onValueChange={(option) => option !== null && void save(key, fromOption(key, String(option)))}
                      >
                        <SelectTrigger id={id} className="w-full">
                          <SelectValue>
                            {optionLabel(key, toOption(value))}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          {control.options.map((option) => (
                            <SelectItem key={option} value={option}>
                              {optionLabel(key, option)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}

                    {control.kind === "countMethod" && (
                      <CountMethodControl
                        id={id}
                        value={policies["quality.count_method"]}
                        disabled={!canEdit}
                        onSave={(next) => void save(key, next)}
                      />
                    )}

                    {control.kind === "pattern" && (
                      <PatternControl
                        id={id}
                        value={String(value)}
                        disabled={!canEdit}
                        onSave={(next) => void save(key, next)}
                      />
                    )}

                    {control.kind === "tvaRate" && (
                      <TvaRateControl
                        id={id}
                        value={policies["sales.tva_rate_bp"]}
                        disabled={!canEdit}
                        onSave={(next) => void save(key, next)}
                      />
                    )}

                    {control.kind === "stampDuty" && (
                      <StampDutyControl
                        id={id}
                        value={policies["sales.stamp_duty"]}
                        disabled={!canEdit}
                        onSave={(next) => void save(key, next)}
                      />
                    )}

                    {control.kind === "headerText" && (
                      <HeaderTextControl
                        id={id}
                        value={policies["sales.invoice_header"]}
                        disabled={!canEdit}
                        onSave={(next) => void save(key, next)}
                      />
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </Card>
      ))}
    </div>
  )
}

function CountMethodControl({
  id,
  value,
  disabled,
  onSave,
}: {
  id: string
  value: Policies["quality.count_method"]
  disabled: boolean
  onSave: (value: Policies["quality.count_method"]) => void
}) {
  const { t } = useI18n()
  const [pct, setPct] = useState(value.method === "sample" ? String(value.samplePct) : "10")
  const options = ["full", "sample"] as const
  const optionLabel = (option: string) => t(`settings.policies.quality.count_method.options.${option}` as MessageKey)

  return (
    <div className="space-y-2">
      <Select
        value={value.method}
        items={options.map((option) => ({ value: option, label: optionLabel(option) }))}
        disabled={disabled}
        onValueChange={(method) =>
          onSave(method === "sample" ? { method: "sample", samplePct: Number(pct) || 10 } : { method: "full" })
        }
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue>
            {optionLabel(value.method)}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option} value={option}>
              {optionLabel(option)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {value.method === "sample" && (
        <div className="space-y-1">
          <Label htmlFor={`${id}-pct`} className="text-xs">
            {t("settings.policies.quality.count_method.samplePct")}
          </Label>
          <Input
            id={`${id}-pct`}
            inputMode="decimal"
            value={pct}
            disabled={disabled}
            onChange={(e) => setPct(e.target.value)}
            onBlur={() => onSave({ method: "sample", samplePct: Number(pct.replace(",", ".")) })}
          />
        </div>
      )}
    </div>
  )
}

function PatternControl({
  id,
  value,
  disabled,
  onSave,
}: {
  id: string
  value: string
  disabled: boolean
  onSave: (value: string) => void
}) {
  const [draft, setDraft] = useState(value)
  useEffect(() => {
    setDraft(value)
  }, [value])
  return (
    <Input
      id={id}
      dir="ltr"
      value={draft}
      disabled={disabled}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== value && onSave(draft.trim())}
    />
  )
}

function TvaRateControl({
  id,
  value,
  disabled,
  onSave,
}: {
  id: string
  value: Policies["sales.tva_rate_bp"]
  disabled: boolean
  onSave: (value: number) => void
}) {
  const [pct, setPct] = useState(String(value / 100))
  useEffect(() => {
    setPct(String(value / 100))
  }, [value])

  return (
    <div className="relative">
      <Input
        id={id}
        inputMode="decimal"
        dir="ltr"
        value={pct}
        disabled={disabled}
        className="pe-8"
        onChange={(e) => setPct(e.target.value)}
        onBlur={() => {
          const parsed = Number(pct.replace(",", "."))
          if (!Number.isNaN(parsed) && parsed >= 0 && parsed <= 100) {
            const bp = Math.round(parsed * 100)
            if (bp !== value) {
              onSave(bp)
            }
          }
        }}
      />
      <span className="pointer-events-none absolute inset-y-0 end-2.5 flex items-center text-xs text-muted-foreground">
        %
      </span>
    </div>
  )
}

function StampDutyControl({
  id,
  value,
  disabled,
  onSave,
}: {
  id: string
  value: Policies["sales.stamp_duty"]
  disabled: boolean
  onSave: (value: Policies["sales.stamp_duty"]) => void
}) {
  const { t } = useI18n()
  const [rate, setRate] = useState(String(value.rateBp / 100))
  const [min, setMin] = useState(String(value.minCentimes / 100))
  const [max, setMax] = useState(String(value.maxCentimes / 100))

  useEffect(() => {
    setRate(String(value.rateBp / 100))
    setMin(String(value.minCentimes / 100))
    setMax(String(value.maxCentimes / 100))
  }, [value.rateBp, value.minCentimes, value.maxCentimes])

  const commit = (overrides?: Partial<StampDutyPolicy>) => {
    let rateBp = value.rateBp
    const parsedRate = Number(rate.replace(",", "."))
    if (!Number.isNaN(parsedRate) && parsedRate >= 0 && parsedRate <= 100) {
      rateBp = Math.round(parsedRate * 100)
    }

    let minCentimes = value.minCentimes
    try {
      const parsedMin = parseDZD(min)
      if (parsedMin >= 0n && parsedMin <= 100_000_000n) {
        minCentimes = Number(parsedMin)
      }
    } catch {
      // keep existing
    }

    let maxCentimes = value.maxCentimes
    try {
      const parsedMax = parseDZD(max)
      if (parsedMax >= BigInt(minCentimes) && parsedMax <= 100_000_000n) {
        maxCentimes = Number(parsedMax)
      }
    } catch {
      // keep existing
    }

    onSave({
      enabled: value.enabled,
      rateBp,
      minCentimes,
      maxCentimes,
      ...overrides,
    })
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <Label htmlFor={`${id}-enabled`} className="text-xs">
          {t("settings.policies.sales.stamp_duty.enabled")}
        </Label>
        <Switch
          id={`${id}-enabled`}
          checked={value.enabled}
          disabled={disabled}
          onCheckedChange={(enabled) => {
            commit({ enabled })
          }}
        />
      </div>
      {value.enabled && (
        <div className="space-y-2 pt-1">
          <div className="space-y-1">
            <Label htmlFor={`${id}-rate`} className="text-xs">
              {t("settings.policies.sales.stamp_duty.rate")}
            </Label>
            <div className="relative">
              <Input
                id={`${id}-rate`}
                inputMode="decimal"
                dir="ltr"
                value={rate}
                disabled={disabled}
                className="pe-8"
                onChange={(e) => setRate(e.target.value)}
                onBlur={() => commit()}
              />
              <span className="pointer-events-none absolute inset-y-0 end-2.5 flex items-center text-xs text-muted-foreground">
                %
              </span>
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor={`${id}-min`} className="text-xs">
              {t("settings.policies.sales.stamp_duty.min")}
            </Label>
            <Input
              id={`${id}-min`}
              inputMode="decimal"
              dir="ltr"
              value={min}
              disabled={disabled}
              onChange={(e) => setMin(e.target.value)}
              onBlur={() => commit()}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`${id}-max`} className="text-xs">
              {t("settings.policies.sales.stamp_duty.max")}
            </Label>
            <Input
              id={`${id}-max`}
              inputMode="decimal"
              dir="ltr"
              value={max}
              disabled={disabled}
              onChange={(e) => setMax(e.target.value)}
              onBlur={() => commit()}
            />
          </div>
        </div>
      )}
    </div>
  )
}

function HeaderTextControl({
  id,
  value,
  disabled,
  onSave,
}: {
  id: string
  value: Policies["sales.invoice_header"]
  disabled: boolean
  onSave: (value: string) => void
}) {
  const [draft, setDraft] = useState(value)
  useEffect(() => {
    setDraft(value)
  }, [value])

  return (
    <Textarea
      id={id}
      value={draft}
      maxLength={500}
      rows={3}
      disabled={disabled}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== value && onSave(draft.trim())}
    />
  )
}
