import { test } from "node:test"
import assert from "node:assert/strict"

import {
  parseArgs,
  dumpArgs,
  restoreArgs,
  psqlArgs,
  maskUrl,
  compareOutputs,
} from "./backup-check.mjs"

test("arguments are parsed and required", () => {
  assert.throws(() => parseArgs([]), /Missing required argument: --source/)
  assert.throws(
    () => parseArgs(["--source", "postgres://app:secret@h/src"]),
    /Missing required argument: --target/
  )
  const args = parseArgs([
    "--source",
    "postgres://app:secret@h/src",
    "--target",
    "postgres://app:secret@h/tgt",
    "--keep",
    "/tmp/backup.dump",
  ])
  assert.equal(args.source, "postgres://app:secret@h/src")
  assert.equal(args.target, "postgres://app:secret@h/tgt")
  assert.equal(args.keep, "/tmp/backup.dump")
})

test("dump and restore arguments", () => {
  const d = dumpArgs("postgres://app:secret@h/src", "/tmp/backup.dump")
  assert.ok(Array.isArray(d))
  assert.ok(d.includes("--format=custom"))
  assert.ok(d.includes("/tmp/backup.dump"))
  assert.ok(d.includes("postgres://app:secret@h/src"))

  const r = restoreArgs("postgres://app:secret@h/tgt", "/tmp/backup.dump")
  assert.ok(Array.isArray(r))
  assert.ok(r.includes("--exit-on-error"))
  assert.ok(r.includes("postgres://app:secret@h/tgt"))
  assert.ok(r.includes("/tmp/backup.dump"))

  const p = psqlArgs("postgres://app:secret@h/src", "/tmp/reconcile.sql")
  assert.ok(Array.isArray(p))
  assert.ok(p.includes("-X"))
  assert.ok(p.includes("-A"))
  assert.ok(p.includes("-t"))
  assert.ok(p.includes("ON_ERROR_STOP=1"))
  assert.ok(p.includes("/tmp/reconcile.sql"))
})

test("passwords are masked", () => {
  const masked = maskUrl("postgres://app:secret@h/db")
  assert.equal(masked, "postgres://app:***@h/db")

  const maskedWithPort = maskUrl("postgres://user:pass123@localhost:5432/mydb")
  assert.equal(maskedWithPort, "postgres://user:***@localhost:5432/mydb")
})

test("outputs compare line by line", () => {
  const out1 = "table_counts\ntenants|2\nmoney_totals\n12345|67890"
  const out2 = "table_counts\ntenants|2\nmoney_totals\n12345|67890"
  const resSame = compareOutputs(out1, out2)
  assert.equal(resSame.equal, true)
  assert.deepEqual(resSame.diff, [])

  const out3 = "table_counts\ntenants|2\nmoney_totals\n12345|99999"
  const resDiff = compareOutputs(out1, out3)
  assert.equal(resDiff.equal, false)
  assert.ok(resDiff.diff.length > 0)
  assert.ok(
    resDiff.diff.some(
      (line) => line.includes("money_totals") || line.includes("99999") || line.includes("67890")
    )
  )
})
