// Validates the mirrored ar/fr documentation set. Run: npm run docs:check
import { readFile, readdir } from "node:fs/promises"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"

export const DOC_FILES = [
  "00-overview.md",
  "01-production-process.md",
  "02-functional-spec.md",
  "03-architecture.md",
  "04-data-model.md",
  "05-states-transitions.md",
  "06-screens.md",
  "07-validation-rules.md",
  "08-costing-wages.md",
  "09-permissions.md",
  "10-saas-settings.md",
  "11-questionnaire.md",
  "12-acceptance-criteria.md",
  "13-roadmap.md",
]

const LANGS = ["ar", "fr"]
const QUESTION = /^\d+\.\s/
const BINDING = /`→ (policy|catalog|tenant|note)(:[A-Za-z0-9_.]+)?`/

async function readText(path) {
  try {
    const raw = await readFile(path, "utf8")
    return (raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw).replace(/\r\n/g, "\n")
  } catch {
    return null
  }
}

function frontMatter(text) {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(text)
  if (!match) return null
  const fields = {}
  for (const line of match[1].split("\n")) {
    const [key, ...rest] = line.split(":")
    if (key) fields[key.trim()] = rest.join(":").trim()
  }
  return fields
}

/** Lines outside fenced code blocks, so `## ` inside ``` is not a heading. */
function proseLines(text) {
  let fenced = false
  return text.split("\n").filter((line) => {
    if (line.startsWith("```")) {
      fenced = !fenced
      return false
    }
    return !fenced
  })
}

function headings(text) {
  return proseLines(text).filter((l) => l.startsWith("## "))
}

/** Questionnaire sections: [{ heading, questions: string[] }] */
function sections(text) {
  const result = []
  for (const line of proseLines(text)) {
    if (line.startsWith("## ")) result.push({ heading: line.slice(3).trim(), questions: [] })
    else if (QUESTION.test(line) && result.length) result.at(-1).questions.push(line)
  }
  return result
}

function bindingIssue(line) {
  const match = BINDING.exec(line)
  if (!match) return "question has no binding tag"
  const [, target, ref] = match
  if (target === "note" && ref) return "binding `note` must not have a target"
  if (target !== "note" && !ref) return `binding \`${target}\` requires a target`
  return null
}

export async function checkDocs(rootDir) {
  const issues = []
  const add = (file, message) => issues.push({ file, message })
  const texts = {}

  for (const lang of LANGS) {
    const dir = join(rootDir, "docs", lang)
    let present = []
    try {
      present = (await readdir(dir)).filter((f) => f.endsWith(".md"))
    } catch {
      // folder missing: every file is reported missing below
    }
    for (const extra of present.filter((f) => !DOC_FILES.includes(f))) {
      add(`docs/${lang}/${extra}`, "unexpected file")
    }
    for (const name of DOC_FILES) {
      const rel = `docs/${lang}/${name}`
      const text = await readText(join(dir, name))
      if (text === null) {
        add(rel, "missing (no mirror)")
        continue
      }
      texts[rel] = text
      const fm = frontMatter(text)
      if (!fm) add(rel, "missing front-matter")
      else {
        if (!fm.title) add(rel, "front-matter title is empty")
        if (fm.lang !== lang) add(rel, `front-matter lang is "${fm.lang ?? ""}", expected "${lang}"`)
      }
    }
  }

  for (const name of DOC_FILES) {
    const ar = texts[`docs/ar/${name}`]
    const fr = texts[`docs/fr/${name}`]
    if (ar === undefined || fr === undefined) continue
    const [ha, hf] = [headings(ar).length, headings(fr).length]
    if (ha !== hf) add(`docs/ar|fr/${name}`, `heading count differs (ar ${ha}, fr ${hf})`)
  }

  const qName = "11-questionnaire.md"
  const qa = texts[`docs/ar/${qName}`]
  const qf = texts[`docs/fr/${qName}`]
  for (const lang of LANGS) {
    const text = texts[`docs/${lang}/${qName}`]
    if (text === undefined) continue
    for (const section of sections(text)) {
      for (const q of section.questions) {
        const problem = bindingIssue(q)
        if (problem) add(`docs/${lang}/${qName}`, `${problem}: ${q}`)
      }
    }
  }
  if (qa !== undefined && qf !== undefined) {
    const [sa, sf] = [sections(qa), sections(qf)]
    sa.forEach((section, i) => {
      const other = sf[i]
      const count = other ? other.questions.length : 0
      if (section.questions.length !== count) {
        add(
          `docs/ar|fr/${qName}`,
          `section "${section.heading}" has ${section.questions.length} questions in ar, ${count} in fr`
        )
      }
    })
  }

  for (const lang of LANGS) {
    const rel = `docs/${lang}/04-data-model.md`
    const text = texts[rel]
    if (text !== undefined && !/^```mermaid\s*$/m.test(text)) add(rel, "no ```mermaid block")
  }

  const readme = await readText(join(rootDir, "docs", "README.md"))
  if (readme === null) add("docs/README.md", "missing")
  else {
    for (const lang of LANGS) {
      for (const name of DOC_FILES) {
        if (!readme.includes(`(${lang}/${name})`)) add("docs/README.md", `no link to ${lang}/${name}`)
      }
    }
  }

  return issues
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const root = resolve(process.argv[2] ?? process.cwd())
  const issues = await checkDocs(root)
  if (issues.length) {
    for (const { file, message } of issues) console.error(`${file}: ${message}`)
    console.error(`\n${issues.length} issue(s)`)
    process.exit(1)
  }
  console.log(`docs OK (${DOC_FILES.length * LANGS.length} files)`)
}
