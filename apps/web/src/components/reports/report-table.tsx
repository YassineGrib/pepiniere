import * as React from "react"
import { AlertCircle } from "lucide-react"

import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"
import {
  REPORT_ROW_LIMIT,
  sheetFileName
  
  
} from "@workspace/domain"
import type {SheetColumn, SheetColumnKind} from "@workspace/domain";
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { formatReportCell } from "@/lib/report-format"
import { ExportButton } from "./export-button"

export type ReportColumn<TRow> = {
  key: string
  header: MessageKey
  kind: SheetColumnKind
  align?: "start" | "end"
  width?: number
  render?: (row: TRow) => React.ReactNode
  exportValue?: (row: TRow) => unknown
}

export type ReportTableProps<TRow extends Record<string, unknown>> = {
  title?: string | React.ReactNode
  titleKey?: MessageKey
  columns: ReportColumn<TRow>[]
  table: { rows: TRow[]; truncated?: boolean } | null | undefined
  fileStem: { group: string; section: string }
  filter: { from: string; to: string }
  emptyKey?: MessageKey
  className?: string
}

/** Resolves a (possibly dotted) column key, e.g. "components.materials". */
function hasPath(row: Record<string, unknown>, key: string): boolean {
  if (key in row) return true
  let node: unknown = row
  for (const part of key.split(".")) {
    if (node === null || typeof node !== "object" || !(part in node)) return false
    node = (node as Record<string, unknown>)[part]
  }
  return true
}

function getPath(row: Record<string, unknown>, key: string): unknown {
  if (key in row) return row[key]
  let node: unknown = row
  for (const part of key.split(".")) {
    if (node === null || typeof node !== "object") return undefined
    node = (node as Record<string, unknown>)[part]
  }
  return node
}

function isNumericKind(kind: SheetColumnKind): boolean {
  return kind === "money" || kind === "rate" || kind === "int" || kind === "decimal"
}

export function ReportTable<TRow extends Record<string, unknown>>({
  title,
  titleKey,
  columns,
  table,
  fileStem,
  filter,
  emptyKey,
  className,
}: ReportTableProps<TRow>) {
  const { t, locale } = useI18n()

  // Columns whose key is absent from every row (restricted fields) are dropped from screen and export
  const rows = React.useMemo(() => table?.rows ?? [], [table?.rows])
  const activeColumns = React.useMemo(() => {
    if (rows.length === 0) return columns
    return columns.filter((col) => rows.some((row) => hasPath(row, col.key)))
  }, [columns, rows])

  const titleText = title ?? (titleKey ? t(titleKey) : "")
  const sheetName = titleKey
    ? t(titleKey)
    : typeof title === "string"
      ? title
      : fileStem.section
  const fileName = sheetFileName(
    fileStem.group,
    fileStem.section,
    filter.from,
    filter.to,
  )

  const exportColumns: SheetColumn[] = React.useMemo(() => {
    return activeColumns.map((col) => ({
      key: col.key,
      header: t(col.header),
      kind: col.kind,
      width: col.width,
    }))
  }, [activeColumns, t])

  const exportRows = React.useMemo(() => {
    return rows.map((row) => {
      const out: Record<string, unknown> = {}
      for (const col of activeColumns) {
        if (hasPath(row, col.key)) {
          out[col.key] = col.exportValue ? col.exportValue(row) : getPath(row, col.key)
        }
      }
      return out
    })
  }, [activeColumns, rows])

  return (
    <Card className={className}>
      <CardHeader className="flex flex-row items-center justify-between gap-4">
        <CardTitle>{titleText}</CardTitle>
        <CardAction>
          <ExportButton
            columns={exportColumns}
            rows={exportRows}
            sheetName={sheetName}
            fileName={fileName}
          />
        </CardAction>
      </CardHeader>

      <CardContent className="p-0">
        <div className="overflow-x-auto">
          <Table className="w-full">
            <TableHeader>
              <TableRow>
                {activeColumns.map((col) => {
                  const isEnd = col.align === "end" || isNumericKind(col.kind)
                  return (
                    <TableHead
                      key={col.key}
                      className={isEnd ? "text-end" : "text-start"}
                    >
                      {t(col.header)}
                    </TableHead>
                  )
                })}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={Math.max(activeColumns.length, 1)}
                    className="h-24 text-center text-muted-foreground"
                  >
                    {t(emptyKey ?? "reports.empty")}
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((row, rowIdx) => {
                  const rowKey =
                    typeof row.id === "string" ? row.id : `row-${rowIdx}`
                  return (
                    <TableRow key={rowKey}>
                      {activeColumns.map((col) => {
                        const isEnd =
                          col.align === "end" || isNumericKind(col.kind)
                        return (
                          <TableCell
                            key={col.key}
                            className={
                              isEnd ? "text-end tabular-nums" : "text-start"
                            }
                          >
                            {col.render
                              ? col.render(row)
                              : formatReportCell(
                                  col.kind,
                                  getPath(row, col.key),
                                  locale,
                                )}
                          </TableCell>
                        )
                      })}
                    </TableRow>
                  )
                })
              )}
            </TableBody>
          </Table>
        </div>

        {table?.truncated ? (
          <div className="flex items-center gap-2 border-t bg-muted/40 px-4 py-2.5 text-xs text-muted-foreground">
            <AlertCircle className="size-4 shrink-0 text-amber-500" />
            <span>{t("reports.truncated", { max: REPORT_ROW_LIMIT })}</span>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}
