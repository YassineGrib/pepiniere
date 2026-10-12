function slugify(text: string) {
  return (
    text
      .normalize("NFKD")
      .replace(/[^\w\s-]/g, "")
      .trim()
      .toLowerCase()
      .replace(/[\s_-]+/g, "-") || "pepiniere"
  )
}

/** Unique-enough nursery slug: readable prefix + 8 random base-36 chars. */
export function nurserySlug(name: string) {
  const random = crypto.getRandomValues(new Uint32Array(2))
  const suffix = Array.from(random, (n) => n.toString(36).padStart(7, "0").slice(-4)).join("")
  return `${slugify(name)}-${suffix}`
}
