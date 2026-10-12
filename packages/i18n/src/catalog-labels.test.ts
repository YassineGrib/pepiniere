import { describe, expect, test } from "vitest"
import { CATALOGS } from "@workspace/domain"
import { ar } from "./messages/ar.ts"
import { fr } from "./messages/fr.ts"

const LOCALES = [
  { name: "ar", messages: ar },
  { name: "fr", messages: fr },
] as const

type CatalogLabels = {
  title?: string
  description?: string
  fields?: Record<string, string>
  options?: Record<string, Record<string, string>>
  empty?: Record<string, string>
}

describe("catalog labels", () => {
  for (const { name: localeName, messages } of LOCALES) {
    describe(`${localeName} catalog labels`, () => {
      const catalogsMessages = messages.catalogs as unknown as Record<string, CatalogLabels | undefined>

      for (const [catalogName, catalogSpec] of Object.entries(CATALOGS)) {
        test(`catalog "${catalogName}" has title, description, field labels and enum option labels`, () => {
          const catalogEntry = catalogsMessages[catalogName]
          expect(catalogEntry, `missing catalogs.${catalogName} in ${localeName}`).toBeDefined()
          if (!catalogEntry) return

          // title
          expect(typeof catalogEntry.title, `catalogs.${catalogName}.title should be string in ${localeName}`).toBe("string")
          expect(catalogEntry.title?.trim(), `catalogs.${catalogName}.title should be non-empty in ${localeName}`).not.toBe("")

          // description
          expect(typeof catalogEntry.description, `catalogs.${catalogName}.description should be string in ${localeName}`).toBe("string")
          expect(catalogEntry.description?.trim(), `catalogs.${catalogName}.description should be non-empty in ${localeName}`).not.toBe("")

          // fields
          expect(catalogEntry.fields, `catalogs.${catalogName}.fields should be defined in ${localeName}`).toBeDefined()
          for (const field of catalogSpec.fields) {
            const fieldLabel = catalogEntry.fields?.[field.name]
            expect(typeof fieldLabel, `catalogs.${catalogName}.fields.${field.name} should be string in ${localeName}`).toBe("string")
            expect(fieldLabel?.trim(), `catalogs.${catalogName}.fields.${field.name} should be non-empty in ${localeName}`).not.toBe("")

            // options for enum fields
            if (field.kind === "enum") {
              expect(catalogEntry.options, `catalogs.${catalogName}.options should be defined in ${localeName}`).toBeDefined()
              expect(catalogEntry.options?.[field.name], `catalogs.${catalogName}.options.${field.name} should be defined in ${localeName}`).toBeDefined()
              for (const option of field.options ?? []) {
                const optionLabel = catalogEntry.options?.[field.name]?.[option]
                expect(typeof optionLabel, `catalogs.${catalogName}.options.${field.name}.${option} should be string in ${localeName}`).toBe("string")
                expect(optionLabel?.trim(), `catalogs.${catalogName}.options.${field.name}.${option} should be non-empty in ${localeName}`).not.toBe("")
              }
            }

            // empty labels for optional reference fields
            if (field.kind === "reference" && !field.required) {
              expect(catalogEntry.empty, `catalogs.${catalogName}.empty should be defined in ${localeName}`).toBeDefined()
              const emptyLabel = catalogEntry.empty?.[field.name]
              expect(typeof emptyLabel, `catalogs.${catalogName}.empty.${field.name} should be string in ${localeName}`).toBe("string")
              expect(emptyLabel?.trim(), `catalogs.${catalogName}.empty.${field.name} should be non-empty in ${localeName}`).not.toBe("")
            }
          }
        })
      }
    })
  }
})
