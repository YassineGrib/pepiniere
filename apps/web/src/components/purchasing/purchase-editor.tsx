import { useCallback, useEffect, useMemo, useRef, useState  } from "react"
import type {FormEvent} from "react";
import { Link, useNavigate } from "@tanstack/react-router"
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  PackageCheck,
  Plus,
  RotateCcw,
  Trash2,
  XCircle,
} from "lucide-react"

import { Badge } from "@workspace/ui/components/badge"
import { Button, buttonVariants } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"
import { Textarea } from "@workspace/ui/components/textarea"
import {
  can,
  entryPriceToCostMicro,
  entryQtyToMilli,
  formatDZD,
  movementValue,
  parseDZD,
  parseScaled,
  QTY_SCALE
  
  
  
} from "@workspace/domain"
import type {BaseUnit, PurchaseStatus, Unit} from "@workspace/domain";
import { intlLocale  } from "@workspace/i18n"
import type {MessageKey} from "@workspace/i18n";
import { useI18n } from "@workspace/i18n/react"

import { callAction, rejectionKey } from "@/lib/call-action"
import {
  baseQtyToDisplayValue,
  formatQuantity,
  formatStockInputNumber,
  formatStockPrice,
  getUnitLabel,
} from "@/components/stock/quantity-format"
import {
  cancelPurchaseFn,
  closeShortFn,
  createPurchaseFn,
  getPurchaseDetail,
  orderPurchaseFn,
  updatePurchaseFn
  
  
  
  
} from "@/server/purchasing"
import type {PurchaseDetailDto, PurchaseDetailReceiptDto, PurchaseFormMaterialOption, PurchaseFormOptions} from "@/server/purchasing";
import { ReceiveDialog } from "./receive-dialog"
import { ReverseReceiptDialog } from "./reverse-receipt-dialog"

export type LineDraft = {
  id: string
  materialId: string
  qty: string
  unit: Unit | ""
  unitPrice: string
}

function createEmptyLine(): LineDraft {
  return {
    id: crypto.randomUUID(),
    materialId: "",
    qty: "",
    unit: "",
    unitPrice: "",
  }
}

function getDefaultUnit(baseUnit: string): Unit {
  if (baseUnit === "g") return "kg"
  if (baseUnit === "ml") return "l"
  return "unit"
}

function getAllowedUnits(baseUnit: string): Unit[] {
  if (baseUnit === "g") return ["g", "kg", "t"]
  if (baseUnit === "ml") return ["ml", "l"]
  return ["unit"]
}

function computeLineTotal(
  qtyStr: string,
  unit: Unit | "",
  unitPriceStr: string,
  baseUnit: BaseUnit | ""
): bigint | null {
  if (!qtyStr || !unit || !unitPriceStr || !baseUnit) return null
  try {
    const qtyMilli = entryQtyToMilli(qtyStr, unit, baseUnit)
    if (qtyMilli <= 0n) return null
    const costMicro = entryPriceToCostMicro(unitPriceStr, unit, baseUnit)
    return movementValue(qtyMilli, costMicro)
  } catch {
    return null
  }
}

function computeTransportCentimes(transportStr: string): bigint {
  if (!transportStr || transportStr.trim() === "") return 0n
  try {
    const parsed = parseDZD(transportStr.trim())
    return parsed > 0n ? parsed : 0n
  } catch {
    return 0n
  }
}

