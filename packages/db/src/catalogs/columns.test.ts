import { describe, expect, test } from "vitest"
import { getTableColumns } from "drizzle-orm"

import { CATALOGS, type CatalogName } from "@workspace/domain"

import { CATALOG_TABLES } from "./repository.ts"

const FORBIDDEN_FIELDS = ["id", "tenantId", "active", "createdAt"] as const

describe("catalog spec ↔ table column drift guard", () => {
  for (const [name, spec] of Object.entries(CATALOGS)) {
    test(`catalog "${name}" spec fields match table columns and avoid system fields`, () => {
      const table = CATALOG_TABLES[name as CatalogName]
      const columns = getTableColumns(table)
      const columnKeys = Object.keys(columns)

      for (const field of spec.fields) {
        expect(columnKeys).toContain(field.name)
        expect(FORBIDDEN_FIELDS).not.toContain(field.name)
        if (!field.required && field.kind !== "boolean") {
          expect(columns[field.name]!.notNull, `${name}.${field.name} should be nullable`).toBe(false)
        }
      }
    })
  }
})
