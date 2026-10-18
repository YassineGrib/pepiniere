import { useCallback, useEffect, useState } from "react"
import { Link } from "@tanstack/react-router"
import { AlertCircle, Clock, Printer } from "lucide-react"

import { Button, buttonVariants } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"
import { COST_COMPONENTS, formatDZD } from "@workspace/domain"
import { intlLocale  } from "@workspace/i18n"
import type {MessageKey} from "@workspace/i18n";
import { useI18n } from "@workspace/i18n/react"

import { formatStockNumber } from "@/components/stock/quantity-format"
import { getBatchCostFn  } from "@/server/costing"
import type {BatchCostDto} from "@/server/costing";

export function BatchCostsSection({
  batchId,
  status,
}: {
  batchId: string
  status?: string
}) {
  const { t, locale } = useI18n()
  const iloc = intlLocale(locale)

  const [cost, setCost] = useState<BatchCostDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const loadCost = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await getBatchCostFn({ data: { batchId } })
      setCost(res)
    } catch (err) {
      setError(err instanceof Error ? err.message : "errors.unexpected")
    } finally {
      setLoading(false)
    }
  }, [batchId])

  useEffect(() => {
    void loadCost()
  }, [loadCost])

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <Card key={i} className="p-4 space-y-2 animate-pulse">
              <div className="h-3 w-16 bg-muted/60 rounded" />
              <div className="h-6 w-24 bg-muted/60 rounded" />
              <div className="h-2 w-10 bg-muted/60 rounded" />
            </Card>
          ))}
        </div>
        <Card className="p-6 h-64 animate-pulse bg-muted/20" />
      </div>
    )
  }

  if (error || !cost) {
    return (
      <Card className="p-6 text-center space-y-3">
        <div className="mx-auto flex size-10 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <AlertCircle className="size-5" />
        </div>
        <p className="text-sm font-medium text-destructive">
          {t((error ?? "errors.unexpected") as MessageKey)}
        </p>
        <Button variant="outline" size="sm" onClick={() => void loadCost()}>
          {t("stock.actions.retry")}
        </Button>
      </Card>
    )
  }

  const totalCentimes = BigInt(cost.total)
  const isClosed = cost.final || status === "closed"

  return (
    <div className="space-y-6">
      {/* Header with Print action */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold">{t("costs.batch.title")}</h2>
          <p className="text-xs text-muted-foreground">
            {isClosed ? t("costs.batch.final") : t("costs.batch.toDate")} :{" "}
            <span className="font-mono font-medium text-foreground">
              {formatDZD(totalCentimes, iloc)}
            </span>
          </p>
        </div>
        <Link
          to="/print/batch-cost/$id"
          params={{ id: batchId }}
          target="_blank"
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          <Printer className="me-1.5 size-3.5" />
          {t("costs.batch.printSheet")}
        </Link>
      </div>

      {/* Pending labour notice */}
      {cost.pendingLabour.count > 0 && (
        <div
          role="status"
          className="flex items-center justify-between rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-300"
        >
          <div className="flex items-center gap-2">
            <Clock className="size-4 shrink-0" />
            <span className="font-medium">{t("costs.batch.pendingLabour")}</span>
          </div>
          <div className="font-mono text-xs">
            {t("costs.batch.pendingLabourCount", { count: cost.pendingLabour.count })} · {formatDZD(BigInt(cost.pendingLabour.amount), iloc)}
          </div>
        </div>
      )}

      {/* 6 Component Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {COST_COMPONENTS.map((comp) => {
          const compCentimes = BigInt(cost.components[comp])
          const pct =
            totalCentimes > 0n
              ? Number(Number((compCentimes * 10000n) / totalCentimes) / 100).toFixed(1).replace(".", ",")
              : "0,0"

          return (
            <Card key={comp} className="p-3.5 flex flex-col justify-between space-y-1">
              <span className="text-xs text-muted-foreground block truncate">
                {t(`costs.components.${comp}` as MessageKey)}
              </span>
              <div>
                <span className="text-base font-bold font-mono block">
                  {formatDZD(compCentimes, iloc)}
                </span>
                <span className="text-[11px] text-muted-foreground font-mono">
                  {pct} %
                </span>
              </div>
            </Card>
          )
        })}
      </div>

      {/* Counts & Unit Costs */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {/* Sown sachets */}
        <Card className="p-3.5 space-y-1">
          <span className="text-xs text-muted-foreground block">
            {t("costs.batch.sownSachets")}
          </span>
          <span className="text-lg font-bold font-mono block">
            {formatStockNumber(cost.sownSachets, locale)}
          </span>
        </Card>

        {/* Healthy seedlings */}
        <Card className="p-3.5 space-y-1">
          <span className="text-xs text-muted-foreground block">
            {t("costs.batch.healthy")}
          </span>
          <span className="text-lg font-bold font-mono block text-emerald-600 dark:text-emerald-400">
            {formatStockNumber(cost.healthy, locale)}
          </span>
        </Card>

        {/* Cost per sown sachet */}
        <Card className="p-3.5 space-y-1">
          <span className="text-xs text-muted-foreground block">
            {t("costs.batch.perSownSachet")}
          </span>
          <span className="text-lg font-bold font-mono block">
            {cost.perSownSachet !== null
              ? formatDZD(BigInt(cost.perSownSachet), iloc)
              : "—"}
          </span>
        </Card>

        {/* Cost per healthy seedling */}
        <Card className="p-3.5 space-y-1">
          <span className="text-xs text-muted-foreground block">
            {t("costs.batch.perHealthy")}
          </span>
          {cost.perHealthy !== null ? (
            <span className="text-lg font-bold font-mono block text-emerald-600 dark:text-emerald-400">
              {formatDZD(BigInt(cost.perHealthy), iloc)}
            </span>
          ) : (
            <div className="space-y-1">
              <span className="text-lg font-bold font-mono block text-muted-foreground">—</span>
              <p className="text-[10px] text-muted-foreground leading-tight">
                {t("costs.batch.noHealthy")}
              </p>
            </div>
          )}
        </Card>

        {/* Loss effect */}
        <Card className="p-3.5 space-y-1 col-span-2 sm:col-span-1">
          <span className="text-xs text-muted-foreground block">
            {t("costs.batch.lossEffect")}
          </span>
          <span className="text-lg font-bold font-mono block text-amber-600 dark:text-amber-400">
            {cost.lossEffect !== null
              ? `+${formatDZD(BigInt(cost.lossEffect), iloc)}`
              : "—"}
          </span>
        </Card>
      </div>

      {/* Stage Table with Running Total */}
      <Card className="p-5 space-y-3">
        <h3 className="text-sm font-semibold">{t("production.batches.tabs.operations")} & {t("costs.batch.cumulative")}</h3>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-1/3">Stade</TableHead>
              <TableHead className="text-end">Montant</TableHead>
              <TableHead className="text-end">{t("costs.batch.cumulative")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {cost.stages.map((stage) => (
              <TableRow key={stage.stage}>
                <TableCell className="font-medium">
                  {t(`costs.stages.${stage.stage}` as MessageKey)}
                </TableCell>
                <TableCell className="text-end font-mono">
                  {formatDZD(BigInt(stage.amount), iloc)}
                </TableCell>
                <TableCell className="text-end font-mono font-medium">
                  {formatDZD(BigInt(stage.cumulative), iloc)}
                </TableCell>
              </TableRow>
            ))}
            <TableRow className="border-t-2 font-bold bg-muted/20">
              <TableCell>
                {isClosed ? t("costs.batch.final") : t("costs.batch.toDate")}
              </TableCell>
              <TableCell className="text-end font-mono text-muted-foreground">—</TableCell>
              <TableCell className="text-end font-mono">
                {formatDZD(totalCentimes, iloc)}
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </Card>

      {/* Care Records Breakdown */}
      {cost.careRecords.length > 0 && (
        <Card className="p-5 space-y-3">
          <h3 className="text-sm font-semibold">{t("costs.batch.careRecords")}</h3>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("stock.columns.date")}</TableHead>
                <TableHead>{t("stock.columns.type")}</TableHead>
                <TableHead className="text-end">{t("costs.overhead.share")}</TableHead>
                <TableHead className="text-end">{t("costs.components.care_materials")}</TableHead>
                <TableHead className="text-end">{t("costs.components.care_labour")}</TableHead>
                <TableHead className="text-end">{t("costs.batch.totalHeader")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {cost.careRecords.map((cr) => {
                const mat = BigInt(cr.materials)
                const lab = BigInt(cr.labour)
                const sharePct = (
                  Number(Number(BigInt(cr.shareMicro)) / 10000)
                ).toFixed(2).replace(".", ",")

                return (
                  <TableRow key={cr.id}>
                    <TableCell className="font-mono text-xs">{cr.recordDate}</TableCell>
                    <TableCell>
                      {t(`care.types.${cr.type}` as MessageKey) || cr.type}
                    </TableCell>
                    <TableCell className="text-end font-mono text-xs">{sharePct} %</TableCell>
                    <TableCell className="text-end font-mono">{formatDZD(mat, iloc)}</TableCell>
                    <TableCell className="text-end font-mono">{formatDZD(lab, iloc)}</TableCell>
                    <TableCell className="text-end font-mono font-semibold">
                      {formatDZD(mat + lab, iloc)}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </Card>
      )}

      {/* Overhead Months Breakdown */}
      {cost.overheadMonths.length > 0 && (
        <Card className="p-5 space-y-3">
          <h3 className="text-sm font-semibold">{t("costs.batch.overheadMonths")}</h3>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("costs.expenses.month")}</TableHead>
                <TableHead className="text-end">{t("costs.overhead.amount")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {cost.overheadMonths.map((om) => (
                <TableRow key={om.month}>
                  <TableCell className="font-mono font-medium">{om.month}</TableCell>
                  <TableCell className="text-end font-mono">
                    {formatDZD(BigInt(om.amount), iloc)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      {/* Wage Contracts */}
      {cost.contracts.length > 0 && (
        <Card className="p-5 space-y-3">
          <h3 className="text-sm font-semibold">{t("costs.batch.contracts")}</h3>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("costs.expenses.label")}</TableHead>
                <TableHead className="text-end">{t("costs.expenses.amount")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {cost.contracts.map((con) => (
                <TableRow key={con.id}>
                  <TableCell className="font-medium">{con.description}</TableCell>
                  <TableCell className="text-end font-mono">
                    {formatDZD(BigInt(con.amount), iloc)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </div>
  )
}
