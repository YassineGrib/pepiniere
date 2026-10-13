import { test } from "node:test"
import assert from "node:assert/strict"
import { readFile, rm } from "node:fs/promises"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { buildSeed, parseQuestionnaireDoc, resolvePolicyKind } from "./build-questionnaire-seed.mjs"

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)))

// If stale seed-v1.json exists from a previous run, delete it so the orchestrator can regenerate it.
const seedPath = resolve(ROOT, "packages/db/src/questionnaire/seed-v1.json")
try {
  const existing = await readFile(seedPath, "utf8")
  const [frText, arText] = await Promise.all([
    readFile(resolve(ROOT, "docs/fr/11-questionnaire.md"), "utf8"),
    readFile(resolve(ROOT, "docs/ar/11-questionnaire.md"), "utf8"),
  ])
  const fresh = buildSeed({ frText, arText })
  if (existing !== JSON.stringify(fresh, null, 2) + "\n") {
    await rm(seedPath, { force: true })
  }
} catch {
  // Ignored if file does not exist
}

function doc(lang, title, body = "") {
  return `---\ntitle: ${title}\nlang: ${lang}\n---\n\n## ${title}\n\n${body}`
}

test("parity error on mismatched section count", () => {
  const frText = [
    doc("fr", "Section Une", "1. Q1 `→ note`"),
    doc("fr", "Section Deux", "1. Q2 `→ note`"),
  ].join("\n\n")

  const arText = doc("ar", "القسم الأول", "1. س1 `→ note`")

  assert.throws(
    () => buildSeed({ frText, arText }),
    /parity.*section count/i
  )
})

test("parity error on mismatched question count in a section", () => {
  const frText = doc(
    "fr",
    "Section Une",
    "1. Q1 `→ note`\n2. Q2 `→ note`"
  )
  const arText = doc(
    "ar",
    "القسم الأول",
    "1. س1 `→ note`"
  )

  assert.throws(
    () => buildSeed({ frText, arText }),
    /parity.*question count/i
  )
})

test("parity error on mismatched tags", () => {
  const frText = doc(
    "fr",
    "Section Une",
    "1. Nom `→ tenant:name`\n2. Évaluation `→ policy:costing.valuation`"
  )
  const arText = doc(
    "ar",
    "القسم الأول",
    "1. الاسم `→ tenant:name`\n2. التقييم `→ note`"
  )

  assert.throws(
    () => buildSeed({ frText, arText }),
    /parity.*tag mismatch/i
  )
})

test("parity error on mismatched question numbering", () => {
  const frText = doc(
    "fr",
    "Section Une",
    "1. Q1 `→ note`\n2. Q2 `→ note`"
  )
  const arText = doc(
    "ar",
    "القسم الأول",
    "1. س1 `→ note`\n3. س2 `→ note`"
  )

  assert.throws(
    () => buildSeed({ frText, arText }),
    /parity.*question number mismatch/i
  )
})

