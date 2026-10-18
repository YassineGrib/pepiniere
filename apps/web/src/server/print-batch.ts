import { createServerFn } from "@tanstack/react-start"
import { and, asc, eq, sql } from "drizzle-orm"
import { z } from "zod"

import {
  batchOperations,
  checkBatchReadPermission,
  nurseryStock,
  PermissionDeniedError,
  productionBatches,
  runAsTenant,
  sachetTypes,
  stockLocations,
  tenants,
  treeSpecies,
} from "@workspace/db"
import { NotFoundError } from "@workspace/domain"

import { tenantFn } from "./tenant"

export type BatchLabelDto = {
  id: string
  batchId: string
  tenantName: string
  batchNumber: string
  speciesNameFr: string
  speciesNameAr: string
  sachetType: string
  firstSowingDate: string | null
  sowingDate: string | null
  sachetsSown: number
  currentLocations: string[]
  location: string
  expectedReadyDate: string | null
}

const getBatchLabelInput = z
  .object({
    id: z.string().uuid().optional(),
    batchId: z.string().uuid().optional(),
  })
  .refine((data) => Boolean(data.id || data.batchId), {
    message: "Either id or batchId is required",
  })

export const getBatchLabelFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => getBatchLabelInput.parse(input))
  .handler(async ({ context, data }): Promise<BatchLabelDto> => {
    try {
      checkBatchReadPermission(context.tenant)
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }

    const targetId = data.id ?? data.batchId ?? ""

    try {
      return await runAsTenant(context.appDb, context.tenant, null, async (tx) => {
        const [batch] = await tx
          .select({
            id: productionBatches.id,
            number: productionBatches.number,
            speciesNameFr: treeSpecies.nameFr,
            speciesNameAr: treeSpecies.nameAr,
            sachetTypeName: sachetTypes.name,
            expectedReadyDate: productionBatches.expectedReadyDate,
            locationId: productionBatches.locationId,
          })
          .from(productionBatches)
          .innerJoin(treeSpecies, eq(productionBatches.speciesId, treeSpecies.id))
          .innerJoin(sachetTypes, eq(productionBatches.sachetTypeId, sachetTypes.id))
          .where(
            and(
              eq(productionBatches.tenantId, context.tenant.tenantId),
              eq(productionBatches.id, targetId)
            )
          )

        if (!(batch as typeof batch | undefined)) {
          throw new NotFoundError("errors.production.notFound")
        }

        const [tenant] = await tx
          .select({ name: tenants.name })
          .from(tenants)
          .where(eq(tenants.id, context.tenant.tenantId))

        const sowings = await tx
          .select({
            opDate: batchOperations.opDate,
            sachetsSown: batchOperations.sachetsSown,
            resowing: batchOperations.resowing,
          })
          .from(batchOperations)
          .where(
            and(
              eq(batchOperations.tenantId, context.tenant.tenantId),
              eq(batchOperations.batchId, targetId),
              eq(batchOperations.type, "sowing"),
              eq(batchOperations.status, "posted")
            )
          )
          .orderBy(asc(batchOperations.opDate), asc(batchOperations.createdAt))

        let totalSown = 0
        let firstSowingDate: string | null = null
        for (const s of sowings) {
          if (!s.resowing) {
            totalSown += s.sachetsSown ?? 0
            if (!firstSowingDate) {
              firstSowingDate = s.opDate
            }
          }
        }
        if (!firstSowingDate && sowings.length > 0) {
          const first = sowings[0]
          {
            firstSowingDate = first.opDate
          }
        }
        if (totalSown === 0 && sowings.length > 0) {
          for (const s of sowings) {
            totalSown += s.sachetsSown ?? 0
          }
        }

        const stockLocs = await tx
          .select({
            name: stockLocations.name,
          })
          .from(nurseryStock)
          .innerJoin(stockLocations, eq(nurseryStock.locationId, stockLocations.id))
          .where(
            and(
              eq(nurseryStock.tenantId, context.tenant.tenantId),
              eq(nurseryStock.batchId, targetId),
              sql`${nurseryStock.onHand} > 0`
            )
          )
          .orderBy(asc(stockLocations.name))

        let currentLocations: string[] = []
        if (stockLocs.length > 0) {
          currentLocations = stockLocs.map((l) => l.name)
        } else if (batch.locationId) {
          const [initialLoc] = await tx
            .select({ name: stockLocations.name })
            .from(stockLocations)
            .where(
              and(
                eq(stockLocations.tenantId, context.tenant.tenantId),
                eq(stockLocations.id, batch.locationId)
              )
            )
          if (initialLoc as typeof initialLoc | undefined) {
            currentLocations = [initialLoc.name]
          }
        }

        return {
          id: batch.id,
          batchId: batch.id,
          tenantName: tenant.name,
          batchNumber: batch.number,
          speciesNameFr: batch.speciesNameFr,
          speciesNameAr: batch.speciesNameAr,
          sachetType: batch.sachetTypeName,
          firstSowingDate,
          sowingDate: firstSowingDate,
          sachetsSown: totalSown,
          currentLocations,
          location: currentLocations.join(", "),
          expectedReadyDate: batch.expectedReadyDate,
        }
      })
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      if (error instanceof NotFoundError) {
        throw new Error(error.message)
      }
      throw error
    }
  })
