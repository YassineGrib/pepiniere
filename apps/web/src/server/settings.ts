import { createServerFn } from "@tanstack/react-start"

import {
  createSachetType,
  listPolicies,
  listSachetTypes,
  PermissionDeniedError,
  setSachetTypeActive,
  updatePolicy,
  updateSachetType,
  type SachetTypeRow,
} from "@workspace/db"
import { DomainError, ValidationError, type Policies, type SachetTypeInput } from "@workspace/domain"

import { tenantFn } from "./tenant"

/** Serialisable outcome of a mutation (thrown custom error fields don't survive the wire). */
export type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { key: string; fieldErrors?: Record<string, string> } }

async function action<T>(run: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await run() }
  } catch (error) {
    if (error instanceof ValidationError) {
      return { ok: false, error: { key: error.key, fieldErrors: error.fieldErrors } }
    }
    if (error instanceof DomainError) return { ok: false, error: { key: error.key } }
    if (error instanceof PermissionDeniedError) return { ok: false, error: { key: "errors.permission" } }
    // Log the kind of failure only: driver errors embed SQL text and parameters.
    const cause = (error as { cause?: { code?: string } }).cause
    console.error("[settings action] unexpected", error instanceof Error ? error.name : typeof error, cause?.code ?? "")
    return { ok: false, error: { key: "errors.unexpected" } }
  }
}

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
  .inputValidator((input: { key: string; value: unknown }) => input)
  .handler(({ context, data }) => action(() => updatePolicy(context.appDb, context.tenant, data.key, data.value)))

export const getSachetTypes = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .inputValidator((input: { includeInactive?: boolean }) => input)
  .handler(async ({ context, data }) =>
    (await listSachetTypes(context.appDb, context.tenant, { includeInactive: data.includeInactive })).map(toDto)
  )

export const saveSachetType = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .inputValidator((input: { id?: string; values: SachetTypeInput }) => input)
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
  .inputValidator((input: { id: string; active: boolean }) => input)
  .handler(({ context, data }) =>
    action(async () => toDto(await setSachetTypeActive(context.appDb, context.tenant, data.id, data.active)))
  )
