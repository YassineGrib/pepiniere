import { ArrowLeft, Printer } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import { intlLocale } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import type { BatchLabelDto } from "@/server/print-batch"

export function BatchLabelDocument({
  label,
  copies = 8,
  onCopiesChange,
}: {
  label: BatchLabelDto
  copies?: number
  onCopiesChange?: (copies: number) => void
}) {
  const { t, locale } = useI18n()
  const iloc = intlLocale(locale)
  const isRtl = locale === "ar"

  const safeCopies = Math.max(1, Math.min(48, copies))
  const labels = Array.from({ length: safeCopies })

  return (
    <div
      dir={isRtl ? "rtl" : "ltr"}
      lang={locale}
      className="min-h-screen bg-neutral-100 text-neutral-900 print:bg-white print:text-black font-sans antialiased"
    >
      <style>{`
        @page {
          size: A4;
          margin: 10mm;
        }
        @media print {
          .no-print {
            display: none !important;
          }
          body {
            background: white !important;
            color: black !important;
          }
          .label-sheet {
            box-shadow: none !important;
            border: none !important;
            margin: 0 !important;
            width: 100% !important;
            max-width: 100% !important;
            padding: 0 !important;
          }
        }
      `}</style>

      {/* Screen-only Toolbar */}
      <header className="no-print sticky top-0 z-30 flex items-center justify-between border-b bg-background/95 px-6 py-3 shadow-xs backdrop-blur-sm">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => window.history.back()}
          >
            <ArrowLeft className="me-1.5 size-4" />
            Retour
          </Button>
          <div className="h-4 w-px bg-border" />
          <span className="font-semibold text-sm">
            {t("print.batchLabel.title")} — {label.batchNumber}
          </span>
        </div>

        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2">
            <label htmlFor="copies-input" className="text-xs text-muted-foreground font-medium">
              {t("print.batchLabel.copies")} :
            </label>
            <input
              id="copies-input"
              type="number"
              min={1}
              max={48}
              value={safeCopies}
              onChange={(e) => {
                const val = Number(e.target.value)
                if (Number.isInteger(val) && val >= 1 && val <= 48) {
                  onCopiesChange?.(val)
                }
              }}
              className="w-16 h-8 text-xs font-mono rounded-md border border-input bg-background px-2 text-center"
            />
          </div>

          <Button onClick={() => window.print()} size="sm">
            <Printer className="me-2 size-4" />
            {t("print.batchLabel.print")}
          </Button>
        </div>
      </header>

      {/* Printable Labels Canvas */}
      <main className="p-4 sm:p-8 print:p-0 flex justify-center">
        <div className="label-sheet w-full max-w-[210mm] bg-white p-4 sm:p-6 print:p-0 shadow-md border print:shadow-none print:border-none">
          <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-3">
            {labels.map((_, index) => (
              <div
                key={index}
                className="break-inside-avoid border-2 border-neutral-800 rounded-md p-3.5 bg-white flex flex-col justify-between h-[64mm] print:h-[64mm] box-border shadow-xs print:shadow-none"
                style={{ breakInside: "avoid", pageBreakInside: "avoid" }}
              >
                {/* Header: Nursery Name & Sachet Type */}
                <div className="flex items-center justify-between gap-2 border-b border-neutral-200 pb-1.5">
                  <span className="text-[10px] font-semibold text-neutral-600 uppercase tracking-wider truncate">
                    {label.tenantName || "Pépinière"}
                  </span>
                  <span className="text-[10px] font-mono px-1.5 py-0.2 bg-neutral-100 rounded border border-neutral-300 text-neutral-700 shrink-0">
                    {label.sachetType}
                  </span>
                </div>

                {/* Primary: Batch Number & Species Names */}
                <div className="py-1">
                  <div className="text-xl sm:text-2xl font-bold font-mono tracking-tight text-neutral-900 leading-none">
                    {label.batchNumber}
                  </div>
                  <div className="text-xs sm:text-sm font-semibold text-neutral-800 mt-1 line-clamp-1">
                    {label.speciesNameFr} / {label.speciesNameAr}
                  </div>
                </div>

                {/* Details Footer: Sowing, Sachets, Location, Expected */}
                <div className="border-t border-neutral-200 pt-1.5 grid grid-cols-2 gap-x-2 gap-y-0.5 text-[11px] leading-tight">
                  <div>
                    <span className="text-neutral-500 font-medium">
                      {t("print.batchLabel.sowingDate")} :{" "}
                    </span>
                    <span className="font-semibold font-mono text-neutral-900">
                      {label.sowingDate ?? label.firstSowingDate ?? "—"}
                    </span>
                  </div>

                  <div className="text-end">
                    <span className="text-neutral-500 font-medium">
                      {t("print.batchLabel.sachets")} :{" "}
                    </span>
                    <span className="font-bold font-mono text-neutral-900">
                      {label.sachetsSown.toLocaleString(iloc)}
                    </span>
                  </div>

                  {label.location ? (
                    <div className="col-span-2 truncate">
                      <span className="text-neutral-500 font-medium">
                        {t("print.batchLabel.location")} :{" "}
                      </span>
                      <span className="font-medium text-neutral-800">
                        {label.location}
                      </span>
                    </div>
                  ) : null}

                  {label.expectedReadyDate ? (
                    <div className="col-span-2">
                      <span className="text-neutral-500 font-medium">
                        {t("print.batchLabel.expectedReady")} :{" "}
                      </span>
                      <span className="font-semibold font-mono text-neutral-900">
                        {label.expectedReadyDate}
                      </span>
                    </div>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </div>
      </main>
    </div>
  )
}

export { BatchLabelDocument as BatchLabel }
