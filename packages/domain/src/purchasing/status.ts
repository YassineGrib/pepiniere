export const PURCHASE_STATUSES = [
  "draft",
  "ordered",
  "partially_received",
  "received",
  "cancelled",
] as const

export type PurchaseStatus = (typeof PURCHASE_STATUSES)[number]

export const PURCHASE_ACTIONS = [
  "order",
  "receive",
  "cancel",
  "close_short",
  "edit",
] as const

export type PurchaseAction = (typeof PURCHASE_ACTIONS)[number]

/**
 * Validates whether a purchase can transition under a given action.
 *
 * Rules:
 * - edit: only from draft
 * - order: only from draft
 * - receive: from draft (receive-now), ordered, or partially_received
 * - cancel: from draft or ordered, only when nothing has been received (!receivedAny)
 * - close_short: only from partially_received
 */
export function canTransition(
  from: PurchaseStatus,
  action: PurchaseAction,
  receivedAny: boolean = false
): boolean {
  switch (action) {
    case "edit":
      return from === "draft"
    case "order":
      return from === "draft"
    case "receive":
      return from === "draft" || from === "ordered" || from === "partially_received"
    case "cancel":
      return (from === "draft" || from === "ordered") && !receivedAny
    case "close_short":
      return from === "partially_received"
  }
}
