import { describe, expect, test } from "vitest"

import {
  activeDaysInMonth,
  planOverheadAllocation,
  type AllocationBatchInput,
} from "./allocation.ts"

describe("allocation", () => {
  test("active days in November", () => {
    // 2026-11, sown 2026-10-06, open → 30
    expect(activeDaysInMonth("2026-11", "2026-10-06", null)).toBe(30)
    // sown 2026-11-16 → 15
    expect(activeDaysInMonth("2026-11", "2026-11-16", null)).toBe(15)
    // sown 2026-09-01 closed 2026-11-10 → 10
    expect(activeDaysInMonth("2026-11", "2026-09-01", "2026-11-10")).toBe(10)
    // closed 2026-10-31 → 0
    expect(activeDaysInMonth("2026-11", "2026-09-01", "2026-10-31")).toBe(0)
    // sown 2026-12-01 → 0
    expect(activeDaysInMonth("2026-11", "2026-12-01", null)).toBe(0)
  })

  test("per sachet allocation of November", () => {
    const batches: AllocationBatchInput[] = [
      {
        batchId: "batch-a",
        number: "NUR-2026-00012",
        sownSachets: 6_000,
        firstSowingDate: "2026-10-06",
        closedDate: null,
      },
      {
        batchId: "batch-b",
        number: "NUR-2026-00013",
        sownSachets: 4_000,
        firstSowingDate: "2026-11-16",
        closedDate: null,
      },
      {
        batchId: "batch-c",
        number: "NUR-2026-00014",
        sownSachets: 2_000,
        firstSowingDate: "2026-09-01",
        closedDate: "2026-11-10",
      },
    ]

    const pool = 1_210_000n
    const lines = planOverheadAllocation("per_sachet", "2026-11", pool, batches)

    expect(lines).toEqual([
      {
        batchId: "batch-a",
        weight: 6_000n,
        shareMicro: 500_000n,
        amount: 605_000n,
      },
      {
        batchId: "batch-b",
        weight: 4_000n,
        shareMicro: 333_333n,
        amount: 403_333n,
      },
      {
        batchId: "batch-c",
        weight: 2_000n,
        shareMicro: 166_667n,
        amount: 201_667n,
      },
    ])
  })

  test("per batch days allocation of November", () => {
    const batches: AllocationBatchInput[] = [
      {
        batchId: "batch-a",
        number: "NUR-2026-00012",
        sownSachets: 6_000,
        firstSowingDate: "2026-10-06",
        closedDate: null,
      },
      {
        batchId: "batch-b",
        number: "NUR-2026-00013",
        sownSachets: 4_000,
        firstSowingDate: "2026-11-16",
        closedDate: null,
      },
      {
        batchId: "batch-c",
        number: "NUR-2026-00014",
        sownSachets: 2_000,
        firstSowingDate: "2026-09-01",
        closedDate: "2026-11-10",
      },
    ]

    const pool = 1_210_000n
    const lines = planOverheadAllocation("per_batch_days", "2026-11", pool, batches)

    expect(lines).toEqual([
      {
        batchId: "batch-a",
        weight: 180_000n,
        shareMicro: 692_308n,
        amount: 837_692n,
      },
      {
        batchId: "batch-b",
        weight: 60_000n,
        shareMicro: 230_769n,
        amount: 279_231n,
      },
      {
        batchId: "batch-c",
        weight: 20_000n,
        shareMicro: 76_923n,
        amount: 93_077n,
      },
    ])
  })

  test("batches are ordered by number", () => {
    const batches: AllocationBatchInput[] = [
      {
        batchId: "batch-c",
        number: "NUR-2026-00030",
        sownSachets: 2_000,
        firstSowingDate: "2026-10-01",
        closedDate: null,
      },
      {
        batchId: "batch-a",
        number: "NUR-2026-00010",
        sownSachets: 6_000,
        firstSowingDate: "2026-10-01",
        closedDate: null,
      },
      {
        batchId: "batch-b",
        number: "NUR-2026-00020",
        sownSachets: 4_000,
        firstSowingDate: "2026-10-01",
        closedDate: null,
      },
    ]

    const lines = planOverheadAllocation("per_sachet", "2026-11", 1_200_000n, batches)
    expect(lines.map((l) => l.batchId)).toEqual(["batch-a", "batch-b", "batch-c"])
  })

  test("no weighted batch gives no line", () => {
    const batches: AllocationBatchInput[] = [
      {
        batchId: "batch-closed-early",
        number: "NUR-2026-00001",
        sownSachets: 5_000,
        firstSowingDate: "2026-09-01",
        closedDate: "2026-10-31",
      },
      {
        batchId: "batch-future",
        number: "NUR-2026-00002",
        sownSachets: 5_000,
        firstSowingDate: "2026-12-01",
        closedDate: null,
      },
      {
        batchId: "batch-zero-sachets",
        number: "NUR-2026-00003",
        sownSachets: 0,
        firstSowingDate: "2026-11-01",
        closedDate: null,
      },
    ]

    const lines = planOverheadAllocation("per_sachet", "2026-11", 1_000_000n, batches)
    expect(lines).toEqual([])
  })
})
