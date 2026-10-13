import { describe, expect, test } from "vitest"

import {
  PURCHASE_ACTIONS,
  PURCHASE_STATUSES,
  canTransition,
  type PurchaseAction,
  type PurchaseStatus,
} from "./status.ts"

describe("purchase status machine", () => {
  test("PURCHASE_STATUSES lists all expected statuses in order", () => {
    expect(PURCHASE_STATUSES).toEqual([
      "draft",
      "ordered",
      "partially_received",
      "received",
      "cancelled",
    ])
  })

  // Complete transition matrix expectation for all (status, action) combinations
  const expectations: Record<
    PurchaseStatus,
    Record<PurchaseAction, { notReceived: boolean; received: boolean }>
  > = {
    draft: {
      edit: { notReceived: true, received: true },
      order: { notReceived: true, received: true },
      receive: { notReceived: true, received: true },
      cancel: { notReceived: true, received: false },
      close_short: { notReceived: false, received: false },
    },
    ordered: {
      edit: { notReceived: false, received: false },
      order: { notReceived: false, received: false },
      receive: { notReceived: true, received: true },
      cancel: { notReceived: true, received: false },
      close_short: { notReceived: false, received: false },
    },
    partially_received: {
      edit: { notReceived: false, received: false },
      order: { notReceived: false, received: false },
      receive: { notReceived: true, received: true },
      cancel: { notReceived: false, received: false },
      close_short: { notReceived: true, received: true },
    },
    received: {
      edit: { notReceived: false, received: false },
      order: { notReceived: false, received: false },
      receive: { notReceived: false, received: false },
      cancel: { notReceived: false, received: false },
      close_short: { notReceived: false, received: false },
    },
    cancelled: {
      edit: { notReceived: false, received: false },
      order: { notReceived: false, received: false },
      receive: { notReceived: false, received: false },
      cancel: { notReceived: false, received: false },
      close_short: { notReceived: false, received: false },
    },
  }

  for (const status of PURCHASE_STATUSES) {
    for (const action of PURCHASE_ACTIONS) {
      test(`canTransition(${status}, ${action}) when !receivedAny`, () => {
        const expected = expectations[status][action].notReceived
        expect(canTransition(status, action, false)).toBe(expected)
      })

      test(`canTransition(${status}, ${action}) when receivedAny = true`, () => {
        const expected = expectations[status][action].received
        expect(canTransition(status, action, true)).toBe(expected)
      })
    }
  }

  test("defaults receivedAny to false when omitted", () => {
    expect(canTransition("draft", "cancel")).toBe(true)
    expect(canTransition("ordered", "cancel")).toBe(true)
  })
})
