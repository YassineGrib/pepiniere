import { formatDZD } from "@workspace/domain"
import { intlLocale } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import type { QuotePrintDto } from "@/server/commerce"
import { PrintLayout } from "./print-layout"

export function QuoteDocument({
  quote,
}: {
  quote: QuotePrintDto
}) {
  const { t, locale } = useI18n()
  const iloc = intlLocale(locale)
  const isAr = locale === "ar"

  return (
    <PrintLayout
      title={t("sales.print.quoteTitle")}
      number={quote.number}
      date={quote.orderDate}
      locale={locale as "ar" | "fr"}
      tenantName={quote.tenantName}
      headerText={quote.headerText}
    >
      {/* Customer block */}
      <div className="rounded-lg border p-4 bg-neutral-50/50 print:bg-transparent space-y-1 text-xs">
        <span className="font-semibold text-neutral-500 uppercase tracking-wider block text-[11px]">
          {t("sales.print.customer")}
        </span>
        <p className="text-base font-bold text-neutral-900">
          {quote.customer.name}
        </p>
      </div>

      {/* Lines Table */}
      <div className="border rounded-lg overflow-hidden">
        <table className="w-full text-xs text-left rtl:text-right border-collapse">
          <thead>
            <tr className="border-b bg-neutral-100/75 print:bg-neutral-100 text-neutral-700 font-semibold">
              <th className="py-2.5 px-3">{t("sales.orders.batch")}</th>
              <th className="py-2.5 px-3">{t("sales.orders.species")}</th>
              <th className="py-2.5 px-3 text-end">{t("sales.orders.qty")}</th>
              <th className="py-2.5 px-3 text-end">{t("sales.orders.unitPrice")}</th>
              <th className="py-2.5 px-3 text-end">{t("sales.orders.amount")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-200">
            {quote.lines.map((l) => (
              <tr key={l.batchId} className="print:border-b print:border-neutral-200">
                <td className="py-2 px-3 font-medium">{l.batchNumber}</td>
                <td className="py-2 px-3">
                  {isAr ? l.speciesNameAr || l.speciesNameFr : l.speciesNameFr || l.speciesNameAr}
                </td>
                <td className="py-2 px-3 text-end font-semibold">{l.qty}</td>
                <td className="py-2 px-3 text-end font-mono">
                  {formatDZD(BigInt(l.unitPrice), iloc)}
                </td>
                <td className="py-2 px-3 text-end font-semibold font-mono">
                  {formatDZD(BigInt(l.amount), iloc)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Totals & Notes */}
      <div className="flex flex-col sm:flex-row justify-between items-start gap-6 pt-2">
        <div className="text-xs text-neutral-500 space-y-1">
          <p className="font-medium text-neutral-700">
            {t("sales.print.validity")}
          </p>
          {quote.tvaRateBp > 0 ? (
            <p>
              {t("print.tva")} : {(quote.tvaRateBp / 100).toFixed(2)} %
            </p>
          ) : (
            <p>{t("print.tvaExempt")}</p>
          )}
          {quote.notes && <p className="italic">{quote.notes}</p>}
        </div>

        <div className="w-full sm:w-64 space-y-1.5 text-xs">
          <div className="flex justify-between items-center py-1.5 border-t-2 border-neutral-800 text-sm font-bold text-neutral-900">
            <span>{t("sales.orders.total")} :</span>
            <span className="font-mono">
              {formatDZD(BigInt(quote.total), iloc)}
            </span>
          </div>
        </div>
      </div>

      {/* Signatures Block */}
      <div className="grid grid-cols-2 gap-8 pt-12 text-xs">
        <div className="border-t pt-2 text-center text-neutral-600">
          <p className="font-semibold text-neutral-800 mb-12">
            {t("sales.print.signatureCustomer")}
          </p>
        </div>
        <div className="border-t pt-2 text-center text-neutral-600">
          <p className="font-semibold text-neutral-800 mb-12">
            {t("sales.print.signatureNursery")}
          </p>
        </div>
      </div>
    </PrintLayout>
  )
}
