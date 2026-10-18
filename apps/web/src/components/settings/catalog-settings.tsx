import { useCallback, useEffect, useMemo, useState } from "react"
import { useRouteContext } from "@tanstack/react-router"
import { createColumnHelper, flexRender, tableFeatures, useTable } from "@tanstack/react-table"
import { Database, Plus } from "lucide-react"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import { Label } from "@workspace/ui/components/label"
import { Switch } from "@workspace/ui/components/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@workspace/ui/components/table"
import { CATALOGS, can  } from "@workspace/domain"
import type {CatalogName} from "@workspace/domain";
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { callAction, rejectionKey } from "@/lib/call-action"
import { getCatalog, toggleCatalogRecord   } from "@/server/catalogs"
import type {CatalogDto, ReferenceOption} from "@/server/catalogs";

import { displayValue, fieldLabel } from "./catalog-format"
import { CatalogRecordSheet } from "./catalog-record-sheet"

const features = tableFeatures({})
const columnHelper = createColumnHelper<typeof features, CatalogDto>()

/** Generic Settings screen for any catalog, driven by its spec. */
export function CatalogSettings({ catalog }: { catalog: CatalogName }) {
  const spec = CATALOGS[catalog]
  const { t, locale } = useI18n()
  const { viewer } = useRouteContext({ from: "/_admin" })
  const writePermission = spec.writePermission ?? "settings.manage"
  const canEdit = can(viewer.permissions, writePermission)
  const [rows, setRows] = useState<CatalogDto[] | null>(null)
  const [references, setReferences] = useState<Record<string, ReferenceOption[]>>({})
  const [includeInactive, setIncludeInactive] = useState(false)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [editing, setEditing] = useState<CatalogDto | null>(null)
  const [error, setError] = useState<MessageKey | null>(null)

  const load = useCallback(async () => {
    try {
      const result = await getCatalog({ data: { name: catalog, includeInactive } })
      setRows(result.rows)
      setReferences(result.references)
    } catch (failure) {
      setRows([])
      setError(rejectionKey(failure))
    }
  }, [catalog, includeInactive])

  useEffect(() => {
    setRows(null)
    setError(null)
    void load()
  }, [load])

  const toggle = useCallback(
    async (row: CatalogDto) => {
      const result = await callAction(() => toggleCatalogRecord({ data: { name: catalog, id: row.id, active: !row.active } }))
      setError(result.ok ? null : (result.error.key as MessageKey))
      await load()
    },
    [catalog, load]
  )

  const columns = useMemo(() => {
    const visible = spec.fields.filter((field) => field.showInTable !== false)
    return columnHelper.columns([
      ...visible.map((field) =>
        columnHelper.display({
          id: field.name,
          header: t(fieldLabel(spec, field)),
          cell: ({ row }) => (
            <span dir={field.ltr || field.kind === "number" ? "ltr" : undefined}>
              {displayValue(spec, field, row.original[field.name], { t, locale, references })}
            </span>
          ),
        })
      ),
      columnHelper.display({
        id: "status",
        header: "",
        cell: ({ row }) => (
          <Badge variant={row.original.active ? "secondary" : "outline"}>
            {row.original.active ? t("catalogs.common.active") : t("catalogs.common.inactive")}
          </Badge>
        ),
      }),
      columnHelper.display({
        id: "actions",
        header: () => <span className="sr-only">{t("catalogs.common.actions")}</span>,
        cell: ({ row }) =>
          canEdit && (
            <div className="flex justify-end gap-1">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setEditing(row.original)
                  setSheetOpen(true)
                }}
              >
                {t("catalogs.common.edit")}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void toggle(row.original)}>
                {row.original.active ? t("catalogs.common.deactivate") : t("catalogs.common.activate")}
              </Button>
            </div>
          ),
      }),
    ])
  }, [spec, t, locale, references, canEdit, toggle])

  const table = useTable({ key: `catalog-${catalog}`, features, columns, data: rows ?? [] })
  const colSpan = table.getAllLeafColumns().length

  return (
    <Card className="gap-0 border py-0 shadow-xs ring-0">
      <div className="flex flex-col gap-3 border-b p-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-muted/50 text-muted-foreground">
            <Database className="size-4" />
          </div>
          <div>
            <h3 className="text-base font-semibold leading-tight">{t(`catalogs.${catalog}.title` as MessageKey)}</h3>
            <p className="mt-0.5 text-sm text-muted-foreground">{t(`catalogs.${catalog}.description` as MessageKey)}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-4">
          <div className="flex items-center gap-2">
            <Switch id={`show-inactive-${catalog}`} size="sm" checked={includeInactive} onCheckedChange={setIncludeInactive} />
            <Label htmlFor={`show-inactive-${catalog}`} className="text-xs">
              {t("catalogs.common.showInactive")}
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
              {t("catalogs.common.add")}
            </Button>
          )}
        </div>
      </div>

      {error && (
        <p role="alert" className="border-b p-3 text-sm text-destructive">
          {t(error)}
        </p>
      )}
      {!canEdit && <p className="border-b p-3 text-sm text-muted-foreground">{t("settings.readOnly")}</p>}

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
                  {t("catalogs.common.empty")}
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

      <CatalogRecordSheet
        spec={spec}
        open={sheetOpen}
        editing={editing}
        references={references}
        onOpenChange={setSheetOpen}
        onSaved={() => void load()}
      />
    </Card>
  )
}
