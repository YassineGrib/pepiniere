export type Dimension = "mass" | "volume" | "count"
export type Unit = "g" | "kg" | "t" | "ml" | "l" | "unit"

export const UNIT_DIMENSION: Record<Unit, Dimension> = {
  g: "mass",
  kg: "mass",
  t: "mass",
  ml: "volume",
  l: "volume",
  unit: "count",
}

/** How many base units (g, ml, unit) one of each unit is worth. */
const BASE_FACTOR: Record<Unit, number> = {
  g: 1,
  kg: 1_000,
  t: 1_000_000,
  ml: 1,
  l: 1_000,
  unit: 1,
}

export class UnitMismatchError extends Error {
  constructor(
    readonly from: Unit,
    readonly to: Unit
  ) {
    super(`Cannot convert ${from} (${UNIT_DIMENSION[from]}) to ${to} (${UNIT_DIMENSION[to]})`)
    this.name = "UnitMismatchError"
  }
}

/** Quantities are stored as numeric(14,3). */
function round3(value: number) {
  return Math.round(value * 1000) / 1000
}

export function toBase(value: number, unit: Unit) {
  return round3(value * BASE_FACTOR[unit])
}

export function fromBase(base: number, unit: Unit) {
  return round3(base / BASE_FACTOR[unit])
}

export function convert(value: number, from: Unit, to: Unit) {
  if (UNIT_DIMENSION[from] !== UNIT_DIMENSION[to]) throw new UnitMismatchError(from, to)
  return round3((value * BASE_FACTOR[from]) / BASE_FACTOR[to])
}
