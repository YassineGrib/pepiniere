import { afterEach, beforeEach, describe, expect, test } from "vitest"

import { DEFAULT_ROLES } from "@workspace/domain"

import { createTestDb } from "../client.ts"
import { employees, laborEntries, tenants, wageContracts } from "../schema.ts"
import { runAsTenant, type TenantContext } from "../tenant.ts"

let testDb: Awaited<ReturnType<typeof createTestDb>>
let A: TenantContext
let B: TenantContext

beforeEach(async () => {
  testDb = await createTestDb()
  const rows = await testDb.asAdmin((admin) =>
    admin
      .insert(tenants)
      .values([
        { name: "Tenant A", slug: "tenant-a" },
        { name: "Tenant B", slug: "tenant-b" },
      ])
      .returning({ id: tenants.id })
  )
  const tenantA = rows[0]?.id
  const tenantB = rows[1]?.id
  if (!tenantA || !tenantB) throw new Error("Failed to seed tenants")

  A = { tenantId: tenantA, userId: "owner-a", permissions: DEFAULT_ROLES.owner }
  B = { tenantId: tenantB, userId: "owner-b", permissions: DEFAULT_ROLES.owner }
})

afterEach(async () => {
  await testDb.close()
})

async function seedEmployee(tenantId: string, name: string): Promise<string> {
  const rows = await testDb.asAdmin((admin) =>
    admin
      .insert(employees)
      .values({
        tenantId,
        name: `${name}-${crypto.randomUUID()}`,
        active: true,
      })
      .returning({ id: employees.id })
  )
  const empId = rows[0]?.id
  if (!empId) throw new Error("Failed to seed employee")
  return empId
}

async function expectCheckViolation(fn: () => Promise<unknown>, constraintName: string) {
  let thrown: unknown = null
  try {
    await fn()
  } catch (err) {
    thrown = err
  }
  expect(thrown).not.toBeNull()
  const errorObj = thrown as Error & { cause?: Error }
  const message = `${errorObj.message} ${errorObj.cause?.message ?? ""}`
  expect(message).toContain(constraintName)
}

async function expectRlsViolation(fn: () => Promise<unknown>) {
  let thrown: unknown = null
  try {
    await fn()
  } catch (err) {
    thrown = err
  }
  expect(thrown).not.toBeNull()
  const errorObj = thrown as Error & { cause?: Error }
  const message = `${errorObj.message} ${errorObj.cause?.message ?? ""}`
  expect(message).toMatch(/row-level security/i)
}

