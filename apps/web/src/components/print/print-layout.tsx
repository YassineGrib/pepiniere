import React from "react"
import { ArrowLeft, Printer } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import { useI18n } from "@workspace/i18n/react"

export function PrintLayout({
  title,
  number,
  date,
  locale,
  tenantName,
  headerText,
  children,
}: {
  title: string
  number: string
  date: string
  locale: "ar" | "fr"
  tenantName: string
  headerText?: string
  children: React.ReactNode
}) {
  const { t } = useI18n()
  const isRtl = locale === "ar"
  // The header policy is free text: escaped line breaks (a literal backslash
  // followed by "n", typed or pasted) must render as real line breaks, never
  // as a stray "n". If header text is empty, whitespace, or a stray "n" / "\n",
  // treat it as empty.
  const raw = (headerText ?? "")
    .replace(/\\r\\n|\\r/g, "\n")
    .replace(/\\n/g, "\n")
    .replace(/\r\n?/g, "\n")
    .trim()
  const header = /^[n\s\\]*$/i.test(raw)
    ? ""
    : raw
        .replace(/^\\?n\s*/i, "")
        .replace(/\s*\\?n$/i, "")
        .trim()
  const cleanTenantName = (tenantName ?? "")
    .replace(/^\\?n\s*/i, "")
    .trim()

  return (
    <div
      dir={isRtl ? "rtl" : "ltr"}
      lang={locale}
      className="min-h-screen bg-neutral-100 text-neutral-900 print:bg-white print:text-black font-sans antialiased"
    >
      <style>{`
        @page {
          size: A4;
          margin: 15mm;
        }
        @media print {
          .no-print {
            display: none !important;
          }
          body {
            background: white !important;
            color: black !important;
          }
          .print-sheet {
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
            <ArrowLeft className="me-1.5 size-4 rtl:rotate-180" />
            {t("print.back")}
          </Button>
          <div className="h-4 w-px bg-border" />
          <span className="font-semibold text-sm">
            {title} — {number}
          </span>
        </div>

        <Button onClick={() => window.print()} size="sm">
          <Printer className="me-2 size-4" />
          {t("sales.invoices.print")}
        </Button>
      </header>

      {/* Printable Paper Canvas */}
      <main className="p-4 sm:p-8 print:p-0 flex justify-center">
        <div className="print-sheet w-full max-w-[210mm] min-h-[297mm] bg-white p-8 sm:p-12 shadow-md border print:shadow-none print:border-none space-y-6">
          {/* Header Block: Nursery Details */}
          <div className="flex flex-col sm:flex-row justify-between items-start gap-4 border-b pb-6">
            <div className="space-y-1 max-w-[60%]">
              <h2 className="text-xl font-bold tracking-tight text-neutral-900">
                {cleanTenantName || t("print.nursery")}
              </h2>
              {header ? (
                <p className="text-xs text-neutral-600 whitespace-pre-line leading-relaxed">
                  {header}
                </p>
              ) : null}
            </div>

            <div className="text-end space-y-1 self-end sm:self-auto">
              <h1 className="text-2xl font-extrabold uppercase tracking-wide text-neutral-800">
                {title}
              </h1>
              <p className="text-sm font-semibold font-mono text-neutral-700">
                {number}
              </p>
              <p className="text-xs text-neutral-500">
                {t("print.date")} : {date}
              </p>
            </div>
          </div>

          {/* Document Content */}
          <div className="space-y-6">
            {children}
          </div>
        </div>
      </main>
    </div>
  )
}
