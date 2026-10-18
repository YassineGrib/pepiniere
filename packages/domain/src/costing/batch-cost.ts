import { roundHalfAwayFromZero } from "../stock/scaled.ts"

export const COST_COMPONENTS = [
  "materials",
  "care_materials",
  "labour",
  "care_labour",
  "upstream_labour",
  "overhead",
] as const

export type CostComponent = (typeof COST_COMPONENTS)[number]

export const COST_STAGES = [
  "substrate",
  "filling",
  "sowing",
  "care",
  "overhead",
] as const

export type CostStage = (typeof COST_STAGES)[number]

export type CostStageInput = Record<CostStage, bigint>

export type BatchCostSummary = {
  components: Record<CostComponent, bigint>
  total: bigint
  stages: Array<{ stage: CostStage; amount: bigint; cumulative: bigint }>
  sownSachets: number
  healthy: number
  perSownSachet: bigint | null
  perHealthy: bigint | null
  lossEffect: bigint | null
}

/**
 * Calculates unit cost in centimes, rounded half away from zero.
 * Returns null when count ≤ 0.
 */
export function unitCost(total: bigint, count: number): bigint | null {
  if (count <= 0) {
    return null
  }
  return roundHalfAwayFromZero(total, BigInt(count))
}

/**
 * Summarizes batch costs into total, components breakdown, stage cumulative progression,
 * and unit costs.
 *
 * @throws Error when Σ stages ≠ Σ components (internal consistency check).
 */
export function summarizeBatchCost(input: {
  components: Record<CostComponent, bigint>
  stages: CostStageInput
  sownSachets: number
  healthy: number
}): BatchCostSummary {
  const sumComponents =
    input.components.materials +
    input.components.care_materials +
    input.components.labour +
    input.components.care_labour +
    input.components.upstream_labour +
    input.components.overhead

  const sumStages =
    input.stages.substrate +
    input.stages.filling +
    input.stages.sowing +
    input.stages.care +
    input.stages.overhead

  if (sumComponents !== sumStages) {
    throw new Error(
      `Inconsistent batch cost: components sum (${sumComponents}) does not match stages sum (${sumStages})`,
    )
  }

  const total = sumComponents

  let cumulative = 0n
  const stages: Array<{ stage: CostStage; amount: bigint; cumulative: bigint }> = []

  for (const stage of COST_STAGES) {
    const amount = input.stages[stage]
    cumulative += amount
    stages.push({ stage, amount, cumulative })
  }

  const perSownSachet = unitCost(total, input.sownSachets)
  const perHealthy = unitCost(total, input.healthy)
  const lossEffect =
    perHealthy !== null && perSownSachet !== null ? perHealthy - perSownSachet : null

  return {
    components: { ...input.components },
    total,
    stages,
    sownSachets: input.sownSachets,
    healthy: input.healthy,
    perSownSachet,
    perHealthy,
    lossEffect,
  }
}
