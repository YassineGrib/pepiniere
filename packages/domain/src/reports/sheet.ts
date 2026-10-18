export type SheetColumnKind =
  | "text"
  | "int"
  | "decimal"
  | "money"
  | "rate"
  | "date"

export type SheetColumn = {
  key: string
  header: string
  kind: SheetColumnKind
  width?: number
}

export type SheetCell =
  | { type: "string"; value: string; bold?: boolean }
  | { type: "number"; value: number; format: "#,##0" | "#,##0.00" | "#,##0.###" | "0.00%" }
  | { type: "date"; value: Date; format: "dd/mm/yyyy" }
  | null

const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER)

/**
 * Transforms report column definitions and data rows into structured sheet cells
 * suitable for Excel export.
 * - Header row contains bold string cells.
 * - Money is converted from centimes to a number with 2 decimal places.
 * - Rates (in basis points) are converted to a decimal ratio with "0.00%" format.
 * - Integers and decimals are parsed to numbers.
 * - Dates (ISO "YYYY-MM-DD") become UTC Date objects with "dd/mm/yyyy" format.
 * - Empty/null/undefined values become null cells.
 */
export function toSheetRows(
  columns: readonly SheetColumn[],
  rows: ReadonlyArray<Record<string, unknown>>,
): SheetCell[][] {
  const headerRow: SheetCell[] = columns.map((col) => ({
    type: "string",
    value: col.header,
    bold: true,
  }))

  const result: SheetCell[][] = [headerRow]

  for (const row of rows) {
    const dataRow: SheetCell[] = []
    for (const col of columns) {
      const raw = row[col.key]

      if (
        raw === null ||
        raw === undefined ||
        (typeof raw === "string" && raw.trim() === "")
      ) {
        dataRow.push(null)
        continue
      }

      switch (col.kind) {
        case "money": {
          let c: bigint
          if (typeof raw === "bigint") {
            c = raw
          } else if (typeof raw === "number") {
            c = BigInt(Math.round(raw))
          } else if (typeof raw === "string") {
            const clean = raw.trim().replace(/\s/g, "")
            if (!/^-?\d+$/.test(clean)) {
              dataRow.push({ type: "string", value: String(raw) })
              break
            }
            c = BigInt(clean)
          } else {
            dataRow.push({ type: "string", value: String(raw) })
            break
          }

          if (c > MAX_SAFE_BIGINT || c < -MAX_SAFE_BIGINT) {
            throw new RangeError(
              `Money value ${c} exceeds Number.MAX_SAFE_INTEGER`,
            )
          }

          const value = Number(c) / 100
          dataRow.push({
            type: "number",
            value,
            format: "#,##0.00",
          })
          break
        }

        case "rate": {
          let bp: number
          if (typeof raw === "number") {
            bp = raw
          } else if (typeof raw === "bigint") {
            bp = Number(raw)
          } else if (typeof raw === "string") {
            bp = Number(raw.trim())
          } else {
            dataRow.push({ type: "string", value: String(raw) })
            break
          }

          if (!Number.isFinite(bp)) {
            dataRow.push({ type: "string", value: String(raw) })
            break
          }

          dataRow.push({
            type: "number",
            value: bp / 10_000,
            format: "0.00%",
          })
          break
        }

        case "int": {
          let num: number
          if (typeof raw === "number") {
            num = raw
          } else if (typeof raw === "bigint") {
            num = Number(raw)
          } else if (typeof raw === "string") {
            const clean = raw.replace(/\s/g, "")
            num = Number(clean)
          } else {
            dataRow.push({ type: "string", value: String(raw) })
            break
          }

          if (!Number.isFinite(num)) {
            dataRow.push({ type: "string", value: String(raw) })
            break
          }

          dataRow.push({
            type: "number",
            value: num,
            format: "#,##0",
          })
          break
        }

        case "decimal": {
          let num: number
          if (typeof raw === "number") {
            num = raw
          } else if (typeof raw === "bigint") {
            num = Number(raw)
          } else if (typeof raw === "string") {
            const clean = raw.replace(/\s/g, "").replace(",", ".")
            num = Number(clean)
          } else {
            dataRow.push({ type: "string", value: String(raw) })
            break
          }

          if (!Number.isFinite(num)) {
            dataRow.push({ type: "string", value: String(raw) })
            break
          }

          dataRow.push({
            type: "number",
            value: num,
            format: "#,##0.###",
          })
          break
        }

        case "date": {
          if (raw instanceof Date) {
            dataRow.push({
              type: "date",
              value: raw,
              format: "dd/mm/yyyy",
            })
            break
          }
          if (typeof raw === "string") {
            const trimmed = raw.trim()
            const parts = trimmed.split("-").map(Number)
            const y = parts[0]
            const m = parts[1]
            const d = parts[2]
            if (
              y !== undefined &&
              m !== undefined &&
              d !== undefined &&
              !isNaN(y) &&
              !isNaN(m) &&
              !isNaN(d)
            ) {
              const dt = new Date(Date.UTC(y, m - 1, d))
              dataRow.push({
                type: "date",
                value: dt,
                format: "dd/mm/yyyy",
              })
              break
            }
          }
          dataRow.push({ type: "string", value: String(raw) })
          break
        }

        case "text":
        default: {
          dataRow.push({ type: "string", value: String(raw) })
          break
        }
      }
    }
    result.push(dataRow)
  }

  return result
}

function cleanFilePart(part: string): string {
  return part.toLowerCase().replace(/[^a-z0-9-]/g, "-")
}

/**
 * Builds an ASCII-safe file name for report export:
 * `<group>-<section>-<from>_<to>.xlsx`
 */
export function sheetFileName(
  group: string,
  section: string,
  from: string,
  to: string,
): string {
  const g = cleanFilePart(group)
  const s = cleanFilePart(section)
  const f = cleanFilePart(from)
  const t = cleanFilePart(to)
  return `${g}-${s}-${f}_${t}.xlsx`
}
