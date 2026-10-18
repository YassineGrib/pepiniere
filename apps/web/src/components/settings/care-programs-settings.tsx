import { useCallback, useEffect, useMemo, useState } from "react"
import { useRouteContext } from "@tanstack/react-router"
import { createColumnHelper, flexRender, tableFeatures, useTable } from "@tanstack/react-table"
import { AlertCircle, Check, Droplets, Plus, X } from "lucide-react"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import { Label } from "@workspace/ui/components/label"
import { Switch } from "@workspace/ui/components/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@workspace/ui/components/table"
import type {MessageKey} from "@workspace/i18n";
import { useI18n } from "@workspace/i18n/react"

import { callAction, rejectionKey } from "@/lib/call-action"
import {
  getCarePrograms,
  setCareProgramActiveFn
  
  
} from "@/server/care-programs"
import type {CareProgramDto, ReferenceOption} from "@/server/care-programs";

import { CareProgramSheet } from "./care-program-sheet"

const features = tableFeatures({})
const columnHelper = createColumnHelper<typeof features, CareProgramDto>()

type ToastState = { type: "success" | "error"; message: string } | null

export function CareProgramsSettings() {
  const { t, locale } = useI18n()
  const { viewer } = useRouteContext({ from: "/_admin" })
  const canEdit = viewer.permissions.includes("care.schedule")

  const [rows, setRows] = useState<CareProgramDto[] | null>(null)
  const [species, setSpecies] = useState<ReferenceOption[]>([])
  const [materials, setMaterials] = useState<ReferenceOption[]>([])
  const [protocols, setProtocols] = useState<ReferenceOption[]>([])
  const [includeInactive, setIncludeInactive] = useState(false)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [editing, setEditing] = useState<CareProgramDto | null>(null)
  const [loadError, setLoadError] = useState<MessageKey | null>(null)
  const [toast, setToast] = useState<ToastState>(null)
  const [pendingRowId, setPendingRowId] = useState<string | null>(null)

  const showToast = useCallback((type: "success" | "error", message: string) => {
    setToast({ type, message })
    const timer = setTimeout(() => {
      setToast((curr) => (curr?.message === message ? null : curr))
    }, 4000)
    return () => clearTimeout(timer)
  }, [])

  const load = useCallback(async () => {
    try {
      const res = await getCarePrograms({ data: { includeInactive } })
      setRows(res.rows)
      setSpecies(res.species)
      setMaterials(res.materials)
      setProtocols(res.protocols)
      setLoadError(null)
    } catch (failure) {
      setRows([])
      const key = rejectionKey(failure) as MessageKey
      setLoadError(key)
      showToast("error", t(key))
    }
  }, [includeInactive, showToast, t])

  useEffect(() => {
    void load()
  }, [load])

  const onToggleActive = useCallback(
    async (program: CareProgramDto, active: boolean) => {
      setPendingRowId(program.id)
      try {
        const result = await callAction(() =>
          setCareProgramActiveFn({ data: { id: program.id, active } })
        )
        if (result.ok) {
          showToast(
            "success",
            t(active ? "carePrograms.activated" : "carePrograms.deactivated")
          )
          await load()
        } else {
          showToast("error", t(result.error.key as MessageKey))
        }
      } finally {
        setPendingRowId(null)
      }
    },
    [load, showToast, t]
  )

  const columns = useMemo(() => {
    return columnHelper.columns([
      columnHelper.accessor("name", {
        header: t("carePrograms.columns.name"),
      }),
      columnHelper.display({
        id: "species",
        header: t("carePrograms.columns.species"),
        cell: ({ row }) => {
          if (!row.original.speciesId) {
            return <span className="text-muted-foreground">{t("carePrograms.allSpecies")}</span>
          }
          const spec = species.find((s) => s.id === row.original.speciesId)
          if (!spec) return <span className="text-muted-foreground">{row.original.speciesId}</span>
          return <span>{locale === "fr" && spec.labelFr ? spec.labelFr : spec.label}</span>
        },
      }),
      columnHelper.display({
        id: "growthStage",
        header: t("carePrograms.columns.growthStage"),
        cell: ({ row }) => (
          <span>
            {t(
              `catalogs.treatment_protocols.options.growthStage.${row.original.growthStage}` as MessageKey
            )}
          </span>
        ),
      }),
      columnHelper.display({
        id: "steps",
        header: t("carePrograms.columns.stepsCount"),
        cell: ({ row }) => <span dir="ltr">{row.original.steps.length}</span>,
      }),
      columnHelper.display({
        id: "weatherDependent",
        header: t("carePrograms.columns.weatherDependent"),
        cell: ({ row }) => {
          if (row.original.weatherDependent) {
            return <Badge variant="outline">{t("carePrograms.weatherDependent")}</Badge>
          }
          return <span className="text-muted-foreground">—</span>
        },
      }),
      columnHelper.display({
        id: "active",
        header: t("carePrograms.columns.active"),
        cell: ({ row }) => {
          if (row.original.active) {
            return (
              <Badge variant="default" className="bg-emerald-600 text-white hover:bg-emerald-600">
                {t("carePrograms.active")}
              </Badge>
            )
          }
          return <Badge variant="secondary">{t("carePrograms.inactive")}</Badge>
        },
      }),
      columnHelper.display({
        id: "actions",
        header: () => <span className="sr-only">{t("carePrograms.actions")}</span>,
        cell: ({ row }) => {
          if (!canEdit) return null
          const program = row.original
          const isPending = pendingRowId === program.id

          return (
            <div className="flex justify-end gap-1">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setEditing(program)
                  setSheetOpen(true)
                }}
              >
                {t("carePrograms.edit")}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={isPending}
                onClick={() => void onToggleActive(program, !program.active)}
              >
                {t(program.active ? "carePrograms.deactivate" : "carePrograms.activate")}
              </Button>
            </div>
          )
        },
      }),
    ])
  }, [t, locale, species, canEdit, pendingRowId, onToggleActive])

  const table = useTable({ key: "care-programs-table", features, columns, data: rows ?? [] })
  const colSpan = table.getAllLeafColumns().length

  return (
    <Card className="gap-0 border py-0 shadow-xs ring-0">
      <div className="flex flex-col gap-3 border-b p-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-muted/50 text-muted-foreground">
            <Droplets className="size-4" />
          </div>
          <div>
            <h3 className="text-base font-semibold leading-tight">{t("settings.sections.carePrograms")}</h3>
            <p className="mt-0.5 text-sm text-muted-foreground">{t("carePrograms.description")}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-4">
          <div className="flex items-center gap-2">
            <Switch
              id="show-inactive-programs"
              size="sm"
              checked={includeInactive}
              onCheckedChange={setIncludeInactive}
            />
            <Label htmlFor="show-inactive-programs" className="text-xs">
              {t("carePrograms.showInactive")}
            </Label>
          </div>
          {canEdit && (
            <Button
              size="sm"
              onClick={() => {
                setEditing(null)
                setSheetOpen(true)
              }}
            >
              <Plus className="size-4" />
              {t("carePrograms.add")}
            </Button>
          )}
        </div>
      </div>

      {loadError && (
        <p role="alert" className="border-b p-3 text-sm text-destructive">
          {t(loadError)}
        </p>
      )}
      {!canEdit && (
        <p className="border-b p-3 text-sm text-muted-foreground">{t("carePrograms.readOnly")}</p>
      )}

      <div className="overflow-x-auto p-2">
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((group) => (
              <TableRow key={group.id}>
                {group.headers.map((header) => (
                  <TableHead key={header.id}>
                    {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {rows === null ? (
              <TableRow>
                <TableCell colSpan={colSpan} className="h-24 animate-pulse" />
              </TableRow>
            ) : table.getRowModel().rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={colSpan} className="h-24 text-center text-muted-foreground">
                  {t("carePrograms.empty")}
                </TableCell>
              </TableRow>
            ) : (
              table.getRowModel().rows.map((row) => (
                <TableRow key={row.id} className={row.original.active ? "" : "opacity-60"}>
                  {row.getAllCells().map((cell) => (
                    <TableCell key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <CareProgramSheet
        open={sheetOpen}
        editing={editing}
        species={species}
        materials={materials}
        protocols={protocols}
        onOpenChange={setSheetOpen}
        onSaved={() => {
          showToast("success", t("carePrograms.saved"))
          void load()
        }}
      />

      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 end-5 z-50 flex items-center gap-2 rounded-lg border px-4 py-3 text-sm shadow-lg ${
            toast.type === "error"
              ? "border-destructive/40 bg-destructive text-destructive-foreground"
              : "border-border bg-popover text-popover-foreground"
          }`}
        >
          {toast.type === "error" ? (
            <AlertCircle className="size-4 shrink-0 text-destructive-foreground" />
          ) : (
            <Check className="size-4 shrink-0 text-emerald-500" />
          )}
          <span>{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="ms-3 inline-flex size-4 items-center justify-center opacity-70 hover:opacity-100"
            aria-label="Close"
          >
            <X className="size-3" />
          </button>
        </div>
      )}
    </Card>
  )
}
