import { useCallback, useEffect, useMemo, useRef, useState  } from "react"
import type {FormEvent} from "react";
import { AlertCircle, RotateCcw } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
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
import { Textarea } from "@workspace/ui/components/textarea"
import {
  currentMonthInAlgeria,
  PAYMENT_KINDS,
  PAYMENT_METHODS,
  todayInAlgeria
  
  
  
  
} from "@workspace/domain"
import type {PaymentKind, PaymentMethod, PaymentTarget, PayType} from "@workspace/domain";
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { formatStockPrice } from "@/components/stock/quantity-format"
import { callAction } from "@/lib/call-action"
import {
  getContracts,
  getEmployees,
  getPieceBalances,
  recordPaymentFn
  
  
  
  
} from "@/server/wages"
import type {ContractListItemDto, EmployeeListItemDto, PieceBalanceItemDto, WagePaymentDetailDto} from "@/server/wages";
import { processActionResultError  } from "./form-errors"
import type {FormErrorState} from "./form-errors";

const PAYMENT_RENDERED_FIELDS = new Set([
  "employeeId",
  "payDate",
  "kind",
  "method",
  "amountDzd",
  "amount",
  "targetType",
  "targetRef",
  "note",
])

export function PaymentDialog({
  open,
  onOpenChange,
  prefilledWorkerId,
  prefilledWorkerName,
  prefilledKind,
  prefilledMonth,
  prefilledTargetType,
  prefilledTargetRef,
  prefilledPayType,
  prefilledAmountDzd,
  onSuccess,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  prefilledWorkerId?: string
  prefilledWorkerName?: string
  prefilledKind?: PaymentKind
  prefilledMonth?: string
  prefilledTargetType?: PaymentTarget
  prefilledTargetRef?: string
  prefilledPayType?: PayType
  prefilledAmountDzd?: string
  onSuccess: (payment: WagePaymentDetailDto) => void
}) {
  const { t, locale } = useI18n()
  const today = todayInAlgeria()

  const [employees, setEmployees] = useState<EmployeeListItemDto[]>([])
  const [contracts, setContracts] = useState<ContractListItemDto[]>([])
  const [pieceBalances, setPieceBalances] = useState<PieceBalanceItemDto[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loadingReferences, setLoadingReferences] = useState(false)

  const [requestId, setRequestId] = useState("")
  const prevOpenRef = useRef(false)

  const [employeeId, setEmployeeId] = useState(prefilledWorkerId ?? "")
  const [kind, setKind] = useState<PaymentKind>(prefilledKind ?? "advance")
  const [payDate, setPayDate] = useState(today)
  const [amountDzd, setAmountDzd] = useState(prefilledAmountDzd ?? "")
  const [method, setMethod] = useState<PaymentMethod | "">("")

  const initialTargetType =
    prefilledTargetType ??
    (prefilledPayType === "contract"
      ? "contract"
      : prefilledPayType === "piece"
        ? "piece"
        : "month")
  const [targetType, setTargetType] = useState<PaymentTarget>(initialTargetType)
  const [targetRef, setTargetRef] = useState(
    prefilledTargetRef ?? (initialTargetType === "month" ? (prefilledMonth ?? currentMonthInAlgeria()) : "")
  )
  const [note, setNote] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [errorState, setErrorState] = useState<FormErrorState>({
    fieldErrors: {},
    bannerError: null,
  })

  useEffect(() => {
    if (open && !prevOpenRef.current) {
      setRequestId(crypto.randomUUID())
    }
    prevOpenRef.current = open
  }, [open])

  const loadReferenceData = useCallback(async (activeWorkerId: string) => {
    setLoadingReferences(true)
    setLoadError(null)
    try {
      const [empRes, balancesRes, contractsRes] = await Promise.all([
        getEmployees({ data: { active: true } }),
        getPieceBalances(),
        activeWorkerId ? getContracts({ data: { employeeId: activeWorkerId } }) : Promise.resolve({ rows: [] }),
      ])
      setEmployees(empRes.rows)
      setPieceBalances(balancesRes.rows)
      setContracts(contractsRes.rows)
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "errors.unexpected")
    } finally {
      setLoadingReferences(false)
    }
  }, [])

  useEffect(() => {
    if (open) {
      const activeWorkerId = prefilledWorkerId ?? ""
      setEmployeeId(activeWorkerId)
      setKind(prefilledKind ?? "advance")
      setPayDate(today)
      setAmountDzd(prefilledAmountDzd ?? "")
      setMethod("")

      const determinedType =
        prefilledTargetType ??
        (prefilledPayType === "contract"
          ? "contract"
          : prefilledPayType === "piece"
            ? "piece"
            : "month")
      setTargetType(determinedType)

      if (determinedType === "contract") {
        setTargetRef(prefilledTargetRef ?? "")
      } else if (determinedType === "piece") {
        setTargetRef("")
      } else {
        setTargetRef(prefilledMonth ?? currentMonthInAlgeria())
      }

      setNote("")
      setErrorState({ fieldErrors: {}, bannerError: null })
      void loadReferenceData(activeWorkerId)
    }
  }, [
    open,
    prefilledWorkerId,
    prefilledKind,
    prefilledMonth,
    prefilledTargetType,
    prefilledTargetRef,
    prefilledPayType,
    prefilledAmountDzd,
    today,
    loadReferenceData,
  ])

  useEffect(() => {
    if (open && employeeId) {
      getContracts({ data: { employeeId } })
        .then((res) => {
          setContracts(res.rows)
        })
        .catch((err) => {
          setLoadError(err instanceof Error ? err.message : "errors.unexpected")
        })
    }
  }, [open, employeeId])

  const selectedWorker = useMemo(() => {
    return employees.find((e) => e.id === employeeId)
  }, [employees, employeeId])

  const workerPieceBalance = useMemo(() => {
    const item = pieceBalances.find((b) => b.employeeId === employeeId)
    return item?.balance ? BigInt(item.balance) : 0n
  }, [pieceBalances, employeeId])

  const eligibleContracts = useMemo(() => {
    return contracts.filter((c) => c.status === "open" || c.status === "completed")
  }, [contracts])

  const availableTargets = useMemo<PaymentTarget[]>(() => {
    const targets: PaymentTarget[] = []
    const payType = prefilledPayType ?? selectedWorker?.payType

    if (
      payType === "monthly" ||
      prefilledTargetType === "month" ||
      (!payType && workerPieceBalance <= 0n && eligibleContracts.length === 0)
    ) {
      targets.push("month")
    }

    if (workerPieceBalance > 0n || payType === "piece" || prefilledTargetType === "piece") {
      targets.push("piece")
    }

    if (eligibleContracts.length > 0 || payType === "contract" || prefilledTargetType === "contract") {
      targets.push("contract")
    }

    if (targets.length === 0) {
      targets.push("month")
    }

    return targets
  }, [selectedWorker, prefilledPayType, prefilledTargetType, workerPieceBalance, eligibleContracts])

  useEffect(() => {
    if (availableTargets.length > 0 && !availableTargets.includes(targetType)) {
      const fallback = availableTargets[0] as PaymentTarget | undefined
      if (fallback) {
        setTargetType(fallback)
        if (fallback === "contract") {
          const first = eligibleContracts[0] as ContractListItemDto | undefined
          setTargetRef(first ? first.id : "")
        } else if (fallback === "piece") {
          setTargetRef("")
        } else {
          setTargetRef(prefilledMonth ?? currentMonthInAlgeria())
        }
      }
    }
  }, [availableTargets, targetType, eligibleContracts, prefilledMonth])

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    setErrorState({ fieldErrors: {}, bannerError: null })

    const result = await callAction(() =>
      recordPaymentFn({
        data: {
          input: {
            requestId,
            employeeId: employeeId.trim(),
            payDate: payDate.trim(),
            kind,
            method: method || undefined,
            amountDzd: amountDzd.trim(),
            targetType,
            targetRef: targetType === "piece" ? "" : targetRef.trim(),
            note: note.trim() || undefined,
          },
        },
      })
    )

    setSubmitting(false)

    if (result.ok) {
      onOpenChange(false)
      onSuccess(result.data)
    } else {
      const rawParams: Record<string, string | number | undefined> = { ...result.error.params }
      if (rawParams.remaining !== undefined) {
        const raw = String(rawParams.remaining).trim()
        if (/^-?\d+$/.test(raw)) {
          rawParams.remaining = formatStockPrice(BigInt(raw), locale)
        }
      }

      const errorParams: Record<string, string | number> = {}
      for (const [k, v] of Object.entries(rawParams)) {
        if (v !== undefined) {
          errorParams[k] = v
        }
      }

      setErrorState(
        processActionResultError(
          { ...result.error, params: errorParams },
          (f) => PAYMENT_RENDERED_FIELDS.has(f),
          (k, p) => t(k, p)
        )
      )
    }
  }

  const isAdvance = kind === "advance"

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {isAdvance
              ? t("wages.payments.dialogAdvanceTitle")
              : t("wages.payments.dialogPaymentTitle")}
          </DialogTitle>
          <DialogDescription>
            {prefilledWorkerName ? prefilledWorkerName : t("wages.payments.subtitle")}
          </DialogDescription>
        </DialogHeader>

        {loadError && (
          <div
            role="alert"
            className="flex items-center justify-between rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="size-4 shrink-0 mt-0.5" />
              <span>{t(loadError as MessageKey) || loadError}</span>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void loadReferenceData(employeeId)}
              disabled={loadingReferences}
              className="gap-1.5"
            >
              <RotateCcw className="size-3.5" />
              {t("stock.actions.retry")}
            </Button>
          </div>
        )}

        {errorState.bannerError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
          >
            <AlertCircle className="size-4 shrink-0 mt-0.5" />
            <span>{errorState.bannerError}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {!prefilledWorkerId && (
            <div className="space-y-2">
              <Label htmlFor="workerId">{t("wages.payments.worker")} *</Label>
              <Select
                value={employeeId}
                onValueChange={(val) => {
                  const id = val ?? ""
                  setEmployeeId(id)
                  setErrorState((prev) => ({
                    ...prev,
                    fieldErrors: { ...prev.fieldErrors, employeeId: "" },
                  }))
                }}
              >
                <SelectTrigger id="workerId">
                  <SelectValue placeholder={t("wages.payments.selectWorkerPlaceholder")}>
                    {employeeId
                      ? (employees.find((emp) => emp.id === employeeId)?.name ?? employeeId)
                      : undefined}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {employees.map((emp) => (
                    <SelectItem key={emp.id} value={emp.id}>
                      {emp.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errorState.fieldErrors.employeeId && (
                <p className="text-xs text-destructive">
                  {t(errorState.fieldErrors.employeeId as MessageKey)}
                </p>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="kind">{t("wages.payments.kind")} *</Label>
              <Select
                value={kind}
                onValueChange={(val) => {
                  if (val) {
                    const nextKind = val
                    setKind(nextKind)
                    setErrorState((prev) => ({
                      ...prev,
                      fieldErrors: { ...prev.fieldErrors, kind: "" },
                    }))
                    if (nextKind === "payment") {
                      if (targetType === "contract") {
                        const sel = (eligibleContracts.find((c) => c.id === targetRef) ?? eligibleContracts[0]) as ContractListItemDto | undefined
                        if (sel?.remaining && BigInt(sel.remaining) > 0n) {
                          setAmountDzd(String(Number(BigInt(sel.remaining)) / 100))
                        }
                      } else if (targetType === "piece" && workerPieceBalance > 0n) {
                        setAmountDzd(String(Number(workerPieceBalance) / 100))
                      }
                    }
                  }
                }}
                disabled={Boolean(prefilledKind)}
              >
                <SelectTrigger id="kind">
                  <SelectValue>
                    {t(`wages.paymentKinds.${kind}` as MessageKey)}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {PAYMENT_KINDS.map((k) => (
                    <SelectItem key={k} value={k}>
                      {t(`wages.paymentKinds.${k}` as MessageKey)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errorState.fieldErrors.kind && (
                <p className="text-xs text-destructive">{t(errorState.fieldErrors.kind as MessageKey)}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="payDate">{t("wages.payments.date")} *</Label>
              <Input
                id="payDate"
                type="date"
                value={payDate}
                onChange={(e) => {
                  setPayDate(e.target.value)
                  setErrorState((prev) => ({
                    ...prev,
                    fieldErrors: { ...prev.fieldErrors, payDate: "" },
                  }))
                }}
              />
              {errorState.fieldErrors.payDate && (
                <p className="text-xs text-destructive">
                  {t(errorState.fieldErrors.payDate as MessageKey)}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="amount">{t("wages.payments.amount")} *</Label>
              <Input
                id="amount"
                type="text"
                inputMode="decimal"
                value={amountDzd}
                onChange={(e) => {
                  setAmountDzd(e.target.value)
                  setErrorState((prev) => ({
                    ...prev,
                    fieldErrors: { ...prev.fieldErrors, amountDzd: "", amount: "" },
                  }))
                }}
                placeholder={t("wages.payments.amountPlaceholder")}
              />
              {errorState.fieldErrors.amountDzd && (
                <p className="text-xs text-destructive">
                  {t(errorState.fieldErrors.amountDzd as MessageKey, errorState.errorParams)}
                </p>
              )}
              {errorState.fieldErrors.amount && (
                <p className="text-xs text-destructive">
                  {t(errorState.fieldErrors.amount as MessageKey, errorState.errorParams)}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="method">{t("wages.payments.method")} *</Label>
              <Select
                value={method}
                onValueChange={(val) => {
                  setMethod((val ?? ""))
                  setErrorState((prev) => ({
                    ...prev,
                    fieldErrors: { ...prev.fieldErrors, method: "" },
                  }))
                }}
              >
                <SelectTrigger id="method">
                  <SelectValue placeholder={t("wages.payments.selectMethodPlaceholder")}>
                    {method ? t(`wages.paymentMethods.${method}` as MessageKey) : undefined}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {PAYMENT_METHODS.map((m) => (
                    <SelectItem key={m} value={m}>
                      {t(`wages.paymentMethods.${m}` as MessageKey)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errorState.fieldErrors.method && (
                <p className="text-xs text-destructive">
                  {t(errorState.fieldErrors.method as MessageKey)}
                </p>
              )}
            </div>
          </div>

          {/* Target Type Selector */}
          <div className="space-y-2">
            <Label htmlFor="targetType">{t("wages.payments.target")} *</Label>
            <Select
              value={targetType}
              onValueChange={(val) => {
                const nextType = val as PaymentTarget
                setTargetType(nextType)
                setErrorState((prev) => ({
                  ...prev,
                  fieldErrors: { ...prev.fieldErrors, targetType: "", targetRef: "" },
                }))
                if (nextType === "contract") {
                  const firstEligible = eligibleContracts[0] as ContractListItemDto | undefined
                  const nextRef = firstEligible ? firstEligible.id : ""
                  setTargetRef(nextRef)
                  if (kind === "payment" && firstEligible?.remaining) {
                    const centimes = BigInt(firstEligible.remaining)
                    if (centimes > 0n) {
                      setAmountDzd(String(Number(centimes) / 100))
                    }
                  }
                } else if (nextType === "piece") {
                  setTargetRef("")
                  if (kind === "payment" && workerPieceBalance > 0n) {
                    setAmountDzd(String(Number(workerPieceBalance) / 100))
                  }
                } else {
                  setTargetRef(prefilledMonth ?? currentMonthInAlgeria())
                }
              }}
            >
              <SelectTrigger id="targetType">
                <SelectValue>
                  {t(`wages.paymentTargets.${targetType}` as MessageKey)}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {availableTargets.map((tKey) => (
                  <SelectItem key={tKey} value={tKey}>
                    {t(`wages.paymentTargets.${tKey}` as MessageKey)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errorState.fieldErrors.targetType && (
              <p className="text-xs text-destructive">
                {t(errorState.fieldErrors.targetType as MessageKey)}
              </p>
            )}
          </div>

          {targetType === "contract" && (
            <div className="space-y-2">
              <Label htmlFor="targetContract">{t("wages.payments.targetContract")} *</Label>
              <Select
                value={targetRef}
                onValueChange={(val) => {
                  const id = val ?? ""
                  setTargetRef(id)
                  setErrorState((prev) => ({
                    ...prev,
                    fieldErrors: { ...prev.fieldErrors, targetRef: "" },
                  }))
                  if (id && kind === "payment" && !amountDzd) {
                    const selected = contracts.find((c) => c.id === id)
                    if (selected?.remaining) {
                      const centimes = BigInt(selected.remaining)
                      setAmountDzd(String(Number(centimes) / 100))
                    }
                  }
                }}
              >
                <SelectTrigger id="targetContract">
                  <SelectValue placeholder={t("wages.payments.selectContractPlaceholder")}>
                    {targetRef
                      ? (contracts.find((c) => c.id === targetRef)?.description ?? targetRef)
                      : undefined}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {eligibleContracts.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.description} ({t(`wages.contractStatuses.${c.status}` as MessageKey)}
                      {c.remaining !== null
                        ? ` — ${t("wages.contracts.columns.remaining")}: ${formatStockPrice(c.remaining, locale)}`
                        : ""})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">{t("wages.payments.targetContractHelp")}</p>
              {eligibleContracts.length === 0 && (
                <p className="text-xs text-muted-foreground">{t("wages.contracts.empty")}</p>
              )}
              {errorState.fieldErrors.targetRef && (
                <p className="text-xs text-destructive">
                  {t(errorState.fieldErrors.targetRef as MessageKey)}
                </p>
              )}
            </div>
          )}

          {targetType === "piece" && (
            <div className="rounded-md border p-3 bg-muted/30 text-sm space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-medium text-foreground">{t("wages.payments.targetPiece")}</span>
                {workerPieceBalance > 0n && (
                  <span className="font-mono text-xs text-muted-foreground font-semibold">
                    {t("wages.contracts.columns.remaining")}: {formatStockPrice(workerPieceBalance, locale)}
                  </span>
                )}
              </div>
              <p className="text-xs text-muted-foreground">{t("wages.payments.targetPieceHelp")}</p>
            </div>
          )}

          {targetType === "month" && (
            <div className="space-y-2">
              <Label htmlFor="targetMonth">{t("wages.payments.targetMonth")} *</Label>
              <Input
                id="targetMonth"
                type="month"
                value={targetRef}
                onChange={(e) => {
                  setTargetRef(e.target.value)
                  setErrorState((prev) => ({
                    ...prev,
                    fieldErrors: { ...prev.fieldErrors, targetRef: "" },
                  }))
                }}
              />
              <p className="text-xs text-muted-foreground">{t("wages.payments.targetMonthHelp")}</p>
              {errorState.fieldErrors.targetRef && (
                <p className="text-xs text-destructive">
                  {t(errorState.fieldErrors.targetRef as MessageKey)}
                </p>
              )}
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="note">{t("wages.payments.note")}</Label>
            <Textarea
              id="note"
              rows={2}
              maxLength={200}
              value={note}
              onChange={(e) => {
                setNote(e.target.value)
                setErrorState((prev) => ({
                  ...prev,
                  fieldErrors: { ...prev.fieldErrors, note: "" },
                }))
              }}
              placeholder={t("wages.payments.notePlaceholder")}
            />
            {errorState.fieldErrors.note && (
              <p className="text-xs text-destructive">{t(errorState.fieldErrors.note as MessageKey)}</p>
            )}
          </div>

          <DialogFooter className="gap-2 sm:gap-0 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              {t("wages.payments.cancel")}
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? t("wages.workerDetail.saving") : t("wages.payments.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
