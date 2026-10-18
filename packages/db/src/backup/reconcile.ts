import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { sql } from "drizzle-orm"

import type { Db } from "../client.ts"

const reconcileSqlPath = fileURLToPath(new URL("./reconcile.sql", import.meta.url))

export async function runReconciliation(admin: Db): Promise<Record<string, unknown[]>> {
  const content = readFileSync(reconcileSqlPath, "utf-8")
  const parts = content.split(/^--\s*name:\s*([a-zA-Z0-9_]+)\s*$/m)

  const out: Record<string, unknown[]> = {}

  for (let i = 1; i < parts.length; i += 2) {
    const name = parts[i]
    const rawSql = parts[i + 1]
    if (!name || !rawSql) continue

    const trimmedName = name.trim()
    const trimmedSql = rawSql.trim()
    if (!trimmedName || !trimmedSql) continue

    const result = await admin.execute(sql.raw(trimmedSql))
    const rows = Array.isArray(result)
      ? result
      : Array.isArray((result as { rows?: unknown[] }).rows)
        ? ((result as { rows: unknown[] }).rows ?? [])
        : []

    out[trimmedName] = rows
  }

  return out
}

export function reconciliationMismatches(r: Record<string, unknown[]>): string[] {
  const mismatches: string[] = []

  // 1. stock_cells: balance != movement_qty
  const stockCells = (r["stock_cells"] ?? []) as Array<Record<string, unknown>>
  for (const row of stockCells) {
    const balance = Number(row["balance_qty"] ?? row["balance"] ?? 0)
    const movements = Number(row["movement_qty"] ?? row["movements"] ?? 0)
    if (Math.abs(balance - movements) > 0.0001) {
      mismatches.push(
        `stock_cells mismatch for tenant=${String(row["tenant_id"])} material=${String(row["material_id"])} location=${String(row["location_id"])}: balance=${balance} movements=${movements}`
      )
    }
  }

  // 2. nursery_cells: on_hand != movement_qty, reserved != reserved_qty
  const nurseryCells = (r["nursery_cells"] ?? []) as Array<Record<string, unknown>>
  for (const row of nurseryCells) {
    const onHand = Number(row["on_hand"] ?? 0)
    const movements = Number(row["movement_qty"] ?? row["movements"] ?? 0)
    if (onHand !== movements) {
      mismatches.push(
        `nursery_cells on_hand mismatch for tenant=${String(row["tenant_id"])} batch=${String(row["batch_id"])} location=${String(row["location_id"])}: on_hand=${onHand} movements=${movements}`
      )
    }
    const reserved = Number(row["reserved"] ?? 0)
    const reservations = Number(row["reserved_qty"] ?? row["reservations"] ?? 0)
    if (reserved !== reservations) {
      mismatches.push(
        `nursery_cells reserved mismatch for tenant=${String(row["tenant_id"])} batch=${String(row["batch_id"])} location=${String(row["location_id"])}: reserved=${reserved} reservations=${reservations}`
      )
    }
  }

  // 3. order_lines: dispatched_qty != dispatched_delivery_qty
  const orderLines = (r["order_lines"] ?? []) as Array<Record<string, unknown>>
  for (const row of orderLines) {
    const dispatched = Number(row["dispatched_qty"] ?? 0)
    const dispatchedDeliveries = Number(
      row["dispatched_delivery_qty"] ?? row["dispatched_deliveries"] ?? 0
    )
    if (dispatched !== dispatchedDeliveries) {
      mismatches.push(
        `order_lines dispatched mismatch for tenant=${String(row["tenant_id"])} order=${String(row["order_id"])} item=${String(row["item_id"])}: dispatched_qty=${dispatched} dispatched_deliveries=${dispatchedDeliveries}`
      )
    }
  }

  return mismatches
}
