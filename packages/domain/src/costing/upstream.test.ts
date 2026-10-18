import { describe, expect, test } from "vitest"

import {
  runLabourPerUnitMicro,
  upstreamLabourForMovements,
  type RunLabourNode,
} from "./upstream.ts"

describe("upstream labour", () => {
  test("sieving then mixing labour per kg", () => {
    // S: output 8 000 000 000 milli-g, own 480 000 → 60 000n
    const runS: RunLabourNode = {
      runId: "run-s",
      outputLotId: "lot-sieved-soil",
      outputMilli: 8_000_000_000n,
      ownLabour: 480_000n, // 4 800,00 DA
      inputs: [],
    }

    // M: output 10^10, own 800 000, input 6 × 10^9 from S's lot → 116 000n
    const runM: RunLabourNode = {
      runId: "run-m",
      outputLotId: "lot-mix",
      outputMilli: 10_000_000_000n,
      ownLabour: 800_000n, // 8 000,00 DA
      inputs: [{ lotId: "lot-sieved-soil", qtyMilli: 6_000_000_000n }],
    }

    const map = runLabourPerUnitMicro([runS, runM])
    expect(map.get("run-s")).toBe(60_000n)
    expect(map.get("run-m")).toBe(116_000n)
  })

  test("batch filling carries 3 480 DA of upstream labour", () => {
    // movement −3 × 10^9 on M's lot → 348 000n
    const perUnitByLot = new Map<string, bigint>([["lot-mix", 116_000n]])
    const movements = [{ lotId: "lot-mix", qtyMilli: -3_000_000_000n }]

    const labourCentimes = upstreamLabourForMovements(perUnitByLot, movements)
    expect(labourCentimes).toBe(348_000n)
  })

  test("reversal cancels upstream labour", () => {
    // −3 × 10^9 and +3 × 10^9 → 0n
    const perUnitByLot = new Map<string, bigint>([["lot-mix", 116_000n]])
    const movements = [
      { lotId: "lot-mix", qtyMilli: -3_000_000_000n },
      { lotId: "lot-mix", qtyMilli: 3_000_000_000n },
    ]

    const labourCentimes = upstreamLabourForMovements(perUnitByLot, movements)
    expect(labourCentimes).toBe(0n)
  })

  test("lot without run labour costs nothing", () => {
    const perUnitByLot = new Map<string, bigint>([["lot-other", 116_000n]])
    const movements = [{ lotId: "lot-unknown", qtyMilli: -3_000_000_000n }]

    const labourCentimes = upstreamLabourForMovements(perUnitByLot, movements)
    expect(labourCentimes).toBe(0n)
  })

  test("cycle guard", () => {
    // two runs feeding each other → both 0n, no throw
    const run1: RunLabourNode = {
      runId: "run-1",
      outputLotId: "lot-1",
      outputMilli: 1_000_000_000n,
      ownLabour: 100_000n,
      inputs: [{ lotId: "lot-2", qtyMilli: 500_000_000n }],
    }
    const run2: RunLabourNode = {
      runId: "run-2",
      outputLotId: "lot-2",
      outputMilli: 1_000_000_000n,
      ownLabour: 100_000n,
      inputs: [{ lotId: "lot-1", qtyMilli: 500_000_000n }],
    }

    const map = runLabourPerUnitMicro([run1, run2])
    expect(map.get("run-1")).toBe(0n)
    expect(map.get("run-2")).toBe(0n)
  })

  test("a run fed by a cycle keeps its own labour", () => {
    const run1: RunLabourNode = {
      runId: "run-1",
      outputLotId: "lot-1",
      outputMilli: 1_000_000_000n,
      ownLabour: 100_000n,
      inputs: [{ lotId: "lot-2", qtyMilli: 500_000_000n }],
    }
    const run2: RunLabourNode = {
      runId: "run-2",
      outputLotId: "lot-2",
      outputMilli: 1_000_000_000n,
      ownLabour: 100_000n,
      inputs: [{ lotId: "lot-1", qtyMilli: 500_000_000n }],
    }
    const run3: RunLabourNode = {
      runId: "run-3",
      outputLotId: "lot-3",
      outputMilli: 1_000_000_000n,
      ownLabour: 200_000n,
      inputs: [{ lotId: "lot-1", qtyMilli: 300_000_000n }],
    }

    const map = runLabourPerUnitMicro([run1, run2, run3])
    expect(map.get("run-1")).toBe(0n)
    expect(map.get("run-2")).toBe(0n)
    expect(map.get("run-3")).toBe(200_000n)
  })
})
