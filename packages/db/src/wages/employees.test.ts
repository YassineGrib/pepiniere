import { ConflictError, DEFAULT_ROLES } from "@workspace/domain"
import { afterEach, beforeEach, describe, expect, test } from "vitest"

import { createTestDb } from "../client.ts"
import { tenants } from "../schema.ts"
import { PermissionDeniedError, type TenantContext } from "../tenant.ts"
import { setAttendance } from "./attendance.ts"
import {
  addPayTerms,
  createEmployee,
  getEmployee,
  listEmployees,
  setEmployeeActive,
  updateEmployee,
} from "./employees.ts"
import { closeMonth } from "./payroll.ts"
import { recordPayment } from "./payments.ts"
import { WagesTermsOverlapError } from "./shared.ts"

let testDb: Awaited<ReturnType<typeof createTestDb>>
let A: TenantContext
let recordOnlyA: TenantContext
let viewOnlyA: TenantContext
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
  recordOnlyA = {
    tenantId: tenantA,
    userId: "record-only-a",
    permissions: ["wages.record"],
  }
  viewOnlyA = {
    tenantId: tenantA,
    userId: "view-only-a",
    permissions: ["wages.view"],
  }
  viewerA = {
    tenantId: tenantA,
    userId: "viewer-a",
    permissions: DEFAULT_ROLES.viewer,
  }
})

afterEach(async () => {
  await testDb.close()
})

