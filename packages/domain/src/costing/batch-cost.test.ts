import { describe, expect, test } from "vitest"

import {
  summarizeBatchCost,
  unitCost,
} from "./batch-cost.ts"

describe("batch-cost", () => {
  test("batch A summary", () => {
    // components 3 315 000 / 450 000 / 1 800 000 / 150 000 / 348 000 / 605 000 → total 6 668 000n;
    // stages substrate 348 000 (cum 348 000), filling 3 315 000 (cum 3 663 000), sowing 1 800 000 (cum 5 463 000),
    // care 600 000 (cum 6 063 000), overhead 605 000 (cum 6 668 000);
    // sown 6 000 → 1 111n; healthy 5 200 → 1 282n; loss effect 171n
    const components = {
      materials: 3_315_000n,
      care_materials: 450_000n,
      labour: 1_800_000n,
      care_labour: 150_000n,
      upstream_labour: 348_000n,
      overhead: 605_000n,
    }
    const stages = {
      substrate: 348_000n,
      filling: 3_315_000n,
      sowing: 1_800_000n,
      care: 600_000n,
      overhead: 605_000n,
    }

    const summary = summarizeBatchCost({
      components,
      stages,
      sownSachets: 6_000,
      healthy: 5_200,
    })

    expect(summary.total).toBe(6_668_000n)
    expect(summary.components).toEqual(components)
    expect(summary.stages).toEqual([
      { stage: "substrate", amount: 348_000n, cumulative: 348_000n },
      { stage: "filling", amount: 3_315_000n, cumulative: 3_663_000n },
      { stage: "sowing", amount: 1_800_000n, cumulative: 5_463_000n },
      { stage: "care", amount: 600_000n, cumulative: 6_063_000n },
      { stage: "overhead", amount: 605_000n, cumulative: 6_668_000n },
    ])
    expect(summary.sownSachets).toBe(6_000)
    expect(summary.healthy).toBe(5_200)
    expect(summary.perSownSachet).toBe(1_111n)
    expect(summary.perHealthy).toBe(1_282n)
    expect(summary.lossEffect).toBe(171n)
  })

  test("no healthy seedlings gives no unit cost", () => {
    const summary = summarizeBatchCost({
      components: {
        materials: 100_000n,
        care_materials: 0n,
        labour: 0n,
        care_labour: 0n,
        upstream_labour: 0n,
        overhead: 0n,
      },
      stages: {
        substrate: 0n,
        filling: 100_000n,
        sowing: 0n,
        care: 0n,
        overhead: 0n,
      },
      sownSachets: 1_000,
      healthy: 0,
    })

    expect(summary.perSownSachet).toBe(100n)
    expect(summary.perHealthy).toBeNull()
    expect(summary.lossEffect).toBeNull()
  })

  test("half up rounding", () => {
    expect(unitCost(5n, 2)).toBe(3n)
    expect(unitCost(7n, 3)).toBe(2n)
    expect(unitCost(10n, 0)).toBeNull()
    expect(unitCost(10n, -5)).toBeNull()
  })

  test("stages must match components", () => {
    expect(() =>
      summarizeBatchCost({
        components: {
          materials: 100_000n,
          care_materials: 0n,
          labour: 0n,
          care_labour: 0n,
          upstream_labour: 0n,
          overhead: 0n,
        },
        stages: {
          substrate: 0n,
          filling: 90_000n,
          sowing: 0n,
          care: 0n,
          overhead: 0n,
        },
        sownSachets: 1_000,
        healthy: 1_000,
      }),
    ).toThrow()
  })
})
