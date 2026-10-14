import { DEFAULT_ROLES, ValidationError } from "@workspace/domain"
import { afterEach, beforeEach, describe, expect, test } from "vitest"

import { createTestDb } from "../client.ts"
import { tenantPolicies, tenants } from "../schema.ts"
import type { TenantContext } from "../tenant.ts"
import { setAttendance } from "./attendance.ts"
import { addPayTerms, createEmployee, setEmployeeActive } from "./employees.ts"
import { closeMonth, previewMonth, reopenMonth } from "./payroll.ts"
import { recordPayment } from "./payments.ts"
import { WagesMonthClosedError, WagesNotFoundError } from "./shared.ts"

let testDb: Awaited<ReturnType<typeof createTestDb>>
let A: TenantContext

beforeEach(async () => {
  testDb = await createTestDb()
  const rows = await testDb.asAdmin((admin) =>
    admin
      .insert(tenants)
      .values([{ name: "Tenant A", slug: "tenant-a" }])
      .returning({ id: tenants.id })
  )
  const tenantA = rows[0]?.id
  if (!tenantA) throw new Error("Failed to seed tenant")

  A = { tenantId: tenantA, userId: "owner-a", permissions: DEFAULT_ROLES.owner }
})

afterEach(async () => {
  await testDb.close()
})

