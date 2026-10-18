import { useCallback, useEffect, useState } from "react"
import {
  AlertCircle,
  Loader2,
  PackageOpen,
  Plus,
  RotateCcw,
  Search,
  Undo2,
  X,
} from "lucide-react"

import { Link } from "@tanstack/react-router"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import { Input } from "@workspace/ui/components/input"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"
import { can, formatDZD  } from "@workspace/domain"
import type {ReturnRouting} from "@workspace/domain";
import { intlLocale  } from "@workspace/i18n"
import type {MessageKey} from "@workspace/i18n";
import { useI18n } from "@workspace/i18n/react"

import {
  getCommerceReferenceDataFn,
  listDeliveriesFn,
  listReturnsFn
  
  
} from "@/server/commerce"
import type {DeliveryListItemDto, ReturnViewDto} from "@/server/commerce";
import { ReleaseReturnDialog } from "./release-return-dialog"
import { ReturnDialog } from "./return-dialog"

export function ReturnsPage({
  permissions = [],
  initialCustomerId,
}: {
  permissions?: readonly string[]
  initialCustomerId?: string
}) {
  const { t, locale } = useI18n()
  const iloc = intlLocale(locale)

  const canCreateReturn = can(permissions, "delivery.approve")
  const canRelease = can(permissions, "quality.approve")

  const [customerId, setCustomerId] = useState(initialCustomerId ?? "")
  const [pendingReleaseOnly, setPendingReleaseOnly] = useState(false)
  const [searchQuery, setSearchQuery] = useState("")

  const [returns, setReturns] = useState<ReturnViewDto[]>([])
  const [deliveries, setDeliveries] = useState<
    Array<{ id: string; number: string; customerName: string }>
  >([])
  const [locations, setLocations] = useState<
    Array<{ id: string; name: string; type: string }>
  >([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Dialog states
  const [addOpen, setAddOpen] = useState(false)
  const [releaseOpen, setReleaseOpen] = useState(false)
  const [selectedReturnItem, setSelectedReturnItem] = useState<{
    id: string
    batchNumber: string
    qty: number
    releasedQty: number
  } | null>(null)

  const fetchReturns = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [rets, refData, delivs] = await Promise.all([
        listReturnsFn({
          data: {
            customerId: customerId.trim() || undefined,
            pendingRelease: pendingReleaseOnly || undefined,
          },
        }),
        getCommerceReferenceDataFn(),
        canCreateReturn
          ? listDeliveriesFn({
              data: {
                // Only dispatched or delivered can take returns
                status: "dispatched",
              },
            })
          : Promise.resolve([] as DeliveryListItemDto[]),
      ])
      setReturns(rets)
      setLocations(refData.locations)
      setDeliveries(
        delivs.map((d) => ({
          id: d.id,
          number: d.number,
          customerName: d.customerName,
        }))
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : "errors.unexpected")
    } finally {
      setLoading(false)
    }
  }, [customerId, pendingReleaseOnly, canCreateReturn])

  useEffect(() => {
    void fetchReturns()
  }, [fetchReturns])

  const filtered = returns.filter((r) => {
    if (!searchQuery.trim()) return true
    const q = searchQuery.toLowerCase()
    return (
      r.customer.name.toLowerCase().includes(q) ||
      r.delivery.number.toLowerCase().includes(q) ||
      r.reason.toLowerCase().includes(q) ||
      r.items.some((it) => it.batchNumber.toLowerCase().includes(q))
    )
  })

  const routingColors: Record<ReturnRouting, { variant: "default" | "secondary" | "destructive" | "outline"; extra?: string }> = {
    stock: { variant: "outline", extra: "border-emerald-300 text-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 dark:text-emerald-300" },
    quality_review: { variant: "outline", extra: "border-amber-300 text-amber-800 bg-amber-50 dark:bg-amber-950/40 dark:text-amber-300" },
    discard: { variant: "outline", extra: "border-red-300 text-destructive bg-red-50 dark:bg-red-950/40 dark:text-red-400" },
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            {t("sales.returns.title")}
          </h1>
          <p className="text-sm text-muted-foreground">
            {t("nav.salesReturns")}
          </p>
        </div>

        {canCreateReturn && (
          <Button onClick={() => setAddOpen(true)}>
            <Plus className="me-1.5 size-4" />
            {t("sales.returns.add")}
          </Button>
        )}
      </div>

      {/* Filter Toolbar */}
      <Card className="p-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[200px] flex-1">
            <Search className="absolute start-2.5 top-2.5 size-4 text-muted-foreground" />
            <Input
              type="search"
              placeholder={t("header.searchPlaceholder")}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="ps-9"
            />
          </div>

          <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={pendingReleaseOnly}
              onChange={(e) => setPendingReleaseOnly(e.target.checked)}
              className="rounded border-input text-primary focus:ring-ring size-4"
            />
            {t("sales.returns.pendingRelease")}
          </label>

          {(searchQuery || pendingReleaseOnly || customerId) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setSearchQuery("")
                setPendingReleaseOnly(false)
                setCustomerId("")
              }}
            >
              <X className="me-1 size-3.5" />
              Réinitialiser
            </Button>
          )}
        </div>
      </Card>

      {/* Table */}
      {loading ? (
        <div className="flex h-64 items-center justify-center">
          <Loader2 className="size-6 animate-spin text-muted-foreground" />
        </div>
      ) : error ? (
        <Card className="flex flex-col items-center justify-center p-8 text-center space-y-3">
          <AlertCircle className="size-8 text-destructive" />
          <h3 className="text-lg font-semibold">{t(error as MessageKey)}</h3>
          <Button variant="outline" onClick={fetchReturns}>
            <RotateCcw className="me-2 size-4" />
            {t("stock.actions.retry")}
          </Button>
        </Card>
      ) : filtered.length === 0 ? (
        <Card className="flex flex-col items-center justify-center p-8 text-center">
          <Undo2 className="size-10 text-muted-foreground mb-3 opacity-40" />
          <p className="text-sm font-medium text-muted-foreground">
            {t("sales.returns.empty")}
          </p>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("sales.returns.returnDate")}</TableHead>
                <TableHead>{t("sales.deliveries.deliveryNote")}</TableHead>
                <TableHead>{t("sales.orders.customer")}</TableHead>
                <TableHead>{t("sales.returns.routing")}</TableHead>
                <TableHead>{t("sales.returns.reason")}</TableHead>
                <TableHead className="text-end">{t("sales.returns.credit")}</TableHead>
                <TableHead>{t("sales.orders.lines")}</TableHead>
                <TableHead className="text-end">{t("catalogs.common.actions")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((ret) => (
                <TableRow key={ret.id}>
                  <TableCell>{ret.returnDate}</TableCell>
                  <TableCell className="font-semibold">
                    <Link
                      to="/sales/deliveries/$id"
                      params={{ id: ret.delivery.id }}
                      className="text-primary hover:underline"
                    >
                      {ret.delivery.number}
                    </Link>
                  </TableCell>
                  <TableCell>{ret.customer.name}</TableCell>
                  <TableCell>
                    <Badge
                      variant={routingColors[ret.routing].variant}
                      className={routingColors[ret.routing].extra}
                    >
                      {t(`sales.routings.${ret.routing}` as MessageKey)}
                    </Badge>
                  </TableCell>
                  <TableCell className="max-w-[200px] truncate" title={ret.reason}>
                    {ret.reason}
                  </TableCell>
                  <TableCell className="text-end font-semibold font-mono">
                    {formatDZD(BigInt(ret.creditAmount), iloc)}
                  </TableCell>
                  <TableCell className="text-xs">
                    <div className="space-y-1">
                      {ret.items.map((it) => {
                        const needsRelease =
                          ret.routing === "quality_review" && it.releasedQty < it.qty
                        return (
                          <div
                            key={it.id}
                            className="flex items-center justify-between gap-2"
                          >
                            <span>
                              {it.batchNumber} ({it.qty} plants)
                            </span>
                            {needsRelease && (
                              <Badge
                                variant="outline"
                                className="text-[10px] border-amber-300 text-amber-700 bg-amber-50"
                              >
                                {it.qty - it.releasedQty} {t("sales.returns.pendingRelease")}
                              </Badge>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  </TableCell>
                  <TableCell className="text-end">
                    {canRelease &&
                      ret.routing === "quality_review" &&
                      ret.items.some((it) => it.releasedQty < it.qty) && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            const itemToRelease = ret.items.find(
                              (it) => it.releasedQty < it.qty
                            )
                            if (itemToRelease) {
                              setSelectedReturnItem({
                                id: itemToRelease.id,
                                batchNumber: itemToRelease.batchNumber,
                                qty: itemToRelease.qty,
                                releasedQty: itemToRelease.releasedQty,
                              })
                              setReleaseOpen(true)
                            }
                          }}
                        >
                          <PackageOpen className="me-1 size-3.5" />
                          {t("sales.returns.release")}
                        </Button>
                      )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      {/* Return Dialog */}
      <ReturnDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        deliveries={deliveries}
        locations={locations}
        onSuccess={() => void fetchReturns()}
      />

      {/* Release Return Item Dialog */}
      {selectedReturnItem && (
        <ReleaseReturnDialog
          open={releaseOpen}
          onOpenChange={setReleaseOpen}
          returnItem={selectedReturnItem}
          locations={locations}
          onSuccess={() => {
            setSelectedReturnItem(null)
            void fetchReturns()
          }}
        />
      )}
    </div>
  )
}