describe("contracts and labor schema", () => {
  test("tenant isolation on both tables", async () => {
    const empA = await seedEmployee(A.tenantId, "Worker A")
    const empB = await seedEmployee(B.tenantId, "Worker B")

    const contractRows = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .insert(wageContracts)
        .values({
          tenantId: A.tenantId,
          employeeId: empA,
          description: "Pruning plot A",
          agreedAmount: 480000n,
          startDate: "2026-10-15",
          deadline: "2026-10-25",
        })
        .returning()
    )
    const contractA = contractRows[0]
    expect(contractA).toBeDefined()

    const laborRows = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .insert(laborEntries)
        .values({
          tenantId: A.tenantId,
          employeeId: empA,
          workDate: "2026-10-15",
          task: "sieving",
          sourceType: "manual",
          qtyProduced: "12000.000",
          amount: 480000n,
          bonus: 0n,
          paid: true,
        })
        .returning()
    )
    const laborA = laborRows[0]
    expect(laborA).toBeDefined()

    // Tenant B cannot see Tenant A's wage contract
    const contractsSeenByB = await runAsTenant(testDb.db, B, null, (tx) =>
      tx.select().from(wageContracts)
    )
    expect(contractsSeenByB).toHaveLength(0)

    // Tenant B cannot see Tenant A's labor entry
    const laborSeenByB = await runAsTenant(testDb.db, B, null, (tx) =>
      tx.select().from(laborEntries)
    )
    expect(laborSeenByB).toHaveLength(0)

    // Tenant A sees its own records
    const contractsSeenByA = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(wageContracts)
    )
    expect(contractsSeenByA).toHaveLength(1)
    expect(contractsSeenByA[0]?.id).toBe(contractA?.id)

    const laborSeenByA = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(laborEntries)
    )
    expect(laborSeenByA).toHaveLength(1)
    expect(laborSeenByA[0]?.id).toBe(laborA?.id)

    // Cross-tenant inserts are rejected by RLS
    await expectRlsViolation(() =>
      runAsTenant(testDb.db, A, null, (tx) =>
        tx.insert(wageContracts).values({
          tenantId: B.tenantId,
          employeeId: empB,
          description: "Cross-tenant contract",
          agreedAmount: 100000n,
          startDate: "2026-10-15",
          deadline: "2026-10-20",
        })
      )
    )

    await expectRlsViolation(() =>
      runAsTenant(testDb.db, A, null, (tx) =>
        tx.insert(laborEntries).values({
          tenantId: B.tenantId,
          employeeId: empB,
          workDate: "2026-10-15",
          task: "weeding",
          sourceType: "manual",
          qtyProduced: "10.000",
        })
      )
    )
  })

  test("contract deadline cannot precede its start", async () => {
    const empA = await seedEmployee(A.tenantId, "Worker A")

    await expectCheckViolation(
      () =>
        runAsTenant(testDb.db, A, null, (tx) =>
          tx.insert(wageContracts).values({
            tenantId: A.tenantId,
            employeeId: empA,
            description: "Contract with invalid dates",
            agreedAmount: 500000n,
            startDate: "2026-10-20",
            deadline: "2026-10-15",
          })
        ),
      "wage_contracts_dates_check"
    )
  })

  test("contract amount must be positive", async () => {
    const empA = await seedEmployee(A.tenantId, "Worker A")

    await expectCheckViolation(
      () =>
        runAsTenant(testDb.db, A, null, (tx) =>
          tx.insert(wageContracts).values({
            tenantId: A.tenantId,
            employeeId: empA,
            description: "Contract with zero amount",
            agreedAmount: 0n,
            startDate: "2026-10-15",
            deadline: "2026-10-20",
          })
        ),
      "wage_contracts_amount_check"
    )

    await expectCheckViolation(
      () =>
        runAsTenant(testDb.db, A, null, (tx) =>
          tx.insert(wageContracts).values({
            tenantId: A.tenantId,
            employeeId: empA,
            description: "Contract with negative amount",
            agreedAmount: -1000n,
            startDate: "2026-10-15",
            deadline: "2026-10-20",
          })
        ),
      "wage_contracts_amount_check"
    )
  })

  test("labour entry status is checked", async () => {
    const empA = await seedEmployee(A.tenantId, "Worker A")

    await expectCheckViolation(
      () =>
        runAsTenant(testDb.db, A, null, (tx) =>
          tx.insert(laborEntries).values({
            tenantId: A.tenantId,
            employeeId: empA,
            workDate: "2026-10-15",
            task: "sorting",
            sourceType: "manual",
            qtyProduced: "100.000",
            status: "rejected",
          })
        ),
      "labor_entries_status_check"
    )
  })

  test("wage contract status is checked", async () => {
    const empA = await seedEmployee(A.tenantId, "Worker A")

    await expectCheckViolation(
      () =>
        runAsTenant(testDb.db, A, null, (tx) =>
          tx.insert(wageContracts).values({
            tenantId: A.tenantId,
            employeeId: empA,
            description: "Contract with invalid status",
            agreedAmount: 500000n,
            startDate: "2026-10-15",
            deadline: "2026-10-20",
            status: "pending",
          })
        ),
      "wage_contracts_status_check"
    )
  })

  test("wage contract cannot link to both run and batch", async () => {
    const empA = await seedEmployee(A.tenantId, "Worker A")
    const dummyRunId = crypto.randomUUID()
    const dummyBatchId = crypto.randomUUID()

    await expectCheckViolation(
      () =>
        runAsTenant(testDb.db, A, null, (tx) =>
          tx.insert(wageContracts).values({
            tenantId: A.tenantId,
            employeeId: empA,
            description: "Contract linked to both",
            agreedAmount: 500000n,
            startDate: "2026-10-15",
            deadline: "2026-10-20",
            runId: dummyRunId,
            batchId: dummyBatchId,
          })
        ),
      "wage_contracts_link_check"
    )
  })

  test("labour entry task is checked", async () => {
    const empA = await seedEmployee(A.tenantId, "Worker A")

    await expectCheckViolation(
      () =>
        runAsTenant(testDb.db, A, null, (tx) =>
          tx.insert(laborEntries).values({
            tenantId: A.tenantId,
            employeeId: empA,
            workDate: "2026-10-15",
            task: "pruning",
            sourceType: "manual",
            qtyProduced: "100.000",
          })
        ),
      "labor_entries_task_check"
    )
  })

  test("labour entry source_type is checked", async () => {
    const empA = await seedEmployee(A.tenantId, "Worker A")

    await expectCheckViolation(
      () =>
        runAsTenant(testDb.db, A, null, (tx) =>
          tx.insert(laborEntries).values({
            tenantId: A.tenantId,
            employeeId: empA,
            workDate: "2026-10-15",
            task: "sowing",
            sourceType: "external",
            qtyProduced: "100.000",
          })
        ),
      "labor_entries_source_type_check"
    )
  })
})
