import { movementValue, roundHalfAwayFromZero } from "../stock/scaled.ts"

export type RunLabourNode = {
  runId: string
  outputLotId: string | null
  outputMilli: bigint
  ownLabour: bigint
  inputs: ReadonlyArray<{ lotId: string; qtyMilli: bigint }>
}

/**
 * Calculates labour per base unit in micro-centimes for production runs (sieving, mixing).
 * Carries labour through substrate lots at read time:
 * labourPerUnitMicro(run) = round( ownLabour(run) × 10^9 ÷ outputMilli(run) )
 *   + Σ round( inputMilli × labourPerUnitMicro(sourceRun) ÷ outputMilli(run) )
 *
 * Runs with outputMilli ≤ 0 or involved in dependency cycles evaluate to 0n.
 */
export function runLabourPerUnitMicro(runs: readonly RunLabourNode[]): Map<string, bigint> {
  const result = new Map<string, bigint>()
  const runById = new Map<string, RunLabourNode>()
  const runByOutputLot = new Map<string, RunLabourNode>()

  for (const r of runs) {
    runById.set(r.runId, r)
    if (r.outputLotId !== null) {
      runByOutputLot.set(r.outputLotId, r)
    }
  }

  const visiting = new Set<string>()
  const inCycle = new Set<string>()

  function evaluate(runId: string): bigint {
    if (result.has(runId)) {
      return result.get(runId) ?? 0n
    }
    if (inCycle.has(runId)) {
      return 0n
    }

    const run = runById.get(runId)
    if (!run || run.outputMilli <= 0n) {
      result.set(runId, 0n)
      return 0n
    }

    if (visiting.has(runId)) {
      inCycle.add(runId)
      return 0n
    }

    visiting.add(runId)

    let inputsLabourMicro = 0n
    for (const input of run.inputs) {
      const sourceRun = runByOutputLot.get(input.lotId)
      if (sourceRun) {
        if (visiting.has(sourceRun.runId)) {
          inCycle.add(runId)
          inCycle.add(sourceRun.runId)
        } else if (inCycle.has(sourceRun.runId)) {
          // source run is merely known in-cycle: its contribution counts 0, but this consuming run keeps its own labour
        } else {
          const sourceUnitMicro = evaluate(sourceRun.runId)
          if (inCycle.has(runId)) {
            break
          }
          if (sourceUnitMicro > 0n && input.qtyMilli > 0n) {
            inputsLabourMicro += roundHalfAwayFromZero(
              input.qtyMilli * sourceUnitMicro,
              run.outputMilli,
            )
          }
        }
      }
    }

    visiting.delete(runId)

    if (inCycle.has(runId)) {
      result.set(runId, 0n)
      return 0n
    }

    const ownUnitMicro = roundHalfAwayFromZero(
      run.ownLabour * 1_000_000_000n,
      run.outputMilli,
    )
    const totalUnitMicro = ownUnitMicro + inputsLabourMicro
    result.set(runId, totalUnitMicro)
    return totalUnitMicro
  }

  for (const r of runs) {
    evaluate(r.runId)
  }

  return result
}

/**
 * Calculates total upstream labour centimes for a batch's movements.
 * Formula: Σ movementValue(−qtyMilli, perUnit(lot))
 * Outgoing movements have negative qtyMilli, so −qtyMilli is positive.
 * Reversals have positive qtyMilli, cancelling out the upstream labour.
 */
export function upstreamLabourForMovements(
  perUnitByLot: ReadonlyMap<string, bigint>,
  movements: ReadonlyArray<{ lotId: string; qtyMilli: bigint }>,
): bigint {
  let totalCentimes = 0n
  for (const m of movements) {
    const costMicro = perUnitByLot.get(m.lotId) ?? 0n
    if (costMicro !== 0n) {
      totalCentimes += movementValue(-m.qtyMilli, costMicro)
    }
  }
  return totalCentimes
}
