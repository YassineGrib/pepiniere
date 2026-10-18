import { spawn } from "node:child_process"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

/**
 * Parses CLI arguments for backup-check.
 * Requires --source <url> and --target <url>. Optional: --keep <file>.
 */
export function parseArgs(argv) {
  let source
  let target
  let keep

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === "--source") {
      source = argv[++i]
    } else if (arg.startsWith("--source=")) {
      source = arg.slice("--source=".length)
    } else if (arg === "--target") {
      target = argv[++i]
    } else if (arg.startsWith("--target=")) {
      target = arg.slice("--target=".length)
    } else if (arg === "--keep") {
      keep = argv[++i]
    } else if (arg.startsWith("--keep=")) {
      keep = arg.slice("--keep=".length)
    }
  }

  if (!source) {
    throw new Error("Missing required argument: --source <url>")
  }
  if (!target) {
    throw new Error("Missing required argument: --target <url>")
  }

  return { source, target, keep }
}

/**
 * Returns arguments for pg_dump custom format.
 */
export function dumpArgs(sourceUrl, outputFile) {
  return ["--format=custom", "--file", outputFile, "--dbname", sourceUrl]
}

/**
 * Returns arguments for pg_restore with exit-on-error.
 */
export function restoreArgs(targetUrl, dumpFile) {
  return ["--exit-on-error", "--dbname", targetUrl, dumpFile]
}

/**
 * Returns arguments for running reconcile.sql via psql.
 */
export function psqlArgs(dbUrl, sqlFile) {
  return ["-X", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-f", sqlFile, "--dbname", dbUrl]
}

/**
 * Masks passwords in database connection URLs.
 * e.g. postgres://app:secret@h/db -> postgres://app:***@h/db
 */
export function maskUrl(urlString) {
  if (!urlString) return ""
  try {
    const parsed = new URL(urlString)
    if (parsed.password) {
      parsed.password = "***"
      return parsed.toString()
    }
    return urlString
  } catch {
    return urlString.replace(/:\/\/([^:]+):([^@]+)@/, "://$1:***@")
  }
}

/**
 * Masks the password of every connection URL found anywhere in a text
 * (command lines, stderr, error messages).
 */
export function maskText(text) {
  if (!text) return ""
  return String(text).replace(
    /([a-z][a-z0-9+.-]*:\/\/[^\s:/@"']+):([^\s@"']+)@/gi,
    "$1:***@"
  )
}

/**
 * Builds the error of a failed child process with every URL argument masked.
 */
export function commandError(cmd, args, code, output) {
  const shown = args.map((a) => maskUrl(a)).join(" ")
  const err = new Error(maskText(`Command "${cmd} ${shown}" exited with code ${code}: ${output ?? ""}`))
  err.code = code
  return err
}

const PRIVILEGE_QUERY =
  "select coalesce((select rolsuper or rolbypassrls from pg_roles where rolname = current_user), false)::text" +
  " || '|' || (select count(*) from tenants)::text"

/**
 * psql arguments for the privilege check: superuser/BYPASSRLS flag and tenant count.
 * Row-level security would otherwise hide every tenant row and the reconciliation would compare empty totals.
 */
export function privilegeCheckArgs(dbUrl) {
  return ["-X", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-c", PRIVILEGE_QUERY, "--dbname", dbUrl]
}

export function parsePrivilegeCheck(output) {
  const [flag, count] = (output ?? "").trim().split("|")
  return {
    privileged: flag === "t" || flag === "true",
    tenants: Number.parseInt(count ?? "0", 10) || 0,
  }
}

export function assertPrivileged(check, label, { requireTenants = true } = {}) {
  if (!check.privileged) {
    throw new Error(
      `The ${label} role is neither superuser nor BYPASSRLS: a superuser URL is required (row-level security would hide tenant rows).`
    )
  }
  if (requireTenants && check.tenants <= 0) {
    throw new Error(
      `The ${label} database shows no tenants: a superuser URL is required (or the database is empty).`
    )
  }
}

/**
 * Compares two command outputs line by line.
 */
export function compareOutputs(a, b) {
  const normA = (a ?? "").replace(/\r\n/g, "\n").trim()
  const normB = (b ?? "").replace(/\r\n/g, "\n").trim()

  if (normA === normB) {
    return { equal: true, diff: [] }
  }

  const linesA = normA ? normA.split("\n") : []
  const linesB = normB ? normB.split("\n") : []
  const diff = []
  const max = Math.max(linesA.length, linesB.length)

  for (let i = 0; i < max; i++) {
    const lineA = linesA[i]
    const lineB = linesB[i]
    if (lineA !== lineB) {
      if (lineA !== undefined && lineB !== undefined) {
        diff.push(`- ${lineA}`)
        diff.push(`+ ${lineB}`)
      } else if (lineA !== undefined) {
        diff.push(`- ${lineA}`)
      } else {
        diff.push(`+ ${lineB}`)
      }
    }
  }

  return { equal: false, diff }
}

function runProcess(cmd, args) {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] })
    let stdout = ""
    let stderr = ""
    child.stdout.on("data", (chunk) => {
      stdout += chunk
    })
    child.stderr.on("data", (chunk) => {
      stderr += chunk
    })
    child.on("close", (code) => {
      if (code === 0) {
        resolvePromise({ stdout, stderr })
      } else {
        rejectPromise(commandError(cmd, args, code, stderr || stdout))
      }
    })
    child.on("error", (err) => {
      rejectPromise(new Error(maskText(`Command "${cmd}" could not start: ${err.message}`)))
    })
  })
}

