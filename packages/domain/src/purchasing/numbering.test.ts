import { describe, expect, test } from "vitest"

import { formatDocumentNumber } from "./numbering.ts"

describe("formatDocumentNumber", () => {
  test('formats ACH-{YYYY}-{#####} with 7 -> "ACH-2026-00007"', () => {
    expect(formatDocumentNumber("ACH-{YYYY}-{#####}", 2026, 7)).toBe("ACH-2026-00007")
  })

  test('does not truncate numbers longer than placeholder length -> "ACH-2026-123456"', () => {
    expect(formatDocumentNumber("ACH-{YYYY}-{#####}", 2026, 123456)).toBe("ACH-2026-123456")
  })

  test("formats different counter padding lengths", () => {
    expect(formatDocumentNumber("NUR-{YYYY}-{###}", 2025, 42)).toBe("NUR-2025-042")
    expect(formatDocumentNumber("{#}", 2026, 9)).toBe("9")
    expect(formatDocumentNumber("DOC-{#}", 2026, 123)).toBe("DOC-123")
    expect(formatDocumentNumber("ACH-{YYYY}-{####}", 2026, 0)).toBe("ACH-2026-0000")
  })

  test("handles patterns without {YYYY}", () => {
    expect(formatDocumentNumber("ORD-{####}", 2026, 12)).toBe("ORD-0012")
  })

  test("replaces multiple occurrences of {YYYY} if present", () => {
    expect(formatDocumentNumber("{YYYY}-REC-{YYYY}-{##}", 2026, 5)).toBe("2026-REC-2026-05")
  })
})
