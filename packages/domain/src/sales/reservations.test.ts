import { describe, expect, test } from "vitest"
import { ValidationError } from "../errors.ts"
import {
  batchAvailable,
  consumeOnDispatch,
  pickable,
  spreadReservation,
  type StockCell,
} from "./reservations.ts"

describe("reservations domain", () => {
  test("largest bed first", () => {
    const cells: StockCell[] = [
      {
        locationId: "loc-a",
        locationName: "Planche A",
        locationType: "bed",
        active: true,
        onHand: 3_000,
        reserved: 0,
      },
      {
        locationId: "loc-b",
        locationName: "Planche B",
        locationType: "bed",
        active: true,
        onHand: 2_200,
        reserved: 0,
      },
    ]

    const spread = spreadReservation(4_000, cells)
    expect(spread).toEqual([
      { locationId: "loc-a", qty: 3_000 },
      { locationId: "loc-b", qty: 1_000 },
    ])

    // After reserving 4 000:
    const remainingCells: StockCell[] = [
      {
        locationId: "loc-a",
        locationName: "Planche A",
        locationType: "bed",
        active: true,
        onHand: 3_000,
        reserved: 3_000,
      },
      {
        locationId: "loc-b",
        locationName: "Planche B",
        locationType: "bed",
        active: true,
        onHand: 2_200,
        reserved: 1_000,
      },
    ]
    expect(batchAvailable(remainingCells)).toBe(1_200)
  })

  test("other reservations lower availability", () => {
    const cells: StockCell[] = [
      {
        locationId: "loc-a",
        locationName: "Planche A",
        locationType: "bed",
        active: true,
        onHand: 3_000,
        reserved: 2_500, // available 500
      },
      {
        locationId: "loc-b",
        locationName: "Planche B",
        locationType: "bed",
        active: true,
        onHand: 2_200,
        reserved: 0, // available 2 200
      },
    ]

    const spread = spreadReservation(2_500, cells)
    expect(spread).toEqual([
      { locationId: "loc-b", qty: 2_200 },
      { locationId: "loc-a", qty: 300 },
    ])
  })

  test("ties by location name", () => {
    const cells: StockCell[] = [
      {
        locationId: "loc-b",
        locationName: "Planche B",
        locationType: "bed",
        active: true,
        onHand: 1_000,
        reserved: 0,
      },
      {
        locationId: "loc-a",
        locationName: "Planche A",
        locationType: "bed",
        active: true,
        onHand: 1_000,
        reserved: 0,
      },
    ]

    const spread = spreadReservation(1_500, cells)
    expect(spread).toEqual([
      { locationId: "loc-a", qty: 1_000 },
      { locationId: "loc-b", qty: 500 },
    ])
  })

  test("quarantine is never available", () => {
    const cells: StockCell[] = [
      {
        locationId: "loc-q",
        locationName: "Quarantaine",
        locationType: "quarantine",
        active: true,
        onHand: 500,
        reserved: 0,
      },
      {
        locationId: "loc-c",
        locationName: "Planche C",
        locationType: "bed",
        active: true,
        onHand: 300,
        reserved: 0,
      },
    ]

    try {
      spreadReservation(600, cells)
      expect.fail("Should have thrown ValidationError")
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError)
      const v = err as ValidationError
      expect(v.fieldErrors.qty).toBe("errors.sales.insufficient")
      expect(v.params?.available).toBe(300)
    }
  })

  test("more than available refused", () => {
    const cells: StockCell[] = [
      {
        locationId: "loc-a",
        locationName: "Planche A",
        locationType: "bed",
        active: true,
        onHand: 3_000,
        reserved: 0,
      },
      {
        locationId: "loc-b",
        locationName: "Planche B",
        locationType: "bed",
        active: true,
        onHand: 2_200,
        reserved: 0,
      },
    ]

    try {
      spreadReservation(5_201, cells)
      expect.fail("Should have thrown ValidationError")
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError)
      const v = err as ValidationError
      expect(v.fieldErrors.qty).toBe("errors.sales.insufficient")
      expect(v.params?.available).toBe(5_200)
    }
  })

  test("dispatch consumes the picked bed first", () => {
    const reservations = [
      { locationId: "loc-a", locationName: "Planche A", qty: 3_000 },
      { locationId: "loc-b", locationName: "Planche B", qty: 1_000 },
    ]
    const picks = [{ locationId: "loc-a", qty: 2_500 }]

    const result = consumeOnDispatch(reservations, picks)
    expect(result).toEqual([
      { locationId: "loc-a", qty: 500 },
      { locationId: "loc-b", qty: 1_000 },
    ])
  })

  test("dispatch elsewhere releases the largest reservation", () => {
    const reservations1 = [
      { locationId: "loc-a", locationName: "Planche A", qty: 3_000 },
      { locationId: "loc-b", locationName: "Planche B", qty: 1_000 },
    ]
    const picks1 = [{ locationId: "loc-b", qty: 2_000 }]

    const result1 = consumeOnDispatch(reservations1, picks1)
    expect(result1).toEqual([
      { locationId: "loc-a", qty: 2_000 },
      { locationId: "loc-b", qty: 0 },
    ])

    const reservations2 = [
      { locationId: "loc-a", locationName: "Planche A", qty: 300 },
      { locationId: "loc-b", locationName: "Planche B", qty: 800 },
      { locationId: "loc-c", locationName: "Planche C", qty: 800 },
    ]
    const picks2 = [{ locationId: "loc-d", qty: 1_000 }]

    const result2 = consumeOnDispatch(reservations2, picks2)
    expect(result2).toEqual([
      { locationId: "loc-a", qty: 300 },
      { locationId: "loc-b", qty: 0 },
      { locationId: "loc-c", qty: 600 },
    ])
  })

  test("full dispatch clears the reservation", () => {
    const reservations = [
      { locationId: "loc-a", locationName: "Planche A", qty: 500 },
      { locationId: "loc-b", locationName: "Planche B", qty: 1_000 },
    ]
    const picks = [
      { locationId: "loc-a", qty: 500 },
      { locationId: "loc-b", qty: 1_000 },
    ]

    const result = consumeOnDispatch(reservations, picks)
    expect(result).toEqual([
      { locationId: "loc-a", qty: 0 },
      { locationId: "loc-b", qty: 0 },
    ])
  })

  test("pickable counts own reservation", () => {
    const cell: StockCell = {
      locationId: "loc-b",
      locationName: "Planche B",
      locationType: "bed",
      active: true,
      onHand: 2_200,
      reserved: 1_000,
    }

    expect(pickable(cell, 1_000)).toBe(2_200)
    expect(pickable(cell, 0)).toBe(1_200)
  })
})
