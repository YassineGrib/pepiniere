import { describe, expect, test } from "vitest"

import { ValidationError } from "../errors.ts"
import {
  checkSowingLimit,
  normalizeFilling,
  normalizeSowing,
  type SachetTypeLike,
  type SeedProfileLike,
} from "./operations.ts"

function fieldErrorsOf(fn: () => unknown): Record<string, string> {
  try {
    fn()
  } catch (error) {
    if (error instanceof ValidationError) return error.fieldErrors
    throw error
  }
  throw new Error("expected ValidationError")
}

function validationErrorOf(fn: () => unknown): ValidationError {
  try {
    fn()
  } catch (error) {
    if (error instanceof ValidationError) return error
    throw error
  }
  throw new Error("expected ValidationError")
}

const BAG_MAT_UUID = "11111111-1111-4111-8111-111111111111"
const SUBSTRATE_MAT_UUID = "22222222-2222-4222-8222-222222222222"
const SEED_LOT_UUID = "33333333-3333-4333-8333-333333333333"
const LOC_DEPOT_UUID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const LOC_ZONE_UUID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"

describe("normalizeFilling", () => {
  const standardSachet: SachetTypeLike = {
    fillWeightG: 1500, // 1.5 kg
  }

  test("filling 1 000 good × fill 1 500 g → 1 500 000 000 milli", () => {
    const input = {
      opDate: "2026-10-15",
      goodSachets: 1000,
      damagedSachets: 50,
      bagMaterialId: BAG_MAT_UUID,
      bagLocationId: LOC_DEPOT_UUID,
      substrateMaterialId: SUBSTRATE_MAT_UUID,
      substrateLocationId: LOC_DEPOT_UUID,
    }

    const res = normalizeFilling(input, standardSachet)
    expect(res).toEqual({
      opDate: "2026-10-15",
      goodSachets: 1000,
      damagedSachets: 50,
      bagMaterialId: BAG_MAT_UUID,
      bagLocationId: LOC_DEPOT_UUID,
      substrateMaterialId: SUBSTRATE_MAT_UUID,
      substrateLocationId: LOC_DEPOT_UUID,
      // 1000 * 1500 * 1000 = 1 500 000 000 milli
      substrateQtyMilli: 1_500_000_000n,
    })
  })

  test("accepts user-typed actual substrate quantity", () => {
    const input = {
      opDate: "2026-10-15",
      goodSachets: 1000,
      bagMaterialId: BAG_MAT_UUID,
      bagLocationId: LOC_DEPOT_UUID,
      substrateMaterialId: SUBSTRATE_MAT_UUID,
      substrateLocationId: LOC_DEPOT_UUID,
      substrateKg: "1 480",
    }

    const res = normalizeFilling(input, standardSachet)
    expect(res.substrateQtyMilli).toBe(1_480_000_000n)
  })

  test("rejects when both good and damaged sachets are 0", () => {
    const errors = fieldErrorsOf(() =>
      normalizeFilling(
        {
          opDate: "2026-10-15",
          goodSachets: 0,
          damagedSachets: 0,
          bagMaterialId: BAG_MAT_UUID,
          bagLocationId: LOC_DEPOT_UUID,
          substrateMaterialId: SUBSTRATE_MAT_UUID,
          substrateLocationId: LOC_DEPOT_UUID,
        },
        standardSachet
      )
    )
    expect(errors.goodSachets).toBe("errors.production.nothingFilled")
  })

  test("rejects negative counts and validates required UUIDs", () => {
    const errors = fieldErrorsOf(() =>
      normalizeFilling(
        {
          opDate: "bad-date",
          goodSachets: -10,
          damagedSachets: "not-a-number",
          bagMaterialId: "invalid-uuid",
          bagLocationId: "",
          substrateMaterialId: "invalid-uuid",
          substrateLocationId: "",
        },
        standardSachet
      )
    )

    expect(errors.opDate).toBe("errors.field.date")
    expect(errors.goodSachets).toBe("errors.field.range")
    expect(errors.damagedSachets).toBe("errors.field.number")
    expect(errors.bagMaterialId).toBe("errors.field.reference")
    expect(errors.bagLocationId).toBe("errors.field.required")
    expect(errors.substrateMaterialId).toBe("errors.field.reference")
    expect(errors.substrateLocationId).toBe("errors.field.required")
  })

  test("rejects non-mass unit for actual substrate", () => {
    const errors = fieldErrorsOf(() =>
      normalizeFilling(
        {
          opDate: "2026-10-15",
          goodSachets: 100,
          bagMaterialId: BAG_MAT_UUID,
          bagLocationId: LOC_DEPOT_UUID,
          substrateMaterialId: SUBSTRATE_MAT_UUID,
          substrateLocationId: LOC_DEPOT_UUID,
          substrateQty: "100",
          substrateUnit: "l", // volume instead of mass!
        },
        standardSachet
      )
    )
    expect(errors.substrateKg).toBe("errors.stock.unitMismatch")
  })
})

