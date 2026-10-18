import { useCallback, useEffect, useMemo, useState } from "react"
import { useRouteContext } from "@tanstack/react-router"
import { createColumnHelper, flexRender, tableFeatures, useTable } from "@tanstack/react-table"
import { AlertCircle, Check, FlaskRound, Plus, X } from "lucide-react"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@workspace/ui/components/alert-dialog"
import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import { Label } from "@workspace/ui/components/label"
import { Switch } from "@workspace/ui/components/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@workspace/ui/components/table"
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { callAction, rejectionKey } from "@/lib/call-action"
import {
  approveRecipeFn,
  deleteRecipeFn,
  getRecipes,
  newRecipeVersionFn
  
  
} from "@/server/recipes"
import type {RecipeDto, ReferenceOption} from "@/server/recipes";

import { RecipeSheet } from "./recipe-sheet"

const features = tableFeatures({})
const columnHelper = createColumnHelper<typeof features, RecipeDto>()

type ToastState = { type: "success" | "error"; message: string } | null

export function RecipesSettings() {
  const { t, locale } = useI18n()
  const { viewer } = useRouteContext({ from: "/_admin" })
  const canEdit = viewer.permissions.includes("batch.approve")

  const [rows, setRows] = useState<RecipeDto[] | null>(null)
  const [materials, setMaterials] = useState<ReferenceOption[]>([])
  const [species, setSpecies] = useState<ReferenceOption[]>([])
  const [includeArchived, setIncludeArchived] = useState(false)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [editing, setEditing] = useState<RecipeDto | null>(null)
  const [deleting, setDeleting] = useState<RecipeDto | null>(null)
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
      const res = await getRecipes({ data: { includeArchived } })
      setRows(res.rows)
      setMaterials(res.materials)
      setSpecies(res.species)
      setLoadError(null)
    } catch (failure) {
      setRows([])
      const key = rejectionKey(failure) as MessageKey
      setLoadError(key)
      showToast("error", t(key))
    }
  }, [includeArchived, showToast, t])

  useEffect(() => {
    void load()
  }, [load])

  const onApprove = useCallback(
    async (recipe: RecipeDto) => {
      setPendingRowId(recipe.id)
      try {
        const result = await callAction(() => approveRecipeFn({ data: { id: recipe.id } }))
        if (result.ok) {
          showToast("success", t("recipes.approved"))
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

  const onNewVersion = useCallback(
    async (recipe: RecipeDto) => {
      setPendingRowId(recipe.id)
      try {
        const result = await callAction(() => newRecipeVersionFn({ data: { id: recipe.id } }))
        if (result.ok) {
          showToast("success", t("recipes.versionCreated"))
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

  const onDeleteConfirm = useCallback(async () => {
    if (!deleting) return
    const id = deleting.id
    setDeleting(null)
    setPendingRowId(id)
    try {
      const result = await callAction(() => deleteRecipeFn({ data: { id } }))
      if (result.ok) {
        showToast("success", t("recipes.deleted"))
        await load()
      } else {
        showToast("error", t(result.error.key as MessageKey))
      }
    } finally {
      setPendingRowId(null)
    }
  }, [deleting, load, showToast, t])

  const columns = useMemo(() => {
    return columnHelper.columns([
      columnHelper.accessor("name", {
        header: t("recipes.columns.name"),
      }),
      columnHelper.accessor("version", {
        header: t("recipes.columns.version"),
        cell: ({ row }) => (
          <span dir="ltr" className="font-mono text-xs">
            v{row.original.version}
          </span>
        ),
      }),
      columnHelper.display({
        id: "status",
        header: t("recipes.columns.status"),
        cell: ({ row }) => {
          const status = row.original.status
          if (status === "approved") {
            return (
              <Badge variant="default" className="bg-emerald-600 text-white hover:bg-emerald-600">
                {t("recipes.statuses.approved")}
              </Badge>
            )
          }
          if (status === "archived") {
            return <Badge variant="secondary">{t("recipes.statuses.archived")}</Badge>
          }
          return <Badge variant="outline">{t("recipes.statuses.draft")}</Badge>
        },
      }),
      columnHelper.display({
        id: "batchSizeKg",
        header: t("recipes.columns.batchSize"),
        cell: ({ row }) => (
          <span dir="ltr">
            {new Intl.NumberFormat("fr-DZ", { maximumFractionDigits: 3 }).format(
              row.original.batchSizeKg
            )}
          </span>
        ),
      }),
      columnHelper.display({
        id: "items",
        header: t("recipes.columns.items"),
        cell: ({ row }) => <span dir="ltr">{row.original.items.length}</span>,
      }),
      columnHelper.display({
        id: "species",
        header: t("recipes.columns.species"),
        cell: ({ row }) => {
          if (!row.original.speciesId) {
            return <span className="text-muted-foreground">{t("recipes.allSpecies")}</span>
          }
          const spec = species.find((s) => s.id === row.original.speciesId)
          if (!spec) return <span className="text-muted-foreground">{row.original.speciesId}</span>
          return <span>{locale === "fr" && spec.labelFr ? spec.labelFr : spec.label}</span>
        },
      }),
      columnHelper.display({
        id: "actions",
        header: () => <span className="sr-only">{t("recipes.actions")}</span>,
        cell: ({ row }) => {
          if (!canEdit) return null
          const recipe = row.original
          const isPending = pendingRowId === recipe.id
          const hasDraftInFamily = (rows ?? []).some(
            (r) => r.name.toLowerCase() === recipe.name.toLowerCase() && r.status === "draft"
          )

          if (recipe.status === "draft") {
            return (
              <div className="flex justify-end gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setEditing(recipe)
                    setSheetOpen(true)
                  }}
                >
                  {t("recipes.edit")}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={isPending}
                  onClick={() => void onApprove(recipe)}
                >
                  {t("recipes.approve")}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={isPending}
                  className="text-destructive hover:text-destructive"
                  onClick={() => setDeleting(recipe)}
                >
                  {t("recipes.delete")}
                </Button>
              </div>
            )
          }

          return (
            <div className="flex justify-end gap-1">
              <Button
                size="sm"
                variant="ghost"
                disabled={hasDraftInFamily || isPending}
                onClick={() => void onNewVersion(recipe)}
              >
                {t("recipes.newVersion")}
              </Button>
            </div>
          )
        },
      }),
    ])
  }, [t, locale, species, canEdit, rows, onApprove, onNewVersion, pendingRowId])

  const table = useTable({ key: "recipes-table", features, columns, data: rows ?? [] })
  const colSpan = table.getAllLeafColumns().length

  return (
    <Card className="gap-0 border py-0 shadow-xs ring-0">
      <div className="flex flex-col gap-3 border-b p-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-muted/50 text-muted-foreground">
            <FlaskRound className="size-4" />
          </div>
          <div>
            <h3 className="text-base font-semibold leading-tight">{t("settings.sections.recipes")}</h3>
            <p className="mt-0.5 text-sm text-muted-foreground">{t("recipes.description")}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-4">
          <div className="flex items-center gap-2">
            <Switch
              id="show-archived-recipes"
              size="sm"
              checked={includeArchived}
              onCheckedChange={setIncludeArchived}
            />
            <Label htmlFor="show-archived-recipes" className="text-xs">
              {t("recipes.showArchived")}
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
              {t("recipes.add")}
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
        <p className="border-b p-3 text-sm text-muted-foreground">{t("recipes.readOnly")}</p>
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
                  {t("recipes.empty")}
                </TableCell>
              </TableRow>
            ) : (
              table.getRowModel().rows.map((row) => (
                <TableRow key={row.id} className={row.original.status === "archived" ? "opacity-60" : ""}>
                  {row.getAllCells().map((cell) => (
                    <TableCell key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <RecipeSheet
        open={sheetOpen}
        editing={editing}
        materials={materials}
        species={species}
        onOpenChange={setSheetOpen}
        onSaved={() => {
          showToast("success", t("recipes.saved"))
          void load()
        }}
      />

      <AlertDialog open={Boolean(deleting)} onOpenChange={(open) => !open && !pendingRowId && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("recipes.delete")}</AlertDialogTitle>
            <AlertDialogDescription>{t("recipes.deleteConfirm")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={Boolean(pendingRowId)}>{t("recipes.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={Boolean(pendingRowId)}
              onClick={() => void onDeleteConfirm()}
            >
              {t("recipes.delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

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