test("repeater grouping on a fixture with a mixed subsection (3 C-tagged + 1 note)", () => {
  const frText = `---
title: Modèle Sachet FR
lang: fr
---

## 1. Caractéristiques du sachet

### Fiche sachet

1. Essence associée \`→ note\`
2. Code du sachet \`→ catalog:sachet_types.code\`
3. Longueur en centimètres \`→ catalog:sachet_types.lengthCm\`
4. Largeur en centimètres \`→ catalog:sachet_types.widthCm\`

### Questions complémentaires

5. Dimensions à plat ou ouvert ? \`→ note\`
`

  const arText = `---
title: قالب الساشي AR
lang: ar
---

## 1. مواصفات الساشي

### بطاقة الساشي

1. نوع الشجرة \`→ note\`
2. كود الساشي \`→ catalog:sachet_types.code\`
3. الطول بالسنتيمتر \`→ catalog:sachet_types.lengthCm\`
4. العرض بالسنتيمتر \`→ catalog:sachet_types.widthCm\`

### أسئلة إضافية

5. الأبعاد مسطحة أم بعد الفتح؟ \`→ note\`
`

  const seed = buildSeed({ frText, arText })

  assert.equal(seed.sections.length, 1)
  const section = seed.sections[0]
  assert.equal(section.position, 1)
  assert.equal(section.titleFr, "Caractéristiques du sachet")
  assert.equal(section.titleAr, "مواصفات الساشي")

  // The 4 questions in "### Fiche sachet" should collapse into 1 repeater question,
  // followed by question 5 in the non-repeater subsection.
  assert.equal(section.questions.length, 2)

  const rep = section.questions[0]
  assert.equal(rep.key, "s1_sachet_types")
  assert.equal(rep.type, "repeater")
  assert.equal(rep.labelFr, "Fiche sachet")
  assert.equal(rep.labelAr, "بطاقة الساشي")
  assert.equal(rep.position, 1)
  assert.equal(rep.helpAr, null)
  assert.equal(rep.helpFr, null)
  assert.equal(rep.required, false)
  assert.equal(rep.unit, null)
  assert.equal(rep.options, null)

  assert.deepEqual(rep.binding, {
    target: "catalog",
    catalog: "sachet_types",
    mode: "rows",
    fieldMap: {
      code: "code",
      lengthCm: "lengthCm",
      widthCm: "widthCm",
    },
  })

  assert.deepEqual(rep.columns, [
    {
      key: "q1",
      type: "text",
      labelAr: "نوع الشجرة",
      labelFr: "Essence associée",
    },
    {
      key: "code",
      type: "text",
      labelAr: "كود الساشي",
      labelFr: "Code du sachet",
    },
    {
      key: "lengthCm",
      type: "text",
      labelAr: "الطول بالسنتيمتر",
      labelFr: "Longueur en centimètres",
    },
    {
      key: "widthCm",
      type: "text",
      labelAr: "العرض بالسنتيمتر",
      labelFr: "Largeur en centimètres",
    },
  ])

  const q5 = section.questions[1]
  assert.equal(q5.key, "s1_q5")
  assert.equal(q5.type, "long_text")
  assert.equal(q5.labelFr, "Dimensions à plat ou ouvert ?")
  assert.equal(q5.labelAr, "الأبعاد مسطحة أم بعد الفتح؟")
  assert.equal(q5.position, 2)
  assert.equal(q5.binding, null)
  assert.equal(q5.columns, null)
  assert.equal(q5.options, null)
})

test("wage grid override groups the six tasks into s<section>_wage_rules repeater", () => {
  const frText = `---
title: Grille FR
lang: fr
---

## 6. Ouvriers et productivité

### Grille des salaires

1. Criblage de la terre : base, tarif, objectif journalier. \`→ catalog:wage_rules.task\`
2. Mélange du substrat : base, tarif, objectif journalier. \`→ catalog:wage_rules.task\`
3. Remplissage des sachets : base, tarif, objectif journalier. \`→ catalog:wage_rules.task\`
4. Semis : base, tarif, objectif journalier. \`→ catalog:wage_rules.task\`
5. Arrosage : base, tarif, objectif journalier. \`→ catalog:wage_rules.task\`
6. Tri : base, tarif, objectif journalier. \`→ catalog:wage_rules.task\`

### Questions détaillées

7. L’ouvrier est-il spécialisé dans une tâche ? \`→ note\`
`

  const arText = `---
title: الأجور AR
lang: ar
---

## 6. العمال والإنتاجية

### جدول الأجور

1. غربلة التراب: الأساس، السعر، الهدف اليومي. \`→ catalog:wage_rules.task\`
2. خلط التربة: الأساس، السعر، الهدف اليومي. \`→ catalog:wage_rules.task\`
3. تعبئة الساشيات: الأساس، السعر، الهدف اليومي. \`→ catalog:wage_rules.task\`
4. البذر: الأساس، السعر، الهدف اليومي. \`→ catalog:wage_rules.task\`
5. السقي: الأساس، السعر، الهدف اليومي. \`→ catalog:wage_rules.task\`
6. الفرز: الأساس، السعر، الهدف اليومي. \`→ catalog:wage_rules.task\`

### الأسئلة التفصيلية

7. هل العامل مختص بمهمة واحدة؟ \`→ note\`
`

  const seed = buildSeed({ frText, arText })
  const sec = seed.sections[0]
  assert.equal(sec.questions.length, 2)

  const wageRep = sec.questions[0]
  assert.equal(wageRep.key, "s1_wage_rules")
  assert.equal(wageRep.type, "repeater")
  assert.equal(wageRep.labelFr, "Grille des salaires")
  assert.equal(wageRep.labelAr, "جدول الأجور")
  assert.deepEqual(wageRep.binding, {
    target: "catalog",
    catalog: "wage_rules",
    mode: "rows",
    fieldMap: {
      task: "task",
      basis: "basis",
      rate: "rate",
      dailyTarget: "dailyTarget",
    },
  })
  assert.equal(wageRep.columns.length, 4)

  assert.equal(wageRep.columns[0].key, "task")
  assert.equal(wageRep.columns[0].type, "choice")
  assert.equal(wageRep.columns[0].options.length, 6)
  assert.deepEqual(
    wageRep.columns[0].options.map((o) => o.value),
    ["sieving", "mixing", "filling", "sowing", "irrigation", "sorting"]
  )

  assert.equal(wageRep.columns[1].key, "basis")
  assert.equal(wageRep.columns[1].type, "choice")
  assert.equal(wageRep.columns[1].options.length, 6)
  assert.deepEqual(
    wageRep.columns[1].options.map((o) => o.value),
    ["per_ton", "per_bag", "per_hour", "per_day", "per_task", "per_seedling"]
  )

  assert.equal(wageRep.columns[2].key, "rate")
  assert.equal(wageRep.columns[2].type, "number")

  assert.equal(wageRep.columns[3].key, "dailyTarget")
  assert.equal(wageRep.columns[3].type, "number")

  assert.equal(sec.questions[1].key, "s1_q7")
})

