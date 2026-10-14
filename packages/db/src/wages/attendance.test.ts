import { DEFAULT_ROLES, ValidationError } from "@workspace/domain"
import { afterEach, beforeEach, describe, expect, test } from "vitest"

import { createTestDb } from "../client.ts"
import { tenants } from "../schema.ts"
import { PermissionDeniedError, type TenantContext } from "../tenant.ts"
import { getAttendanceSheet, setAttendance } from "./attendance.ts"
import { createEmployee, setEmployeeActive } from "./employees.ts"
import { closeMonth, reopenMonth } from "./payroll.ts"
import { WagesMonthClosedError, WagesNotMonthlyError } from "./shared.ts"

let testDb: Awaited<ReturnType<typeof createTestDb>>
let A: TenantContext
let viewerA: TenantContext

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
  viewerA = {
    tenantId: tenantA,
    userId: "viewer-a",
    permissions: DEFAULT_ROLES.viewer,
  }
})

afterEach(async () => {
  await testDb.close()
})

describe("attendance repository", () => {
  test("attendance sheet lists only monthly workers", async () => {
    const monthlyWorker = await createEmployee(testDb.db, A, {
      name: "Monthly Ali",
      terms: {
        payType: "monthly",
        monthlySalaryDzd: "30000",
        effectiveFrom: "2026-05-01",
      },
    })

    const contractWorker = await createEmployee(testDb.db, A, {
      name: "Contract Bilel",
      terms: {
        payType: "contract",
        effectiveFrom: "2026-05-01",
      },
    })

    const sheet = await getAttendanceSheet(testDb.db, A, "2026-05-10")
    expect(sheet.rows.some((r) => r.employeeId === monthlyWorker.id)).toBe(true)
    expect(sheet.rows.some((r) => r.employeeId === contractWorker.id)).toBe(false)

    // Setting attendance for contract worker throws notMonthly error
    await expect(
      setAttendance(testDb.db, A, "2026-05-10", [
        { employeeId: contractWorker.id, status: "present" },
      ])
    ).rejects.toBeInstanceOf(WagesNotMonthlyError)
  })

  test("viewer cannot record attendance", async () => {
    const monthlyWorker = await createEmployee(testDb.db, A, {
      name: "Monthly Jamel",
      terms: {
        payType: "monthly",
        monthlySalaryDzd: "30000",
        effectiveFrom: "2026-05-01",
      },
    })

    await expect(
      setAttendance(testDb.db, viewerA, "2026-05-10", [
        { employeeId: monthlyWorker.id, status: "absent" },
      ])
    ).rejects.toBeInstanceOf(PermissionDeniedError)
  })

  test("closed month cannot change until reopened", async () => {
    const worker = await createEmployee(testDb.db, A, {
      name: "Worker Closed Month",
      terms: {
        payType: "monthly",
        monthlySalaryDzd: "30000",
        effectiveFrom: "2026-05-01",
      },
    })

    // Set initial attendance
    await setAttendance(testDb.db, A, "2026-05-10", [
      { employeeId: worker.id, status: "absent" },
    ])

    // Close the month of May 2026
    await closeMonth(testDb.db, A, "2026-05", [
      { employeeId: worker.id, absentHalfDays: 2 },
    ])

    // Trying to edit attendance for May 2026 is refused
    await expect(
      setAttendance(testDb.db, A, "2026-05-10", [
        { employeeId: worker.id, status: "present" },
      ])
    ).rejects.toBeInstanceOf(WagesMonthClosedError)

    // Reopen month
    await reopenMonth(testDb.db, A, worker.id, "2026-05", "Need correction")

    // Now attendance edit is allowed
    const updatedSheet = await setAttendance(testDb.db, A, "2026-05-10", [
      { employeeId: worker.id, status: "present" },
    ])
    const row = updatedSheet.rows.find((r) => r.employeeId === worker.id)
    expect(row?.status).toBe("present")
  })

  test("setAttendance accepts inactive workers that are listed", async () => {
    const worker = await createEmployee(testDb.db, A, {
      name: "Worker Inactive Attendance",
      terms: {
        payType: "monthly",
        monthlySalaryDzd: "30000",
        effectiveFrom: "2026-05-01",
      },
    })

    // Deactivate worker
    await setEmployeeActive(testDb.db, A, worker.id, false)

    // Setting attendance for deactivated worker who was monthly on date succeeds
    const sheet = await setAttendance(testDb.db, A, "2026-05-10", [
      { employeeId: worker.id, status: "absent" },
    ])
    const row = sheet.rows.find((r) => r.employeeId === worker.id)
    expect(row?.status).toBe("absent")

    // The inactive worker with attendance is now listed on the sheet
    const retrievedSheet = await getAttendanceSheet(testDb.db, A, "2026-05-10")
    expect(retrievedSheet.rows.some((r) => r.employeeId === worker.id)).toBe(true)
  })

  test("attendance functions validate input dates and employee ids", async () => {
    await expect(
      getAttendanceSheet(testDb.db, A, "not-a-date")
    ).rejects.toBeInstanceOf(ValidationError)

    await expect(
      setAttendance(testDb.db, A, "invalid-date", [])
    ).rejects.toBeInstanceOf(ValidationError)

    await expect(
      setAttendance(testDb.db, A, "2026-05-10", [
        { employeeId: "not-a-uuid", status: "present" },
      ])
    ).rejects.toBeInstanceOf(ValidationError)
  })
})
