/** JSON-safe copy for audit before/after: bigint (money) becomes a string of centimes. */
export function auditSnapshot(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value, (_key, v: unknown) => (typeof v === "bigint" ? v.toString() : v)))
}

/** Postgres unique_violation, read through Drizzle's wrapped error. */
export function isUniqueViolation(error: unknown) {
  const cause = (error as { cause?: { code?: string } } | null)?.cause
  return cause?.code === "23505" || (error as { code?: string } | null)?.code === "23505"
}
