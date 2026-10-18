import { useEffect, useMemo, useState  } from "react"
import type {FormEvent} from "react";
import { Plus, Trash2 } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@workspace/ui/components/select"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@workspace/ui/components/sheet"
import { Textarea } from "@workspace/ui/components/textarea"
import { FERTILIZER_STAGES  } from "@workspace/domain"
import type {FertilizerStage} from "@workspace/domain";
import type { MessageKey } from "@workspace/i18n"
import { useI18n } from "@workspace/i18n/react"

import { callAction } from "@/lib/call-action"
import { saveRecipe   } from "@/server/recipes"
import type {RecipeDto, ReferenceOption} from "@/server/recipes";

type ItemDraft = {
  materialId: string
  quantityKg: string
}

type RecipeDraft = {
  name: string
  fertilizerStage: FertilizerStage
  expectedLossPct: string
  speciesId: string
  notes: string
  items: ItemDraft[]
}

const EMPTY: RecipeDraft = {
  name: "",
  fertilizerStage: "none",
  expectedLossPct: "",
  speciesId: "",
  notes: "",
  items: [{ materialId: "", quantityKg: "" }],
}

function toDraft(row: RecipeDto): RecipeDraft {
  return {
    name: row.name,
    fertilizerStage: row.fertilizerStage,
    expectedLossPct: row.expectedLossPct === null ? "" : String(row.expectedLossPct),
    speciesId: row.speciesId ?? "",
    notes: row.notes ?? "",
    items:
      row.items.length > 0
        ? row.items.map((it) => ({
            materialId: it.materialId,
            quantityKg: String(it.quantityKg),
          }))
        : [{ materialId: "", quantityKg: "" }],
  }
}

