import { useI18n } from "@workspace/i18n/react"

import type { DeliveryPrintDto } from "@/server/commerce"
import { PrintLayout } from "./print-layout"

export function DeliveryNote({
  delivery,
}: {
  delivery: DeliveryPrintDto
}) {
  const { t, locale } = useI18n()
  const isAr = locale === "ar"

  const totalQty = delivery.items.reduce((sum, it) => sum + it.qty, 0)

  return (
    <PrintLayout
      title={t("sales.print.deliveryTitle")}
      number={delivery.number}
      date={delivery.deliveryDate}
      locale={locale as "ar" | "fr"}
      tenantName={delivery.tenantName}
      headerText={delivery.headerText}
    >
      {/* Customer & Order Reference */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {/* Customer Info */}
        <div className="rounded-lg border p-4 bg-neutral-50/50 print:bg-transparent space-y-1 text-xs">
          <span className="font-semibold text-neutral-500 uppercase tracking-wider block text-[11px]">
            {t("sales.print.customer")}
          </span>
          <p className="text-base font-bold text-neutral-900">
            {delivery.customer.name}
          </p>
        </div>

        {/* Order Reference & Logistics */}
        <div className="rounded-lg border p-4 bg-neutral-50/50 print:bg-transparent space-y-1 text-xs">
          <p>
            <span className="text-neutral-500 font-medium">
              {t("sales.orders.title")} :{" "}
            </span>
            <span className="font-semibold text-neutral-900">
              {delivery.order.number}
            </span>
          </p>
          {delivery.recipient && (
            <p>
              <span className="text-neutral-500 font-medium">
                {t("sales.deliveries.recipient")} :{" "}
              </span>
              <span className="font-semibold">{delivery.recipient}</span>
            </p>
          )}
          {delivery.vehicle && (
            <p>
              <span className="text-neutral-500 font-medium">
                {t("sales.deliveries.vehicle")} :{" "}
              </span>
              <span className="font-semibold">{delivery.vehicle}</span>
            </p>
          )}
          {delivery.driver && (
            <p>
              <span className="text-neutral-500 font-medium">
                {t("sales.deliveries.driver")} :{" "}
              </span>
              <span className="font-semibold">{delivery.driver}</span>
            </p>
          )}
        </div>
      </div>

      {/* Lines Table without prices or costs */}
      <div className="border rounded-lg overflow-hidden">
        <table className="w-full text-xs text-left rtl:text-right border-collapse">
          <thead>
            <tr className="border-b bg-neutral-100/75 print:bg-neutral-100 text-neutral-700 font-semibold">
              <th className="py-2.5 px-3">{t("sales.orders.batch")}</th>
              <th className="py-2.5 px-3">{t("sales.orders.species")}</th>
              <th className="py-2.5 px-3">{t("sales.deliveries.location")}</th>
              <th className="py-2.5 px-3 text-end">{t("sales.orders.qty")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-200">
            {delivery.items.map((it) => (
              <tr key={it.id} className="print:border-b print:border-neutral-200">
                <td className="py-2 px-3 font-medium">{it.batchNumber}</td>
                <td className="py-2 px-3">
                  {isAr ? it.speciesNameAr || it.speciesNameFr : it.speciesNameFr || it.speciesNameAr}
                </td>
                <td className="py-2 px-3">{it.locationName}</td>
                <td className="py-2 px-3 text-end font-semibold text-sm">
                  {it.qty}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-neutral-800 bg-neutral-50/50 print:bg-transparent font-bold">
              <td colSpan={3} className="py-2 px-3 text-end">
                {t("sales.orders.total")} :
              </td>
              <td className="py-2 px-3 text-end text-sm">
                {totalQty}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      {delivery.notes && (
        <div className="text-xs text-neutral-600 italic">
          <p>{delivery.notes}</p>
        </div>
      )}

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
