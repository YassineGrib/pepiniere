/**
 * Formats a document number by replacing {YYYY} with the year
 * and the {#...#} sequence with n zero-padded to the sequence length.
 * Longer numbers are not truncated.
 *
 * Example: ("ACH-{YYYY}-{#####}", 2026, 7) -> "ACH-2026-00007"
 * Example: ("ACH-{YYYY}-{#####}", 2026, 123456) -> "ACH-2026-123456"
 */
export function formatDocumentNumber(pattern: string, year: number, n: number): string {
  const yearStr = String(year)
  return pattern
    .replaceAll("{YYYY}", yearStr)
    .replace(/\{(#+)\}/g, (_match, hashes: string) => {
      const minLength = hashes.length
      return String(n).padStart(minLength, "0")
    })
}