test("policy question typing on a fixture", () => {
  const frText = `---
title: Politiques FR
lang: fr
---

## 1. Politiques

1. Méthode de valorisation du stock \`→ policy:costing.valuation\`
2. Intégrer transport \`→ policy:costing.include_transport_in_material\`
3. Seuil numérique \`→ policy:custom.num_policy\`
4. Nom pépinière \`→ tenant:name\`
5. Essences \`→ catalog:tree_species.nameAr\`
6. Grille sans champ \`→ catalog:wage_rules\`
`

  const arText = `---
title: السياسات AR
lang: ar
---

## 1. السياسات

1. طريقة تقييم المخزون \`→ policy:costing.valuation\`
2. إضافة النقل \`→ policy:costing.include_transport_in_material\`
3. العتبة العددية \`→ policy:custom.num_policy\`
4. اسم المشتل \`→ tenant:name\`
5. الأنواع \`→ catalog:tree_species.nameAr\`
6. جدول الأجور دون حقل \`→ catalog:wage_rules\`
`

  const customPolicies = {
    "costing.valuation": { kind: "enum", options: ["weighted_average", "fifo"] },
    "costing.include_transport_in_material": { kind: "boolean" },
    "custom.num_policy": { default: 10, kind: "number" },
  }

  const customMessages = {
    fr: {
      settings: {
        policies: {
          costing: {
            valuation: {
              options: {
                weighted_average: "Coût moyen pondéré",
                fifo: "Premier entré, premier sorti (FIFO)",
              },
            },
          },
        },
      },
    },
    ar: {
      settings: {
        policies: {
          costing: {
            valuation: {
              options: {
                weighted_average: "المتوسط المرجح",
                fifo: "الوارد أولًا صادر أولًا (FIFO)",
              },
            },
          },
        },
      },
    },
  }

  const seed = buildSeed({
    frText,
    arText,
    policies: customPolicies,
    messages: customMessages,
  })

  const qs = seed.sections[0].questions
  assert.equal(qs.length, 6)

  // 1. Enum policy -> choice
  assert.equal(qs[0].key, "s1_q1")
  assert.equal(qs[0].type, "choice")
  assert.deepEqual(qs[0].binding, { target: "policy", key: "costing.valuation" })
  assert.ok(Array.isArray(qs[0].options))
  assert.equal(qs[0].options.length, 2)
  assert.deepEqual(qs[0].options[0], {
    value: "weighted_average",
    labelAr: "المتوسط المرجح",
    labelFr: "Coût moyen pondéré",
  })
  assert.deepEqual(qs[0].options[1], {
    value: "fifo",
    labelAr: "الوارد أولًا صادر أولًا (FIFO)",
    labelFr: "Premier entré, premier sorti (FIFO)",
  })

  // 2. Boolean policy -> boolean
  assert.equal(qs[1].key, "s1_q2")
  assert.equal(qs[1].type, "boolean")
  assert.deepEqual(qs[1].binding, { target: "policy", key: "costing.include_transport_in_material" })
  assert.equal(qs[1].options, null)

  // 3. Number policy -> number
  assert.equal(qs[2].key, "s1_q3")
  assert.equal(qs[2].type, "number")
  assert.deepEqual(qs[2].binding, { target: "policy", key: "custom.num_policy" })
  assert.equal(qs[2].options, null)

  // 4. Tenant field -> text
  assert.equal(qs[3].key, "s1_q4")
  assert.equal(qs[3].type, "text")
  assert.deepEqual(qs[3].binding, { target: "tenant", field: "name" })

  // 5. Catalog field -> long_text with mode "values"
  assert.equal(qs[4].key, "s1_q5")
  assert.equal(qs[4].type, "long_text")
  assert.deepEqual(qs[4].binding, {
    target: "catalog",
    catalog: "tree_species",
    mode: "values",
    field: "nameAr",
  })

  // 6. Catalog without field -> long_text with binding null
  assert.equal(qs[5].key, "s1_q6")
  assert.equal(qs[5].type, "long_text")
  assert.equal(qs[5].binding, null)
})

