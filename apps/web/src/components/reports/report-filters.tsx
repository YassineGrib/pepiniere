import * as React from "react"
import { AlertCircle, RotateCcw } from "lucide-react"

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
  PERIOD_PRESETS,
  periodPreset,
  todayInAlgeria
  
  
} from "@workspace/domain"
import type {PeriodPreset, ReportFilter} from "@workspace/domain";
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { getCatalog } from "@/server/catalogs"
import { getBatches } from "@/server/production"
import { listCustomersFn } from "@/server/sales"
import { getEmployees } from "@/server/wages"

export type FilterField =
  | "period"
  | "species"
  | "batch"
  | "customer"
  | "worker"
  | "material"
  | "supplier"

export type ReportFiltersProps = {
  value: ReportFilter
  onChange: (value: ReportFilter) => void
  show?: FilterField[]
  className?: string
}

const ALL_SENTINEL = "__all__"

type SpeciesOption = { id: string; nameFr: string; nameAr: string }
type BatchOption = { id: string; batchNumber: string }
type SimpleOption = { id: string; name: string }

export function ReportFilters({
  value,
  onChange,
  show = ["period"],
  className,
}: ReportFiltersProps) {
  const { t, locale } = useI18n()

  const [loading, setLoading] = React.useState(false)
  const [loadError, setLoadError] = React.useState<string | null>(null)

  const [speciesOptions, setSpeciesOptions] = React.useState<SpeciesOption[]>([])
  const [batchOptions, setBatchOptions] = React.useState<BatchOption[]>([])
  const [customerOptions, setCustomerOptions] = React.useState<SimpleOption[]>([])
  const [workerOptions, setWorkerOptions] = React.useState<SimpleOption[]>([])
  const [materialOptions, setMaterialOptions] = React.useState<SimpleOption[]>([])
  const [supplierOptions, setSupplierOptions] = React.useState<SimpleOption[]>([])

  const showSet = React.useMemo(() => new Set(show), [show])

  const loadOptions = React.useCallback(async () => {
    setLoading(true)
    setLoadError(null)

    try {
      const promises: Promise<void>[] = []

      if (showSet.has("species")) {
        promises.push(
          getCatalog({ data: { name: "tree_species" } }).then((res) => {
            setSpeciesOptions(
              res.rows.map((r) => ({
                id: r.id,
                nameFr: String(r.nameFr ?? r.name ?? ""),
                nameAr: String(r.nameAr ?? r.name ?? ""),
              })),
            )
          }),
        )
      }

      if (showSet.has("batch")) {
        promises.push(
          getBatches({ data: {} }).then((res) => {
            setBatchOptions(
              res.rows.map((r) => ({
                id: r.id,
                batchNumber: r.number,
              })),
            )
          }),
        )
      }

      if (showSet.has("customer")) {
        promises.push(
          listCustomersFn({ data: {} }).then((rows) => {
            setCustomerOptions(
              rows.map((r) => ({
                id: r.id,
                name: r.name,
              })),
            )
          }),
        )
      }

      if (showSet.has("worker")) {
        promises.push(
          getEmployees({ data: {} }).then((res) => {
            setWorkerOptions(
              res.rows.map((r) => ({
                id: r.id,
                name: r.name,
              })),
            )
          }),
        )
      }

      if (showSet.has("material")) {
        promises.push(
          getCatalog({ data: { name: "materials" } }).then((res) => {
            setMaterialOptions(
              res.rows.map((r) => ({
                id: r.id,
                name: String(r.name ?? ""),
              })),
            )
          }),
        )
      }

      if (showSet.has("supplier")) {
        promises.push(
          getCatalog({ data: { name: "suppliers" } }).then((res) => {
            setSupplierOptions(
              res.rows.map((r) => ({
                id: r.id,
                name: String(r.name ?? ""),
              })),
            )
          }),
        )
      }

      await Promise.all(promises)
    } catch (err) {
      // Review checklist: Never swallow errors loading reference options
      setLoadError(
        err instanceof Error ? err.message : "Erreur de chargement des options",
      )
    } finally {
      setLoading(false)
    }
  }, [showSet])

  React.useEffect(() => {
    void loadOptions()
  }, [loadOptions])

  const handlePresetChange = (presetValue: string | null) => {
    if (!presetValue || presetValue === ALL_SENTINEL) return
    const p = presetValue as PeriodPreset
    const bounds = periodPreset(p, todayInAlgeria())
    onChange({
      ...value,
      from: bounds.from,
      to: bounds.to,
    })
  }

  const handleReset = () => {
    const defaultBounds = periodPreset("this_month", todayInAlgeria())
    onChange({
      from: defaultBounds.from,
      to: defaultBounds.to,
      speciesId: null,
      batchId: null,
      customerId: null,
      employeeId: null,
      materialId: null,
      supplierId: null,
    })
  }

  const selectedSpecies = speciesOptions.find((s) => s.id === value.speciesId)
  const selectedBatch = batchOptions.find((b) => b.id === value.batchId)
  const selectedCustomer = customerOptions.find((c) => c.id === value.customerId)
  const selectedWorker = workerOptions.find((w) => w.id === value.employeeId)
  const selectedMaterial = materialOptions.find((m) => m.id === value.materialId)
  const selectedSupplier = supplierOptions.find((s) => s.id === value.supplierId)

  return (
    <Card className={className ? `p-4 ${className}` : "p-4"}>
      {loadError ? (
        <div className="mb-4 flex items-center justify-between gap-2 rounded-md bg-destructive/10 p-2.5 text-xs text-destructive">
          <div className="flex items-center gap-2">
            <AlertCircle className="size-4 shrink-0" />
            <span>{loadError}</span>
          </div>
          <Button
            variant="outline"
            size="xs"
            disabled={loading}
            onClick={() => {
              void loadOptions()
            }}
          >
            <RotateCcw className="me-1 size-3" />
            {t("reports.filters.reset")}
          </Button>
        </div>
      ) : null}

      <div className="flex flex-col gap-4 md:flex-row md:flex-wrap md:items-end">
        {showSet.has("period") ? (
          <>
            {/* Period Preset */}
            <div className="flex min-w-[150px] flex-col gap-1.5">
              <Label className="text-xs font-medium text-muted-foreground">
                {t("reports.filters.preset")}
              </Label>
              <Select onValueChange={handlePresetChange}>
                <SelectTrigger size="sm" className="w-full">
                  <SelectValue placeholder={t("reports.filters.preset")}>
                    {t("reports.filters.preset")}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {PERIOD_PRESETS.map((preset) => (
                    <SelectItem key={preset} value={preset}>
                      {t(`reports.presets.${preset}` as MessageKey)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* From Date */}
            <div className="flex min-w-[130px] flex-col gap-1.5">
              <Label className="text-xs font-medium text-muted-foreground">
                {t("reports.filters.from")}
              </Label>
              <Input
                type="date"
                className="h-7 text-xs"
                value={value.from}
                onChange={(e) => onChange({ ...value, from: e.target.value })}
              />
            </div>

            {/* To Date */}
            <div className="flex min-w-[130px] flex-col gap-1.5">
              <Label className="text-xs font-medium text-muted-foreground">
                {t("reports.filters.to")}
              </Label>
              <Input
                type="date"
                className="h-7 text-xs"
                value={value.to}
                onChange={(e) => onChange({ ...value, to: e.target.value })}
              />
            </div>
          </>
        ) : null}

        {/* Species Filter */}
        {showSet.has("species") ? (
          <div className="flex min-w-[160px] flex-col gap-1.5">
            <Label className="text-xs font-medium text-muted-foreground">
              {t("reports.filters.species")}
            </Label>
            <Select
              value={value.speciesId ?? ALL_SENTINEL}
              onValueChange={(v) =>
                onChange({
                  ...value,
                  speciesId: v && v !== ALL_SENTINEL ? v : null,
                })
              }
            >
              <SelectTrigger size="sm" className="w-full">
                <SelectValue>
                  {selectedSpecies
                    ? locale === "ar"
                      ? selectedSpecies.nameAr
                      : selectedSpecies.nameFr
                    : t("reports.filters.all")}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_SENTINEL}>
                  {t("reports.filters.all")}
                </SelectItem>
                {speciesOptions.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {locale === "ar" ? s.nameAr : s.nameFr}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}

        {/* Batch Filter */}
        {showSet.has("batch") ? (
          <div className="flex min-w-[160px] flex-col gap-1.5">
            <Label className="text-xs font-medium text-muted-foreground">
              {t("reports.filters.batch")}
            </Label>
            <Select
              value={value.batchId ?? ALL_SENTINEL}
              onValueChange={(v) =>
                onChange({
                  ...value,
                  batchId: v && v !== ALL_SENTINEL ? v : null,
                })
              }
            >
              <SelectTrigger size="sm" className="w-full">
                <SelectValue>
                  {selectedBatch
                    ? selectedBatch.batchNumber
                    : t("reports.filters.all")}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_SENTINEL}>
                  {t("reports.filters.all")}
                </SelectItem>
                {batchOptions.map((b) => (
                  <SelectItem key={b.id} value={b.id}>
                    {b.batchNumber}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}

        {/* Customer Filter */}
        {showSet.has("customer") ? (
          <div className="flex min-w-[160px] flex-col gap-1.5">
            <Label className="text-xs font-medium text-muted-foreground">
              {t("reports.filters.customer")}
            </Label>
            <Select
              value={value.customerId ?? ALL_SENTINEL}
              onValueChange={(v) =>
                onChange({
                  ...value,
                  customerId: v && v !== ALL_SENTINEL ? v : null,
                })
              }
            >
              <SelectTrigger size="sm" className="w-full">
                <SelectValue>
                  {selectedCustomer
                    ? selectedCustomer.name
                    : t("reports.filters.all")}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_SENTINEL}>
                  {t("reports.filters.all")}
                </SelectItem>
                {customerOptions.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}

        {/* Worker Filter */}
        {showSet.has("worker") ? (
          <div className="flex min-w-[160px] flex-col gap-1.5">
            <Label className="text-xs font-medium text-muted-foreground">
              {t("reports.filters.worker")}
            </Label>
            <Select
              value={value.employeeId ?? ALL_SENTINEL}
              onValueChange={(v) =>
                onChange({
                  ...value,
                  employeeId: v && v !== ALL_SENTINEL ? v : null,
                })
              }
            >
              <SelectTrigger size="sm" className="w-full">
                <SelectValue>
                  {selectedWorker
                    ? selectedWorker.name
                    : t("reports.filters.all")}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_SENTINEL}>
                  {t("reports.filters.all")}
                </SelectItem>
                {workerOptions.map((w) => (
                  <SelectItem key={w.id} value={w.id}>
                    {w.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}

        {/* Material Filter */}
        {showSet.has("material") ? (
          <div className="flex min-w-[160px] flex-col gap-1.5">
            <Label className="text-xs font-medium text-muted-foreground">
              {t("reports.filters.material")}
            </Label>
            <Select
              value={value.materialId ?? ALL_SENTINEL}
              onValueChange={(v) =>
                onChange({
                  ...value,
                  materialId: v && v !== ALL_SENTINEL ? v : null,
                })
              }
            >
              <SelectTrigger size="sm" className="w-full">
                <SelectValue>
                  {selectedMaterial
                    ? selectedMaterial.name
                    : t("reports.filters.all")}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_SENTINEL}>
                  {t("reports.filters.all")}
                </SelectItem>
                {materialOptions.map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    {m.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}

        {/* Supplier Filter */}
        {showSet.has("supplier") ? (
          <div className="flex min-w-[160px] flex-col gap-1.5">
            <Label className="text-xs font-medium text-muted-foreground">
              {t("reports.filters.supplier")}
            </Label>
            <Select
              value={value.supplierId ?? ALL_SENTINEL}
              onValueChange={(v) =>
                onChange({
                  ...value,
                  supplierId: v && v !== ALL_SENTINEL ? v : null,
                })
              }
            >
              <SelectTrigger size="sm" className="w-full">
                <SelectValue>
                  {selectedSupplier
                    ? selectedSupplier.name
                    : t("reports.filters.all")}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_SENTINEL}>
                  {t("reports.filters.all")}
                </SelectItem>
                {supplierOptions.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}

        {/* Reset button */}
        <div className="ms-auto flex items-center pt-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={handleReset}
            className="text-xs text-muted-foreground hover:text-foreground"
          >
            <RotateCcw className="me-1.5 size-3.5" />
            {t("reports.filters.reset")}
          </Button>
        </div>
      </div>
    </Card>
  )
}
