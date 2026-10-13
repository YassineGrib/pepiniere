import { readFile, writeFile, mkdir } from "node:fs/promises"
import { resolve, dirname } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

import { CATALOGS } from "../packages/domain/src/catalogs/registry.ts"
import { POLICY_DEFINITIONS } from "../packages/domain/src/policies.ts"
import { ar as arMessages } from "../packages/i18n/src/messages/ar.ts"
import { fr as frMessages } from "../packages/i18n/src/messages/fr.ts"

function normalizeText(text) {
  if (!text) return ""
  const noBom = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  return noBom.replace(/\r\n/g, "\n")
}

function parseFrontMatter(text) {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(text)
  if (!match) return {}
  const fields = {}
  for (const line of match[1].split("\n")) {
    const [key, ...rest] = line.split(":")
    if (key) fields[key.trim()] = rest.join(":").trim()
  }
  return fields
}

/** Lines outside fenced code blocks. */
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

/**
 * Parses markdown into raw sections and subsections:
 * {
 *   title: string,
 *   sections: [
 *     {
 *       title: string,
 *       items: [
 *         { type: "question", n: number, tag: string, label: string },
 *         { type: "subsection", heading: string, questions: [{ n, tag, label }] }
 *       ]
 *     }
 *   ]
 * }
 */
