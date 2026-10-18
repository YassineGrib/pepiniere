import { ValidationError } from "../errors.ts"

export type StockCell = {
  locationId: string
  locationName: string
  locationType: string
  active: boolean
  onHand: number
  reserved: number
}

/**
 * Available ready stock in a cell: 0 for quarantine or inactive,
 * else max(0, onHand - reserved).
 */
export function cellAvailable(cell: StockCell): number {
  if (!cell.active || cell.locationType === "quarantine") {
    return 0
  }
  return Math.max(0, cell.onHand - cell.reserved)
}

/**
 * Total available stock across all non-quarantine active cells for a batch.
 */
export function batchAvailable(cells: readonly StockCell[]): number {
  return cells.reduce((sum, cell) => sum + cellAvailable(cell), 0)
}

/**
 * Spreads reservation across cells: largest available first, ties by location name, then id.
 * Throws ValidationError({ qty: "errors.sales.insufficient" }, { available }) if qty > total available.
 */
export function spreadReservation(
  qty: number,
  cells: readonly StockCell[],
): Array<{ locationId: string; qty: number }> {
  const totalAvailable = batchAvailable(cells)
  if (qty > totalAvailable) {
    throw new ValidationError(
      { qty: "errors.sales.insufficient" },
      { available: totalAvailable },
    )
  }

  const eligible = cells
    .map((c) => ({ ...c, available: cellAvailable(c) }))
    .filter((c) => c.available > 0)
    .sort((a, b) => {
      if (b.available !== a.available) {
        return b.available - a.available
      }
      const nameCmp = a.locationName.localeCompare(b.locationName, "fr", {
        sensitivity: "base",
      })
      if (nameCmp !== 0) return nameCmp
      return a.locationId.localeCompare(b.locationId)
    })

  let remaining = qty
  const result: Array<{ locationId: string; qty: number }> = []

  for (const cell of eligible) {
    if (remaining <= 0) break
    const take = Math.min(cell.available, remaining)
    if (take > 0) {
      result.push({ locationId: cell.locationId, qty: take })
      remaining -= take
    }
  }

  return result
}

/**
 * Pickable stock at a cell during delivery dispatch:
 * onHand - (reserved - ownReserved), 0 for quarantine or inactive.
 */
export function pickable(cell: StockCell, ownReserved: number): number {
  if (!cell.active || cell.locationType === "quarantine") {
    return 0
  }
  return Math.max(0, cell.onHand - (cell.reserved - ownReserved))
}

/**
 * Consumes reservation upon delivery dispatch:
 * Consumes at the picked location first, then releases excess from largest
 * remaining reservations (ties by location name).
 * (0 kept in output).
 */
export function consumeOnDispatch(
  reservations: ReadonlyArray<{
    locationId: string
    locationName: string
    qty: number
  }>,
  picks: ReadonlyArray<{ locationId: string; qty: number }>,
): Array<{ locationId: string; qty: number }> {
  const current = reservations.map((r, idx) => ({
    locationId: r.locationId,
    locationName: r.locationName,
    qty: r.qty,
    originalIndex: idx,
  }))

  const resByLoc = new Map<string, (typeof current)[0]>()
  for (const r of current) {
    resByLoc.set(r.locationId, r)
  }

  let excessToRelease = 0
  for (const pick of picks) {
    const target = resByLoc.get(pick.locationId)
    if (target) {
      const take = Math.min(target.qty, pick.qty)
      target.qty -= take
      excessToRelease += pick.qty - take
    } else {
      excessToRelease += pick.qty
    }
  }

  while (excessToRelease > 0) {
    const candidates = current.filter((r) => r.qty > 0)
    if (candidates.length === 0) break

    candidates.sort((a, b) => {
      if (b.qty !== a.qty) {
        return b.qty - a.qty
      }
      const nameCmp = a.locationName.localeCompare(b.locationName, "fr", {
        sensitivity: "base",
      })
      if (nameCmp !== 0) return nameCmp
      return a.originalIndex - b.originalIndex
    })

    const top = candidates[0]
    if (!top) break

    const nextCandidate = candidates[1]
    const diff = nextCandidate ? top.qty - nextCandidate.qty : top.qty
    const step =
      diff > 0 ? Math.min(diff, excessToRelease) : Math.min(top.qty, excessToRelease)
    top.qty -= step
    excessToRelease -= step
  }

  return current.map((r) => ({
    locationId: r.locationId,
    qty: r.qty,
  }))
}
