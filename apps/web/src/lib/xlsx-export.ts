import { toSheetRows, type SheetColumn } from "@workspace/domain"
import type { Cell, Row, SheetData, SheetOptions } from "write-excel-file/browser"

/** Binary content accepted by the browser build (images); not used here. */
type FileContent = File | Blob | ArrayBuffer

/**
 * Exports data rows and columns to an Excel (.xlsx) file in the browser.
 * - Dynamic import of `write-excel-file` keeps it out of the main bundle.
 * - Cells are typed (Number, String, Date) with appropriate formats.
 * - Sheet name is capped at 31 characters.
 * - Right-to-left layout enabled when the viewer locale is Arabic.
 * - Header row is frozen (sticky).
 */
export async function exportXlsx(input: {
  columns: SheetColumn[]
  rows: ReadonlyArray<Record<string, unknown>>
  sheetName: string
  fileName: string
  locale: "ar" | "fr"
}): Promise<void> {
  const sheetRows = toSheetRows(input.columns, input.rows)

  const data: SheetData = sheetRows.map((row): Row =>
    row.map((cell): Cell => {
      if (cell === null) return null
      if (cell.type === "string") {
        return {
          type: String,
          value: cell.value,
          ...(cell.bold ? { fontWeight: "bold" as const } : {}),
        }
      }
      if (cell.type === "number") {
        return {
          type: Number,
          value: cell.value,
          format: cell.format,
        }
      }
      if (cell.type === "date") {
        return {
          type: Date,
          value: cell.value,
          format: cell.format,
        }
      }
      return { type: String, value: String((cell as { value?: unknown }).value ?? "") }
    }),
  )

  const columns = input.columns.map((col) => ({
    width: col.width ?? Math.max(col.header.length + 3, 12),
  }))

  const sheet = input.sheetName.slice(0, 31)
  const fileName = input.fileName.endsWith(".xlsx") ? input.fileName : `${input.fileName}.xlsx`

  const options: SheetOptions<FileContent> = {
    columns,
    sheet,
    rightToLeft: input.locale === "ar",
    stickyRowsCount: 1,
  }

  // Loaded with dynamic import() on click so it stays out of the main bundle
  const { default: writeXlsxFile } = await import("write-excel-file/browser")

  await writeXlsxFile(data, options).toFile(fileName)
}
