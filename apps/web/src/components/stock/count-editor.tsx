import {
  useCallback,
  useEffect,
  useMemo,
  useState
  
} from "react"
import type {FormEvent} from "react";
import { Link } from "@tanstack/react-router"
import {
  AlertCircle,
  ArrowLeft,
  Check,
  ExternalLink,
  Loader2,
  Lock,
  Plus,
  X,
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
import {
  entryQtyToMilli,
  formatScaled,
  parseScaled,
  QTY_SCALE,
  ValidationError
  
} from "@workspace/domain"
import type {BaseUnit} from "@workspace/domain";
import type { Locale, MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { callAction, rejectionKey } from "@/lib/call-action"
import {
  addCountLineFn,
  cancelCountFn,
  getCountDetail,
  getLots,
  postCountFn,
  setCountedQtyFn
  
  
  
  
} from "@/server/stock"
import type {CountDetailDto, CountDetailLineDto, LotRowDto, StockFormOptions} from "@/server/stock";
import {
  baseQtyToDisplayValue,
  formatLineDifference,
  formatQuantity,
  getLineDisplayUnit,
  getUnitLabel,
  interpolateStockError,
} from "./quantity-format"

export function CountEditor({
  countId,
  permissions = [],
  formOptions,
  weightUnit = "ton",
  onSaved,
}: {
  countId: string
  permissions?: readonly string[]
  formOptions?: StockFormOptions
  weightUnit?: "ton" | "kg"
  onSaved?: () => void
}) {
  const { t, locale } = useI18n()
  const canAdjust = permissions.includes("stock.adjust")

  const [detail, setDetail] = useState<CountDetailDto | null>(null)
  const [loadError, setLoadError] = useState<MessageKey | null>(null)
  const [topError, setTopError] = useState<string | null>(null)
  const [lineErrors, setLineErrors] = useState<Record<string, string>>({})

  // Add line dialog state
  const [addDialogOpen, setAddDialogOpen] = useState<boolean>(false)
  const [selectedMaterialId, setSelectedMaterialId] = useState<string>("")
  const [selectedLotId, setSelectedLotId] = useState<string>("")
  const [selectedLocationId, setSelectedLocationId] = useState<string>("")
  const [lotOptions, setLotOptions] = useState<LotRowDto[]>([])
  const [lotsLoading, setLotsLoading] = useState<boolean>(false)
  const [lotsError, setLotsError] = useState<MessageKey | null>(null)
  const [addLineSubmitting, setAddLineSubmitting] = useState<boolean>(false)
  const [addLineError, setAddLineError] = useState<string | null>(null)

  // Confirm dialogs state
  const [postDialogOpen, setPostDialogOpen] = useState<boolean>(false)
  const [postSubmitting, setPostSubmitting] = useState<boolean>(false)
  const [postError, setPostError] = useState<string | null>(null)

  const [cancelDialogOpen, setCancelDialogOpen] = useState<boolean>(false)
  const [cancelSubmitting, setCancelSubmitting] = useState<boolean>(false)
  const [cancelError, setCancelError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await getCountDetail({ data: { id: countId } })
      setDetail(res.detail)
      setLoadError(null)
    } catch (failure) {
      setDetail(null)
      const key = rejectionKey(failure) as MessageKey
      setLoadError(key)
    }
  }, [countId])

  useEffect(() => {
    void load()
  }, [load])

  const isDraft = detail?.status === "draft"
  const canEdit = canAdjust && isDraft

  // When selected material changes in Add Line dialog, load its lots
  const handleMaterialChange = async (matId: string) => {
    setSelectedMaterialId(matId)
    setSelectedLotId("")
    if (!matId) {
      setLotOptions([])
      return
    }

    setLotsLoading(true)
    setLotsError(null)
    try {
      const res = await getLots({
        data: {
          materialId: matId,
          includeEmpty: true,
        },
      })
      setLotOptions(res.rows)
    } catch (failure) {
      setLotOptions([])
      const key = rejectionKey(failure) as MessageKey
      setLotsError(key)
    } finally {
      setLotsLoading(false)
    }
  }

  const handleAddLineSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!detail) return

    const effectiveLocId = detail.locationId ?? selectedLocationId
    if (!selectedMaterialId || !selectedLotId || !effectiveLocId) {
      setAddLineError("errors.field.required")
      return
    }

    setAddLineSubmitting(true)
    setAddLineError(null)

    const result = await callAction(() =>
      addCountLineFn({
        data: {
          countId: detail.id,
          materialId: selectedMaterialId,
          lotId: selectedLotId,
          locationId: effectiveLocId,
        },
      })
    )

    setAddLineSubmitting(false)

    if (result.ok) {
      setAddDialogOpen(false)
      setSelectedMaterialId("")
      setSelectedLotId("")
      setSelectedLocationId("")
      setLotOptions([])
      void load()
    } else {
      setAddLineError(result.error.key)
    }
  }

  const handlePostSubmit = async () => {
    if (!detail) return
    setPostSubmitting(true)
    setPostError(null)
    setTopError(null)
    setLineErrors({})

    const result = await callAction(() =>
      postCountFn({
        data: { countId: detail.id },
      })
    )

    setPostSubmitting(false)

    if (result.ok) {
      setPostDialogOpen(false)
      void load()
      onSaved?.()
    } else {
      const fieldErrors = result.error.fieldErrors
      if (fieldErrors) {
        const entries = Object.entries(fieldErrors)
        if (entries.length > 0 && entries[0]) {
          const [fieldKey, errKey] = entries[0]
          const diffLines = detail.lines.filter(
            (l) => l.difference !== null && parseScaled(l.difference, QTY_SCALE) !== 0n
          )
          const match = /^lines\.(\d+)/.exec(fieldKey)
          const lineIdx = match ? Number(match[1]) : -1
          const targetLine = lineIdx >= 0 && lineIdx < diffLines.length ? diffLines[lineIdx] : undefined

          const errorMsg = interpolateStockError(
            errKey,
            result.error.params,
            targetLine?.baseUnit,
            locale,
            t,
            weightUnit
          )

          const fullMsg = targetLine
            ? `${targetLine.materialName}: ${errorMsg}`
            : errorMsg

          if (targetLine) {
            setLineErrors({ [targetLine.id]: errorMsg })
          }

          setPostError(fullMsg)
          setTopError(fullMsg)
          return
        }
      }

      const fallback = t(result.error.key as MessageKey)
      setPostError(fallback)
      setTopError(fallback)
    }
  }

  const handleCancelSubmit = async () => {
    if (!detail) return
    setCancelSubmitting(true)
    setCancelError(null)

    const result = await callAction(() =>
      cancelCountFn({
        data: { countId: detail.id },
      })
    )

    setCancelSubmitting(false)

    if (result.ok) {
      setCancelDialogOpen(false)
      void load()
    } else {
      setCancelError(result.error.key)
    }
  }

  const handleLineSaved = (
    lineId: string,
    countedQty: string | null,
    difference: string | null
  ) => {
    setDetail((prev) => {
      if (!prev) return null
      const updatedLines = prev.lines.map((l) =>
        l.id === lineId ? { ...l, countedQty, difference } : l
      )
      const differenceCount = updatedLines.filter(
        (l) => l.difference !== null && parseScaled(l.difference, QTY_SCALE) !== 0n
      ).length

      return {
        ...prev,
        lines: updatedLines,
        differenceCount,
      }
    })
  }

  if (loadError === "errors.permission") {
    return (
      <Card className="flex flex-col items-center justify-center p-8 text-center space-y-3">
        <div className="flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <Lock className="size-6" />
        </div>
        <h3 className="text-lg font-semibold">{t("stock.noAccess")}</h3>
        <p className="text-sm text-muted-foreground max-w-md">
          {t("stock.noAccessDescription")}
        </p>
      </Card>
    )
  }

  if (loadError) {
    return (
      <Card className="p-8 text-center space-y-3">
        <p className="text-sm text-destructive">{t(loadError)}</p>
        <Link
          to="/stock/counts"
          className={buttonVariants({ variant: "outline" })}
        >
          <ArrowLeft className="me-2 size-4" />
          {t("stock.counts.backToList")}
        </Link>
      </Card>
    )
  }

  if (!detail) {
    return (
      <Card className="p-8 text-center">
        <span className="text-sm text-muted-foreground">...</span>
      </Card>
    )
  }

  const startedFormatted = detail.startedAt
    ? detail.startedAt.slice(0, 16).replace("T", " ")
    : "—"
  const postedFormatted = detail.postedAt
    ? detail.postedAt.slice(0, 16).replace("T", " ")
    : "—"

  return (
    <div className="space-y-4">
      {topError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
        >
          <AlertCircle className="size-4 shrink-0" />
          <span>{topError}</span>
        </div>
      )}

      {/* Back and Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link
            to="/stock/counts"
            className={buttonVariants({ variant: "ghost", size: "sm" })}
          >
            <ArrowLeft className="me-1 size-4" />
            {t("stock.counts.backToList")}
          </Link>

          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight">
              {detail.label || t("stock.counts.editorTitle")}
            </h1>
            {detail.status === "posted" ? (
              <Badge className="bg-emerald-600 hover:bg-emerald-700 text-white dark:bg-emerald-600 dark:text-white">
                {t("stock.counts.status.posted")}
              </Badge>
            ) : detail.status === "cancelled" ? (
              <Badge variant="outline" className="text-muted-foreground">
                {t("stock.counts.status.cancelled")}
              </Badge>
            ) : (
              <Badge variant="secondary">
                {t("stock.counts.status.draft")}
              </Badge>
            )}
            <Badge variant="outline" className="font-normal">
              {detail.locationName ?? t("stock.counts.allLocationsBadge")}
            </Badge>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2">
          {detail.status === "posted" && (
            <Link
              to="/stock/movements"
              className={buttonVariants({ variant: "outline" })}
            >
              <ExternalLink className="me-2 size-4" />
              {t("stock.counts.viewMovements")}
            </Link>
          )}

          {canEdit && (
            <>
              <Button
                variant="outline"
                onClick={() => setAddDialogOpen(true)}
              >
                <Plus className="me-2 size-4" />
                {t("stock.counts.addLine")}
              </Button>

              <Button
                variant="outline"
                onClick={() => setCancelDialogOpen(true)}
                className="text-destructive hover:text-destructive"
              >
                <X className="me-2 size-4" />
                {t("stock.counts.cancel")}
              </Button>

              <Button onClick={() => setPostDialogOpen(true)}>
                <Check className="me-2 size-4" />
                {t("stock.counts.post")}
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Summary Info Card */}
      <Card className="p-4">
        <div className="flex flex-wrap items-center gap-6 text-sm">
          <div>
            <span className="text-muted-foreground me-2">
              {t("stock.counts.startedAt")}:
            </span>
            <span className="font-medium">{startedFormatted}</span>
          </div>

          {detail.postedAt && (
            <div>
              <span className="text-muted-foreground me-2">
                {t("stock.counts.postedAt")}:
              </span>
              <span className="font-medium">{postedFormatted}</span>
            </div>
          )}

          <div>
            <span className="text-muted-foreground me-2">
              {t("stock.columns.lines")}:
            </span>
            <span className="font-semibold">{detail.lineCount}</span>
          </div>

          <div>
            <span className="text-muted-foreground me-2">
              {t("stock.columns.differences")}:
            </span>
            {detail.differenceCount > 0 ? (
              <Badge
                variant="outline"
                className="border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-400"
              >
                {detail.differenceCount}
              </Badge>
            ) : (
              <span className="font-medium">0</span>
            )}
          </div>

          {!isDraft && (
            <div className="ms-auto text-xs text-muted-foreground italic">
              {t("stock.counts.readOnlyNotice")}
            </div>
          )}
        </div>
      </Card>

      {/* Lines Table */}
      <Card>
        <div className="overflow-x-auto p-2">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("stock.columns.material")}</TableHead>
                <TableHead>{t("stock.columns.lot")}</TableHead>
                <TableHead>{t("stock.columns.location")}</TableHead>
                <TableHead className="text-end">
                  {t("stock.counts.systemQty")}
                </TableHead>
                <TableHead className="text-end min-w-[200px]">
                  {t("stock.counts.countedQty")}
                </TableHead>
                <TableHead className="text-end">
                  {t("stock.counts.difference")}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {detail.lines.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={6}
                    className="h-24 text-center text-muted-foreground"
                  >
                    {t("stock.counts.emptyLines")}
                  </TableCell>
                </TableRow>
              ) : (
                detail.lines.map((line) => (
                  <CountLineRow
                    key={line.id}
                    line={line}
                    isDraft={isDraft}
                    canEdit={canEdit}
                    countId={detail.id}
                    locale={locale}
                    weightUnit={weightUnit}
                    externalError={lineErrors[line.id]}
                    onLineSaved={handleLineSaved}
                  />
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </Card>

      {/* Add Line Dialog */}
      <Dialog open={addDialogOpen} onOpenChange={setAddDialogOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>{t("stock.counts.addLineTitle")}</DialogTitle>
            <DialogDescription>
              {t("stock.counts.addLineDescription")}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleAddLineSubmit} className="space-y-4">
            {/* Material select */}
            <div className="space-y-2">
              <Label htmlFor="add-line-material">
                {t("stock.columns.material")}
              </Label>
              <Select
                items={(formOptions?.materials ?? []).map((m) => ({
                  value: m.id,
                  label: m.name,
                }))}
                value={selectedMaterialId}
                onValueChange={(val) => void handleMaterialChange(val ? String(val) : "")}
              >
                <SelectTrigger id="add-line-material" className="w-full">
                  <SelectValue placeholder={t("stock.counts.selectMaterial")}>
                    {formOptions?.materials.find((m) => m.id === selectedMaterialId)?.name ??
                      t("stock.counts.selectMaterial")}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {(formOptions?.materials ?? []).map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Lot select */}
            <div className="space-y-2">
              <Label htmlFor="add-line-lot">{t("stock.columns.lot")}</Label>
              {lotsLoading ? (
                <div className="flex items-center gap-2 text-xs text-muted-foreground py-2">
                  <Loader2 className="size-4 animate-spin" />
                  <span>...</span>
                </div>
              ) : lotsError ? (
                <p className="text-xs text-destructive">{t(lotsError)}</p>
              ) : (
                <Select
                  items={lotOptions.map((lot) => ({
                    value: lot.id,
                    label: lot.isAuto
                      ? `${t("stock.badges.auto")} (${lot.lotCode})`
                      : lot.lotCode,
                  }))}
                  value={selectedLotId}
                  onValueChange={(val) => setSelectedLotId(val ? String(val) : "")}
                  disabled={!selectedMaterialId || lotOptions.length === 0}
                >
                  <SelectTrigger id="add-line-lot" className="w-full">
                    <SelectValue placeholder={t("stock.counts.selectLot")}>
                      {lotOptions.find((l) => l.id === selectedLotId)?.lotCode ??
                        t("stock.counts.selectLot")}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {lotOptions.map((lot) => (
                      <SelectItem key={lot.id} value={lot.id}>
                        {lot.isAuto
                          ? `${t("stock.badges.auto")} (${lot.lotCode})`
                          : lot.lotCode}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>

            {/* Location select (only if count has all locations) */}
            {detail.locationId === null ? (
              <div className="space-y-2">
                <Label htmlFor="add-line-location">
                  {t("stock.columns.location")}
                </Label>
                <Select
                  items={(formOptions?.locations ?? []).map((l) => ({
                    value: l.id,
                    label: l.name,
                  }))}
                  value={selectedLocationId}
                  onValueChange={(val) => setSelectedLocationId(val ? String(val) : "")}
                >
                  <SelectTrigger id="add-line-location" className="w-full">
                    <SelectValue placeholder={t("stock.counts.selectLocation")}>
                      {formOptions?.locations.find((l) => l.id === selectedLocationId)?.name ??
                        t("stock.counts.selectLocation")}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {(formOptions?.locations ?? []).map((l) => (
                      <SelectItem key={l.id} value={l.id}>
                        {l.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : (
              <div className="space-y-2">
                <Label>{t("stock.columns.location")}</Label>
                <Input value={detail.locationName ?? ""} disabled />
              </div>
            )}

            {addLineError && (
              <p className="text-xs text-destructive font-medium">
                {t(addLineError as MessageKey)}
              </p>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setAddDialogOpen(false)}
                disabled={addLineSubmitting}
              >
                {t("stock.actions.cancel")}
              </Button>
              <Button
                type="submit"
                disabled={
                  addLineSubmitting ||
                  !selectedMaterialId ||
                  !selectedLotId ||
                  (!detail.locationId && !selectedLocationId)
                }
              >
                {addLineSubmitting ? t("stock.counts.posting") : t("stock.counts.addLine")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Post Confirm Dialog */}
      <Dialog open={postDialogOpen} onOpenChange={setPostDialogOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>{t("stock.counts.postConfirmTitle")}</DialogTitle>
            <DialogDescription>
              {detail.differenceCount > 0
                ? t("stock.counts.postConfirmDescription", {
                    differences: detail.differenceCount,
                  })
                : t("stock.counts.postConfirmNoDiff")}
            </DialogDescription>
          </DialogHeader>

          {postError && (
            <p className="text-xs text-destructive font-medium">
              {postError}
            </p>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setPostDialogOpen(false)}
              disabled={postSubmitting}
            >
              {t("stock.actions.cancel")}
            </Button>
            <Button
              onClick={() => void handlePostSubmit()}
              disabled={postSubmitting}
            >
              {postSubmitting ? (
                <>
                  <Loader2 className="me-2 size-4 animate-spin" />
                  {t("stock.counts.posting")}
                </>
              ) : (
                t("stock.counts.post")
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Cancel Confirm Dialog */}
      <Dialog open={cancelDialogOpen} onOpenChange={setCancelDialogOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>{t("stock.counts.cancelConfirmTitle")}</DialogTitle>
            <DialogDescription>
              {t("stock.counts.cancelConfirmDescription")}
            </DialogDescription>
          </DialogHeader>

          {cancelError && (
            <p className="text-xs text-destructive font-medium">
              {t(cancelError as MessageKey)}
            </p>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setCancelDialogOpen(false)}
              disabled={cancelSubmitting}
            >
              {t("stock.actions.cancel")}
            </Button>
            <Button
              variant="destructive"
              onClick={() => void handleCancelSubmit()}
              disabled={cancelSubmitting}
            >
              {cancelSubmitting ? (
                <>
                  <Loader2 className="me-2 size-4 animate-spin" />
                  {t("stock.counts.cancelling")}
                </>
              ) : (
                t("stock.counts.cancel")
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function CountLineRow({
  line,
  isDraft,
  canEdit,
  countId,
  locale,
  weightUnit,
  externalError,
  onLineSaved,
}: {
  line: CountDetailLineDto
  isDraft: boolean
  canEdit: boolean
  countId: string
  locale: Locale
  weightUnit: "ton" | "kg"
  externalError?: string | null
  onLineSaved: (
    lineId: string,
    countedQty: string | null,
    difference: string | null
  ) => void
}) {
  const { t } = useI18n()

  const displayUnit = getLineDisplayUnit(line.baseUnit, line.systemQty, weightUnit)
  const unitLabel = getUnitLabel(displayUnit, locale)

  const initialDisplay = useMemo(
    () => baseQtyToDisplayValue(line.countedQty, displayUnit),
    [line.countedQty, displayUnit]
  )

  const [value, setValue] = useState<string>(initialDisplay)
  const [isSaving, setIsSaving] = useState<boolean>(false)
  const [rowError, setRowError] = useState<string | null>(null)

  useEffect(() => {
    setValue(baseQtyToDisplayValue(line.countedQty, displayUnit))
  }, [line.countedQty, displayUnit])

  const handleBlur = async () => {
    if (!canEdit) return

    const currentBase = baseQtyToDisplayValue(line.countedQty, displayUnit)
    if (value.trim() === currentBase.trim()) {
      return
    }

    const trimmed = value.trim()
    let countedBase: string | null = null
    let newDiff: string | null = null

    if (trimmed !== "") {
      try {
        const milli = entryQtyToMilli(trimmed, displayUnit, line.baseUnit as BaseUnit)
        if (milli < 0n) {
          setRowError(t("errors.field.range"))
          return
        }
        countedBase = formatScaled(milli, QTY_SCALE)
        const sysMilli = parseScaled(line.systemQty, QTY_SCALE)
        newDiff = formatScaled(milli - sysMilli, QTY_SCALE)
      } catch (err) {
        if (err instanceof ValidationError) {
          const errKey = (err.fieldErrors.qty ||
            err.fieldErrors.counted ||
            "errors.field.number") as MessageKey
          setRowError(t(errKey))
        } else {
          setRowError(t("errors.field.number"))
        }
        return
      }
    } else {
      countedBase = null
      newDiff = null
    }

    setIsSaving(true)
    setRowError(null)

    const res = await callAction(() =>
      setCountedQtyFn({
        data: {
          countId,
          lineId: line.id,
          counted: countedBase,
        },
      })
    )

    setIsSaving(false)

    if (res.ok) {
      onLineSaved(line.id, countedBase, newDiff)
    } else {
      setRowError(t(res.error.key as MessageKey))
    }
  }

  const diffCell = useMemo(() => {
    if (line.difference === null) {
      return <span className="text-muted-foreground">—</span>
    }
    let milli: bigint
    try {
      milli = parseScaled(line.difference, QTY_SCALE)
    } catch {
      return <span>{line.difference}</span>
    }
    const formatted = formatLineDifference(line.difference, displayUnit, locale)
    if (milli > 0n) {
      return (
        <span className="font-semibold text-emerald-600 dark:text-emerald-400">
          {formatted}
        </span>
      )
    }
    if (milli < 0n) {
      return (
        <span className="font-semibold text-rose-600 dark:text-rose-400">
          {formatted}
        </span>
      )
    }
    return <span className="text-muted-foreground">{formatted}</span>
  }, [line.difference, displayUnit, locale])

  const displayError = rowError || externalError

  return (
    <TableRow>
      <TableCell className="font-medium">{line.materialName}</TableCell>
      <TableCell>
        {line.isAuto ? (
          <Badge variant="secondary" className="text-xs">
            {t("stock.badges.auto")}
          </Badge>
        ) : (
          <span className="font-mono text-sm">{line.lotCode}</span>
        )}
      </TableCell>
      <TableCell className="text-muted-foreground text-sm">
        {line.locationName}
      </TableCell>
      <TableCell className="text-end font-semibold">
        {formatQuantity(line.systemQty, line.baseUnit, locale, weightUnit)}
      </TableCell>
      <TableCell className="text-end">
        {isDraft ? (
          <div className="flex flex-col items-end gap-1">
            <div className="relative flex items-center justify-end w-36">
              <Input
                type="text"
                disabled={!canEdit || isSaving}
                value={value}
                onChange={(e) => {
                  setValue(e.target.value)
                  if (rowError) setRowError(null)
                }}
                onBlur={() => void handleBlur()}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.currentTarget.blur()
                  }
                }}
                placeholder="—"
                className={`pe-10 text-end font-mono text-sm h-8 ${
                  displayError ? "border-destructive focus-visible:ring-destructive" : ""
                }`}
              />
              <span className="absolute end-2 text-xs text-muted-foreground pointer-events-none select-none">
                {isSaving ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  unitLabel
                )}
              </span>
            </div>
            {displayError && (
              <span className="text-[11px] text-destructive leading-tight">
                {displayError}
              </span>
            )}
          </div>
        ) : (
          <span className="font-medium">
            {line.countedQty !== null
              ? formatQuantity(line.countedQty, line.baseUnit, locale, weightUnit)
              : "—"}
          </span>
        )}
      </TableCell>
      <TableCell className="text-end">{diffCell}</TableCell>
    </TableRow>
  )
}
