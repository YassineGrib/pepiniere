import { CheckCircle2, RotateCcw } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"
import { formatDZD } from "@workspace/domain"
import { intlLocale  } from "@workspace/i18n"
import type {MessageKey} from "@workspace/i18n";
import { useI18n } from "@workspace/i18n/react"

import { formatStockNumber } from "@/components/stock/quantity-format"
import type { AllocationLineDto } from "@/server/costing"

export function AllocationTable({
  month,
  status,
  lines,
  loading,
  error,
  canManage,
  onAllocate,
  allocating,
  onOpenReopenDialog,
}: {
  month: string
  status: "open" | "allocated"
  lines: AllocationLineDto[]
  loading?: boolean
  error?: string | null
  canManage: boolean
  onAllocate: () => void
  allocating?: boolean
  onOpenReopenDialog: () => void
}) {
  const { t, locale } = useI18n()
  const iloc = intlLocale(locale)

  const isAllocated = status === "allocated"
  const title = isAllocated ? t("costs.overhead.lines") : t("costs.overhead.preview")

  const totalCentimes = lines.reduce((acc, cur) => acc + BigInt(cur.amount), 0n)

  return (
    <Card className="p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b pb-3">
        <div>
          <h3 className="text-base font-semibold">{title}</h3>
          <p className="text-xs text-muted-foreground">
            {month} · {lines.length} {t("production.batches.title").toLowerCase()}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {!isAllocated && canManage && (
            <Button
              size="sm"
              onClick={onAllocate}
              disabled={loading || allocating || lines.length === 0}
              className="gap-1.5"
            >
              <CheckCircle2 className="size-4" />
              {allocating ? "..." : t("costs.overhead.allocate")}
            </Button>
          )}

          {isAllocated && canManage && (
            <Button
              size="sm"
              variant="outline"
              onClick={onOpenReopenDialog}
              className="gap-1.5 text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30"
            >
              <RotateCcw className="size-4" />
              {t("costs.overhead.reopen")}
            </Button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="space-y-2 py-4">
          <div className="h-8 animate-pulse rounded bg-muted/40" />
          <div className="h-8 animate-pulse rounded bg-muted/40" />
          <div className="h-8 animate-pulse rounded bg-muted/40" />
        </div>
      ) : error ? (
        <div className="p-6 text-center text-sm text-muted-foreground">
          {t(error as MessageKey)}
        </div>
      ) : lines.length === 0 ? (
        <div className="p-6 text-center text-sm text-muted-foreground">
          {isAllocated ? t("costs.expenses.empty") : t("errors.costs.nothingToAllocate")}
        </div>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("production.batches.fields.number")}</TableHead>
              <TableHead>{t("production.batches.fields.species")}</TableHead>
              <TableHead className="text-end">{t("costs.overhead.weight")}</TableHead>
              <TableHead className="text-end">{t("costs.overhead.share")}</TableHead>
              <TableHead className="text-end">{t("costs.overhead.amount")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {lines.map((line) => {
              const weightNum = Number(line.weight)
              const sharePct = (Number(BigInt(line.shareMicro)) / 10000)
                .toFixed(2)
                .replace(".", ",")

              return (
                <TableRow key={line.batchId}>
                  <TableCell className="font-mono font-medium">{line.batchNumber}</TableCell>
                  <TableCell>
                    {locale === "ar"
                      ? line.speciesNameAr || line.speciesNameFr || line.speciesName
                      : line.speciesNameFr || line.speciesNameAr || line.speciesName}
                  </TableCell>
                  <TableCell className="text-end font-mono text-xs">
                    {formatStockNumber(weightNum, locale)}
                  </TableCell>
                  <TableCell className="text-end font-mono text-xs">{sharePct} %</TableCell>
                  <TableCell className="text-end font-mono font-medium">
                    {formatDZD(BigInt(line.amount), iloc)}
                  </TableCell>
                </TableRow>
              )
            })}
            <TableRow className="border-t-2 font-bold bg-muted/20">
              <TableCell colSpan={4}>{t("costs.batch.total")}</TableCell>
              <TableCell className="text-end font-mono">
                {formatDZD(totalCentimes, iloc)}
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      )}
    </Card>
  )
}
