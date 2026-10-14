import { AmbiguousNumberError, parseUserQuantity } from "@workspace/domain"
import type { MessageKey } from "@workspace/i18n"

export type ParsedIntegerResult =
  | { ok: true; value: number; bigintValue: bigint }
  | { ok: false; errorKey: MessageKey; errorParams?: Record<string, string | number> }

/**
 * Parses user input as a non-negative integer using parseUserQuantity(text, 0).
 * Handles:
 * - Decimals like "1.5", "1,5", "10.5" -> throws in parseUserQuantity(scale 0) -> errors.field.number
 * - Scientific notation like "1e3" -> throws in parseUserQuantity -> errors.field.number
 * - Ambiguous separators like "1.500" -> AmbiguousNumberError -> errors.field.ambiguousNumber
 * - Negative numbers -> errors.field.range
 * - Out of min/max bounds -> errors.field.range
 */
export function parseNonNegativeInteger(
  text: string,
  options?: {
    required?: boolean
    min?: number
    max?: number
  }
): ParsedIntegerResult {
  const trimmed = text.trim()
  if (!trimmed) {
    if (options?.required) {
      return { ok: false, errorKey: "errors.field.required" }
    }
    return { ok: true, value: 0, bigintValue: 0n }
  }

  try {
    const bigVal = parseUserQuantity(trimmed, 0)
    if (bigVal < 0n) {
      return { ok: false, errorKey: "errors.field.range" }
    }
    if (options?.min !== undefined && bigVal < BigInt(options.min)) {
      return { ok: false, errorKey: "errors.field.range", errorParams: { min: options.min } }
    }
    if (options?.max !== undefined && bigVal > BigInt(options.max)) {
      return { ok: false, errorKey: "errors.field.range", errorParams: { max: options.max } }
    }
    if (bigVal > BigInt(Number.MAX_SAFE_INTEGER)) {
      return { ok: false, errorKey: "errors.field.range" }
    }
    return { ok: true, value: Number(bigVal), bigintValue: bigVal }
  } catch (err) {
    if (err instanceof AmbiguousNumberError) {
      return { ok: false, errorKey: "errors.field.ambiguousNumber" }
    }
    return { ok: false, errorKey: "errors.field.number" }
  }
}

/**
 * Safely parses integer text for UI rendering without throwing.
 * Never calls BigInt on unvalidated text during render.
 */
export function parseIntegerForRender(text: string): bigint | null {
  const trimmed = text.trim()
  if (!trimmed) return null
  try {
    const val = parseUserQuantity(trimmed, 0)
    return val >= 0n ? val : null
  } catch {
    return null
  }
}
