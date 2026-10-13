import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

import { checkDocs, DOC_FILES } from "./check-docs.mjs"

function doc(lang, title, body = "") {
  return `---\ntitle: ${title}\nlang: ${lang}\n---\n\n## ${title}\n\n${body}`
}

const QUESTIONNAIRE_BODY = (lang) =>
  [
    `## ${lang === "ar" ? "معلومات عامة" : "Informations générales"}`,
    "",
    "1. Q one `→ tenant:name`",
    "2. Q two `→ note`",
    "",
  ].join("\n")

function validTree() {
  const files = {}
  const links = []
  for (const lang of ["ar", "fr"]) {
    for (const name of DOC_FILES) {
      let content = doc(lang, name)
      if (name === "04-data-model.md") content += "```mermaid\nerDiagram\n```\n"
      if (name === "11-questionnaire.md") {
        content = `---\ntitle: q\nlang: ${lang}\n---\n\nintro\n\n${QUESTIONNAIRE_BODY(lang)}`
      }
      files[`docs/${lang}/${name}`] = content
      links.push(`- [${name}](${lang}/${name})`)
    }
  }
  files["docs/README.md"] = `# Docs\n\n${links.join("\n")}\n`
  return files
}

async function makeFixture(overrides = {}, transform = (s) => s) {
  const root = await mkdtemp(join(tmpdir(), "docs fixture "))
  const files = { ...validTree(), ...overrides }
  for (const [rel, content] of Object.entries(files)) {
    if (content === null) continue
    const path = join(root, rel)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, transform(content), "utf8")
  }
  return root
}

async function issuesFor(overrides, transform) {
  const root = await makeFixture(overrides, transform)
  try {
    return await checkDocs(root)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

test("valid tree has no issues", async () => {
  assert.deepEqual(await issuesFor({}), [])
})

test("missing fr mirror", async () => {
  const issues = await issuesFor({ "docs/fr/03-architecture.md": null })
  assert.ok(
    issues.some(
      (i) => i.file === "docs/fr/03-architecture.md" && i.message.includes("missing")
    ),
    JSON.stringify(issues)
  )
})

test("unexpected file", async () => {
  const issues = await issuesFor({ "docs/ar/99-extra.md": doc("ar", "x") })
  assert.ok(
    issues.some(
      (i) => i.file === "docs/ar/99-extra.md" && i.message.includes("unexpected file")
    ),
    JSON.stringify(issues)
  )
})

test("lang mismatch", async () => {
  const issues = await issuesFor({
    "docs/fr/00-overview.md": doc("ar", "overview"),
  })
  assert.ok(
    issues.some((i) => i.file === "docs/fr/00-overview.md" && i.message.includes("lang")),
    JSON.stringify(issues)
  )
})

test("heading count mismatch", async () => {
  const issues = await issuesFor({
    "docs/ar/02-functional-spec.md": doc("ar", "f", "## extra\n"),
  })
  assert.ok(
    issues.some((i) => i.file.endsWith("02-functional-spec.md") && i.message.includes("heading")),
    JSON.stringify(issues)
  )
})

test("reports questionnaire count mismatch per section", async () => {
  const issues = await issuesFor({
    "docs/ar/11-questionnaire.md":
      "---\ntitle: q\nlang: ar\n---\n\n## معلومات عامة\n\n1. a `→ note`\n2. b `→ note`\n3. c `→ note`\n",
  })
  assert.ok(
    issues.some((i) => i.message.includes("معلومات عامة")),
    JSON.stringify(issues)
  )
})

test("question without binding", async () => {
  const issues = await issuesFor({
    "docs/fr/11-questionnaire.md":
      "---\ntitle: q\nlang: fr\n---\n\n## Informations générales\n\n1. Q one `→ tenant:name`\n2. Q two\n",
  })
  assert.ok(
    issues.some((i) => i.file === "docs/fr/11-questionnaire.md" && i.message.includes("binding")),
    JSON.stringify(issues)
  )
})

test("note with target is invalid", async () => {
  const issues = await issuesFor({
    "docs/fr/11-questionnaire.md":
      "---\ntitle: q\nlang: fr\n---\n\n## Informations générales\n\n1. Q one `→ tenant:name`\n2. Q two `→ note:x`\n",
  })
  assert.ok(
    issues.some((i) => i.file === "docs/fr/11-questionnaire.md" && i.message.includes("binding")),
    JSON.stringify(issues)
  )
})

test("missing mermaid", async () => {
  const issues = await issuesFor({ "docs/ar/04-data-model.md": doc("ar", "data") })
  assert.ok(
    issues.some((i) => i.file === "docs/ar/04-data-model.md" && i.message.includes("mermaid")),
    JSON.stringify(issues)
  )
})

test("README missing link", async () => {
  const readme = validTree()["docs/README.md"].replace("(fr/13-roadmap.md)", "")
  const issues = await issuesFor({ "docs/README.md": readme })
  assert.ok(
    issues.some((i) => i.file === "docs/README.md" && i.message.includes("fr/13-roadmap.md")),
    JSON.stringify(issues)
  )
})

test("handles CRLF files", async () => {
  assert.deepEqual(await issuesFor({}, (s) => s.replace(/\n/g, "\r\n")), [])
})

test("handles BOM", async () => {
  assert.deepEqual(await issuesFor({}, (s) => String.fromCharCode(0xfeff) + s), [])
})