describe("employees repository", () => {
  test("creates employee and initial terms in one transaction", async () => {
    const emp = await createEmployee(testDb.db, A, {
      name: "Ahmed Worker",
      phone: "0555001122",
      notes: "First employee",
      active: true,
      terms: {
        payType: "monthly",
        monthlySalaryDzd: "30000",
        effectiveFrom: "2026-01-01",
      },
    })

    expect(emp.name).toBe("Ahmed Worker")
    expect(emp.phone).toBe("0555001122")
    expect(emp.notes).toBe("First employee")
    expect(emp.active).toBe(true)
    expect(emp.terms).toHaveLength(1)
    const firstTerm = emp.terms[0]
    expect(firstTerm?.payType).toBe("monthly")
    expect(firstTerm?.monthlySalary).toBe(3000000n)
    expect(firstTerm?.effectiveFrom).toBe("2026-01-01")

    const list = await listEmployees(testDb.db, A)
    expect(list.some((e) => e.id === emp.id)).toBe(true)
  })

  test("addPayTerms refuses duplicate effective_from", async () => {
    const emp = await createEmployee(testDb.db, A, {
      name: "Karim Terms",
      terms: {
        payType: "monthly",
        monthlySalaryDzd: "30000",
        effectiveFrom: "2026-01-01",
      },
    })

    await expect(
      addPayTerms(testDb.db, A, emp.id, {
        payType: "monthly",
        monthlySalaryDzd: "35000",
        effectiveFrom: "2026-01-01",
      })
    ).rejects.toBeInstanceOf(WagesTermsOverlapError)

    const updated = await addPayTerms(testDb.db, A, emp.id, {
      payType: "monthly",
      monthlySalaryDzd: "35000",
      effectiveFrom: "2026-06-01",
    })
    expect(updated.effectiveFrom).toBe("2026-06-01")
    expect(updated.monthlySalary).toBe(3500000n)

    const detail = await getEmployee(testDb.db, A, emp.id)
    expect(detail.terms).toHaveLength(2)
  })

  test("updateEmployee and setEmployeeActive work as expected", async () => {
    const emp = await createEmployee(testDb.db, A, {
      name: "Samir Update",
      terms: {
        payType: "monthly",
        monthlySalaryDzd: "25000",
        effectiveFrom: "2026-01-01",
      },
    })

    const updated = await updateEmployee(testDb.db, A, emp.id, {
      name: "Samir Updated",
      phone: "0770112233",
      notes: "Updated note",
    })
    expect(updated.name).toBe("Samir Updated")
    expect(updated.phone).toBe("0770112233")

    const deactivated = await setEmployeeActive(testDb.db, A, emp.id, false)
    expect(deactivated.active).toBe(false)
  })

  test("listEmployees filters by active, payType, and onDate", async () => {
    const m = await createEmployee(testDb.db, A, {
      name: "Worker Monthly",
      terms: {
        payType: "monthly",
        monthlySalaryDzd: "30000",
        effectiveFrom: "2026-01-01",
      },
    })

    const c = await createEmployee(testDb.db, A, {
      name: "Worker Contract",
      terms: {
        payType: "contract",
        effectiveFrom: "2026-01-01",
      },
    })

    const onlyMonthly = await listEmployees(testDb.db, A, { payType: "monthly" })
    expect(onlyMonthly.some((e) => e.id === m.id)).toBe(true)
    expect(onlyMonthly.some((e) => e.id === c.id)).toBe(false)

    const onlyContract = await listEmployees(testDb.db, A, { payType: "contract" })
    expect(onlyContract.some((e) => e.id === m.id)).toBe(false)
    expect(onlyContract.some((e) => e.id === c.id)).toBe(true)
  })

  test("amounts hidden without wages.view", async () => {
    const emp = await createEmployee(testDb.db, A, {
      name: "Fatima Secret",
      terms: {
        payType: "monthly",
        monthlySalaryDzd: "30000",
        effectiveFrom: "2026-01-01",
      },
    })

    await closeMonth(testDb.db, A, "2026-05", [{ employeeId: emp.id, absentHalfDays: 0 }])

    await recordPayment(testDb.db, A, {
      requestId: crypto.randomUUID(),
      employeeId: emp.id,
      payDate: "2026-06-01",
      kind: "payment",
      amountDzd: "10000",
      method: "cash",
      targetType: "month",
      targetRef: "2026-05",
    })

    const listWithoutView = await listEmployees(testDb.db, recordOnlyA)
    const empInList = listWithoutView.find((e) => e.id === emp.id)
    expect(empInList?.monthlySalary).toBeNull()

    const detailWithoutView = await getEmployee(testDb.db, recordOnlyA, emp.id)
    expect(detailWithoutView.balance).toBeNull()
    expect(detailWithoutView.terms[0]?.monthlySalary).toBeNull()
    const m5 = detailWithoutView.months.find((m) => m.month === "2026-05")
    expect(m5?.monthlySalary).toBeNull()
    expect(m5?.gross).toBeNull()
    expect(m5?.advances).toBeNull()
    expect(m5?.net).toBeNull()
    expect(m5?.paid).toBeNull()
    expect(m5?.remaining).toBeNull()
    expect(detailWithoutView.payments[0]?.amount).toBeNull()

    const detailWithView = await getEmployee(testDb.db, viewOnlyA, emp.id)
    expect(detailWithView.balance).not.toBeNull()
    expect(detailWithView.terms[0]?.monthlySalary).toBe(3000000n)
    const m5View = detailWithView.months.find((m) => m.month === "2026-05")
    expect(m5View?.gross).toBe(3000000n)
    expect(m5View?.net).toBe(3000000n)
    expect(m5View?.paid).toBe(1000000n)
    expect(m5View?.remaining).toBe(2000000n)
    expect(detailWithView.payments[0]?.amount).toBe(1000000n)
  })

  test("viewer cannot read or write employee data without wages permissions", async () => {
    await expect(listEmployees(testDb.db, viewerA)).rejects.toBeInstanceOf(PermissionDeniedError)
    await expect(
      createEmployee(testDb.db, viewerA, {
        name: "Unauthorized",
        terms: { payType: "contract", effectiveFrom: "2026-01-01" },
      })
    ).rejects.toBeInstanceOf(PermissionDeniedError)
  })

  test("addPayTerms refuses new terms whose pay type is not monthly when month has activity", async () => {
    // Case 1: worker with an advance
    const worker1 = await createEmployee(testDb.db, A, {
      name: "Worker Terms Advance Locked",
      terms: {
        payType: "monthly",
        monthlySalaryDzd: "30000",
        effectiveFrom: "2026-05-01",
      },
    })
    await recordPayment(testDb.db, A, {
      requestId: crypto.randomUUID(),
      employeeId: worker1.id,
      payDate: "2026-05-10",
      kind: "advance",
      amountDzd: "5000",
      method: "cash",
      targetType: "month",
      targetRef: "2026-05",
    })

    // Changing to contract in May 2026 is refused
    await expect(
      addPayTerms(testDb.db, A, worker1.id, {
        payType: "contract",
        effectiveFrom: "2026-05-15",
      })
    ).rejects.toBeInstanceOf(ConflictError)

    // Case 2: worker with attendance
    const worker2 = await createEmployee(testDb.db, A, {
      name: "Worker Terms Attendance Locked",
      terms: {
        payType: "monthly",
        monthlySalaryDzd: "30000",
        effectiveFrom: "2026-05-01",
      },
    })
    await setAttendance(testDb.db, A, "2026-05-08", [
      { employeeId: worker2.id, status: "present" },
    ])

    // Changing to contract in May 2026 is refused
    await expect(
      addPayTerms(testDb.db, A, worker2.id, {
        payType: "contract",
        effectiveFrom: "2026-05-15",
      })
    ).rejects.toBeInstanceOf(ConflictError)
  })

  test("addPayTerms refuses terms whose effective_from falls inside a closed month", async () => {
    const worker = await createEmployee(testDb.db, A, {
      name: "Worker Closed Month Terms",
      terms: {
        payType: "monthly",
        monthlySalaryDzd: "30000",
        effectiveFrom: "2026-05-01",
      },
    })

    await closeMonth(testDb.db, A, "2026-05", [{ employeeId: worker.id, absentHalfDays: 0 }])

    // Adding any terms (even monthly) inside the closed month is refused
    await expect(
      addPayTerms(testDb.db, A, worker.id, {
        payType: "monthly",
        monthlySalaryDzd: "35000",
        effectiveFrom: "2026-05-20",
      })
    ).rejects.toBeInstanceOf(ConflictError)

    // Adding terms in next (open) month succeeds
    const updated = await addPayTerms(testDb.db, A, worker.id, {
      payType: "monthly",
      monthlySalaryDzd: "35000",
      effectiveFrom: "2026-06-01",
    })
    expect(updated.monthlySalary).toBe(3500000n)
  })
})
