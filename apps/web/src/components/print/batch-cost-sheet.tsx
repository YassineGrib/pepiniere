import { COST_COMPONENTS, formatDZD } from "@workspace/domain"
import { intlLocale  } from "@workspace/i18n"
import type {MessageKey} from "@workspace/i18n";
import { useI18n } from "@workspace/i18n/react"

import { formatStockNumber } from "@/components/stock/quantity-format"
import type { BatchCostDto } from "@/server/costing"
import type { BatchLabelDto } from "@/server/print-batch"
import { PrintLayout } from "./print-layout"

export function BatchCostSheetDocument({
  cost,
  label,
}: {
  cost: BatchCostDto
  label: BatchLabelDto
}) {
  const { t, locale } = useI18n()
  const iloc = intlLocale(locale)

  const generationDate = new Date().toISOString().slice(0, 10)
  const totalCentimes = BigInt(cost.total)
  const isClosed = cost.final

  return (
    <PrintLayout
      title={t("print.batchCost.title")}
      number={label.batchNumber}
      date={generationDate}
      locale={locale}
      tenantName={label.tenantName}
      headerText={`${label.speciesNameFr} / ${label.speciesNameAr} · ${label.sachetType}`}
    >
      {/* Batch Header & Cost Metadata */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {/* Batch & Species Information */}
        <div className="rounded-lg border p-4 bg-neutral-50/50 print:bg-transparent space-y-1 text-xs">
          <span className="font-semibold text-neutral-500 uppercase tracking-wider block text-[11px]">
            {t("reports.columns.batch")} &amp; {t("reports.columns.species")}
          </span>
          <p className="text-base font-bold text-neutral-900 font-mono">
            {label.batchNumber}
          </p>
          <p className="text-sm font-semibold text-neutral-800">
            {label.speciesNameFr} / {label.speciesNameAr}
          </p>
          <p className="text-neutral-600">
            {t("production.batches.fields.sachetType")} :{" "}
            <span className="font-medium text-neutral-800">{label.sachetType}</span>
          </p>
          {label.location ? (
            <p className="text-neutral-600">
              {t("print.batchLabel.location")} :{" "}
              <span className="font-medium text-neutral-800">{label.location}</span>
            </p>
          ) : null}
        </div>

        {/* Status, Sowing & Availability */}
        <div className="rounded-lg border p-4 bg-neutral-50/50 print:bg-transparent space-y-1.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-neutral-500 uppercase tracking-wider text-[11px]">
              {t("reports.columns.status")}
            </span>
            <span className="font-bold px-2 py-0.5 rounded text-xs border bg-neutral-100 text-neutral-800">
              {isClosed
                ? t("print.batchCost.finalCost")
                : t("print.batchCost.costToDate")}
            </span>
          </div>
          <p>
            <span className="text-neutral-500 font-medium">
              {t("print.batchLabel.sowingDate")} :{" "}
            </span>
            <span className="font-semibold font-mono text-neutral-900">
              {label.sowingDate ?? label.firstSowingDate ?? "—"}
            </span>
          </p>
          {label.expectedReadyDate ? (
            <p>
              <span className="text-neutral-500 font-medium">
                {t("print.batchLabel.expectedReady")} :{" "}
              </span>
              <span className="font-semibold font-mono text-neutral-900">
                {label.expectedReadyDate}
              </span>
            </p>
          ) : null}
          <p className="text-neutral-500 text-[11px] pt-1 border-t">
            {t("print.batchCost.generatedOn", { date: generationDate })}
          </p>
        </div>
      </div>

      {/* Counts & Unit Costs Summary */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
        {/* Sown sachets */}
        <div className="rounded-lg border p-3 bg-neutral-50/50 print:bg-transparent space-y-1">
          <span className="text-neutral-500 block truncate font-medium">
            {t("costs.batch.sownSachets")}
          </span>
          <span className="text-base font-bold font-mono block text-neutral-900">
            {formatStockNumber(cost.sownSachets, locale)}
          </span>
        </div>

        {/* Healthy seedlings */}
        <div className="rounded-lg border p-3 bg-neutral-50/50 print:bg-transparent space-y-1">
          <span className="text-neutral-500 block truncate font-medium">
            {t("costs.batch.healthy")}
          </span>
          <span className="text-base font-bold font-mono block text-emerald-700 dark:text-emerald-400">
            {formatStockNumber(cost.healthy, locale)}
          </span>
        </div>

        {/* Cost per sown sachet */}
        <div className="rounded-lg border p-3 bg-neutral-50/50 print:bg-transparent space-y-1">
          <span className="text-neutral-500 block truncate font-medium">
            {t("costs.batch.perSownSachet")}
          </span>
          <span className="text-base font-bold font-mono block text-neutral-900">
            {cost.perSownSachet !== null
              ? formatDZD(BigInt(cost.perSownSachet), iloc)
              : "—"}
          </span>
        </div>

        {/* Cost per healthy seedling */}
        <div className="rounded-lg border p-3 bg-neutral-50/50 print:bg-transparent space-y-1">
          <span className="text-neutral-500 block truncate font-medium">
            {t("costs.batch.perHealthy")}
          </span>
          <span className="text-base font-bold font-mono block text-emerald-700 dark:text-emerald-400">
            {cost.perHealthy !== null
              ? formatDZD(BigInt(cost.perHealthy), iloc)
              : "—"}
          </span>
        </div>

        {/* Loss effect */}
        <div className="rounded-lg border p-3 bg-neutral-50/50 print:bg-transparent space-y-1 col-span-2 sm:col-span-1">
          <span className="text-neutral-500 block truncate font-medium">
            {t("costs.batch.lossEffect")}
          </span>
          <span className="text-base font-bold font-mono block text-amber-700 dark:text-amber-400">
            {cost.lossEffect !== null
              ? `+${formatDZD(BigInt(cost.lossEffect), iloc)}`
              : "—"}
          </span>
        </div>
      </div>

      {/* Components Table */}
      <div className="space-y-2">
        <h3 className="text-sm font-semibold text-neutral-800">
          {t("costs.batch.title")} ({t("costs.batch.totalHeader")})
        </h3>
        <div className="border rounded-lg overflow-hidden">
          <table className="w-full text-xs text-left rtl:text-right border-collapse">
            <thead>
              <tr className="border-b bg-neutral-100/75 print:bg-neutral-100 text-neutral-700 font-semibold">
                <th className="py-2 px-3">{t("reports.columns.category")}</th>
                <th className="py-2 px-3 text-end font-mono">Part (%)</th>
                <th className="py-2 px-3 text-end font-mono">{t("reports.columns.amount")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200">
              {COST_COMPONENTS.map((comp) => {
                const compCentimes = BigInt(cost.components[comp])
                const pct =
                  totalCentimes > 0n
                    ? Number(Number((compCentimes * 10000n) / totalCentimes) / 100)
                        .toFixed(1)
                        .replace(".", ",")
                    : "0,0"

                return (
                  <tr key={comp}>
                    <td className="py-2 px-3 font-medium text-neutral-900">
                      {t(`costs.components.${comp}` as MessageKey)}
                    </td>
                    <td className="py-2 px-3 text-end font-mono text-neutral-600">
                      {pct} %
                    </td>
                    <td className="py-2 px-3 text-end font-mono font-medium text-neutral-900">
                      {formatDZD(compCentimes, iloc)}
                    </td>
                  </tr>
                )
              })}
              <tr className="border-t-2 font-bold bg-neutral-50/50 print:bg-neutral-100/50">
                <td className="py-2.5 px-3">{t("costs.batch.total")}</td>
                <td className="py-2.5 px-3 text-end font-mono">100,0 %</td>
                <td className="py-2.5 px-3 text-end font-mono text-neutral-900 text-sm">
                  {formatDZD(totalCentimes, iloc)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Stages with Running Totals */}
      <div className="space-y-2">
        <h3 className="text-sm font-semibold text-neutral-800">
          {t("production.batches.tabs.operations")} &amp; {t("costs.batch.cumulative")}
        </h3>
        <div className="border rounded-lg overflow-hidden">
          <table className="w-full text-xs text-left rtl:text-right border-collapse">
            <thead>
              <tr className="border-b bg-neutral-100/75 print:bg-neutral-100 text-neutral-700 font-semibold">
                <th className="py-2 px-3">Stade</th>
                <th className="py-2 px-3 text-end font-mono">{t("reports.columns.amount")}</th>
                <th className="py-2 px-3 text-end font-mono">{t("costs.batch.cumulative")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200">
              {cost.stages.map((stage) => (
                <tr key={stage.stage}>
                  <td className="py-2 px-3 font-medium text-neutral-900">
                    {t(`costs.stages.${stage.stage}` as MessageKey)}
                  </td>
                  <td className="py-2 px-3 text-end font-mono text-neutral-700">
                    {formatDZD(BigInt(stage.amount), iloc)}
                  </td>
                  <td className="py-2 px-3 text-end font-mono font-semibold text-neutral-900">
                    {formatDZD(BigInt(stage.cumulative), iloc)}
                  </td>
                </tr>
              ))}
              <tr className="border-t-2 font-bold bg-neutral-50/50 print:bg-neutral-100/50">
                <td className="py-2.5 px-3">
                  {isClosed
                    ? t("print.batchCost.finalCost")
                    : t("print.batchCost.costToDate")}
                </td>
                <td className="py-2.5 px-3 text-end font-mono text-neutral-400">—</td>
                <td className="py-2.5 px-3 text-end font-mono text-neutral-900 text-sm">
                  {formatDZD(totalCentimes, iloc)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Overhead Months Breakdown */}
      {cost.overheadMonths.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-neutral-800">
            {t("costs.batch.overheadMonths")}
          </h3>
          <div className="border rounded-lg overflow-hidden">
            <table className="w-full text-xs text-left rtl:text-right border-collapse">
              <thead>
                <tr className="border-b bg-neutral-100/75 print:bg-neutral-100 text-neutral-700 font-semibold">
                  <th className="py-2 px-3">{t("costs.expenses.month")}</th>
                  <th className="py-2 px-3 text-end font-mono">{t("costs.overhead.amount")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200">
                {cost.overheadMonths.map((om) => (
                  <tr key={om.month}>
                    <td className="py-2 px-3 font-mono font-medium text-neutral-900">
                      {om.month}
                    </td>
                    <td className="py-2 px-3 text-end font-mono text-neutral-900">
                      {formatDZD(BigInt(om.amount), iloc)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </PrintLayout>
  )
}

export { BatchCostSheetDocument as BatchCostSheet }