export function parseQuestionnaireDoc(text) {
  const norm = normalizeText(text)
  const fm = parseFrontMatter(norm)

  const lines = proseLines(norm)
  let docTitle = fm.title ?? ""

  const sections = []
  let currentSection = null
  let currentSub = null

  for (const line of lines) {
    if (!docTitle && line.startsWith("# ")) {
      docTitle = line.slice(2).trim()
    } else if (line.startsWith("## ")) {
      // Strip markdown heading and optional leading section numbering (e.g. "1. ")
      const title = line.replace(/^##\s+(?:\d+\.\s+)?/, "").trim()
      currentSection = {
        title,
        items: [],
      }
      sections.push(currentSection)
      currentSub = null
    } else if (line.startsWith("### ") && currentSection) {
      currentSub = {
        type: "subsection",
        heading: line.replace(/^###\s+/, "").trim(),
        questions: [],
      }
      currentSection.items.push(currentSub)
    } else if (/^\d+\.\s/.test(line) && currentSection) {
      const match = line.match(/^(\d+)\.\s+(.*)$/)
      if (!match) continue
      const n = parseInt(match[1], 10)
      const rest = match[2].trim()
      const tagMatch = rest.match(/`→\s*([^`]+)`/)
      if (!tagMatch) {
        throw new Error(`Question "${line}" has no binding tag`)
      }
      const tag = tagMatch[1].trim()
      const label = rest.replace(/`→\s*[^`]+`/, "").trim()
      const q = { n, tag, label }

      if (currentSub) {
        currentSub.questions.push(q)
      } else {
        currentSection.items.push({ type: "question", ...q })
      }
    }
  }

  return { title: docTitle, sections }
}

function getPolicyMsg(msgObj, key) {
  if (!msgObj) return null
  const base = msgObj.settings?.policies ?? msgObj.policies ?? msgObj
  if (base[key]) return base[key]
  const parts = key.split(".")
  let cur = base
  for (const p of parts) {
    if (!cur || typeof cur !== "object") return null
    cur = cur[p]
  }
  return cur
}

export function resolvePolicyKind(k, policies, messages) {
  const def = policies?.[k]

  // Boolean policy
  if (def?.kind === "boolean" || typeof def?.default === "boolean") {
    return { type: "boolean", options: null }
  }

  // Number policy
  if (def?.kind === "number" || typeof def?.default === "number") {
    return { type: "number", options: null }
  }

  // Enum / Choice
  const msgFr = getPolicyMsg(messages?.fr, k)
  const msgAr = getPolicyMsg(messages?.ar, k)

  let allowedValues = null
  if (Array.isArray(def?.options)) {
    allowedValues = def.options
  } else if (Array.isArray(def?.values)) {
    allowedValues = def.values
  } else if (msgFr?.options && typeof msgFr.options === "object") {
    allowedValues = Object.keys(msgFr.options)
  } else if (msgAr?.options && typeof msgAr.options === "object") {
    allowedValues = Object.keys(msgAr.options)
  }

  if (allowedValues && allowedValues.length > 0) {
    const options = allowedValues.map((val) => {
      const vStr = String(val)
      return {
        value: vStr,
        labelAr: msgAr?.options?.[val] ?? msgAr?.options?.[vStr] ?? vStr,
        labelFr: msgFr?.options?.[val] ?? msgFr?.options?.[vStr] ?? vStr,
      }
    })
    return { type: "choice", options }
  }

  if (def?.kind === "choice" || def?.kind === "enum") {
    return { type: "choice", options: [] }
  }

  return { type: "long_text", options: null }
}

const WAGE_GRID_TASKS = [
  "sieving",
  "mixing",
  "filling",
  "sowing",
  "irrigation",
  "sorting",
]
const WAGE_GRID_BASES = [
  "per_ton",
  "per_bag",
  "per_hour",
  "per_day",
  "per_task",
  "per_seedling",
]

function isWageGridSubsection(sub) {
  if (!sub.questions || sub.questions.length === 0) return false
  return sub.questions.every((q) => q.tag === "catalog:wage_rules.task")
}

function buildWageGridQuestion(secPos, itemFr, itemAr, messages, qPos) {
  const taskOptions = WAGE_GRID_TASKS.map((t) => ({
    value: t,
    labelAr: messages?.ar?.catalogs?.wage_rules?.options?.task?.[t] ?? t,
    labelFr: messages?.fr?.catalogs?.wage_rules?.options?.task?.[t] ?? t,
  }))

  const basisOptions = WAGE_GRID_BASES.map((b) => ({
    value: b,
    labelAr: messages?.ar?.catalogs?.wage_rules?.options?.basis?.[b] ?? b,
    labelFr: messages?.fr?.catalogs?.wage_rules?.options?.basis?.[b] ?? b,
  }))

  const payOnValues = ["produced", "accepted"]
  const payOnOptions = payOnValues.map((val) => ({
    value: val,
    labelAr: messages?.ar?.catalogs?.wage_rules?.options?.payOn?.[val] ?? val,
    labelFr: messages?.fr?.catalogs?.wage_rules?.options?.payOn?.[val] ?? val,
  }))

  const columns = [
    {
      key: "task",
      type: "choice",
      labelAr: messages?.ar?.catalogs?.wage_rules?.fields?.task ?? "المهمة",
      labelFr: messages?.fr?.catalogs?.wage_rules?.fields?.task ?? "Tâche",
      options: taskOptions,
    },
    {
      key: "basis",
      type: "choice",
      labelAr: messages?.ar?.catalogs?.wage_rules?.fields?.basis ?? "أساس الدفع",
      labelFr: messages?.fr?.catalogs?.wage_rules?.fields?.basis ?? "Base de paiement",
      options: basisOptions,
    },
    {
      key: "rate",
      type: "number",
      labelAr: messages?.ar?.catalogs?.wage_rules?.fields?.rate ?? "السعر (دج)",
      labelFr: messages?.fr?.catalogs?.wage_rules?.fields?.rate ?? "Tarif (DA)",
    },
    {
      key: "pay_on",
      type: "choice",
      labelAr: messages?.ar?.catalogs?.wage_rules?.fields?.payOn ?? "الدفع عند",
      labelFr: messages?.fr?.catalogs?.wage_rules?.fields?.payOn ?? "Payer sur",
      options: payOnOptions,
    },
    {
      key: "daily_target",
      type: "number",
      labelAr: messages?.ar?.catalogs?.wage_rules?.fields?.dailyTarget ?? "الهدف اليومي",
      labelFr: messages?.fr?.catalogs?.wage_rules?.fields?.dailyTarget ?? "Objectif journalier",
    },
  ]

  return {
    key: `s${secPos}_wage_rules`,
    type: "repeater",
    labelAr: itemAr.heading,
    labelFr: itemFr.heading,
    helpAr: null,
    helpFr: null,
    required: false,
    unit: null,
    options: null,
    columns,
    binding: {
      target: "catalog",
      catalog: "wage_rules",
      mode: "rows",
      fieldMap: {
        task: "task",
        basis: "basis",
        rate: "rate",
        pay_on: "payOn",
        daily_target: "dailyTarget",
      },
    },
    position: qPos,
  }
}

function findRepeaterCatalog(sub, secPos, usedKeys) {
  if (!sub.questions || sub.questions.length === 0) return null

  const counts = new Map()
  const firstSeen = new Map()

  for (let i = 0; i < sub.questions.length; i++) {
    const q = sub.questions[i]
    if (q.tag.startsWith("catalog:")) {
      const ref = q.tag.slice("catalog:".length)
      if (ref.includes(".")) {
        const dotIdx = ref.indexOf(".")
        const cat = ref.slice(0, dotIdx)
        const field = ref.slice(dotIdx + 1)
        if (cat && field) {
          counts.set(cat, (counts.get(cat) ?? 0) + 1)
          if (!firstSeen.has(cat)) {
            firstSeen.set(cat, i)
          }
        }
      }
    }
  }

  if (counts.size === 0) return null

  let bestCat = null
  let maxCount = 0

  for (const [cat, count] of counts.entries()) {
    if (count > maxCount) {
      maxCount = count
      bestCat = cat
    } else if (count === maxCount) {
      if (bestCat === null || firstSeen.get(cat) < firstSeen.get(bestCat)) {
        bestCat = cat
      }
    }
  }

  if (maxCount < 3) return null

  const repKey = `s${secPos}_${bestCat}`
  if (usedKeys && usedKeys.has(repKey)) return null

  const seenFields = new Set()
  for (const q of sub.questions) {
    if (q.tag.startsWith(`catalog:${bestCat}.`)) {
      const field = q.tag.slice(`catalog:${bestCat}.`.length)
      if (!field || field.includes(".") || seenFields.has(field)) {
        return null
      }
      seenFields.add(field)
    }
  }

  return bestCat
}

function fieldToSnakeCase(field) {
  return field
    .replace(/\./g, "_")
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
}

const BOOLEAN_CATALOG_FIELDS = new Set([
  "reusable",
  "tracksLots",
  "tracksExpiry",
])

const NUMERIC_CATALOG_FIELDS = new Set([
  // sachet_types
  "lengthCm",
  "widthCm",
  "thicknessMicron",
  "fillWeightKg",
  "emptyWeightG",
  "drainHoles",
  "unitPriceDzd",
  // materials
  "minStock",
  // soil_recipes
  "expectedLossPct",
  "items.quantityKg",
  // seed_profiles
  "seedsPerKg",
  "expectedGerminationPct",
  "seedsPerSachet",
  "pretreatmentCost",
  "germinationDays",
  // wage_rules
  "rate",
  "dailyTarget",
  "minDaily",
  // care_programs
  "steps.startDay",
  "steps.endDay",
  "steps.everyDays",
  "steps.quantity",
  // quality_criteria
  "minAgeDays",
  "minHeightCm",
  "minStemMm",
  "hardeningDays",
  // treatment_protocols
  "dose",
  "safetyIntervalDays",
  // price_lists
  "ageMonths",
  "unitPrice",
])

function resolveCatalogColumnType(field) {
  if (BOOLEAN_CATALOG_FIELDS.has(field)) return "boolean"
  if (NUMERIC_CATALOG_FIELDS.has(field)) return "number"
  return "text"
}

function parseBindingAndType(tag, policies, messages) {
  if (tag.startsWith("policy:")) {
    const k = tag.slice("policy:".length)
    const policyKind = resolvePolicyKind(k, policies, messages)
    return {
      type: policyKind.type,
      binding: { target: "policy", key: k },
      options: policyKind.options,
    }
  }

  if (tag.startsWith("tenant:")) {
    const f = tag.slice("tenant:".length)
    return {
      type: f === "area" ? "number" : "text",
      binding: { target: "tenant", field: f },
      options: null,
    }
  }

  if (tag.startsWith("catalog:")) {
    const ref = tag.slice("catalog:".length)
    if (ref.includes(".")) {
      const dotIdx = ref.indexOf(".")
      const t = ref.slice(0, dotIdx)
      const f = ref.slice(dotIdx + 1)
      return {
        type: "long_text",
        binding: { target: "catalog", catalog: t, mode: "values", field: f },
        options: null,
      }
    }
    return {
      type: "long_text",
      binding: null,
      options: null,
    }
  }

  if (tag === "note") {
    return {
      type: "long_text",
      binding: null,
      options: null,
    }
  }

  throw new Error(`Unknown binding tag: "${tag}"`)
}

export function buildSeed({
  frText,
  arText,
  policies = POLICY_DEFINITIONS,
  messages = { ar: arMessages, fr: frMessages },
} = {}) {
  const parsedFr = parseQuestionnaireDoc(frText)
  const parsedAr = parseQuestionnaireDoc(arText)

  if (parsedFr.sections.length !== parsedAr.sections.length) {
    throw new Error(
      `Questionnaire parity error: section count mismatch (fr: ${parsedFr.sections.length}, ar: ${parsedAr.sections.length})`
    )
  }

  const sections = []
  const usedQuestionKeys = new Set()

  let secPos = 1

  for (let sIdx = 0; sIdx < parsedFr.sections.length; sIdx++) {
    const rawSecNum = sIdx + 1
    const secFr = parsedFr.sections[sIdx]
    const secAr = parsedAr.sections[sIdx]

    // Flatten questions to check overall counts and parity within section
    const flatFr = []
    const flatAr = []
    for (const item of secFr.items) {
      if (item.type === "question") flatFr.push(item)
      else if (item.type === "subsection") flatFr.push(...item.questions)
    }
    for (const item of secAr.items) {
      if (item.type === "question") flatAr.push(item)
      else if (item.type === "subsection") flatAr.push(...item.questions)
    }

    if (flatFr.length !== flatAr.length) {
      throw new Error(
        `Questionnaire parity error: section ${rawSecNum} question count mismatch (fr: ${flatFr.length}, ar: ${flatAr.length})`
      )
    }

    // Skip narrative-only section with no numbered questions (ruling: Section 15 skipped)
    if (flatFr.length === 0) {
      continue
    }

    const currentSecPos = secPos++

    for (let qIdx = 0; qIdx < flatFr.length; qIdx++) {
      const qFr = flatFr[qIdx]
      const qAr = flatAr[qIdx]
      if (qFr.n !== qAr.n) {
        throw new Error(
          `Questionnaire parity error: section ${currentSecPos} question number mismatch at index ${qIdx + 1} (fr: ${qFr.n}, ar: ${qAr.n})`
        )
      }
      if (qFr.tag !== qAr.tag) {
        throw new Error(
          `Questionnaire parity error: section ${currentSecPos} question ${qFr.n} tag mismatch (fr: "${qFr.tag}", ar: "${qAr.tag}")`
        )
      }
    }

    if (secFr.items.length !== secAr.items.length) {
      throw new Error(
        `Questionnaire parity error: section ${currentSecPos} structure mismatch (fr items: ${secFr.items.length}, ar items: ${secAr.items.length})`
      )
    }

    const questions = []
    let qPos = 1

    for (let iIdx = 0; iIdx < secFr.items.length; iIdx++) {
      const itemFr = secFr.items[iIdx]
      const itemAr = secAr.items[iIdx]

      if (itemFr.type !== itemAr.type) {
        throw new Error(
          `Questionnaire parity error: section ${currentSecPos} item ${iIdx + 1} type mismatch (fr: ${itemFr.type}, ar: ${itemAr.type})`
        )
      }

      if (itemFr.type === "subsection") {
        if (itemFr.questions.length !== itemAr.questions.length) {
          throw new Error(
            `Questionnaire parity error: section ${currentSecPos} subsection question count mismatch (fr: ${itemFr.questions.length}, ar: ${itemAr.questions.length})`
          )
        }

        // 1. Check wage rules override
        const isWageFr = isWageGridSubsection(itemFr)
        const isWageAr = isWageGridSubsection(itemAr)

        if (isWageFr !== isWageAr) {
          throw new Error(
            `Questionnaire parity error: section ${currentSecPos} wage grid override mismatch (fr: ${isWageFr}, ar: ${isWageAr})`
          )
        }

        if (isWageFr) {
          const wageQ = buildWageGridQuestion(currentSecPos, itemFr, itemAr, messages, qPos++)
          usedQuestionKeys.add(wageQ.key)
          questions.push(wageQ)
          continue
        }

        // 2. Generic repeater grouping rule
        const repFr = findRepeaterCatalog(itemFr, currentSecPos, usedQuestionKeys)
        const repAr = findRepeaterCatalog(itemAr, currentSecPos, usedQuestionKeys)

        if (repFr !== repAr) {
          throw new Error(
            `Questionnaire parity error: section ${currentSecPos} repeater mismatch (fr: ${repFr}, ar: ${repAr})`
          )
        }

        if (repFr) {
          const t = repFr
          const columns = []
          const fieldMap = {}

          for (let colIdx = 0; colIdx < itemFr.questions.length; colIdx++) {
            const cFr = itemFr.questions[colIdx]
            const cAr = itemAr.questions[colIdx]

            let colKey
            let colType = "text"
            let options = null
            if (cFr.tag.startsWith(`catalog:${t}.`)) {
              const field = cFr.tag.slice(`catalog:${t}.`.length)
              colKey = fieldToSnakeCase(field)
              fieldMap[colKey] = field

              const fieldSpec = CATALOGS[t]?.fields?.find((f) => f.name === field)
              if (fieldSpec?.kind === "enum" && Array.isArray(fieldSpec.options)) {
                colType = "choice"
                options = fieldSpec.options.map((optVal) => ({
                  value: optVal,
                  labelAr: messages?.ar?.catalogs?.[t]?.options?.[field]?.[optVal] ?? optVal,
                  labelFr: messages?.fr?.catalogs?.[t]?.options?.[field]?.[optVal] ?? optVal,
                }))
              } else {
                colType = resolveCatalogColumnType(field)
              }
            } else {
              colKey = `q${cFr.n}`
              colType = "text"
            }

            const colDef = {
              key: colKey,
              type: colType,
              labelAr: cAr.label,
              labelFr: cFr.label,
            }
            if (options) {
              colDef.options = options
            }
            columns.push(colDef)
          }

          if (t === "sachet_types") {
            const hasName =
              columns.some((c) => c.key === "name") ||
              Object.values(fieldMap).includes("name")
            if (!hasName) {
              const nameLabelAr =
                messages?.ar?.settings?.sachetTypes?.fields?.name ?? "الاسم"
              const nameLabelFr =
                messages?.fr?.settings?.sachetTypes?.fields?.name ?? "Nom"
              columns.push({
                key: "name",
                type: "text",
                labelAr: nameLabelAr,
                labelFr: nameLabelFr,
              })
              fieldMap.name = "name"
            }
          }

          const repKey = `s${currentSecPos}_${t}`
          usedQuestionKeys.add(repKey)

          questions.push({
            key: repKey,
            type: "repeater",
            labelAr: itemAr.heading,
            labelFr: itemFr.heading,
            helpAr: null,
            helpFr: null,
            required: false,
            unit: null,
            options: null,
            columns,
            binding: {
              target: "catalog",
              catalog: t,
              mode: "rows",
              fieldMap,
            },
            position: qPos++,
          })
        } else {
          for (let qIdx = 0; qIdx < itemFr.questions.length; qIdx++) {
            const qFr = itemFr.questions[qIdx]
            const qAr = itemAr.questions[qIdx]
            const parsed = parseBindingAndType(qFr.tag, policies, messages)
            const qKey = `s${currentSecPos}_q${qFr.n}`
            usedQuestionKeys.add(qKey)

            questions.push({
              key: qKey,
              type: parsed.type,
              labelAr: qAr.label,
              labelFr: qFr.label,
              helpAr: null,
              helpFr: null,
              required: false,
              unit: null,
              options: parsed.options,
              columns: null,
              binding: parsed.binding,
              position: qPos++,
            })
          }
        }
      } else {
        const parsed = parseBindingAndType(itemFr.tag, policies, messages)
        const qKey = `s${currentSecPos}_q${itemFr.n}`
        usedQuestionKeys.add(qKey)

        questions.push({
          key: qKey,
          type: parsed.type,
          labelAr: itemAr.label,
          labelFr: itemFr.label,
          helpAr: null,
          helpFr: null,
          required: false,
          unit: null,
          options: parsed.options,
          columns: null,
          binding: parsed.binding,
          position: qPos++,
        })
      }
    }

    sections.push({
      position: currentSecPos,
      titleAr: secAr.title,
      titleFr: secFr.title,
      questions,
    })
  }

  return {
    version: 1,
    titleAr: parsedAr.title,
    titleFr: parsedFr.title,
    sections,
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const root = resolve(process.argv[2] ?? fileURLToPath(new URL("..", import.meta.url)))
  const frPath = resolve(root, "docs/fr/11-questionnaire.md")
  const arPath = resolve(root, "docs/ar/11-questionnaire.md")

  const [frText, arText] = await Promise.all([
    readFile(frPath, "utf8"),
    readFile(arPath, "utf8"),
  ])

  const seed = buildSeed({
    frText,
    arText,
    policies: POLICY_DEFINITIONS,
    messages: { ar: arMessages, fr: frMessages },
  })

  const targetDir = resolve(root, "packages/db/src/questionnaire")
  await mkdir(targetDir, { recursive: true })
  const targetFile = resolve(targetDir, "seed-v1.json")
  await writeFile(targetFile, JSON.stringify(seed, null, 2) + "\n", "utf8")
  console.log(`Wrote ${targetFile} (version ${seed.version}, ${seed.sections.length} sections)`)
}
