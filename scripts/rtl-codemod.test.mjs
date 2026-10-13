import { test } from "node:test"
import assert from "node:assert/strict"

import { transformClassList, transformSource } from "./rtl-codemod.mjs"

const cases = [
  ["ml-2 pr-4", "ms-2 pe-4"],
  ["-ml-1", "-ms-1"],
  ["mr-auto pl-[3px]", "me-auto ps-[3px]"],
  ["left-1/2 -translate-x-1/2", "start-1/2 -translate-x-1/2 rtl:translate-x-1/2"],
  ["right-0 top-2", "end-0 top-2"],
  ["sm:text-left", "sm:text-start"],
  ["text-right font-bold", "text-end font-bold"],
  ["group-data-[side=left]:left-0", "group-data-[side=left]:start-0"],
  ["group-data-[side=right]:-right-4", "group-data-[side=right]:-end-4"],
  ["rounded-l-md border-r", "rounded-s-md border-e"],
  ["border-l-2 border-r-0", "border-s-2 border-e-0"],
  ["rounded-tl-lg rounded-br", "rounded-ss-lg rounded-ee"],
  ["rounded-lg rounded-md", "rounded-lg rounded-md"],
  // Tailwind 4 space-x uses margin-inline-start/end: already logical, must stay untouched.
  ["space-x-2", "space-x-2"],
  ["sm:space-x-4", "sm:space-x-4"],
  ["data-[state=open]:slide-in-from-left", "data-[state=open]:slide-in-from-start"],
  ["data-[state=closed]:slide-out-to-right", "data-[state=closed]:slide-out-to-end"],
  ["group-hover:translate-x-1", "group-hover:translate-x-1 rtl:group-hover:-translate-x-1"],
  ["translate-x-[-50%]", "translate-x-[-50%]"],
  ["inset-x-0 mx-2 px-4", "inset-x-0 mx-2 px-4"],
]

for (const [input, expected] of cases) {
  test(`transformClassList: ${input}`, () => {
    assert.equal(transformClassList(input), expected)
  })
}

test("is idempotent", () => {
  for (const [input] of cases) {
    const once = transformClassList(input)
    assert.equal(transformClassList(once), once, input)
  }
  const src = 'cn("ml-2 space-x-2", `left-0 ${x}`)'
  assert.equal(transformSource(transformSource(src)), transformSource(src))
})

test("leaves non-utility words alone", () => {
  const src = 'side="left" title="copyright-2026" href="/left-menu" align="right"'
  assert.equal(transformSource(src), src)
})

test("rewrites string, single-quoted and template literals in code", () => {
  const src = [
    'className="ml-2 text-left"',
    "cn('pr-3', `right-0 ${cond ? \"pl-1\" : \"\"}`)",
  ].join("\n")
  const out = transformSource(src)
  assert.match(out, /className="ms-2 text-start"/)
  assert.match(out, /cn\('pe-3', `end-0 \$\{cond \? "ps-1" : ""\}`\)/)
})

test("rewrites @apply in css", () => {
  assert.equal(transformSource("  @apply ml-2 text-left;"), "  @apply ms-2 text-start;")
})
