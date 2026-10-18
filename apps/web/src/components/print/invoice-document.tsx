import { formatDZD } from "@workspace/domain"
import { intlLocale, type MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import type { InvoicePrintDto } from "@/server/commerce"
import { PrintLayout } from "./print-layout"

export function InvoiceDocument({
  invoice,
}: {
  invoice: InvoicePrintDto
}) {
  const { t, locale } = useI18n()
  const iloc = intlLocale(locale)
  const isAr = locale === "ar"

  const hasStamp = BigInt(invoice.stampAmount) > 0n
  const hasTva = invoice.tvaRateBp > 0

  return (
    <PrintLayout
      title={t("sales.print.invoiceTitle")}
      number={invoice.number}
      date={invoice.invoiceDate}
      locale={locale as "ar" | "fr"}
      tenantName={invoice.tenantName}
      headerText={invoice.headerText}
    >
      {/* Customer & Invoice References */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {/* Customer Info */}
        <div className="rounded-lg border p-4 bg-neutral-50/50 print:bg-transparent space-y-1 text-xs">
          <span className="font-semibold text-neutral-500 uppercase tracking-wider block text-[11px]">
            {t("sales.print.customer")}
          </span>
          <p className="text-base font-bold text-neutral-900">
            {invoice.customer.name}
          </p>
          {invoice.customer.address && (
            <p className="text-neutral-600">{invoice.customer.address}</p>
          )}
          {invoice.customer.wilaya && (
            <p className="text-neutral-600">{invoice.customer.wilaya}</p>
          )}
          {invoice.customer.taxIds && (
            <p className="text-neutral-500 font-mono pt-1 text-[11px]">
              {invoice.customer.taxIds}
            </p>
          )}
        </div>

        {/* References */}
        <div className="rounded-lg border p-4 bg-neutral-50/50 print:bg-transparent space-y-1.5 text-xs">
          <p>
            <span className="text-neutral-500 font-medium">
              {t("sales.deliveries.deliveryNote")} :{" "}
            </span>
            <span className="font-semibold text-neutral-900">
              {invoice.delivery.number}
            </span>
          </p>
          <p>
            <span className="text-neutral-500 font-medium">
              {t("sales.orders.title")} :{" "}
            </span>
            <span className="font-semibold text-neutral-900">
              {invoice.orderNumber}
            </span>
          </p>
          <p>
            <span className="text-neutral-500 font-medium">
              {t("sales.invoices.paymentTerms")} :{" "}
            </span>
            <span className="font-semibold">
              {t(`sales.paymentTerms.${invoice.paymentTerms}` as MessageKey)}
            </span>
          </p>
          <p>
            <span className="text-neutral-500 font-medium">
              {t("sales.invoices.dueDate")} :{" "}
            </span>
            <span className="font-semibold">{invoice.dueDate}</span>
          </p>
        </div>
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
            {invoice.lines.map((l, idx) => (
              <tr key={idx} className="print:border-b print:border-neutral-200">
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

      {/* Totals Breakdown */}
      <div className="flex justify-end pt-2">
        <div className="w-full sm:w-72 space-y-1.5 text-xs">
          <div className="flex justify-between py-1 border-b text-neutral-700">
            <span>{t("sales.invoices.subtotal")} :</span>
            <span className="font-mono">
              {formatDZD(BigInt(invoice.subtotal), iloc)}
            </span>
          </div>

          <div className="flex justify-between py-1 border-b text-neutral-700">
            <span>
              {hasTva
                ? `${t("sales.invoices.tva")} (${(invoice.tvaRateBp / 100).toFixed(2)} %)`
                : t("sales.invoices.tvaExempt")} :
            </span>
            <span className="font-mono">
              {formatDZD(BigInt(invoice.tvaAmount), iloc)}
            </span>
          </div>

          {hasStamp && (
            <div className="flex justify-between py-1 border-b text-neutral-700">
              <span>{t("sales.invoices.stamp")} :</span>
              <span className="font-mono">
                {formatDZD(BigInt(invoice.stampAmount), iloc)}
              </span>
            </div>
          )}

          <div className="flex justify-between items-center py-2 border-t-2 border-neutral-900 text-sm font-bold text-neutral-900">
            <span>{t("sales.invoices.total")} :</span>
            <span className="font-mono text-base">
              {formatDZD(BigInt(invoice.total), iloc)}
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