export async function main(argv = process.argv.slice(2)) {
  const { source, target, keep } = parseArgs(argv)
  console.log(`Source: ${maskUrl(source)}`)
  console.log(`Target: ${maskUrl(target)}`)

  const tempDir = keep ? null : await mkdtemp(join(tmpdir(), "pepiniere-backup-"))
  const dumpFile = keep ?? join(tempDir, "backup.dump")

  try {
    console.log(`Checking the source role...`)
    const { stdout: sourceCheck } = await runProcess("psql", privilegeCheckArgs(source))
    assertPrivileged(parsePrivilegeCheck(sourceCheck), "source")

    console.log(`Dumping database to ${dumpFile}...`)
    await runProcess("pg_dump", dumpArgs(source, dumpFile))

    console.log(`Restoring database to target...`)
    await runProcess("pg_restore", restoreArgs(target, dumpFile))

    const __dirname = dirname(fileURLToPath(import.meta.url))
    const sqlPath = resolve(__dirname, "../packages/db/src/backup/reconcile.sql")

    console.log(`Checking the target role...`)
    const { stdout: targetCheck } = await runProcess("psql", privilegeCheckArgs(target))
    assertPrivileged(parsePrivilegeCheck(targetCheck), "target", { requireTenants: false })

    console.log(`Running reconciliation queries on source...`)
    const { stdout: sourceOut } = await runProcess("psql", psqlArgs(source, sqlPath))

    console.log(`Running reconciliation queries on target...`)
    const { stdout: targetOut } = await runProcess("psql", psqlArgs(target, sqlPath))

    const { equal, diff } = compareOutputs(sourceOut, targetOut)
    if (!equal) {
      console.error("Reconciliation failed! Differing lines:")
      for (const line of diff) {
        console.error(line)
      }
      process.exitCode = 1
      return 1
    }

    console.log("Reconciliation passed: source and target databases match exactly.")
    process.exitCode = 0
    return 0
  } finally {
    if (tempDir) {
      try {
        await rm(tempDir, { recursive: true, force: true })
      } catch {
        // ignore temp dir cleanup error
      }
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    await main()
  } catch (err) {
    console.error(maskText(err?.message ?? String(err)))
    process.exit(1)
  }
}