export function PurchaseEditor({
  purchaseId,
  permissions = [],
  formOptions,
  weightUnit = "ton",
  initialReceiveNow = false,
  onSaved,
}: {
  purchaseId: string
  permissions?: readonly string[]
  formOptions?: PurchaseFormOptions
  weightUnit?: "ton" | "kg"
  initialReceiveNow?: boolean
  onSaved?: (newId?: string) => void
}) {
  const { t, locale } = useI18n()
  const navigate = useNavigate()
  const isNew = purchaseId === "new"
  const canReceive = can(permissions, "stock.receive")

  const [purchase, setPurchase] = useState<PurchaseDetailDto | null>(null)
  const [loadError, setLoadError] = useState<MessageKey | null>(null)
  const [loading, setLoading] = useState<boolean>(!isNew)

  // Draft form state
  const [supplierId, setSupplierId] = useState<string>("")
  const [orderedAt, setOrderedAt] = useState<string>(
    new Date().toISOString().slice(0, 10)
  )
  const [supplierInvoiceRef, setSupplierInvoiceRef] = useState<string>("")
  const [transportCost, setTransportCost] = useState<string>("")
  const [notes, setNotes] = useState<string>("")
  const [lines, setLines] = useState<LineDraft[]>([createEmptyLine()])

  // Actions & Dialog states
  const [pendingAction, setPendingAction] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [receiveDialogOpen, setReceiveDialogOpen] = useState<boolean>(false)
  const [receiveNowMode, setReceiveNowMode] = useState<boolean>(false)
  const autoReceiveCheckedRef = useRef<boolean>(false)
  const [reverseDialogOpen, setReverseDialogOpen] = useState<boolean>(false)
  const [selectedReceipt, setSelectedReceipt] = useState<PurchaseDetailReceiptDto | null>(null)

  // Confirm dialogs
  const [confirmCancelOpen, setConfirmCancelOpen] = useState<boolean>(false)
  const [confirmCloseShortOpen, setConfirmCloseShortOpen] = useState<boolean>(false)

  const materialMap = useMemo(() => {
    return new Map<string, PurchaseFormMaterialOption>(
      (formOptions?.materials ?? []).map((m) => [m.id, m])
    )
  }, [formOptions?.materials])

  const loadPurchase = useCallback(async () => {
    if (isNew) {
      setLoading(false)
      return
    }
    setLoading(true)
    setLoadError(null)
    try {
      const res = await getPurchaseDetail({ data: { id: purchaseId } })
      const det = res.detail
      setPurchase(det)
      setSupplierId(det.supplierId)
      setOrderedAt(det.orderedAt)
      setSupplierInvoiceRef(det.supplierInvoiceRef ?? "")
      let transportVal = ""
      if (det.transportCost) {
        try {
          const centimes = BigInt(det.transportCost)
          if (centimes > 0n) {
            transportVal = formatStockInputNumber(Number(centimes) / 100)
          }
        } catch {
          transportVal = det.transportCost
        }
      }
      setTransportCost(transportVal)
      setNotes(det.notes ?? "")

      if (det.status === "draft") {
        setLines(
          det.items.map((it) => {
            const entryUnit = (it.entryUnit as Unit | null | undefined) || getDefaultUnit(it.baseUnit)
            const qtyVal = baseQtyToDisplayValue(it.qty, entryUnit)
            let priceVal = ""
            if (it.unitPrice) {
              try {
                const centimes = BigInt(it.unitPrice)
                priceVal = formatStockInputNumber(Number(centimes) / 100)
              } catch {
                priceVal = it.unitPrice
              }
            }
            return {
              id: it.id,
              materialId: it.materialId,
              qty: qtyVal,
              unit: entryUnit,
              unitPrice: priceVal,
            }
          })
        )

        let shouldAuto = false
        if (!autoReceiveCheckedRef.current) {
          if (initialReceiveNow) {
            shouldAuto = true
          } else if (typeof window !== "undefined") {
            const sp = new URLSearchParams(window.location.search)
            const val = sp.get("receive")
            shouldAuto = val === "1" || val === "true"
          }
        }

        if (shouldAuto) {
          autoReceiveCheckedRef.current = true
          setReceiveNowMode(true)
          setReceiveDialogOpen(true)
          if (typeof window !== "undefined" && window.location.search) {
            const url = new URL(window.location.href)
            url.searchParams.delete("receive")
            window.history.replaceState(null, "", url.pathname + (url.search ? url.search : ""))
          }
        }
      }
    } catch (err) {
      setLoadError(rejectionKey(err))
    } finally {
      setLoading(false)
    }
  }, [isNew, purchaseId, initialReceiveNow])

  useEffect(() => {
    void loadPurchase()
  }, [loadPurchase])

  const supplierOptions = useMemo(() => {
    return (formOptions?.suppliers ?? []).map((s) => ({
      value: s.id,
      label: s.name,
    }))
  }, [formOptions?.suppliers])

  const materialOptions = useMemo(() => {
    return (formOptions?.materials ?? []).map((m) => ({
      value: m.id,
      label: m.name,
    }))
  }, [formOptions?.materials])

  const handleMaterialChange = (index: number, matId: string) => {
    const mat = materialMap.get(matId)
    const defaultUnit = mat ? getDefaultUnit(mat.baseUnit) : ""

    setLines((prev) =>
      prev.map((line, i) =>
        i === index
          ? {
              ...line,
              materialId: matId,
              unit: defaultUnit,
              qty: "",
              unitPrice: "",
            }
          : line
      )
    )

    setFieldErrors((prev) => {
      const next = { ...prev }
      delete next[`items.${index}.materialId`]
      delete next[`items.${index}.entryUnit`]
      delete next[`items.${index}.qty`]
      delete next[`items.${index}.unitPrice`]
      return next
    })
  }

  const addLine = () => {
    setLines((prev) => [...prev, createEmptyLine()])
  }

  const removeLine = (idx: number) => {
    if (lines.length <= 1) return
    setLines((prev) => prev.filter((_, i) => i !== idx))
    setFieldErrors((prev) => {
      const next: Record<string, string> = {}
      for (const [key, val] of Object.entries(prev)) {
        const match = /^items\.(\d+)\.(.+)$/.exec(key)
        if (match && match[1] && match[2]) {
          const lineIdx = Number(match[1])
          const fieldName = match[2]
          if (lineIdx === idx) {
            continue
          } else if (lineIdx > idx) {
            next[`items.${lineIdx - 1}.${fieldName}`] = val
          } else {
            next[key] = val
          }
        } else {
          next[key] = val
        }
      }
      return next
    })
  }

  // Live totals calculation for draft mode
  const liveTotals = useMemo(() => {
    const lineTotals = lines.map((line) => {
      const mat = materialMap.get(line.materialId)
      return computeLineTotal(
        line.qty,
        line.unit,
        line.unitPrice,
        mat?.baseUnit ?? ""
      )
    })
    const itemsTotal = lineTotals.reduce(
      (sum: bigint | null, val) => (val !== null ? (sum ?? 0n) + val : sum),
      null
    )
    const transportCentimes = computeTransportCentimes(transportCost)
    const overallTotal =
      itemsTotal !== null ? itemsTotal + transportCentimes : null

    return {
      itemsValue: itemsTotal !== null ? formatDZD(itemsTotal, intlLocale(locale)) : "—",
      transportCost: formatDZD(transportCentimes, intlLocale(locale)),
      total: overallTotal !== null ? formatDZD(overallTotal, intlLocale(locale)) : "—",
    }
  }, [lines, materialMap, transportCost, locale])

  const getDraftPayload = () => ({
    supplierId: supplierId || undefined,
    orderedAt: orderedAt || undefined,
    supplierInvoiceRef: supplierInvoiceRef.trim() || undefined,
    transportCost: transportCost.trim() || undefined,
    notes: notes.trim() || undefined,
    items: lines.map((l) => ({
      materialId: l.materialId || undefined,
      entryUnit: l.unit || undefined,
      qty: l.qty || undefined,
      unitPrice: l.unitPrice || undefined,
    })),
  })

  const handleSaveDraft = async (e?: FormEvent) => {
    if (e) e.preventDefault()
    setPendingAction("saveDraft")
    setFieldErrors({})
    setFormError(null)

    const payload = getDraftPayload()

    if (isNew) {
      const result = await callAction(() =>
        createPurchaseFn({
          data: { input: payload },
        })
      )
      setPendingAction(null)
      if (result.ok) {
        if (onSaved) onSaved(result.data.id)
        void navigate({
          to: "/stock/purchases/$id",
          params: { id: result.data.id },
        })
      } else {
        setFieldErrors(result.error.fieldErrors ?? {})
        if (!result.error.fieldErrors || Object.keys(result.error.fieldErrors).length === 0) {
          setFormError(t(result.error.key as MessageKey))
        }
      }
    } else {
      const result = await callAction(() =>
        updatePurchaseFn({
          data: { id: purchaseId, input: payload },
        })
      )
      setPendingAction(null)
      if (result.ok) {
        void loadPurchase()
        if (onSaved) onSaved(purchaseId)
      } else {
        setFieldErrors(result.error.fieldErrors ?? {})
        if (!result.error.fieldErrors || Object.keys(result.error.fieldErrors).length === 0) {
          setFormError(t(result.error.key as MessageKey))
        }
      }
    }
  }

  const handleOrder = async () => {
    setPendingAction("order")
    setFieldErrors({})
    setFormError(null)

    let targetId = purchaseId

    if (isNew) {
      const createRes = await callAction(() =>
        createPurchaseFn({
          data: { input: getDraftPayload() },
        })
      )
      if (!createRes.ok) {
        setPendingAction(null)
        setFieldErrors(createRes.error.fieldErrors ?? {})
        if (!createRes.error.fieldErrors || Object.keys(createRes.error.fieldErrors).length === 0) {
          setFormError(t(createRes.error.key as MessageKey))
        }
        return
      }
      targetId = createRes.data.id
    } else if (purchase) {
      const updateRes = await callAction(() =>
        updatePurchaseFn({
          data: { id: purchase.id, input: getDraftPayload() },
        })
      )
      if (!updateRes.ok) {
        setPendingAction(null)
        setFieldErrors(updateRes.error.fieldErrors ?? {})
        if (!updateRes.error.fieldErrors || Object.keys(updateRes.error.fieldErrors).length === 0) {
          setFormError(t(updateRes.error.key as MessageKey))
        }
        return
      }
    }

    const orderRes = await callAction(() =>
      orderPurchaseFn({
        data: { id: targetId },
      })
    )
    setPendingAction(null)
    if (orderRes.ok) {
      if (onSaved) onSaved(targetId)
      if (isNew) {
        void navigate({
          to: "/stock/purchases/$id",
          params: { id: targetId },
        })
      } else {
        void loadPurchase()
      }
    } else {
      setFormError(t(orderRes.error.key as MessageKey))
      if (isNew) {
        void navigate({
          to: "/stock/purchases/$id",
          params: { id: targetId },
        })
      }
    }
  }

  const handleReceiveNow = async () => {
    setPendingAction("receiveNow")
    setFieldErrors({})
    setFormError(null)

    if (isNew) {
      const createRes = await callAction(() =>
        createPurchaseFn({
          data: { input: getDraftPayload() },
        })
      )
      if (!createRes.ok) {
        setPendingAction(null)
        setFieldErrors(createRes.error.fieldErrors ?? {})
        if (!createRes.error.fieldErrors || Object.keys(createRes.error.fieldErrors).length === 0) {
          setFormError(t(createRes.error.key as MessageKey))
        }
        return
      }

      const newId = createRes.data.id
      setPendingAction(null)
      if (onSaved) onSaved(newId)
      void navigate({
        to: "/stock/purchases/$id",
        params: { id: newId },
        search: { receive: 1 },
      })
      return
    } else if (purchase) {
      const updateRes = await callAction(() =>
        updatePurchaseFn({
          data: { id: purchase.id, input: getDraftPayload() },
        })
      )
      if (!updateRes.ok) {
        setPendingAction(null)
        setFieldErrors(updateRes.error.fieldErrors ?? {})
        if (!updateRes.error.fieldErrors || Object.keys(updateRes.error.fieldErrors).length === 0) {
          setFormError(t(updateRes.error.key as MessageKey))
        }
        return
      }

      try {
        const detRes = await getPurchaseDetail({ data: { id: purchase.id } })
        setPurchase(detRes.detail)
        setReceiveNowMode(true)
        setReceiveDialogOpen(true)
      } catch (err) {
        setFormError(t(rejectionKey(err)))
      } finally {
        setPendingAction(null)
      }
    }
  }

  const handleCancel = async () => {
    if (!purchase) return
    setPendingAction("cancel")
    setFormError(null)

    const result = await callAction(() =>
      cancelPurchaseFn({
        data: { id: purchase.id },
      })
    )
    setPendingAction(null)
    setConfirmCancelOpen(false)
    if (result.ok) {
      void loadPurchase()
      if (onSaved) onSaved(purchase.id)
    } else {
      setFormError(t(result.error.key as MessageKey))
    }
  }

  const handleCloseShort = async () => {
    if (!purchase) return
    setPendingAction("closeShort")
    setFormError(null)

    const result = await callAction(() =>
      closeShortFn({
        data: { id: purchase.id },
      })
    )
    setPendingAction(null)
    setConfirmCloseShortOpen(false)
    if (result.ok) {
      void loadPurchase()
      if (onSaved) onSaved(purchase.id)
    } else {
      setFormError(t(result.error.key as MessageKey))
    }
  }

  const isDraft = isNew || purchase?.status === "draft"
  const isOrdered = purchase?.status === "ordered"
  const isPartiallyReceived = purchase?.status === "partially_received"
  const receivedAny =
    Boolean(purchase && purchase.items.some((it) => {
      try {
        return parseScaled(it.receivedQty, QTY_SCALE) > 0n
      } catch {
        return Number(it.receivedQty) > 0
      }
    })) || Boolean(purchase && purchase.receipts.length > 0)

  if (loading) {
    return (
      <div className="flex items-center justify-center p-12">
        <span className="text-sm text-muted-foreground animate-pulse">...</span>
      </div>
    )
  }

  if (loadError) {
    return (
      <Card className="flex flex-col items-center justify-center p-8 text-center space-y-3">
        <div className="flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <AlertCircle className="size-6" />
        </div>
        <h3 className="text-lg font-semibold">{t(loadError)}</h3>
        <Link
          to="/stock/purchases"
          className={buttonVariants({ variant: "outline" })}
        >
          <ArrowLeft className="me-2 size-4" />
          {t("purchasing.editor.backToList")}
        </Link>
      </Card>
    )
  }

  const renderStatusBadge = (status: PurchaseStatus, closedShort: boolean) => {
    let badge: React.ReactNode = null
    switch (status) {
      case "draft":
        badge = <Badge variant="secondary">{t("purchasing.statuses.draft")}</Badge>
        break
      case "ordered":
        badge = (
          <Badge className="bg-blue-600 text-white dark:bg-blue-600 dark:text-white">
            {t("purchasing.statuses.ordered")}
          </Badge>
        )
        break
      case "partially_received":
        badge = (
          <Badge className="bg-amber-600 text-white dark:bg-amber-600 dark:text-white">
            {t("purchasing.statuses.partially_received")}
          </Badge>
        )
        break
      case "received":
        badge = (
          <Badge className="bg-emerald-600 text-white dark:bg-emerald-600 dark:text-white">
            {t("purchasing.statuses.received")}
          </Badge>
        )
        break
      case "cancelled":
        badge = (
          <Badge variant="outline" className="text-muted-foreground">
            {t("purchasing.statuses.cancelled")}
          </Badge>
        )
        break
    }

    if (closedShort) {
      return (
        <div className="flex items-center gap-1.5">
          {badge}
          <Badge
            variant="outline"
            className="border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-400 text-xs"
          >
            {t("purchasing.closedShort")}
          </Badge>
        </div>
      )
    }

    return badge
  }

  return (
    <div className="space-y-6">
      {/* Header with Title and Actions */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Link
              to="/stock/purchases"
              className={buttonVariants({ variant: "ghost", size: "sm" })}
            >
              <ArrowLeft className="size-4" />
            </Link>
            <h1 className="text-2xl font-bold tracking-tight">
              {isNew
                ? t("purchasing.editor.newTitle")
                : purchase?.number ?? t("purchasing.editor.title")}
            </h1>
            {!isNew && purchase && (
              <div className="ms-2">
                {renderStatusBadge(purchase.status, purchase.closedShort)}
              </div>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            {isNew
              ? t("purchasing.subtitle")
              : `${t("purchasing.columns.supplier")}: ${purchase?.supplierName ?? ""}`}
          </p>
        </div>

        {/* Status Actions (stock.receive only) */}
        {canReceive && (
          <div className="flex flex-wrap items-center gap-2">
            {isDraft && (
              <>
                <Button
                  onClick={() => void handleSaveDraft()}
                  disabled={Boolean(pendingAction)}
                >
                  {pendingAction === "saveDraft"
                    ? t("purchasing.actions.saving")
                    : t("purchasing.actions.saveDraft")}
                </Button>

                <Button
                  variant="outline"
                  onClick={() => void handleOrder()}
                  disabled={Boolean(pendingAction)}
                >
                  <CheckCircle2 className="me-2 size-4 text-blue-600" />
                  {pendingAction === "order"
                    ? t("purchasing.actions.ordering")
                    : t("purchasing.actions.order")}
                </Button>

                <Button
                  variant="secondary"
                  onClick={() => void handleReceiveNow()}
                  disabled={Boolean(pendingAction)}
                >
                  <PackageCheck className="me-2 size-4 text-emerald-600" />
                  {pendingAction === "receiveNow"
                    ? t("purchasing.actions.receiving")
                    : t("purchasing.actions.receiveNow")}
                </Button>

                {!isNew && (
                  <Button
                    variant="outline"
                    className="text-destructive hover:bg-destructive/10"
                    onClick={() => setConfirmCancelOpen(true)}
                    disabled={Boolean(pendingAction)}
                  >
                    <XCircle className="me-2 size-4" />
                    {t("purchasing.actions.cancel")}
                  </Button>
                )}
              </>
            )}

            {(isOrdered || isPartiallyReceived) && (
              <Button
                onClick={() => {
                  setReceiveNowMode(false)
                  setReceiveDialogOpen(true)
                }}
                disabled={Boolean(pendingAction)}
              >
                <PackageCheck className="me-2 size-4" />
                {t("purchasing.actions.receive")}
              </Button>
            )}

            {isPartiallyReceived && (
              <Button
                variant="outline"
                className="border-amber-300 text-amber-800 dark:border-amber-800 dark:text-amber-400"
                onClick={() => setConfirmCloseShortOpen(true)}
                disabled={Boolean(pendingAction)}
              >
                {t("purchasing.actions.close_short")}
              </Button>
            )}

            {isOrdered && !receivedAny && (
              <Button
                variant="outline"
                className="text-destructive hover:bg-destructive/10"
                onClick={() => setConfirmCancelOpen(true)}
                disabled={Boolean(pendingAction)}
              >
                <XCircle className="me-2 size-4" />
                {t("purchasing.actions.cancel")}
              </Button>
            )}
          </div>
        )}
      </div>

      {formError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
        >
          <AlertCircle className="size-4 shrink-0" />
          <span>{formError}</span>
        </div>
      )}

      {/* Main Details Form / Summary */}
      <Card className="p-5 space-y-4">
        {isDraft ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <Label htmlFor="purchase-supplier">
                {t("purchasing.editor.supplier")}
                <span className="text-destructive"> *</span>
              </Label>
              <Select
                items={supplierOptions}
                value={supplierId}
                onValueChange={(val) => {
                  setSupplierId(val ? String(val) : "")
                  setFieldErrors((prev) => {
                    const next = { ...prev }
                    delete next.supplierId
                    return next
                  })
                }}
              >
                <SelectTrigger
                  id="purchase-supplier"
                  className="w-full"
                  aria-invalid={Boolean(fieldErrors.supplierId)}
                >
                  <SelectValue placeholder={t("purchasing.editor.selectSupplier")}>
                    {supplierOptions.find((o) => o.value === supplierId)?.label ??
                      t("purchasing.editor.selectSupplier")}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {supplierOptions.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {fieldErrors.supplierId && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.supplierId as MessageKey)}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="purchase-date">
                {t("purchasing.editor.date")}
                <span className="text-destructive"> *</span>
              </Label>
              <Input
                id="purchase-date"
                type="date"
                value={orderedAt}
                aria-invalid={Boolean(fieldErrors.orderedAt)}
                onChange={(e) => {
                  setOrderedAt(e.target.value)
                  setFieldErrors((prev) => {
                    const next = { ...prev }
                    delete next.orderedAt
                    return next
                  })
                }}
              />
              {fieldErrors.orderedAt && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.orderedAt as MessageKey)}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="purchase-invoice-ref">
                {t("purchasing.editor.invoiceRef")}
              </Label>
              <Input
                id="purchase-invoice-ref"
                value={supplierInvoiceRef}
                maxLength={60}
                aria-invalid={Boolean(fieldErrors.supplierInvoiceRef)}
                onChange={(e) => {
                  setSupplierInvoiceRef(e.target.value)
                  setFieldErrors((prev) => {
                    const next = { ...prev }
                    delete next.supplierInvoiceRef
                    return next
                  })
                }}
              />
              {fieldErrors.supplierInvoiceRef && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.supplierInvoiceRef as MessageKey)}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="purchase-transport">
                {t("purchasing.editor.transportCost")}
              </Label>
              <Input
                id="purchase-transport"
                placeholder="0"
                value={transportCost}
                aria-invalid={Boolean(fieldErrors.transportCost)}
                onChange={(e) => {
                  setTransportCost(e.target.value)
                  setFieldErrors((prev) => {
                    const next = { ...prev }
                    delete next.transportCost
                    return next
                  })
                }}
              />
              {fieldErrors.transportCost && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.transportCost as MessageKey)}
                </p>
              )}
            </div>

            <div className="sm:col-span-2 lg:col-span-4 space-y-1.5">
              <Label htmlFor="purchase-notes">
                {t("purchasing.editor.notes")}
              </Label>
              <Textarea
                id="purchase-notes"
                rows={2}
                maxLength={500}
                value={notes}
                aria-invalid={Boolean(fieldErrors.notes)}
                onChange={(e) => {
                  setNotes(e.target.value)
                  setFieldErrors((prev) => {
                    const next = { ...prev }
                    delete next.notes
                    return next
                  })
                }}
              />
              {fieldErrors.notes && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.notes as MessageKey)}
                </p>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">
              {t("purchasing.editor.readOnlyNotice")}
            </p>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <div>
                <span className="text-xs text-muted-foreground block">
                  {t("purchasing.editor.supplier")}
                </span>
                <span className="font-semibold text-sm">
                  {purchase?.supplierName}
                </span>
              </div>
              <div>
                <span className="text-xs text-muted-foreground block">
                  {t("purchasing.editor.date")}
                </span>
                <span className="font-medium text-sm">
                  {purchase?.orderedAt}
                </span>
              </div>
              <div>
                <span className="text-xs text-muted-foreground block">
                  {t("purchasing.editor.invoiceRef")}
                </span>
                <span className="font-mono text-sm">
                  {purchase?.supplierInvoiceRef || "—"}
                </span>
              </div>
              <div>
                <span className="text-xs text-muted-foreground block">
                  {t("purchasing.editor.transportCost")}
                </span>
                <span className="font-mono text-sm">
                  {purchase?.transportCost
                    ? formatStockPrice(purchase.transportCost, locale)
                    : "—"}
                </span>
              </div>
              {purchase?.notes && (
                <div className="col-span-2 sm:col-span-4 pt-2">
                  <span className="text-xs text-muted-foreground block">
                    {t("purchasing.editor.notes")}
                  </span>
                  <p className="text-sm whitespace-pre-wrap">{purchase.notes}</p>
                </div>
              )}
            </div>
          </div>
        )}
      </Card>

      {/* Items Section */}
      <Card className="p-5 space-y-4">
        <div className="flex items-center justify-between border-b pb-3">
          <h2 className="text-base font-semibold">
            {t("purchasing.editor.items")}
          </h2>
          {isDraft && (
            <Button size="sm" variant="outline" onClick={addLine}>
              <Plus className="me-1.5 size-4" />
              {t("purchasing.editor.addItem")}
            </Button>
          )}
        </div>

        {fieldErrors.items && (
          <p className="text-xs text-destructive">
            {t(fieldErrors.items as MessageKey)}
          </p>
        )}

        {isDraft ? (
          <div className="space-y-4">
            {lines.map((line, idx) => {
              const selectedMat = materialMap.get(line.materialId)
              const allowedUnits = selectedMat ? getAllowedUnits(selectedMat.baseUnit) : []
              const unitItems = allowedUnits.map((u) => ({
                value: u,
                label: t(`stock.units.${u}` as MessageKey),
              }))

              const matError = fieldErrors[`items.${idx}.materialId`]
              const qtyError = fieldErrors[`items.${idx}.qty`]
              const unitError = fieldErrors[`items.${idx}.entryUnit`]
              const priceError = fieldErrors[`items.${idx}.unitPrice`]

              const lineTotalCentimes = computeLineTotal(
                line.qty,
                line.unit,
                line.unitPrice,
                selectedMat?.baseUnit ?? ""
              )
              const lineTotalFormatted =
                lineTotalCentimes !== null
                  ? formatDZD(lineTotalCentimes, intlLocale(locale))
                  : "—"

              return (
                <div
                  key={line.id}
                  className="rounded-lg border bg-card p-4 space-y-4 shadow-xs"
                >
                  <div className="flex items-center justify-between border-b pb-2">
                    <span className="text-xs font-semibold text-muted-foreground">
                      #{idx + 1}
                    </span>
                    {lines.length > 1 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="size-8 p-0 text-destructive hover:bg-destructive/10"
                        onClick={() => removeLine(idx)}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12">
                    {/* Material select */}
                    <div className="lg:col-span-5 space-y-1.5">
                      <Label htmlFor={`item-${idx}-material`}>
                        {t("purchasing.editor.material")}
                        <span className="text-destructive"> *</span>
                      </Label>
                      <Select
                        items={materialOptions}
                        value={line.materialId}
                        onValueChange={(val) =>
                          handleMaterialChange(idx, val ? String(val) : "")
                        }
                      >
                        <SelectTrigger
                          id={`item-${idx}-material`}
                          className="w-full"
                          aria-invalid={Boolean(matError)}
                        >
                          <SelectValue placeholder={t("purchasing.editor.selectMaterial")}>
                            {materialOptions.find((o) => o.value === line.materialId)?.label ??
                              t("purchasing.editor.selectMaterial")}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          {materialOptions.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value}>
                              {opt.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {matError && (
                        <p className="text-xs text-destructive">
                          {t(matError as MessageKey)}
                        </p>
                      )}
                    </div>

                    {/* Qty & Unit */}
                    <div className="lg:col-span-3 space-y-1.5">
                      <Label htmlFor={`item-${idx}-qty`}>
                        {t("purchasing.editor.quantity")}
                        <span className="text-destructive"> *</span>
                      </Label>
                      <div className="flex gap-2">
                        <Input
                          id={`item-${idx}-qty`}
                          placeholder="0"
                          value={line.qty}
                          aria-invalid={Boolean(qtyError)}
                          onChange={(e) => {
                            const val = e.target.value
                            setLines((prev) =>
                              prev.map((l, i) => (i === idx ? { ...l, qty: val } : l))
                            )
                            setFieldErrors((prev) => {
                              const next = { ...prev }
                              delete next[`items.${idx}.qty`]
                              return next
                            })
                          }}
                          className="flex-1"
                        />
                        <div className="w-24 shrink-0">
                          <Select
                            items={unitItems}
                            value={line.unit}
                            onValueChange={(val) => {
                              setLines((prev) =>
                                prev.map((l, i) =>
                                  i === idx ? { ...l, unit: val as Unit | "" } : l
                                )
                              )
                              setFieldErrors((prev) => {
                                const next = { ...prev }
                                delete next[`items.${idx}.entryUnit`]
                                return next
                              })
                            }}
                          >
                            <SelectTrigger
                              id={`item-${idx}-unit`}
                              className="w-full"
                              aria-invalid={Boolean(unitError)}
                            >
                              <SelectValue placeholder="—">
                                {unitItems.find((o) => o.value === line.unit)?.label ?? "—"}
                              </SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                              {unitItems.map((opt) => (
                                <SelectItem key={opt.value} value={opt.value}>
                                  {opt.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                      {qtyError && (
                        <p className="text-xs text-destructive">
                          {t(qtyError as MessageKey)}
                        </p>
                      )}
                      {unitError && (
                        <p className="text-xs text-destructive">
                          {t(unitError as MessageKey)}
                        </p>
                      )}
                    </div>

                    {/* Unit Price */}
                    <div className="lg:col-span-2 space-y-1.5">
                      <Label htmlFor={`item-${idx}-price`}>
                        {line.unit
                          ? t("stock.sheet.unitPriceWithUnit", {
                              unit: getUnitLabel(line.unit, locale),
                            })
                          : t("purchasing.editor.unitPrice")}
                        <span className="text-destructive"> *</span>
                      </Label>
                      <Input
                        id={`item-${idx}-price`}
                        placeholder="150"
                        value={line.unitPrice}
                        aria-invalid={Boolean(priceError)}
                        onChange={(e) => {
                          const val = e.target.value
                          setLines((prev) =>
                            prev.map((l, i) => (i === idx ? { ...l, unitPrice: val } : l))
                          )
                          setFieldErrors((prev) => {
                            const next = { ...prev }
                            delete next[`items.${idx}.unitPrice`]
                            return next
                          })
                        }}
                      />
                      {priceError && (
                        <p className="text-xs text-destructive">
                          {t(priceError as MessageKey)}
                        </p>
                      )}
                    </div>

                    {/* Line Total */}
                    <div className="lg:col-span-2 space-y-1.5">
                      <Label>{t("purchasing.editor.lineTotal")}</Label>
                      <div className="h-9 flex items-center font-mono text-sm px-3 rounded-md bg-muted/40 border">
                        {lineTotalFormatted}
                      </div>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-12">#</TableHead>
                  <TableHead>{t("purchasing.editor.material")}</TableHead>
                  <TableHead className="text-end">{t("purchasing.editor.ordered")}</TableHead>
                  <TableHead className="text-end">{t("purchasing.editor.received")}</TableHead>
                  <TableHead className="text-end">{t("purchasing.editor.remaining")}</TableHead>
                  {purchase?.items.some((it) => it.unitPrice !== null) && (
                    <TableHead className="text-end">{t("purchasing.editor.unitPrice")}</TableHead>
                  )}
                  {purchase?.items.some((it) => it.lineValue !== null) && (
                    <TableHead className="text-end">{t("purchasing.editor.lineTotal")}</TableHead>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {purchase?.items.map((it) => (
                  <TableRow key={it.id}>
                    <TableCell className="font-mono text-xs text-muted-foreground">
                      {it.position}
                    </TableCell>
                    <TableCell className="font-medium">
                      {it.materialName}
                    </TableCell>
                    <TableCell className="text-end font-mono" dir="ltr">
                      {formatQuantity(it.qty, it.baseUnit, locale, weightUnit)}
                    </TableCell>
                    <TableCell className="text-end font-mono" dir="ltr">
                      {formatQuantity(it.receivedQty, it.baseUnit, locale, weightUnit)}
                    </TableCell>
                    <TableCell className="text-end font-mono font-medium" dir="ltr">
                      {formatQuantity(it.remainingQty, it.baseUnit, locale, weightUnit)}
                    </TableCell>
                    {it.unitPrice !== null && (
                      <TableCell className="text-end font-mono" dir="ltr">
                        {formatStockPrice(it.unitPrice, locale)}
                      </TableCell>
                    )}
                    {it.lineValue !== null && (
                      <TableCell className="text-end font-mono font-semibold" dir="ltr">
                        {formatStockPrice(it.lineValue, locale)}
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}

        {/* Totals Section */}
        <div className="border-t pt-4 flex flex-col items-end gap-1.5 text-sm">
          <div className="flex justify-between w-64 text-muted-foreground">
            <span>{t("purchasing.editor.totals.items")}:</span>
            <span className="font-mono text-foreground">
              {isDraft ? liveTotals.itemsValue : purchase?.totals?.itemsValue ? formatStockPrice(purchase.totals.itemsValue, locale) : "—"}
            </span>
          </div>
          <div className="flex justify-between w-64 text-muted-foreground">
            <span>{t("purchasing.editor.totals.transport")}:</span>
            <span className="font-mono text-foreground">
              {isDraft ? liveTotals.transportCost : purchase?.totals?.transportCost ? formatStockPrice(purchase.totals.transportCost, locale) : "—"}
            </span>
          </div>
          <div className="flex justify-between w-64 font-semibold text-base border-t pt-2">
            <span>{t("purchasing.editor.totals.total")}:</span>
            <span className="font-mono text-primary">
              {isDraft ? liveTotals.total : purchase?.totals?.total ? formatStockPrice(purchase.totals.total, locale) : "—"}
            </span>
          </div>
        </div>
      </Card>

      {/* Receipts History Section (if receipts exist) */}
      {!isNew && purchase && (
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between border-b pb-3">
            <h2 className="text-base font-semibold">
              {t("purchasing.receipts.title")}
            </h2>
            <Badge variant="outline" className="text-xs">
              {purchase.receipts.length}
            </Badge>
          </div>

          {purchase.receipts.length === 0 ? (
            <p className="text-sm text-muted-foreground py-4 text-center">
              {t("purchasing.receipts.empty")}
            </p>
          ) : (
            <div className="space-y-4">
              {purchase.receipts.map((rcpt) => {
                const isReversed = Boolean(rcpt.reversedAt)
                const dateFormatted = rcpt.receivedAt.slice(0, 16).replace("T", " ")

                return (
                  <div
                    key={rcpt.id}
                    className="rounded-lg border bg-muted/20 p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-sm">
                          {t("purchasing.receipts.receiptTitle", { date: dateFormatted })}
                        </span>
                        {isReversed ? (
                          <Badge variant="destructive" className="text-xs">
                            {t("purchasing.receipts.reversedBadge")}
                          </Badge>
                        ) : (
                          <Badge className="bg-emerald-600 text-white text-xs">
                            {t("purchasing.statuses.received")}
                          </Badge>
                        )}
                      </div>

                      {canReceive && !isReversed && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="text-destructive hover:bg-destructive/10"
                          onClick={() => {
                            setSelectedReceipt(rcpt)
                            setReverseDialogOpen(true)
                          }}
                        >
                          <RotateCcw className="me-1.5 size-3.5" />
                          {t("purchasing.receipts.reverseAction")}
                        </Button>
                      )}
                    </div>

                    {isReversed && rcpt.reversalReason && (
                      <p className="text-xs text-destructive bg-destructive/10 p-2 rounded border border-destructive/20">
                        {t("purchasing.receipts.reversalReason", { reason: rcpt.reversalReason })}
                      </p>
                    )}

                    {rcpt.notes && (
                      <p className="text-xs text-muted-foreground italic">
                        {rcpt.notes}
                      </p>
                    )}

                    <div className="divide-y divide-border/50 text-xs">
                      {rcpt.lines.map((l, lIdx) => {
                        const item = purchase.items.find((it) => it.id === l.itemId)
                        const baseUnit = (item?.baseUnit ?? "g")
                        return (
                          <div
                            key={`${l.itemId}-${lIdx}`}
                            className="py-1.5 first:pt-0 last:pb-0 flex items-center justify-between"
                          >
                            <div className="flex items-center gap-2">
                              <span className="font-medium">{l.materialName}</span>
                              <span className="font-mono text-muted-foreground">
                                {l.lotCode}
                              </span>
                              <span className="text-muted-foreground">
                                • {l.locationName}
                              </span>
                            </div>
                            <span className="font-mono font-medium" dir="ltr">
                              {formatQuantity(l.qty, baseUnit, locale, weightUnit)}
                            </span>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </Card>
      )}

      {/* Receive Dialog */}
      {purchase && (
        <ReceiveDialog
          open={receiveDialogOpen}
          purchase={purchase}
          locations={formOptions?.locations ?? []}
          weightUnit={weightUnit}
          receiveNow={receiveNowMode}
          onOpenChange={setReceiveDialogOpen}
          onSuccess={() => void loadPurchase()}
        />
      )}

      {/* Reverse Receipt Dialog */}
      {selectedReceipt && (
        <ReverseReceiptDialog
          open={reverseDialogOpen}
          receipt={selectedReceipt}
          items={purchase?.items}
          weightUnit={weightUnit}
          onOpenChange={setReverseDialogOpen}
          onSuccess={() => void loadPurchase()}
        />
      )}

      {/* Confirm Cancel Dialog */}
      <Dialog open={confirmCancelOpen} onOpenChange={setConfirmCancelOpen}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>{t("purchasing.actions.cancel")}</DialogTitle>
            <DialogDescription>
              {t("purchasing.actions.confirmCancel")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmCancelOpen(false)}
              disabled={pendingAction === "cancel"}
            >
              {t("purchasing.receiveDialog.cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void handleCancel()}
              disabled={pendingAction === "cancel"}
            >
              {pendingAction === "cancel"
                ? t("purchasing.actions.cancelling")
                : t("purchasing.actions.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirm Close-Short Dialog */}
      <Dialog open={confirmCloseShortOpen} onOpenChange={setConfirmCloseShortOpen}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>{t("purchasing.actions.close_short")}</DialogTitle>
            <DialogDescription>
              {t("purchasing.actions.confirmCloseShort")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmCloseShortOpen(false)}
              disabled={pendingAction === "closeShort"}
            >
              {t("purchasing.receiveDialog.cancel")}
            </Button>
            <Button
              type="button"
              onClick={() => void handleCloseShort()}
              disabled={pendingAction === "closeShort"}
            >
              {pendingAction === "closeShort"
                ? t("purchasing.actions.closing")
                : t("purchasing.actions.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