export function RecipeSheet({
  open,
  editing,
  materials,
  species,
  onOpenChange,
  onSaved,
}: {
  open: boolean
  editing: RecipeDto | null
  materials: ReferenceOption[]
  species: ReferenceOption[]
  onOpenChange: (open: boolean) => void
  onSaved: () => void
}) {
  const { t, locale } = useI18n()
  const [draft, setDraft] = useState<RecipeDraft>(EMPTY)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<MessageKey | null>(null)
  const [pending, setPending] = useState(false)

  const isRenameLocked = Boolean(editing && editing.version > 1)

  useEffect(() => {
    if (open) {
      setDraft(editing ? toDraft(editing) : EMPTY)
      setFieldErrors({})
      setFormError(null)
    }
  }, [open, editing])

  const stageItems = useMemo(
    () =>
      FERTILIZER_STAGES.map((stage) => ({
        value: stage,
        label: t(`recipes.fertilizerStages.${stage}` as MessageKey),
      })),
    [t]
  )

  const speciesItems = useMemo(() => {
    const allOption = { value: "", label: t("recipes.allSpecies") }
    const mapped = species
      .filter((s) => s.active || s.id === editing?.speciesId)
      .map((s) => ({
        value: s.id,
        label: locale === "fr" && s.labelFr ? s.labelFr : s.label,
      }))
    return [allOption, ...mapped]
  }, [species, editing, locale, t])

  const editingMaterialIds = useMemo(
    () => new Set(editing?.items.map((it) => it.materialId) ?? []),
    [editing]
  )

  const availableMaterials = useMemo(
    () => materials.filter((m) => m.active || editingMaterialIds.has(m.id)),
    [materials, editingMaterialIds]
  )

  const materialItems = useMemo(
    () =>
      availableMaterials.map((m) => ({
        value: m.id,
        label: m.label,
      })),
    [availableMaterials]
  )

  const liveTotalKg = useMemo(() => {
    return draft.items.reduce((sum, item) => {
      if (!item.quantityKg) return sum
      const num = parseFloat(item.quantityKg.trim().replace(",", "."))
      if (isNaN(num) || num <= 0 || !isFinite(num)) return sum
      return sum + num
    }, 0)
  }, [draft.items])

  const addItem = () => {
    if (draft.items.length >= 30) return
    setDraft((d) => ({
      ...d,
      items: [...d.items, { materialId: "", quantityKg: "" }],
    }))
  }

  const removeItem = (index: number) => {
    setDraft((d) => ({
      ...d,
      items: d.items.filter((_, i) => i !== index),
    }))
  }

  const updateItem = (index: number, patch: Partial<ItemDraft>) => {
    setDraft((d) => ({
      ...d,
      items: d.items.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    }))
  }

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setPending(true)
    const payload = {
      name: draft.name,
      fertilizerStage: draft.fertilizerStage,
      expectedLossPct: draft.expectedLossPct,
      speciesId: draft.speciesId || null,
      notes: draft.notes,
      items: draft.items.map((it) => ({
        materialId: it.materialId,
        quantityKg: it.quantityKg,
      })),
    }

    const result = await callAction(() =>
      saveRecipe({
        data: {
          id: editing?.id,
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

    const recognizedKeys = new Set(["name", "fertilizerStage", "expectedLossPct", "speciesId", "notes", "items"])
    const unmatched = Object.keys(errors).some(
      (k) => !recognizedKeys.has(k) && !k.startsWith("items.")
    )
    setFormError(!result.error.fieldErrors || unmatched ? (result.error.key as MessageKey) : null)
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex !w-full flex-col sm:!w-[560px] sm:!max-w-[560px]">
        <SheetHeader>
          <SheetTitle>{editing ? t("recipes.edit") : t("recipes.add")}</SheetTitle>
          <SheetDescription>{t("recipes.description")}</SheetDescription>
        </SheetHeader>

        <form id="recipe-form" onSubmit={submit} className="flex-1 space-y-4 overflow-y-auto px-4 pb-4">
          {formError && (
            <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
              {t(formError)}
            </p>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="recipe-name">
              {t("recipes.fields.name")}
              <span className="text-destructive"> *</span>
            </Label>
            <Input
              id="recipe-name"
              value={draft.name}
              readOnly={isRenameLocked}
              disabled={isRenameLocked}
              aria-invalid={Boolean(fieldErrors.name)}
              onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
              className={isRenameLocked ? "cursor-not-allowed bg-muted text-muted-foreground" : undefined}
            />
            {isRenameLocked && (
              <p className="text-xs text-muted-foreground">{t("errors.recipe.familyName")}</p>
            )}
            {fieldErrors.name && (
              <p className="text-xs text-destructive">{t(fieldErrors.name as MessageKey)}</p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="recipe-fertilizer-stage">
                {t("recipes.fields.fertilizerStage")}
                <span className="text-destructive"> *</span>
              </Label>
              <Select
                items={stageItems}
                value={draft.fertilizerStage}
                onValueChange={(val) =>
                  val && setDraft((d) => ({ ...d, fertilizerStage: val }))
                }
              >
                <SelectTrigger id="recipe-fertilizer-stage" className="w-full" aria-invalid={Boolean(fieldErrors.fertilizerStage)}>
                  <SelectValue>
                    {stageItems.find((o) => o.value === draft.fertilizerStage)?.label}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {stageItems.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {fieldErrors.fertilizerStage && (
                <p className="text-xs text-destructive">{t(fieldErrors.fertilizerStage as MessageKey)}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="recipe-expected-loss">{t("recipes.fields.expectedLossPct")}</Label>
              <Input
                id="recipe-expected-loss"
                dir="ltr"
                inputMode="decimal"
                value={draft.expectedLossPct}
                aria-invalid={Boolean(fieldErrors.expectedLossPct)}
                onChange={(e) => setDraft((d) => ({ ...d, expectedLossPct: e.target.value }))}
              />
              {fieldErrors.expectedLossPct && (
                <p className="text-xs text-destructive">{t(fieldErrors.expectedLossPct as MessageKey)}</p>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="recipe-species">{t("recipes.fields.species")}</Label>
            <Select
              items={speciesItems}
              value={draft.speciesId}
              onValueChange={(val) => setDraft((d) => ({ ...d, speciesId: val ? String(val) : "" }))}
            >
              <SelectTrigger id="recipe-species" className="w-full" aria-invalid={Boolean(fieldErrors.speciesId)}>
                <SelectValue placeholder={t("recipes.allSpecies")}>
                  {speciesItems.find((o) => o.value === draft.speciesId)?.label ?? t("recipes.allSpecies")}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {speciesItems.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {fieldErrors.speciesId && (
              <p className="text-xs text-destructive">{t(fieldErrors.speciesId as MessageKey)}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="recipe-notes">{t("recipes.fields.notes")}</Label>
            <Textarea
              id="recipe-notes"
              rows={3}
              value={draft.notes}
              aria-invalid={Boolean(fieldErrors.notes)}
              onChange={(e) => setDraft((d) => ({ ...d, notes: e.target.value }))}
            />
            {fieldErrors.notes && (
              <p className="text-xs text-destructive">{t(fieldErrors.notes as MessageKey)}</p>
            )}
          </div>

          <div className="space-y-3 pt-2">
            <div className="flex items-center justify-between border-b pb-2">
              <Label className="text-sm font-semibold">{t("recipes.columns.items")}</Label>
              <span className="text-xs text-muted-foreground">{draft.items.length} / 30</span>
            </div>

            {fieldErrors.items && (
              <p className="text-xs text-destructive">{t(fieldErrors.items as MessageKey)}</p>
            )}

            <div className="space-y-2.5">
              {draft.items.map((item, index) => {
                const rowMaterialItems =
                  item.materialId && !availableMaterials.some((m) => m.id === item.materialId)
                    ? [
                        ...materialItems,
                        {
                          value: item.materialId,
                          label: materials.find((m) => m.id === item.materialId)?.label ?? item.materialId,
                        },
                      ]
                    : materialItems

                return (
                  <div key={index} className="space-y-1 rounded-lg border bg-muted/20 p-2.5">
                    <div className="flex items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <Select
                          items={rowMaterialItems}
                          value={item.materialId || null}
                          onValueChange={(val) =>
                            updateItem(index, { materialId: val ? String(val) : "" })
                          }
                        >
                          <SelectTrigger
                            id={`recipe-item-material-${index}`}
                            className="w-full"
                            aria-invalid={Boolean(fieldErrors[`items.${index}.materialId`])}
                          >
                            <SelectValue placeholder={t("recipes.fields.material")}>
                              {rowMaterialItems.find((o) => o.value === item.materialId)?.label}
                            </SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            {rowMaterialItems.map((opt) => (
                              <SelectItem key={opt.value} value={opt.value}>
                                {opt.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="w-28 shrink-0 sm:w-36">
                        <Input
                          id={`recipe-item-quantity-${index}`}
                          dir="ltr"
                          inputMode="decimal"
                          placeholder={t("recipes.fields.quantityKg")}
                          value={item.quantityKg}
                          aria-invalid={Boolean(fieldErrors[`items.${index}.quantityKg`])}
                          onChange={(e) => updateItem(index, { quantityKg: e.target.value })}
                        />
                      </div>

                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => removeItem(index)}
                        aria-label={t("recipes.removeMaterial")}
                        className="shrink-0 text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>

                    {fieldErrors[`items.${index}.materialId`] && (
                      <p className="text-xs text-destructive">
                        {t(fieldErrors[`items.${index}.materialId`] as MessageKey)}
                      </p>
                    )}
                    {fieldErrors[`items.${index}.quantityKg`] && (
                      <p className="text-xs text-destructive">
                        {t(fieldErrors[`items.${index}.quantityKg`] as MessageKey)}
                      </p>
                    )}
                  </div>
                )
              })}
            </div>

            <div className="flex items-center justify-between pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={draft.items.length >= 30}
                onClick={addItem}
              >
                <Plus className="size-4" />
                {t("recipes.addMaterial")}
              </Button>
            </div>

            <div className="flex items-center justify-between rounded-lg border bg-muted/40 px-3 py-2 text-sm">
              <span className="font-medium text-muted-foreground">{t("recipes.total")}</span>
              <span dir="ltr" className="font-semibold">
                {new Intl.NumberFormat("fr-DZ", { maximumFractionDigits: 3 }).format(liveTotalKg)} kg
              </span>
            </div>
          </div>
        </form>

        <SheetFooter className="flex-row justify-end gap-2 border-t">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t("recipes.cancel")}
          </Button>
          <Button type="submit" form="recipe-form" disabled={pending}>
            {t("recipes.save")}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}
