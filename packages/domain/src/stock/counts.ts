export type CountLineInput = {
  key: string
  systemMilli: bigint
  countedMilli: bigint | null
}

export type CountAdjustment = {
  key: string
  deltaMilli: bigint
}

/**
 * Computes required stock adjustments from physical stock count lines.
 * For each line with countedMilli !== null and countedMilli !== systemMilli,
 * returns an adjustment with delta = counted - system.
 * Skips lines where countedMilli is null or where delta is zero.
 */
export function countAdjustments(lines: readonly CountLineInput[]): CountAdjustment[] {
  const adjustments: CountAdjustment[] = []
  for (const line of lines) {
    if (line.countedMilli === null) continue
    const deltaMilli = line.countedMilli - line.systemMilli
    if (deltaMilli === 0n) continue
    adjustments.push({
      key: line.key,
      deltaMilli,
    })
  }
  return adjustments
}
