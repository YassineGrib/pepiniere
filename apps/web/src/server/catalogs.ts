import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"

import {
  PermissionDeniedError,
  createCatalogRecord,
  listCatalog,
  setCatalogRecordActive,
  updateCatalogRecord
  
} from "@workspace/db"
import type {CatalogRow} from "@workspace/db";
import { CATALOGS, NotFoundError, can, isCatalogName  } from "@workspace/domain"
import type {CatalogName} from "@workspace/domain";

import { action  } from "./action"
import type {ActionResult} from "./action";
import { tenantFn } from "./tenant"

/** Wire format: bigint money → string of centimes, dates → ISO strings. */
export type CatalogDto = Record<string, string | number | boolean | null> & { id: string; active: boolean }

function toDto(row: CatalogRow): CatalogDto {
  const out: Record<string, string | number | boolean | null> = {}
  for (const [key, value] of Object.entries(row)) {
    if (key === "tenantId") continue
    if (typeof value === "bigint") out[key] = value.toString()
    else if (value instanceof Date) out[key] = value.toISOString()
    else out[key] = value as string | number | boolean | null
  }
  return out as CatalogDto
}

function catalogName(value: string): CatalogName {
  if (!isCatalogName(value)) throw new NotFoundError("errors.catalog.unknown")
  return value
}

export type ReferenceOption = { id: string; label: string; labelFr?: string; active: boolean }

const listInput = z.object({ name: z.string().max(40), includeInactive: z.boolean().optional() })
const saveInput = z.object({
  name: z.string().max(40),
  id: z.string().max(64).optional(),
  values: z.record(z.string(), z.unknown()),
})
const toggleInput = z.object({ name: z.string().max(40), id: z.string().max(64), active: z.boolean() })

/** Rows of one catalog plus, for each reference field, the options of the referenced catalog. */
export const getCatalog = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => listInput.parse(input))
  .handler(async ({ context, data }) => {
    const name = catalogName(data.name)
    const spec = CATALOGS[name]
    let rows: CatalogRow[]
    try {
      rows = await listCatalog(context.appDb, context.tenant, name, { includeInactive: data.includeInactive })
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
    const references: Record<string, ReferenceOption[]> = {}
    for (const field of spec.fields) {
      if (field.kind !== "reference" || !field.catalog) continue
      const target = CATALOGS[field.catalog]
      if (target.readPermission && !can(context.tenant.permissions, target.readPermission)) {
        references[field.name] = []
        continue
      }
      const options = await listCatalog(context.appDb, context.tenant, field.catalog, { includeInactive: true })
      references[field.name] = options.map((option) => ({
        id: option.id,
        label: String(option[target.labelField] ?? ""),
        // species carry a French name for French UIs
        labelFr: typeof option.nameFr === "string" ? option.nameFr : undefined,
        active: option.active,
      }))
    }
    return { rows: rows.map(toDto), references }
  })

export const saveCatalogRecord = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => saveInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<CatalogDto>> =>
      action(async () => {
        const name = catalogName(data.name)
        const row = data.id
          ? await updateCatalogRecord(context.appDb, context.tenant, name, data.id, data.values)
          : await createCatalogRecord(context.appDb, context.tenant, name, data.values)
        return toDto(row)
      })
  )

export const toggleCatalogRecord = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => toggleInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<CatalogDto>> =>
      action(async () =>
        toDto(await setCatalogRecordActive(context.appDb, context.tenant, catalogName(data.name), data.id, data.active))
      )
  )
