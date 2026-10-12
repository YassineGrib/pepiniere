// One-time codemod: physical Tailwind utilities → logical (RTL-safe) ones.
// Usage: node scripts/rtl-codemod.mjs <dir> [<dir>...]   (rewrites .ts/.tsx/.css in place)
import { readFile, readdir, writeFile } from "node:fs/promises"
import { extname, join, resolve } from "node:path"
import { pathToFileURL } from "node:url"

// Utility values we accept (keeps "copyright-2026" or "/left-menu" untouched).
const VALUE = String.raw`(?:\d+(?:\.\d+)?|\d+\/\d+|px|auto|full|\[[^\]\s]+\]|\([^)\s]+\))`
const COLORISH = String.raw`[a-z0-9]+(?:-[a-z0-9]+)*(?:\/\d+)?|\[[^\]\s]+\]`

/** [pattern on the utility (sign stripped), replacement]. */
const RENAMES = [
  [new RegExp(`^ml-(${VALUE})$`), "ms-$1"],
  [new RegExp(`^mr-(${VALUE})$`), "me-$1"],
  [new RegExp(`^pl-(${VALUE})$`), "ps-$1"],
  [new RegExp(`^pr-(${VALUE})$`), "pe-$1"],
  [new RegExp(`^left-(${VALUE})$`), "start-$1"],
  [new RegExp(`^right-(${VALUE})$`), "end-$1"],
  [/^text-left$/, "text-start"],
  [/^text-right$/, "text-end"],
  [/^border-l$/, "border-s"],
  [/^border-r$/, "border-e"],
  [new RegExp(`^border-l-(${COLORISH})$`), "border-s-$1"],
  [new RegExp(`^border-r-(${COLORISH})$`), "border-e-$1"],
  [/^rounded-l$/, "rounded-s"],
  [/^rounded-r$/, "rounded-e"],
  [/^rounded-l-([a-z0-9]+|\[[^\]\s]+\])$/, "rounded-s-$1"],
  [/^rounded-r-([a-z0-9]+|\[[^\]\s]+\])$/, "rounded-e-$1"],
  [/^rounded-tl(-[a-z0-9]+|-\[[^\]\s]+\])?$/, "rounded-ss$1"],
  [/^rounded-tr(-[a-z0-9]+|-\[[^\]\s]+\])?$/, "rounded-se$1"],
  [/^rounded-bl(-[a-z0-9]+|-\[[^\]\s]+\])?$/, "rounded-es$1"],
  [/^rounded-br(-[a-z0-9]+|-\[[^\]\s]+\])?$/, "rounded-ee$1"],
  [/^slide-in-from-left(-.+)?$/, "slide-in-from-start$1"],
  [/^slide-in-from-right(-.+)?$/, "slide-in-from-end$1"],
  [/^slide-out-to-left(-.+)?$/, "slide-out-to-start$1"],
  [/^slide-out-to-right(-.+)?$/, "slide-out-to-end$1"],
]

const SPACE_X = new RegExp(`^space-x-(${VALUE})$`)
const TRANSLATE_X = /^translate-x-(\d+(?:\.\d+)?|\d+\/\d+|px|full)$/

/** Splits "group-data-[side=left]:hover:left-0" into prefix "group-data-[side=left]:hover:" and utility. */
function splitVariants(token) {
  let depth = 0
  let cut = -1
  for (let i = 0; i < token.length; i++) {
    const ch = token[i]
    if (ch === "[" || ch === "(") depth++
    else if (ch === "]" || ch === ")") depth--
    else if (ch === ":" && depth === 0) cut = i
  }
  return [token.slice(0, cut + 1), token.slice(cut + 1)]
}

/** Returns [rewritten token, extra companion token or null]. */
function transformToken(token) {
  const [prefix, utility] = splitVariants(token)
  if (prefix.split(":").includes("rtl") || prefix.split(":").includes("ltr")) return [token, null]
  const important = utility.startsWith("!") ? "!" : ""
  const signed = important ? utility.slice(1) : utility
  const negative = signed.startsWith("-")
  const core = negative ? signed.slice(1) : signed
  const sign = negative ? "-" : ""

  for (const [pattern, replacement] of RENAMES) {
    if (pattern.test(core)) return [`${prefix}${important}${sign}${core.replace(pattern, replacement)}`, null]
  }
  if (SPACE_X.test(core) && !negative) return [token, `rtl:${prefix}space-x-reverse`]
  if (TRANSLATE_X.test(core)) return [token, `rtl:${prefix}${important}${negative ? "" : "-"}${core}`]
  return [token, null]
}

/** Rewrites one whitespace-separated class list, inserting rtl: companions right after their source. */
export function transformClassList(classes) {
  const parts = classes.split(/(\s+)/)
  const existing = new Set(parts)
  const out = []
  for (const part of parts) {
    if (!part || /^\s+$/.test(part)) {
      out.push(part)
      continue
    }
    const [rewritten, companion] = transformToken(part)
    out.push(rewritten)
    if (companion && !existing.has(companion)) {
      out.push(" ", companion)
      existing.add(companion)
    }
  }
  return out.join("")
}

/**
 * Applies the rewrite to every class-like run in source code: runs of characters between quotes,
 * backticks, braces, parens, commas and semicolons. Only tokens matching the strict utility patterns
 * change, so prose, URLs and prop values ("left", "/left-menu") are left alone.
 */
export function transformSource(code) {
  return code.replace(/[^"'`{}(),;\n]+/g, (run) => (/[a-z]/.test(run) ? transformClassList(run) : run))
}

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist") continue
    const path = join(dir, entry.name)
    if (entry.isDirectory()) yield* walk(path)
    else if ([".ts", ".tsx", ".css"].includes(extname(entry.name)) && !entry.name.endsWith(".gen.ts")) yield path
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  let changed = 0
  for (const dir of process.argv.slice(2)) {
    for await (const file of walk(resolve(dir))) {
      const before = await readFile(file, "utf8")
      const after = transformSource(before)
      if (after !== before) {
        await writeFile(file, after)
        changed++
      }
    }
  }
  console.log(`changed ${changed} files`)
}
