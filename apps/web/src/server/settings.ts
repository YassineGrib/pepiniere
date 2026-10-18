import { createServerFn } from "@tanstack/react-start"

import {
  createSachetType,
  listPolicies,
  listSachetTypes,
  setSachetTypeActive,
  updatePolicy,
  updateSachetType
  
} from "@workspace/db"
import type {SachetTypeRow} from "@workspace/db";
import type { Policies, SachetTypeInput } from "@workspace/domain"

import { action } from "./action"
import { tenantFn } from "./tenant"

export type { ActionResult } from "./action"

/** Wire format: bigint money as a string of centimes. */
export type SachetTypeDto = Omit<SachetTypeRow, "unitPrice" | "createdAt"> & {
  unitPrice: string | null
  createdAt: string
}

function toDto(row: SachetTypeRow): SachetTypeDto {
  return { ...row, unitPrice: row.unitPrice === null ? null : row.unitPrice.toString(), createdAt: row.createdAt.toISOString() }
}

export const getPolicies = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .handler(({ context }): Promise<Policies> => listPolicies(context.appDb, context.tenant))

export const savePolicy = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: { key: string; value: unknown }) => input)
  .handler(({ context, data }) => action(() => updatePolicy(context.appDb, context.tenant, data.key, data.value)))

export const getSachetTypes = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: { includeInactive?: boolean }) => input)
  .handler(async ({ context, data }) =>
    (await listSachetTypes(context.appDb, context.tenant, { includeInactive: data.includeInactive })).map(toDto)
  )

export const saveSachetType = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: { id?: string; values: SachetTypeInput }) => input)
  .handler(({ context, data }) =>
    action(async () =>
      toDto(
        data.id
          ? await updateSachetType(context.appDb, context.tenant, data.id, data.values)
          : await createSachetType(context.appDb, context.tenant, data.values)
      )
    )
  )

export const toggleSachetType = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: { id: string; active: boolean }) => input)
  .handler(({ context, data }) =>
    action(async () => toDto(await setSachetTypeActive(context.appDb, context.tenant, data.id, data.active)))
  )
