import { useEffect, useMemo, useState  } from "react"
import type {FormEvent} from "react";
import { Plus, Trash2 } from "lucide-react"

import {
  BINDING_TARGETS,
  COLUMN_TYPES,
  QUESTION_TYPES
  
  
  
  
  
} from "@workspace/domain"
import type {QuestionBinding, QuestionOption, QuestionType, RepeaterColumn} from "@workspace/domain";
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"
import { Button } from "@workspace/ui/components/button"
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
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@workspace/ui/components/sheet"
import { Switch } from "@workspace/ui/components/switch"
import { Textarea } from "@workspace/ui/components/textarea"

import { callAction } from "@/lib/call-action"
import {
  addQuestionFn,
  updateQuestionFn
  
} from "@/server/questionnaire-admin"
import type {QuestionDetail} from "@/server/questionnaire-admin";

type BindingTargetType = "none" | "policy" | "catalog" | "tenant"
type CatalogModeType = "values" | "rows"

export function QuestionSheet({
  open,
  sectionId,
  editing,
  onOpenChange,
  onSaved,
}: {
  open: boolean
  sectionId: string
  editing: QuestionDetail | null
  onOpenChange: (open: boolean) => void
  onSaved: () => void
}) {
  const { t } = useI18n()

  const [key, setKey] = useState("")
  const [type, setType] = useState<QuestionType>("text")
  const [labelAr, setLabelAr] = useState("")
  const [labelFr, setLabelFr] = useState("")
  const [helpAr, setHelpAr] = useState("")
  const [helpFr, setHelpFr] = useState("")
  const [required, setRequired] = useState(false)
  const [unit, setUnit] = useState("")

  const [options, setOptions] = useState<QuestionOption[]>([])
  const [columns, setColumns] = useState<RepeaterColumn[]>([])

  const [bindingTarget, setBindingTarget] = useState<BindingTargetType>("none")
  const [policyKey, setPolicyKey] = useState("")
  const [catalogName, setCatalogName] = useState("")
  const [catalogMode, setCatalogMode] = useState<CatalogModeType>("values")
  const [catalogField, setCatalogField] = useState("")
  const [columnMap, setColumnMap] = useState<Record<string, string>>({})
  const [tenantField, setTenantField] = useState("")

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<MessageKey | null>(null)
  const [pending, setPending] = useState(false)

  useEffect(() => {
    if (!open) return

    setFieldErrors({})
    setFormError(null)

    if (editing) {
      setKey(editing.key)
      setType(editing.type)
      setLabelAr(editing.labelAr)
      setLabelFr(editing.labelFr)
      setHelpAr(editing.helpAr ?? "")
      setHelpFr(editing.helpFr ?? "")
      setRequired(editing.required)
      setUnit(editing.unit ?? "")
      setOptions(editing.options ? [...editing.options] : [])
      setColumns(editing.columns ? [...editing.columns] : [])

      if (editing.binding) {
        if (editing.binding.target === "policy") {
          setBindingTarget("policy")
          setPolicyKey(editing.binding.key)
          setCatalogName("")
          setCatalogMode("values")
          setCatalogField("")
          setColumnMap({})
          setTenantField("")
        } else if (editing.binding.target === "catalog") {
          setBindingTarget("catalog")
          setCatalogName(editing.binding.catalog)
          setCatalogMode(editing.binding.mode)
          if (editing.binding.mode === "values") {
            setCatalogField(editing.binding.field)
            setColumnMap({})
          } else {
            setCatalogField("")
            setColumnMap(editing.binding.fieldMap)
          }
          setPolicyKey("")
          setTenantField("")
        } else {
          setBindingTarget("tenant")
          setTenantField(editing.binding.field)
          setPolicyKey("")
          setCatalogName("")
          setCatalogMode("values")
          setCatalogField("")
          setColumnMap({})
        }
      } else {
        setBindingTarget("none")
        setPolicyKey("")
        setCatalogName("")
        setCatalogMode(editing.type === "repeater" ? "rows" : "values")
        setCatalogField("")
        setColumnMap({})
        setTenantField("")
      }
    } else {
      setKey("")
      setType("text")
      setLabelAr("")
      setLabelFr("")
      setHelpAr("")
      setHelpFr("")
      setRequired(false)
      setUnit("")
      setOptions([
        { value: "yes", labelAr: "نعم", labelFr: "Oui" },
        { value: "no", labelAr: "لا", labelFr: "Non" },
      ])
      setColumns([])
      setBindingTarget("none")
      setPolicyKey("")
      setCatalogName("")
      setCatalogMode("values")
      setCatalogField("")
      setColumnMap({})
      setTenantField("")
    }
  }, [open, editing])

  const typeItems = useMemo(
    () =>
      QUESTION_TYPES.map((tVal) => ({
        value: tVal,
        label: t(`platform.questionTypes.${tVal}` as MessageKey),
      })),
    [t]
  )

  const columnTypeItems = useMemo(
    () =>
      COLUMN_TYPES.map((cVal) => ({
        value: cVal,
        label: t(`platform.columnTypes.${cVal}` as MessageKey),
      })),
    [t]
  )

  const bindingTargetItems = useMemo(
    () => [
      { value: "none", label: t("platform.bindingTargets.none") },
      { value: "policy", label: t("platform.bindingTargets.policy") },
      { value: "catalog", label: t("platform.bindingTargets.catalog") },
      { value: "tenant", label: t("platform.bindingTargets.tenant") },
    ],
    [t]
  )

  const policyItems = useMemo(() => {
    const chooseOpt = { value: "", label: t("platform.questionnaire.choosePlaceholder") }
    const keys = Object.keys(BINDING_TARGETS.policies).sort()
    return [chooseOpt, ...keys.map((k) => ({ value: k, label: k }))]
  }, [t])

  const catalogItems = useMemo(() => {
    const chooseOpt = { value: "", label: t("platform.questionnaire.choosePlaceholder") }
    const catalogs = Object.keys(BINDING_TARGETS.catalogs).sort()
    return [chooseOpt, ...catalogs.map((c) => ({ value: c, label: c }))]
  }, [t])

  const catalogFieldItems = useMemo(() => {
    const chooseOpt = { value: "", label: t("platform.questionnaire.choosePlaceholder") }
    const fields = (BINDING_TARGETS.catalogs as Record<string, readonly string[] | undefined>)[catalogName]
    if (!catalogName || !fields) return [chooseOpt]

    return [chooseOpt, ...fields.map((f) => ({ value: f, label: f }))]
  }, [catalogName, t])

  const tenantFieldItems = useMemo(() => {
    const chooseOpt = { value: "", label: t("platform.questionnaire.choosePlaceholder") }
    return [
      chooseOpt,
      ...BINDING_TARGETS.tenantFields.map((f) => ({ value: f, label: f })),
    ]
  }, [t])

  const catalogModeItems = useMemo(
    () => [
      { value: "values", label: t("platform.bindingModes.values") },
      { value: "rows", label: t("platform.bindingModes.rows") },
    ],
    [t]
  )

  const addOption = () => {
    setOptions((prev) => [...prev, { value: "", labelAr: "", labelFr: "" }])
  }

  const removeOption = (index: number) => {
    setOptions((prev) => prev.filter((_, i) => i !== index))
    setFieldErrors((prev) => {
      const next: Record<string, string> = {}
      for (const [k, v] of Object.entries(prev)) {
        if (k.startsWith(`options.${index}`)) continue
        const match = k.match(/^options\.(\d+)(.*)/)
        if (match) {
          const i = Number(match[1])
          if (i > index) {
            next[`options.${i - 1}${match[2]}`] = v
            continue
          }
        }
        next[k] = v
      }
      return next
    })
  }

  const updateOption = (index: number, patch: Partial<QuestionOption>) => {
    setOptions((prev) =>
      prev.map((opt, i) => (i === index ? { ...opt, ...patch } : opt))
    )
  }

  useEffect(() => {
    const validKeys = new Set(
      columns.map((c) => c.key).filter((k) => k.length > 0)
    )
    setColumnMap((prev) => {
      let hasDangling = false
      for (const k of Object.keys(prev)) {
        if (!validKeys.has(k)) {
          hasDangling = true
          break
        }
      }
      if (!hasDangling) return prev
      const next: Record<string, string> = {}
      for (const [k, v] of Object.entries(prev)) {
        if (validKeys.has(k)) {
          next[k] = v
        }
      }
      return next
    })
  }, [columns])

  const addColumn = () => {
    setColumns((prev) => [
      ...prev,
      { key: "", type: "text", labelAr: "", labelFr: "", options: null },
    ])
  }

  const removeColumn = (index: number) => {
    const colToRemove = columns.at(index)
    setColumns((prev) => prev.filter((_, i) => i !== index))
    if (colToRemove && colToRemove.key) {
      setColumnMap((prev) => {
        const next = { ...prev }
        delete next[colToRemove.key]
        return next
      })
    }
    setFieldErrors((prev) => {
      const next: Record<string, string> = {}
      for (const [k, v] of Object.entries(prev)) {
        if (k.startsWith(`columns.${index}`)) continue
        const match = k.match(/^columns\.(\d+)(.*)/)
        if (match) {
          const i = Number(match[1])
          if (i > index) {
            next[`columns.${i - 1}${match[2]}`] = v
            continue
          }
        }
        next[k] = v
      }
      return next
    })
  }

  const updateColumn = (index: number, patch: Partial<RepeaterColumn>) => {
    const oldCol = columns.at(index)
    setColumns((prev) =>
      prev.map((col, i) => (i === index ? { ...col, ...patch } : col))
    )
    if (patch.key !== undefined && oldCol && oldCol.key !== patch.key) {
      const oldKey = oldCol.key
      const newKey = patch.key
      setColumnMap((prev) => {
        const next = { ...prev }
        const mapped = oldKey ? next[oldKey] : undefined
        if (oldKey) {
          delete next[oldKey]
        }
        if (newKey && mapped !== undefined) {
          next[newKey] = mapped
        }
        return next
      })
    }
  }

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setPending(true)
    setFieldErrors({})
    setFormError(null)

    let binding: QuestionBinding | null = null
    if (bindingTarget === "policy" && policyKey) {
      binding = { target: "policy", key: policyKey }
    } else if (bindingTarget === "catalog" && catalogName) {
      if (catalogMode === "rows") {
        const fieldMap: Record<string, string> = {}
        for (const [colKey, fName] of Object.entries(columnMap)) {
          if (fName && fName !== "—" && fName !== "none") {
            fieldMap[colKey] = fName
          }
        }
        binding = { target: "catalog", catalog: catalogName, mode: "rows", fieldMap }
      } else {
        binding = { target: "catalog", catalog: catalogName, mode: "values", field: catalogField }
      }
    } else if (bindingTarget === "tenant" && tenantField) {
      binding = { target: "tenant", field: tenantField }
    }

    const payload = {
      key: key.trim(),
      type,
      labelAr: labelAr.trim(),
      labelFr: labelFr.trim(),
      helpAr: helpAr.trim() || null,
      helpFr: helpFr.trim() || null,
      required,
      unit: type === "number" && unit.trim() ? unit.trim() : null,
      options: type === "choice" || type === "multi_choice" ? options : null,
      columns: type === "repeater" ? columns : null,
      binding,
    }

    const result = editing
      ? await callAction(() =>
          updateQuestionFn({
            data: {
              id: editing.id,
              values: payload,
            },
          })
        )
      : await callAction(() =>
          addQuestionFn({
            data: {
              sectionId,
              values: payload,
            },
          })
        )

    setPending(false)

    if (result.ok) {
      onSaved()
      onOpenChange(false)
      return
    }

    const errors = result.error.fieldErrors ?? {}
    setFieldErrors(errors)
    if (Object.keys(errors).length === 0) {
      setFormError(result.error.key as MessageKey)
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex !w-full flex-col sm:!w-[680px] sm:!max-w-[680px] overflow-hidden">
        <SheetHeader>
          <SheetTitle>
            {editing
              ? t("platform.questionSheet.editTitle")
              : t("platform.questionSheet.addTitle")}
          </SheetTitle>
          <SheetDescription>
            {t("platform.questionSheet.description")}
          </SheetDescription>
        </SheetHeader>

        <form
          id="question-form"
          onSubmit={submit}
          className="flex-1 space-y-4 overflow-y-auto px-4 pb-4"
        >
          {formError && (
            <p
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
            >
              {t(formError)}
            </p>
          )}

          {/* Key and Type */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="q-key">
                {t("platform.questionSheet.key")}
                <span className="text-destructive"> *</span>
              </Label>
              <Input
                id="q-key"
                value={key}
                placeholder={t("platform.questionSheet.keyPlaceholder")}
                dir="ltr"
                aria-invalid={Boolean(fieldErrors.key)}
                onChange={(e) => setKey(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                {t("platform.questionSheet.keyHelp")}
              </p>
              {fieldErrors.key && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.key as MessageKey)}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="q-type">
                {t("platform.questionSheet.type")}
                <span className="text-destructive"> *</span>
              </Label>
              <Select
                items={typeItems}
                value={type}
                onValueChange={(val) => {
                  if (val) {
                    const nextType = val
                    setType(nextType)
                    if (nextType === "repeater") setCatalogMode("rows")
                    else if (catalogMode === "rows") setCatalogMode("values")
                  }
                }}
              >
                <SelectTrigger
                  id="q-type"
                  className="w-full"
                  aria-invalid={Boolean(fieldErrors.type)}
                >
                  <SelectValue>
                    {typeItems.find((o) => o.value === type)?.label}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {typeItems.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {fieldErrors.type && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.type as MessageKey)}
                </p>
              )}
            </div>
          </div>

          {/* Labels */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="q-label-ar">
                {t("platform.questionSheet.labelAr")}
                <span className="text-destructive"> *</span>
              </Label>
              <Input
                id="q-label-ar"
                dir="rtl"
                value={labelAr}
                aria-invalid={Boolean(fieldErrors.labelAr)}
                onChange={(e) => setLabelAr(e.target.value)}
              />
              {fieldErrors.labelAr && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.labelAr as MessageKey)}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="q-label-fr">
                {t("platform.questionSheet.labelFr")}
                <span className="text-destructive"> *</span>
              </Label>
              <Input
                id="q-label-fr"
                dir="ltr"
                value={labelFr}
                aria-invalid={Boolean(fieldErrors.labelFr)}
                onChange={(e) => setLabelFr(e.target.value)}
              />
              {fieldErrors.labelFr && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.labelFr as MessageKey)}
                </p>
              )}
            </div>
          </div>

          {/* Help texts */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="q-help-ar">{t("platform.questionSheet.helpAr")}</Label>
              <Textarea
                id="q-help-ar"
                dir="rtl"
                rows={2}
                value={helpAr}
                aria-invalid={Boolean(fieldErrors.helpAr)}
                onChange={(e) => setHelpAr(e.target.value)}
              />
              {fieldErrors.helpAr && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.helpAr as MessageKey)}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="q-help-fr">{t("platform.questionSheet.helpFr")}</Label>
              <Textarea
                id="q-help-fr"
                dir="ltr"
                rows={2}
                value={helpFr}
                aria-invalid={Boolean(fieldErrors.helpFr)}
                onChange={(e) => setHelpFr(e.target.value)}
              />
              {fieldErrors.helpFr && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.helpFr as MessageKey)}
                </p>
              )}
            </div>
          </div>

          {/* Required & Unit */}
          <div className="flex items-center gap-6 border-y py-3">
            <div className="flex items-center gap-3">
              <Switch
                id="q-required"
                checked={required}
                onCheckedChange={(checked) => setRequired(Boolean(checked))}
              />
              <Label htmlFor="q-required" className="cursor-pointer">
                {t("platform.questionSheet.required")}
              </Label>
            </div>

            {type === "number" && (
              <div className="flex-1 space-y-1.5">
                <Label htmlFor="q-unit">{t("platform.questionSheet.unit")}</Label>
                <Input
                  id="q-unit"
                  value={unit}
                  placeholder="kg, cm, %..."
                  aria-invalid={Boolean(fieldErrors.unit)}
                  onChange={(e) => setUnit(e.target.value)}
                />
                {fieldErrors.unit && (
                  <p className="text-xs text-destructive">
                    {t(fieldErrors.unit as MessageKey)}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Options Editor (choice / multi_choice) */}
          {(type === "choice" || type === "multi_choice") && (
            <div className="space-y-3 rounded-lg border p-3 bg-muted/20">
              <div className="flex items-center justify-between">
                <Label className="font-semibold">
                  {t("platform.questionSheet.options")}
                  <span className="text-destructive"> *</span>
                </Label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={addOption}
                  className="gap-1"
                >
                  <Plus className="size-3.5" />
                  <span>{t("platform.actions.addOption")}</span>
                </Button>
              </div>

              {fieldErrors.options && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.options as MessageKey)}
                </p>
              )}

              <div className="space-y-2">
                {options.map((opt, idx) => (
                  <div
                    key={idx}
                    className="flex flex-col gap-2 rounded border bg-background p-2.5 sm:flex-row sm:items-center"
                  >
                    <div className="flex-1 space-y-1">
                      <Input
                        placeholder={t("platform.questionSheet.optionValue")}
                        dir="ltr"
                        value={opt.value}
                        aria-invalid={Boolean(fieldErrors[`options.${idx}.value`])}
                        onChange={(e) =>
                          updateOption(idx, { value: e.target.value })
                        }
                      />
                      {fieldErrors[`options.${idx}.value`] && (
                        <p className="text-xs text-destructive">
                          {t(fieldErrors[`options.${idx}.value`] as MessageKey)}
                        </p>
                      )}
                    </div>

                    <div className="flex-1 space-y-1">
                      <Input
                        placeholder={t("platform.questionSheet.labelAr")}
                        dir="rtl"
                        value={opt.labelAr}
                        aria-invalid={Boolean(fieldErrors[`options.${idx}.labelAr`])}
                        onChange={(e) =>
                          updateOption(idx, { labelAr: e.target.value })
                        }
                      />
                      {fieldErrors[`options.${idx}.labelAr`] && (
                        <p className="text-xs text-destructive">
                          {t(fieldErrors[`options.${idx}.labelAr`] as MessageKey)}
                        </p>
                      )}
                    </div>

                    <div className="flex-1 space-y-1">
                      <Input
                        placeholder={t("platform.questionSheet.labelFr")}
                        dir="ltr"
                        value={opt.labelFr}
                        aria-invalid={Boolean(fieldErrors[`options.${idx}.labelFr`])}
                        onChange={(e) =>
                          updateOption(idx, { labelFr: e.target.value })
                        }
                      />
                      {fieldErrors[`options.${idx}.labelFr`] && (
                        <p className="text-xs text-destructive">
                          {t(fieldErrors[`options.${idx}.labelFr`] as MessageKey)}
                        </p>
                      )}
                    </div>

                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="text-destructive hover:bg-destructive/10"
                      onClick={() => removeOption(idx)}
                      disabled={options.length <= 1}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Columns Editor (repeater) */}
          {type === "repeater" && (
            <div className="space-y-3 rounded-lg border p-3 bg-muted/20">
              <div className="flex items-center justify-between">
                <Label className="font-semibold">
                  {t("platform.questionSheet.columns")}
                  <span className="text-destructive"> *</span>
                </Label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={addColumn}
                  className="gap-1"
                >
                  <Plus className="size-3.5" />
                  <span>{t("platform.actions.addColumn")}</span>
                </Button>
              </div>

              {fieldErrors.columns && (
                <p className="text-xs text-destructive">
                  {t(fieldErrors.columns as MessageKey)}
                </p>
              )}

              <div className="space-y-3">
                {columns.map((col, idx) => (
                  <div
                    key={idx}
                    className="space-y-2 rounded border bg-background p-2.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-muted-foreground">
                        #{idx + 1}
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        className="text-destructive hover:bg-destructive/10"
                        onClick={() => removeColumn(idx)}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div className="space-y-1">
                        <Label className="text-xs">
                          {t("platform.questionSheet.columnKey")}
                        </Label>
                        <Input
                          dir="ltr"
                          value={col.key}
                          aria-invalid={Boolean(fieldErrors[`columns.${idx}.key`])}
                          onChange={(e) =>
                            updateColumn(idx, { key: e.target.value })
                          }
                        />
                        {fieldErrors[`columns.${idx}.key`] && (
                          <p className="text-xs text-destructive">
                            {t(fieldErrors[`columns.${idx}.key`] as MessageKey)}
                          </p>
                        )}
                      </div>

                      <div className="space-y-1">
                        <Label className="text-xs">
                          {t("platform.questionSheet.columnType")}
                        </Label>
                        <Select
                          items={columnTypeItems}
                          value={col.type}
                          onValueChange={(val) =>
                            val && updateColumn(idx, { type: val })
                          }
                        >
                          <SelectTrigger className="w-full">
                            <SelectValue>
                              {columnTypeItems.find((o) => o.value === col.type)?.label}
                            </SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            {columnTypeItems.map((opt) => (
                              <SelectItem key={opt.value} value={opt.value}>
                                {opt.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div className="space-y-1">
                        <Label className="text-xs">
                          {t("platform.questionSheet.labelAr")}
                        </Label>
                        <Input
                          dir="rtl"
                          value={col.labelAr}
                          aria-invalid={Boolean(
                            fieldErrors[`columns.${idx}.labelAr`]
                          )}
                          onChange={(e) =>
                            updateColumn(idx, { labelAr: e.target.value })
                          }
                        />
                        {fieldErrors[`columns.${idx}.labelAr`] && (
                          <p className="text-xs text-destructive">
                            {t(fieldErrors[`columns.${idx}.labelAr`] as MessageKey)}
                          </p>
                        )}
                      </div>

                      <div className="space-y-1">
                        <Label className="text-xs">
                          {t("platform.questionSheet.labelFr")}
                        </Label>
                        <Input
                          dir="ltr"
                          value={col.labelFr}
                          aria-invalid={Boolean(
                            fieldErrors[`columns.${idx}.labelFr`]
                          )}
                          onChange={(e) =>
                            updateColumn(idx, { labelFr: e.target.value })
                          }
                        />
                        {fieldErrors[`columns.${idx}.labelFr`] && (
                          <p className="text-xs text-destructive">
                            {t(fieldErrors[`columns.${idx}.labelFr`] as MessageKey)}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Binding Editor */}
          <div className="space-y-3 rounded-lg border p-3 bg-muted/20">
            <div className="space-y-1.5">
              <Label className="font-semibold">
                {t("platform.questionSheet.binding")}
              </Label>
              <Select
                items={bindingTargetItems}
                value={bindingTarget}
                onValueChange={(val) => {
                  if (val) {
                    setBindingTarget(val)
                    if (val === "none") {
                      setPolicyKey("")
                      setCatalogName("")
                      setCatalogField("")
                      setColumnMap({})
                      setTenantField("")
                    }
                  }
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue>
                    {bindingTargetItems.find((o) => o.value === bindingTarget)?.label}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {bindingTargetItems.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Policy Target */}
            {bindingTarget === "policy" && (
              <div className="space-y-1.5">
                <Label htmlFor="b-policy">
                  {t("platform.questionSheet.bindingPolicy")}
                  <span className="text-destructive"> *</span>
                </Label>
                <Select
                  items={policyItems}
                  value={policyKey}
                  onValueChange={(val) => setPolicyKey(val ? String(val) : "")}
                >
                  <SelectTrigger id="b-policy" className="w-full">
                    <SelectValue
                      placeholder={t("platform.questionnaire.choosePlaceholder")}
                    >
                      {policyKey || t("platform.questionnaire.choosePlaceholder")}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {policyItems.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {fieldErrors.binding && (
                  <p className="text-xs text-destructive">
                    {t(fieldErrors.binding as MessageKey)}
                  </p>
                )}
              </div>
            )}

            {/* Catalog Target */}
            {bindingTarget === "catalog" && (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="b-catalog">
                    {t("platform.questionSheet.bindingCatalog")}
                    <span className="text-destructive"> *</span>
                  </Label>
                  <Select
                    items={catalogItems}
                    value={catalogName}
                    onValueChange={(val) => {
                      setCatalogName(val ? String(val) : "")
                      setCatalogField("")
                      setColumnMap({})
                    }}
                  >
                    <SelectTrigger id="b-catalog" className="w-full">
                      <SelectValue
                        placeholder={t("platform.questionnaire.choosePlaceholder")}
                      >
                        {catalogName || t("platform.questionnaire.choosePlaceholder")}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {catalogItems.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {type !== "repeater" ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="b-field">
                      {t("platform.questionSheet.bindingField")}
                      <span className="text-destructive"> *</span>
                    </Label>
                    <Select
                      items={catalogFieldItems}
                      value={catalogField}
                      onValueChange={(val) => setCatalogField(val ? String(val) : "")}
                      disabled={!catalogName}
                    >
                      <SelectTrigger id="b-field" className="w-full">
                        <SelectValue
                          placeholder={t("platform.questionnaire.choosePlaceholder")}
                        >
                          {catalogField || t("platform.questionnaire.choosePlaceholder")}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {catalogFieldItems.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value}>
                            {opt.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="space-y-1.5">
                      <Label>{t("platform.questionSheet.bindingMode")}</Label>
                      <Select
                        items={catalogModeItems}
                        value={catalogMode}
                        onValueChange={(val) =>
                          val && setCatalogMode(val)
                        }
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue>
                            {catalogModeItems.find((o) => o.value === catalogMode)?.label}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          {catalogModeItems.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value}>
                              {opt.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    {catalogMode === "rows" && (
                      <div className="space-y-2 pt-2 border-t">
                        <Label className="text-xs font-semibold">
                          {t("platform.questionSheet.columnMapping")}
                        </Label>
                        {columns.length === 0 ? (
                          <p className="text-xs text-muted-foreground">
                            {t("platform.questionnaire.noQuestions")}
                          </p>
                        ) : (
                          columns.map((col) => {
                            const mappedVal = columnMap[col.key] ?? ""
                            const colFieldItems = [
                              { value: "", label: t("platform.questionnaire.unmapped") },
                              ...((catalogName ? (BINDING_TARGETS.catalogs as Record<string, readonly string[] | undefined>)[catalogName] : undefined) ?? []).map((f) => ({
                                value: f,
                                label: f,
                              })),
                            ]
                            return (
                              <div
                                key={col.key || "empty"}
                                className="flex items-center justify-between gap-3 text-sm"
                              >
                                <span className="font-mono text-xs truncate max-w-[140px]">
                                  {col.key || "—"} ({col.labelFr || col.labelAr || "—"})
                                </span>
                                <div className="flex-1 max-w-[200px]">
                                  <Select
                                    items={colFieldItems}
                                    value={mappedVal}
                                    onValueChange={(val) => {
                                      setColumnMap((prev) => ({
                                        ...prev,
                                        [col.key]: val ? String(val) : "",
                                      }))
                                    }}
                                  >
                                    <SelectTrigger className="h-7 text-xs">
                                      <SelectValue placeholder="—">
                                        {mappedVal || t("platform.questionnaire.unmapped")}
                                      </SelectValue>
                                    </SelectTrigger>
                                    <SelectContent>
                                      {colFieldItems.map((opt) => (
                                        <SelectItem key={opt.value} value={opt.value}>
                                          {opt.label}
                                        </SelectItem>
                                      ))}
                                    </SelectContent>
                                  </Select>
                                </div>
                              </div>
                            )
                          })
                        )}
                      </div>
                    )}
                  </div>
                )}

                {fieldErrors.binding && (
                  <p className="text-xs text-destructive">
                    {t(fieldErrors.binding as MessageKey)}
                  </p>
                )}
              </div>
            )}

            {/* Tenant Target */}
            {bindingTarget === "tenant" && (
              <div className="space-y-1.5">
                <Label htmlFor="b-tenant">
                  {t("platform.questionSheet.bindingTenantField")}
                  <span className="text-destructive"> *</span>
                </Label>
                <Select
                  items={tenantFieldItems}
                  value={tenantField}
                  onValueChange={(val) => setTenantField(val ? String(val) : "")}
                >
                  <SelectTrigger id="b-tenant" className="w-full">
                    <SelectValue
                      placeholder={t("platform.questionnaire.choosePlaceholder")}
                    >
                      {tenantField || t("platform.questionnaire.choosePlaceholder")}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {tenantFieldItems.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {fieldErrors.binding && (
                  <p className="text-xs text-destructive">
                    {t(fieldErrors.binding as MessageKey)}
                  </p>
                )}
              </div>
            )}
          </div>
        </form>

        <SheetFooter className="border-t pt-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={pending}
          >
            {t("platform.actions.cancel")}
          </Button>
          <Button type="submit" form="question-form" disabled={pending}>
            {pending ? t("platform.actions.save") + "..." : t("platform.actions.save")}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}
