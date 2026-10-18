import * as React from "react"
import { Download, Loader2 } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import type { SheetColumn } from "@workspace/domain"
import { useI18n } from "@workspace/i18n/react"

import { exportXlsx } from "@/lib/xlsx-export"

export type ExportButtonProps = {
  columns: SheetColumn[]
  rows: ReadonlyArray<Record<string, unknown>>
  sheetName: string
  fileName: string
  disabled?: boolean
  className?: string
}

export function ExportButton({
  columns,
  rows,
  sheetName,
  fileName,
  disabled = false,
  className,
}: ExportButtonProps) {
  const { t, locale } = useI18n()
  const [exporting, setExporting] = React.useState(false)
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null)

  const isEmpty = rows.length === 0
  const isDisabled = disabled || isEmpty || exporting

  const handleExport = async () => {
    if (isDisabled) return
    setExporting(true)
    setErrorMessage(null)

    try {
      await exportXlsx({
        columns,
        rows,
        sheetName,
        fileName,
        locale,
      })
    } catch (err) {
      const msg = t("reports.exportFailed")
      setErrorMessage(msg)
      console.error("Export error:", err)
      // Never swallow errors
      throw err
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="inline-flex flex-col items-end gap-1">
      <Button
        variant="outline"
        size="sm"
        disabled={isDisabled}
        onClick={() => {
          void handleExport()
        }}
        className={className}
      >
        {exporting ? (
          <Loader2 className="me-1.5 size-4 animate-spin" />
        ) : (
          <Download className="me-1.5 size-4" />
        )}
        <span>{exporting ? t("reports.exporting") : t("reports.export")}</span>
      </Button>
      {errorMessage ? (
        <span className="text-xs text-destructive">{errorMessage}</span>
      ) : null}
    </div>
  )
}
