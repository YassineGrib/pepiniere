/** Money is stored as bigint centimes of DZD (1 DZD = 100). */

const AMOUNT = /^(\d+)(?:\.(\d{1,2}))?$/

/** Parses user input such as "12", "12.5", "12,50" or "1 234,56" without floats. */
export function parseDZD(input: string): bigint {
  // \s also matches NBSP and narrow NBSP used by Intl as thousands separators.
  const normalized = input.replace(/\s/g, "").replace(",", ".")
  const match = AMOUNT.exec(normalized)
  if (!match) throw new RangeError(`Invalid DZD amount: "${input}"`)
  const [, whole = "0", fraction = ""] = match
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"))
}

const NUMBER_FORMATTER = new Intl.NumberFormat("fr-DZ", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

const CURRENCY_LABELS = {
  "ar-DZ": "د.ج",
  "fr-DZ": "DA",
} as const

export function formatDZD(centimes: bigint, locale: "ar-DZ" | "fr-DZ") {
  const negative = centimes < 0n
  const abs = negative ? -centimes : centimes
  const whole = abs / 100n
  const fraction = Number(abs % 100n) / 100
  // Format whole dinars as bigint (exact) and splice in the 2-digit fraction.
  const parts = NUMBER_FORMATTER.formatToParts(whole)
  const decimal = NUMBER_FORMATTER.formatToParts(fraction).find((p) => p.type === "fraction")?.value ?? "00"
  const numberText = parts.map((p) => (p.type === "fraction" ? decimal : p.value)).join("")
  const text = `${numberText}\u00A0${CURRENCY_LABELS[locale]}`
  return negative ? `-${text}` : text
}
