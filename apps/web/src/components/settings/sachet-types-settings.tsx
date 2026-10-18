import { useCallback, useEffect, useMemo, useState } from "react"
import { useRouteContext } from "@tanstack/react-router"
import { createColumnHelper, flexRender, tableFeatures, useTable } from "@tanstack/react-table"
import { Package, Plus } from "lucide-react"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import { Label } from "@workspace/ui/components/label"
import { Switch } from "@workspace/ui/components/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@workspace/ui/components/table"
import { formatDZD } from "@workspace/domain"
import { formatNumber, intlLocale  } from "@workspace/i18n"
import type {MessageKey} from "@workspace/i18n";
import { useI18n } from "@workspace/i18n/react"

import { callAction, rejectionKey } from "@/lib/call-action"
import { getSachetTypes, toggleSachetType  } from "@/server/settings"
import type {SachetTypeDto} from "@/server/settings";

import { SachetTypeSheet } from "./sachet-type-sheet"

const features = tableFeatures({})
const columnHelper = createColumnHelper<typeof features, SachetTypeDto>()

export function SachetTypesSettings() {
  const { t, locale } = useI18n()
  const { viewer } = useRouteContext({ from: "/_admin" })
  const canEdit = viewer.permissions.includes("settings.manage")
  const [rows, setRows] = useState<SachetTypeDto[] | null>(null)
  const [includeInactive, setIncludeInactive] = useState(false)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [editing, setEditing] = useState<SachetTypeDto | null>(null)
  const [error, setError] = useState<MessageKey | null>(null)

  const load = useCallback(async () => {
    try {
      setRows(await getSachetTypes({ data: { includeInactive } }))
    } catch (failure) {
      setRows([])
      setError(rejectionKey(failure))
    }
  }, [includeInactive])

  useEffect(() => {
    void load()
  }, [load])

  const toggle = useCallback(
    async (row: SachetTypeDto) => {
      const result = await callAction(() => toggleSachetType({ data: { id: row.id, active: !row.active } }))
      setError(result.ok ? null : (result.error.key as MessageKey))
      await load()
    },
    [load]
  )

  const columns = useMemo(() => {
    const num = (value: number | null) => (value === null ? "—" : formatNumber(value, locale))
    return columnHelper.columns([
      columnHelper.accessor("code", {
        header: t("settings.sachetTypes.fields.code"),
        cell: ({ row }) => <span dir="ltr" className="font-mono text-xs">{row.original.code}</span>,
      }),
      columnHelper.accessor("name", { header: t("settings.sachetTypes.fields.name") }),
      columnHelper.display({
        id: "size",
        header: t("settings.sachetTypes.fields.size"),
        cell: ({ row }) => (
          <span dir="ltr">
            {num(row.original.lengthCm)} × {num(row.original.widthCm)}
          </span>
        ),
      }),
      columnHelper.display({
        id: "fill",
        header: t("settings.sachetTypes.fields.fillWeightKg"),
        cell: ({ row }) => num(row.original.fillWeightG === null ? null : row.original.fillWeightG / 1000),
      }),
      columnHelper.display({
        id: "price",
        header: t("settings.sachetTypes.fields.unitPriceDzd"),
        cell: ({ row }) =>
          row.original.unitPrice === null ? "—" : formatDZD(BigInt(row.original.unitPrice), intlLocale(locale)),
      }),
      columnHelper.display({
        id: "status",
        header: "",
        cell: ({ row }) => (
          <div className="flex flex-wrap gap-1.5">
            <Badge variant={row.original.active ? "secondary" : "outline"}>
              {row.original.active ? t("settings.sachetTypes.active") : t("settings.sachetTypes.inactive")}
            </Badge>
            {row.original.reusable && <Badge variant="outline">{t("settings.sachetTypes.reusableYes")}</Badge>}
          </div>
        ),
      }),
      columnHelper.display({
        id: "actions",
        header: () => <span className="sr-only">{t("settings.sachetTypes.actions")}</span>,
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
                {t("settings.sachetTypes.editAction")}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void toggle(row.original)}>
                {row.original.active ? t("settings.sachetTypes.deactivate") : t("settings.sachetTypes.activate")}
              </Button>
            </div>
          ),
      }),
    ])
  }, [t, locale, canEdit, toggle])

  const table = useTable({ key: "sachet-types-table", features, columns, data: rows ?? [] })

  return (
    <Card className="gap-0 border py-0 shadow-xs ring-0">
      <div className="flex flex-col gap-3 border-b p-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-muted/50 text-muted-foreground">
            <Package className="size-4" />
          </div>
          <div>
            <h3 className="text-base font-semibold leading-tight">{t("settings.sections.sachetTypes")}</h3>
            <p className="mt-0.5 text-sm text-muted-foreground">{t("settings.sachetTypes.description")}</p>
          </div>
        </div>
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2">
            <Switch id="show-inactive" size="sm" checked={includeInactive} onCheckedChange={setIncludeInactive} />
            <Label htmlFor="show-inactive" className="text-xs">
              {t("settings.sachetTypes.showInactive")}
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
              {t("settings.sachetTypes.add")}
            </Button>
          )}
        </div>
      </div>

      {error && <p role="alert" className="border-b p-3 text-sm text-destructive">{t(error)}</p>}
      {!canEdit && <p className="border-b p-3 text-sm text-muted-foreground">{t("settings.readOnly")}</p>}

      <div className="p-2">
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
                <TableCell colSpan={table.getAllLeafColumns().length} className="h-24 animate-pulse" />
              </TableRow>
            ) : table.getRowModel().rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={table.getAllLeafColumns().length} className="h-24 text-center text-muted-foreground">
                  {t("settings.sachetTypes.empty")}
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

      <SachetTypeSheet open={sheetOpen} editing={editing} onOpenChange={setSheetOpen} onSaved={() => void load()} />
    </Card>
  )
}
