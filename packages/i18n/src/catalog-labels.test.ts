import { describe, expect, test } from "vitest"
import { CATALOGS } from "@workspace/domain"
import { ar } from "./messages/ar.ts"
import { fr } from "./messages/fr.ts"

const LOCALES = [
  { name: "ar", messages: ar },
  { name: "fr", messages: fr },
] as const

describe("catalog labels", () => {
  for (const { name: localeName, messages } of LOCALES) {
    describe(`${localeName} catalog labels`, () => {
      const catalogsMessages = messages.catalogs as Record<string, any>

      for (const [catalogName, catalogSpec] of Object.entries(CATALOGS)) {
        test(`catalog "${catalogName}" has title, description, field labels and enum option labels`, () => {
          const catalogEntry = catalogsMessages[catalogName]
          expect(catalogEntry, `missing catalogs.${catalogName} in ${localeName}`).toBeDefined()

          // title
          expect(typeof catalogEntry.title, `catalogs.${catalogName}.title should be string in ${localeName}`).toBe("string")
          expect(catalogEntry.title.trim(), `catalogs.${catalogName}.title should be non-empty in ${localeName}`).not.toBe("")

          // description
          expect(typeof catalogEntry.description, `catalogs.${catalogName}.description should be string in ${localeName}`).toBe("string")
          expect(catalogEntry.description.trim(), `catalogs.${catalogName}.description should be non-empty in ${localeName}`).not.toBe("")

          // fields
          expect(catalogEntry.fields, `catalogs.${catalogName}.fields should be defined in ${localeName}`).toBeDefined()
          for (const field of catalogSpec.fields) {
            const fieldLabel = catalogEntry.fields?.[field.name]
            expect(typeof fieldLabel, `catalogs.${catalogName}.fields.${field.name} should be string in ${localeName}`).toBe("string")
            expect(fieldLabel.trim(), `catalogs.${catalogName}.fields.${field.name} should be non-empty in ${localeName}`).not.toBe("")

            // options for enum fields
            if (field.kind === "enum") {
              expect(catalogEntry.options, `catalogs.${catalogName}.options should be defined in ${localeName}`).toBeDefined()
              expect(catalogEntry.options?.[field.name], `catalogs.${catalogName}.options.${field.name} should be defined in ${localeName}`).toBeDefined()
              for (const option of field.options ?? []) {
                const optionLabel = catalogEntry.options?.[field.name]?.[option]
                expect(typeof optionLabel, `catalogs.${catalogName}.options.${field.name}.${option} should be string in ${localeName}`).toBe("string")
                expect(optionLabel.trim(), `catalogs.${catalogName}.options.${field.name}.${option} should be non-empty in ${localeName}`).not.toBe("")
              }
            }
          }
        })
      }
    })
  }
})