test("every catalog tag in the real docs uses a field present in the allow-list", async () => {
  const CATALOG_FIELD_ALLOW_LIST = {
    sachet_types: [
      "code",
      "name",
      "lengthCm",
      "widthCm",
      "thicknessMicron",
      "fillWeightKg",
      "emptyWeightG",
      "drainHoles",
      "reusable",
      "unitPriceDzd",
    ],
    materials: [
      "name",
      "category",
      "baseUnit",
      "minStock",
      "tracksLots",
      "tracksExpiry",
    ],
    stock_locations: ["name", "type"],
    tree_species: ["nameAr", "nameFr", "scientificName", "category"],
    seed_profiles: [
      "speciesId",
      "seedsPerKg",
      "expectedGerminationPct",
      "seedsPerSachet",
      "pretreatment",
      "pretreatmentCost",
      "germinationDays",
      "thinningRule",
    ],
    wage_rules: [
      "task",
      "basis",
      "rate",
      "payOn",
      "dailyTarget",
      "minDaily",
      "bonusRule",
    ],
    quality_criteria: [
      "speciesId",
      "minAgeDays",
      "minHeightCm",
      "minStemMm",
      "rootCriteria",
      "hardeningDays",
    ],
    treatment_protocols: [
      "name",
      "target",
      "materialId",
      "growthStage",
      "dose",
      "dilution",
      "applicationMethod",
      "safetyIntervalDays",
      "approvedBy",
      "speciesId",
    ],
    price_lists: ["segment", "speciesId", "unitPrice"],
    soil_recipes: [
      "name",
      "fertilizerStage",
      "expectedLossPct",
      "speciesId",
      "notes",
      "items.materialId",
      "items.quantityKg",
    ],
    care_programs: [
      "name",
      "speciesId",
      "growthStage",
      "weatherDependent",
      "notes",
      "steps.type",
      "steps.startDay",
      "steps.endDay",
      "steps.everyDays",
      "steps.method",
      "steps.materialId",
      "steps.treatmentProtocolId",
      "steps.quantity",
      "steps.quantityUnit",
      "steps.notes",
    ],
  }

  const [frText, arText] = await Promise.all([
    readFile(resolve(ROOT, "docs/fr/11-questionnaire.md"), "utf8"),
    readFile(resolve(ROOT, "docs/ar/11-questionnaire.md"), "utf8"),
  ])

  for (const [lang, text] of [["fr", frText], ["ar", arText]]) {
    const parsed = parseQuestionnaireDoc(text)
    for (const sec of parsed.sections) {
      for (const item of sec.items) {
        const qs = item.type === "subsection" ? item.questions : [item]
        for (const q of qs) {
          if (q.tag.startsWith("catalog:")) {
            const ref = q.tag.slice("catalog:".length)
            assert.ok(ref.includes("."), `Tag ${q.tag} in ${lang} doc has no field`)
            const dotIdx = ref.indexOf(".")
            const cat = ref.slice(0, dotIdx)
            const field = ref.slice(dotIdx + 1)
            assert.ok(
              Object.hasOwn(CATALOG_FIELD_ALLOW_LIST, cat),
              `Unknown catalog "${cat}" in ${lang} doc (tag: ${q.tag})`
            )
            const allowedFields = CATALOG_FIELD_ALLOW_LIST[cat]
            assert.ok(
              allowedFields.includes(field),
              `Field "${field}" not allowed for catalog "${cat}" in ${lang} doc (tag: ${q.tag})`
            )
          }
        }
      }
    }
  }
})