describe("normalizeSowing", () => {
  const profileWithKg: SeedProfileLike = {
    seedsPerKg: 12000,
    seedsPerSachet: 2,
    germinationDays: 14,
  }

  test("sowing 1 000 sachets × 2 seeds at 12 000 seeds/kg → seedQtyMilli 166 667", () => {
    const input = {
      opDate: "2026-10-16",
      seedLotId: SEED_LOT_UUID,
      seedLocationId: LOC_ZONE_UUID,
      sachetsSown: 1000,
      seedsPerSachet: 2,
    }

    const res = normalizeSowing(input, profileWithKg)
    expect(res).toEqual({
      opDate: "2026-10-16",
      seedLotId: SEED_LOT_UUID,
      seedLocationId: LOC_ZONE_UUID,
      sachetsSown: 1000,
      seedsPerSachet: 2,
      seedsUsed: 2000,
      // 2000 * 1 000 000 / 12 000 = 166 666.666... -> 166 667 milli
      seedQtyMilli: 166_667n,
      resowing: false,
    })
  })

  test("defaults seedsPerSachet from profile when omitted", () => {
    const input = {
      opDate: "2026-10-16",
      seedLotId: SEED_LOT_UUID,
      seedLocationId: LOC_ZONE_UUID,
      sachetsSown: 500,
    }

    const res = normalizeSowing(input, profileWithKg)
    expect(res.seedsPerSachet).toBe(2)
    expect(res.seedsUsed).toBe(1000)
    expect(res.seedQtyMilli).toBe(83_333n)
  })

  test("requires seedGrams when seed profile has no seedsPerKg", () => {
    const profileNoKg: SeedProfileLike = {
      seedsPerKg: null,
      seedsPerSachet: 1,
    }

    const errors = fieldErrorsOf(() =>
      normalizeSowing(
        {
          opDate: "2026-10-16",
          seedLotId: SEED_LOT_UUID,
          seedLocationId: LOC_ZONE_UUID,
          sachetsSown: 500,
        },
        profileNoKg
      )
    )
    expect(errors.seedGrams).toBe("errors.production.seedProfileMissing")

    // With explicit seedGrams, it succeeds
    const res = normalizeSowing(
      {
        opDate: "2026-10-16",
        seedLotId: SEED_LOT_UUID,
        seedLocationId: LOC_ZONE_UUID,
        sachetsSown: 500,
        seedGrams: "75",
      },
      profileNoKg
    )
    expect(res.seedQtyMilli).toBe(75_000n)
  })

  test("validates seedsPerSachet range (1..20)", () => {
    const errZero = fieldErrorsOf(() =>
      normalizeSowing(
        {
          opDate: "2026-10-16",
          seedLotId: SEED_LOT_UUID,
          seedLocationId: LOC_ZONE_UUID,
          sachetsSown: 100,
          seedsPerSachet: 0,
        },
        profileWithKg
      )
    )
    expect(errZero.seedsPerSachet).toBe("errors.field.range")

    const errHigh = fieldErrorsOf(() =>
      normalizeSowing(
        {
          opDate: "2026-10-16",
          seedLotId: SEED_LOT_UUID,
          seedLocationId: LOC_ZONE_UUID,
          sachetsSown: 100,
          seedsPerSachet: 21,
        },
        profileWithKg
      )
    )
    expect(errHigh.seedsPerSachet).toBe("errors.field.range")
  })

  test("supports resowing flag", () => {
    const res = normalizeSowing(
      {
        opDate: "2026-10-20",
        seedLotId: SEED_LOT_UUID,
        seedLocationId: LOC_ZONE_UUID,
        sachetsSown: 150,
        resowing: true,
      },
      profileWithKg
    )
    expect(res.resowing).toBe(true)
  })
})

describe("checkSowingLimit", () => {
  test("allows sowing within filled limit", () => {
    expect(() =>
      checkSowingLimit({
        filledGood: 1000,
        sown: 600,
        sachetsSown: 400,
        resowing: false,
      })
    ).not.toThrow()
  })

  test("blocks non-resowing when sachetsSown exceeds available filled", () => {
    const err = validationErrorOf(() =>
      checkSowingLimit({
        filledGood: 1000,
        sown: 600,
        sachetsSown: 450,
        resowing: false,
      })
    )
    expect(err.fieldErrors.sachetsSown).toBe(
      "errors.production.sowingExceedsFilled"
    )
    expect(err.params?.available).toBe(400)
  })

  test("allows resowing beyond filled limit", () => {
    expect(() =>
      checkSowingLimit({
        filledGood: 1000,
        sown: 1000,
        sachetsSown: 150,
        resowing: true,
      })
    ).not.toThrow()
  })
})