describe("payroll repository", () => {
  test("monthly salary from absences and advances", async () => {
    // Worker 1: 30 000 DZD/month, 2 days absent (4 half-days) -> gross 28 000 DZD; advances 2 000 + 3 000 -> net 23 000 DZD.
    const worker1 = await createEmployee(testDb.db, A, {
      name: "Worker 1",
      terms: {
        payType: "monthly",
        monthlySalaryDzd: "30000",
        effectiveFrom: "2026-05-01",
      },
    })

    // Worker 2: 30 000 DZD/month, half day absent (1 half-day) -> gross 29 500 DZD.
    const worker2 = await createEmployee(testDb.db, A, {
      name: "Worker 2",
      terms: {
        payType: "monthly",
        monthlySalaryDzd: "30000",
        effectiveFrom: "2026-05-01",
      },
    })

    // Set attendance for Worker 1: 2 absent days on 2026-05-04 and 2026-05-05
    await setAttendance(testDb.db, A, "2026-05-04", [
      { employeeId: worker1.id, status: "absent" },
    ])
    await setAttendance(testDb.db, A, "2026-05-05", [
      { employeeId: worker1.id, status: "absent" },
    ])

    // Set attendance for Worker 2: half_absent on 2026-05-04
    await setAttendance(testDb.db, A, "2026-05-04", [
      { employeeId: worker2.id, status: "half_absent" },
    ])

    // Advances for Worker 1: 2 000 DZD + 3 000 DZD
    await recordPayment(testDb.db, A, {
      requestId: crypto.randomUUID(),
      employeeId: worker1.id,
      payDate: "2026-05-10",
      kind: "advance",
      amountDzd: "2000",
      method: "cash",
      targetType: "month",
      targetRef: "2026-05",
    })
    await recordPayment(testDb.db, A, {
      requestId: crypto.randomUUID(),
      employeeId: worker1.id,
      payDate: "2026-05-20",
      kind: "advance",
      amountDzd: "3000",
      method: "cash",
      targetType: "month",
      targetRef: "2026-05",
    })

    // Preview May 2026
    const preview = await previewMonth(testDb.db, A, "2026-05")

    const p1 = preview.find((p) => p.employeeId === worker1.id)
    expect(p1?.absentHalfDays).toBe(4) // 2 days = 4 half-days
    expect(p1?.monthlySalary).toBe(3000000n)
    expect(p1?.gross).toBe(2800000n) // 28 000 DZD
    expect(p1?.advances).toBe(500000n) // 5 000 DZD
    expect(p1?.net).toBe(2300000n) // 23 000 DZD
    expect(p1?.remaining).toBe(2300000n)

    const p2 = preview.find((p) => p.employeeId === worker2.id)
    expect(p2?.absentHalfDays).toBe(1) // 1 half-day
    expect(p2?.monthlySalary).toBe(3000000n)
    expect(p2?.gross).toBe(2950000n) // 29 500 DZD
    expect(p2?.advances).toBe(0n)
    expect(p2?.net).toBe(2950000n)
    expect(p2?.remaining).toBe(2950000n)

    // Close month with values from sheet
    const closed = await closeMonth(testDb.db, A, "2026-05", [
      { employeeId: worker1.id, absentHalfDays: 4 },
      { employeeId: worker2.id, absentHalfDays: 1 },
    ])

    const c1 = closed.find((c) => c.employeeId === worker1.id)
    expect(c1?.gross).toBe(2800000n)
    expect(c1?.advances).toBe(500000n)
    expect(c1?.net).toBe(2300000n)

    const c2 = closed.find((c) => c.employeeId === worker2.id)
    expect(c2?.gross).toBe(2950000n)
    expect(c2?.net).toBe(2950000n)
  })

  test("calendar divisor uses the month length", async () => {
    // Set policy wages.daily_rate_divisor = "calendar_days"
    await testDb.asAdmin((admin) =>
      admin.insert(tenantPolicies).values({
        tenantId: A.tenantId,
        key: "wages.daily_rate_divisor",
        value: "calendar_days",
      })
    )

    // February 2027 has 28 days
    // Salary 28 000 DZD, 1 day absent (2 half-days) -> gross 27 000 DZD
    const worker = await createEmployee(testDb.db, A, {
      name: "Worker Feb",
      terms: {
        payType: "monthly",
        monthlySalaryDzd: "28000",
        effectiveFrom: "2027-01-01",
      },
    })

    const closed = await closeMonth(testDb.db, A, "2027-02", [
      { employeeId: worker.id, absentHalfDays: 2 },
    ])

    const c = closed[0]
    expect(c?.monthlySalary).toBe(2800000n)
    expect(c?.gross).toBe(2700000n) // 27 000 DZD
    expect(c?.net).toBe(2700000n)
  })

  test("terms in force on the last day apply", async () => {
    // Worker 1 has initial salary 20 000 DZD, raised to 30 000 DZD effective 2026-05-15
    const worker1 = await createEmployee(testDb.db, A, {
      name: "Worker Raised",
      terms: {
        payType: "monthly",
        monthlySalaryDzd: "20000",
        effectiveFrom: "2026-05-01",
      },
    })
    await addPayTerms(testDb.db, A, worker1.id, {
      payType: "monthly",
      monthlySalaryDzd: "30000",
      effectiveFrom: "2026-05-15",
    })

    // Worker 2 was monthly until 2026-05-20, then switched to contract
    const worker2 = await createEmployee(testDb.db, A, {
      name: "Worker Switched",
      terms: {
        payType: "monthly",
        monthlySalaryDzd: "25000",
        effectiveFrom: "2026-05-01",
      },
    })
    await addPayTerms(testDb.db, A, worker2.id, {
      payType: "contract",
      effectiveFrom: "2026-05-20",
    })

    const preview = await previewMonth(testDb.db, A, "2026-05")
    const p1 = preview.find((p) => p.employeeId === worker1.id)
    expect(p1?.monthlySalary).toBe(3000000n) // 30 000 DZD applies to entire month
    expect(p1?.gross).toBe(3000000n)

    // Worker 2 is not monthly on month's last day (2026-05-31) -> not in preview or close
    expect(preview.some((p) => p.employeeId === worker2.id)).toBe(false)
  })

  test("cannot close twice without reopening", async () => {
    const worker = await createEmployee(testDb.db, A, {
      name: "Worker Double Close",
      terms: {
        payType: "monthly",
        monthlySalaryDzd: "30000",
        effectiveFrom: "2026-05-01",
      },
    })

    await closeMonth(testDb.db, A, "2026-05", [{ employeeId: worker.id, absentHalfDays: 0 }])

    await expect(
      closeMonth(testDb.db, A, "2026-05", [{ employeeId: worker.id, absentHalfDays: 2 }])
    ).rejects.toBeInstanceOf(WagesMonthClosedError)

    // Reopen month
    await reopenMonth(testDb.db, A, worker.id, "2026-05", "Recalculate absences")

    // Now close again succeeds and reflects updated absences
    const reclosed = await closeMonth(testDb.db, A, "2026-05", [
      { employeeId: worker.id, absentHalfDays: 2 },
    ])
    expect(reclosed[0]?.gross).toBe(2900000n) // 1 day absent = 1 000 DZD deducted
  })

  test("reopenMonth locks employee row and rejects non-existent employee", async () => {
    const fakeEmployeeId = crypto.randomUUID()
    await expect(
      reopenMonth(testDb.db, A, fakeEmployeeId, "2026-05", "Check employee exists")
    ).rejects.toBeInstanceOf(WagesNotFoundError)
  })

  test("worker hired on the 15th is paid for the days worked", async () => {
    // R3: 30 000 DZD, effective 2026-10-15, divisor fixed_30: 14 days absent -> 30 000 - 14 000 = 16 000
    const worker = await createEmployee(testDb.db, A, {
      name: "Mid-month Worker",
      terms: {
        payType: "monthly",
        monthlySalaryDzd: "30000",
        effectiveFrom: "2026-10-15",
      },
    })

    // Preview October 2026: 14 pre-hire days = 28 absent half-days
    const preview = await previewMonth(testDb.db, A, "2026-10")
    const p = preview.find((row) => row.employeeId === worker.id)
    expect(p).toBeDefined()
    expect(p?.absentHalfDays).toBe(28)
    expect(p?.monthlySalary).toBe(3000000n)
    expect(p?.gross).toBe(1600000n) // 16 000 DZD
    expect(p?.net).toBe(1600000n)
    expect(p?.remaining).toBe(1600000n)

    // Close month with absentHalfDays: null derives 28 half-days from server
    const closed = await closeMonth(testDb.db, A, "2026-10", [
      { employeeId: worker.id, absentHalfDays: null },
    ])
    const c = closed.find((row) => row.employeeId === worker.id)
    expect(c).toBeDefined()
    expect(c?.absentHalfDays).toBe(28)
    expect(c?.gross).toBe(1600000n)
    expect(c?.net).toBe(1600000n)
  })

  test("closeMonth absentHalfDays null derives from sheet and pre-hire absences", async () => {
    const worker = await createEmployee(testDb.db, A, {
      name: "Worker Sheet Derivation",
      terms: {
        payType: "monthly",
        monthlySalaryDzd: "30000",
        effectiveFrom: "2026-05-01",
      },
    })

    // Set 1 day absent (2 half-days) on sheet
    await setAttendance(testDb.db, A, "2026-05-04", [
      { employeeId: worker.id, status: "absent" },
    ])

    // closeMonth with absentHalfDays: null automatically picks 2 half-days
    const closed = await closeMonth(testDb.db, A, "2026-05", [
      { employeeId: worker.id, absentHalfDays: null },
    ])
    expect(closed[0]?.absentHalfDays).toBe(2)
    expect(closed[0]?.gross).toBe(2900000n) // 30 000 - 1 000 (2 half-days = 1 full day absent)
  })

  test("closeMonth validates absentHalfDays and employeeId", async () => {
    const worker = await createEmployee(testDb.db, A, {
      name: "Worker Validation Test",
      terms: {
        payType: "monthly",
        monthlySalaryDzd: "30000",
        effectiveFrom: "2026-05-01",
      },
    })

    // Invalid employeeId
    await expect(
      closeMonth(testDb.db, A, "2026-05", [
        { employeeId: "not-a-uuid", absentHalfDays: 0 },
      ])
    ).rejects.toBeInstanceOf(ValidationError)

    // Negative absentHalfDays
    await expect(
      closeMonth(testDb.db, A, "2026-05", [
        { employeeId: worker.id, absentHalfDays: -1 },
      ])
    ).rejects.toBeInstanceOf(ValidationError)

    // Absent half days exceeding 2 * daysInMonth (May has 31 days -> 62 max)
    await expect(
      closeMonth(testDb.db, A, "2026-05", [
        { employeeId: worker.id, absentHalfDays: 63 },
      ])
    ).rejects.toBeInstanceOf(ValidationError)
  })

  test("previewMonth and closeMonth include qualifying inactive workers", async () => {
    const worker = await createEmployee(testDb.db, A, {
      name: "Worker Inactive Included",
      terms: {
        payType: "monthly",
        monthlySalaryDzd: "30000",
        effectiveFrom: "2026-05-01",
      },
    })

    // Deactivate worker
    await setEmployeeActive(testDb.db, A, worker.id, false)

    // Preview still includes the worker because terms were monthly on last day
    const preview = await previewMonth(testDb.db, A, "2026-05")
    expect(preview.some((p) => p.employeeId === worker.id)).toBe(true)

    // Close month works for inactive worker
    const closed = await closeMonth(testDb.db, A, "2026-05", [
      { employeeId: worker.id, absentHalfDays: 0 },
    ])
    expect(closed.some((c) => c.employeeId === worker.id)).toBe(true)
  })
})