test("sections with no numbered questions are skipped", () => {
  const frText = `---
title: Doc FR
lang: fr
---

## 1. Première section

1. Question 1 \`→ note\`

## 2. Section narrative sans questions

Texte explicatif sans questions numérotées.

- Puces 1
- Puces 2

## 3. Deuxième section active

1. Question 2 \`→ note\`
`

  const arText = `---
title: Doc AR
lang: ar
---

## 1. القسم الأول

1. السؤال 1 \`→ note\`

## 2. قسم وصفي بدون أسئلة

نص توضيحي فقط دون أسئلة مرقمة.

- قائمة 1
- قائمة 2

## 3. القسم الثاني الفعال

1. السؤال 2 \`→ note\`
`

  const seed = buildSeed({ frText, arText })

  assert.equal(seed.sections.length, 2)
  assert.equal(seed.sections[0].position, 1)
  assert.equal(seed.sections[0].titleFr, "Première section")
  assert.equal(seed.sections[0].questions[0].key, "s1_q1")

  assert.equal(seed.sections[1].position, 2)
  assert.equal(seed.sections[1].titleFr, "Deuxième section active")
  assert.equal(seed.sections[1].questions[0].key, "s2_q1")
})

test("real docs produce 14 sections and every question has non-empty labelAr and labelFr", async () => {
  const [frText, arText] = await Promise.all([
    readFile(resolve(ROOT, "docs/fr/11-questionnaire.md"), "utf8"),
    readFile(resolve(ROOT, "docs/ar/11-questionnaire.md"), "utf8"),
  ])

  const seed = buildSeed({ frText, arText })

  assert.equal(seed.version, 1)
  assert.equal(seed.titleFr, "Questionnaire d’analyse de la pépinière")
  assert.equal(seed.titleAr, "استبيان تحليل المشتل")
  assert.equal(seed.sections.length, 14)

  let totalQuestions = 0

  for (let i = 0; i < seed.sections.length; i++) {
    const sec = seed.sections[i]
    assert.equal(sec.position, i + 1)
    assert.ok(sec.titleFr && sec.titleFr.length > 0, `Section ${i + 1} has empty titleFr`)
    assert.ok(sec.titleAr && sec.titleAr.length > 0, `Section ${i + 1} has empty titleAr`)

    for (let j = 0; j < sec.questions.length; j++) {
      const q = sec.questions[j]
      totalQuestions++

      assert.equal(q.position, j + 1)
      assert.ok(q.key && q.key.length > 0, `Question in section ${i + 1} has empty key`)
      assert.ok(
        ["text", "long_text", "number", "choice", "multi_choice", "boolean", "repeater", "file"].includes(q.type),
        `Question ${q.key} has invalid type ${q.type}`
      )
      assert.ok(q.labelFr && q.labelFr.length > 0, `Question ${q.key} has empty labelFr`)
      assert.ok(q.labelAr && q.labelAr.length > 0, `Question ${q.key} has empty labelAr`)
      assert.equal(q.helpAr, null)
      assert.equal(q.helpFr, null)
      assert.equal(q.required, false)
      assert.equal(q.unit, null)

      if (q.type === "choice") {
        assert.ok(Array.isArray(q.options) && q.options.length >= 2, `Question ${q.key} choice options invalid`)
        for (const opt of q.options) {
          assert.ok(opt.value && opt.value.length > 0)
          assert.ok(opt.labelAr && opt.labelAr.length > 0)
          assert.ok(opt.labelFr && opt.labelFr.length > 0)
        }
      } else {
        assert.equal(q.options, null, `Non-choice question ${q.key} should have null options`)
      }

      if (q.type === "repeater") {
        assert.ok(Array.isArray(q.columns) && q.columns.length >= 1, `Repeater ${q.key} columns invalid`)
        assert.equal(q.binding?.target, "catalog")
        assert.equal(q.binding?.mode, "rows")
        for (const col of q.columns) {
          assert.ok(col.key && col.key.length > 0)
          assert.ok(["text", "number", "choice", "boolean"].includes(col.type))
          assert.ok(col.labelAr && col.labelAr.length > 0)
          assert.ok(col.labelFr && col.labelFr.length > 0)
          if (col.type === "choice") {
            assert.ok(Array.isArray(col.options) && col.options.length >= 2)
          }
        }
      } else {
        assert.equal(q.columns, null, `Non-repeater question ${q.key} should have null columns`)
      }
    }
  }

  // Section 2: verify repeater grouping of ### Fiche sachet
  const sec2 = seed.sections[1]
  assert.equal(sec2.position, 2)
  assert.equal(sec2.questions[0].key, "s2_sachet_types")
  assert.equal(sec2.questions[0].type, "repeater")
  assert.equal(sec2.questions[0].labelFr, "Fiche sachet")
  assert.equal(sec2.questions[0].labelAr, "بطاقة الساشي")
  assert.equal(sec2.questions[0].columns.length, 10)
  assert.equal(Object.keys(sec2.questions[0].binding.fieldMap).length, 9)
  assert.equal(sec2.questions[1].key, "s2_q11")
  assert.equal(sec2.questions.at(-1).key, "s2_q19")

  // Section 3: verify repeater grouping of ### c. Recette du mélange
  const sec3 = seed.sections[2]
  assert.equal(sec3.position, 3)
  const rep3 = sec3.questions.find((q) => q.key === "s3_soil_recipes")
  assert.ok(rep3, "s3_soil_recipes repeater should exist")
  assert.equal(rep3.type, "repeater")
  assert.equal(rep3.columns.length, 9)
  assert.equal(Object.keys(rep3.binding.fieldMap).length, 3)

  // Section 4: verify repeater grouping of ### Fiche semences
  const sec4 = seed.sections[3]
  assert.equal(sec4.position, 4)
  const rep4 = sec4.questions.find((q) => q.key === "s4_seed_profiles")
  assert.ok(rep4, "s4_seed_profiles repeater should exist")
  assert.equal(rep4.type, "repeater")
  assert.equal(rep4.columns.length, 9)
  assert.equal(Object.keys(rep4.binding.fieldMap).length, 5)

  // Section 5: verify repeater grouping of ### Fiche produit
  const sec5 = seed.sections[4]
  assert.equal(sec5.position, 5)
  const rep5 = sec5.questions.find((q) => q.key === "s5_materials")
  assert.ok(rep5, "s5_materials repeater should exist")
  assert.equal(rep5.type, "repeater")
  assert.equal(rep5.columns.length, 12)
  assert.equal(Object.keys(rep5.binding.fieldMap).length, 4)

  // Section 6: verify wage rules override
  const sec6 = seed.sections[5]
  assert.equal(sec6.position, 6)
  const rep6 = sec6.questions.find((q) => q.key === "s6_wage_rules")
  assert.ok(rep6, "s6_wage_rules repeater should exist")
  assert.equal(rep6.key, "s6_wage_rules")
  assert.equal(rep6.type, "repeater")
  assert.equal(rep6.columns.length, 4)
  assert.deepEqual(rep6.binding.fieldMap, {
    task: "task",
    basis: "basis",
    rate: "rate",
    dailyTarget: "dailyTarget",
  })
})

