import { test } from "node:test"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"

test("router has no leftover template basepath (app is served at /)", async () => {
  const router = await readFile(new URL("../apps/web/src/router.tsx", import.meta.url), "utf8")
  const match = /basepath:\s*["']([^"']*)["']/.exec(router)
  assert.ok(!match || match[1] === "/", `router basepath is ${match?.[1]}`)
})

test("scripts contain no raw U+FEFF (must be written as \uFEFF escape)", async () => {
  for (const name of ["check-docs.mjs", "check-docs.test.mjs"]) {
    const src = await readFile(new URL(`./${name}`, import.meta.url), "utf8")
    assert.ok(!src.includes("﻿"), `${name} contains a raw BOM character`)
  }
})