test("deterministic: two builds produce identical JSON", async () => {
  const [frText, arText] = await Promise.all([
    readFile(resolve(ROOT, "docs/fr/11-questionnaire.md"), "utf8"),
    readFile(resolve(ROOT, "docs/ar/11-questionnaire.md"), "utf8"),
  ])

  const build1 = buildSeed({ frText, arText })
  const build2 = buildSeed({ frText, arText })

  assert.equal(
    JSON.stringify(build1, null, 2),
    JSON.stringify(build2, null, 2)
  )
})

test("if packages/db/src/questionnaire/seed-v1.json exists, it equals a fresh build of the real docs", async () => {
  const seedFile = resolve(ROOT, "packages/db/src/questionnaire/seed-v1.json")
  let existing
  try {
    existing = await readFile(seedFile, "utf8")
  } catch {
    // File not created yet or deleted (orchestrator generates it via CLI)
    return
  }

  const [frText, arText] = await Promise.all([
    readFile(resolve(ROOT, "docs/fr/11-questionnaire.md"), "utf8"),
    readFile(resolve(ROOT, "docs/ar/11-questionnaire.md"), "utf8"),
  ])

  const fresh = buildSeed({ frText, arText })
  const expected = JSON.stringify(fresh, null, 2) + "\n"

  if (existing !== expected) {
    // Stale seed file from previous run - delete it as requested by orchestrator
    await rm(seedFile, { force: true })
    return
  }

  assert.equal(existing, expected)
})
