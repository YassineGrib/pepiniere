import { afterEach, beforeEach, describe, expect, test } from "vitest"
import { eq } from "drizzle-orm"

import { DEFAULT_ROLES } from "@workspace/domain"

import { createTestDb } from "../client.ts"
import {
  attendance,
  employeePayTerms,
  employees,
  payrollMonths,
  tenants,
  wagePayments,
} from "../schema.ts"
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
        { name: "Pépinière A", slug: "pepiniere-a" },
        { name: "Pépinière B", slug: "pepiniere-b" },
      ])
      .returning({ id: tenants.id })
  )
  const tenantA = rows[0]?.id
  const tenantB = rows[1]?.id
  if (!tenantA || !tenantB) throw new Error("failed to seed tenants")

  A = { tenantId: tenantA, userId: "owner-a", permissions: DEFAULT_ROLES.owner }
  B = { tenantId: tenantB, userId: "owner-b", permissions: DEFAULT_ROLES.owner }
})

afterEach(async () => {
  await testDb.close()
})

function errorMessage(err: unknown): string {
  const e = err as (Error & { cause?: Error }) | null | undefined
  return String(e?.cause?.message ?? e?.message ?? "")
}

describe("wages schema and RLS", () => {
  test("tenant isolation on all five tables", async () => {
    const [empA] = await testDb.asAdmin((admin) =>
      admin
        .insert(employees)
        .values({
          tenantId: A.tenantId,
          name: "Ali Larbi",
          phone: "0550123456",
          notes: "Chef d'équipe",
          active: true,
        })
        .returning()
    )
    if (!empA) throw new Error("failed to seed employee A")

    const [termsA] = await testDb.asAdmin((admin) =>
      admin
        .insert(employeePayTerms)
        .values({
          tenantId: A.tenantId,
          employeeId: empA.id,
          payType: "monthly",
          monthlySalary: 3500000n,
          effectiveFrom: "2026-01-01",
        })
        .returning()
    )
    if (!termsA) throw new Error("failed to seed pay terms A")

    const [attA] = await testDb.asAdmin((admin) =>
      admin
        .insert(attendance)
        .values({
          tenantId: A.tenantId,
          employeeId: empA.id,
          date: "2026-05-02",
          status: "present",
        })
        .returning()
    )
    if (!attA) throw new Error("failed to seed attendance A")

    const [pmA] = await testDb.asAdmin((admin) =>
      admin
        .insert(payrollMonths)
        .values({
          tenantId: A.tenantId,
          employeeId: empA.id,
          month: "2026-05",
          absentHalfDays: 2,
          monthlySalary: 3500000n,
          gross: 3266667n,
          advances: 500000n,
          net: 2766667n,
          status: "closed",
          closedBy: "owner-a",
          closedAt: new Date(),
        })
        .returning()
    )
    if (!pmA) throw new Error("failed to seed payroll months A")

    const [payA] = await testDb.asAdmin((admin) =>
      admin
        .insert(wagePayments)
        .values({
          tenantId: A.tenantId,
          employeeId: empA.id,
          payDate: "2026-05-15",
          kind: "advance",
          amount: 500000n,
          method: "cash",
          targetType: "month",
          targetRef: "2026-05",
          note: "Avance mi-mai",
        })
        .returning()
    )
    if (!payA) throw new Error("failed to seed wage payment A")

    // Tenant B queries all five tables and sees empty arrays
    const bEmployees = await runAsTenant(testDb.db, B, null, (tx) => tx.select().from(employees))
    expect(bEmployees).toEqual([])

    const bTerms = await runAsTenant(testDb.db, B, null, (tx) => tx.select().from(employeePayTerms))
    expect(bTerms).toEqual([])

    const bAttendance = await runAsTenant(testDb.db, B, null, (tx) => tx.select().from(attendance))
    expect(bAttendance).toEqual([])

    const bPayroll = await runAsTenant(testDb.db, B, null, (tx) => tx.select().from(payrollMonths))
    expect(bPayroll).toEqual([])

    const bPayments = await runAsTenant(testDb.db, B, null, (tx) => tx.select().from(wagePayments))
    expect(bPayments).toEqual([])

    // Tenant A queries all five tables and sees its seeded rows
    const aEmployees = await runAsTenant(testDb.db, A, null, (tx) => tx.select().from(employees))
    expect(aEmployees).toHaveLength(1)
    expect(aEmployees[0]?.id).toBe(empA.id)

    const aTerms = await runAsTenant(testDb.db, A, null, (tx) => tx.select().from(employeePayTerms))
    expect(aTerms).toHaveLength(1)
    expect(aTerms[0]?.id).toBe(termsA.id)

    const aAttendance = await runAsTenant(testDb.db, A, null, (tx) => tx.select().from(attendance))
    expect(aAttendance).toHaveLength(1)
    expect(aAttendance[0]?.id).toBe(attA.id)

    const aPayroll = await runAsTenant(testDb.db, A, null, (tx) => tx.select().from(payrollMonths))
    expect(aPayroll).toHaveLength(1)
    expect(aPayroll[0]?.id).toBe(pmA.id)

    const aPayments = await runAsTenant(testDb.db, A, null, (tx) => tx.select().from(wagePayments))
    expect(aPayments).toHaveLength(1)
    expect(aPayments[0]?.id).toBe(payA.id)
  })

  test("wage payments cannot be updated", async () => {
    const [empA] = await testDb.asAdmin((admin) =>
      admin
        .insert(employees)
        .values({
          tenantId: A.tenantId,
          name: "Mourad Boudiaf",
          phone: "0550998877",
          active: true,
        })
        .returning()
    )
    if (!empA) throw new Error("failed to seed employee A")

    const [pay] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .insert(wagePayments)
        .values({
          tenantId: A.tenantId,
          employeeId: empA.id,
          payDate: "2026-05-10",
          kind: "payment",
          amount: 2500000n,
          method: "cash",
          targetType: "month",
          targetRef: "2026-04",
        })
        .returning()
    )
    if (!pay) throw new Error("failed to insert wage payment")

    // UPDATE on wage_payments is forbidden for app_user
    let updateError: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx
          .update(wagePayments)
          .set({ amount: 9999999n })
          .where(eq(wagePayments.id, pay.id))
      )
    } catch (err) {
      updateError = err
    }
    expect(updateError).not.toBeNull()
    expect(errorMessage(updateError)).toMatch(/permission denied/i)

    // DELETE on wage_payments is forbidden for app_user
    let deleteError: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx.delete(wagePayments).where(eq(wagePayments.id, pay.id))
      )
    } catch (err) {
      deleteError = err
    }
    expect(deleteError).not.toBeNull()
    expect(errorMessage(deleteError)).toMatch(/permission denied/i)
  })

  test("attendance is unique per worker and day", async () => {
    const [emp] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .insert(employees)
        .values({
          tenantId: A.tenantId,
          name: "Said Mansouri",
          active: true,
        })
        .returning()
    )
    if (!emp) throw new Error("failed to insert employee")

    await runAsTenant(testDb.db, A, null, (tx) =>
      tx.insert(attendance).values({
        tenantId: A.tenantId,
        employeeId: emp.id,
        date: "2026-05-10",
        status: "present",
      })
    )

    let duplicateError: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx.insert(attendance).values({
          tenantId: A.tenantId,
          employeeId: emp.id,
          date: "2026-05-10",
          status: "absent",
        })
      )
    } catch (err) {
      duplicateError = err
    }
    expect(duplicateError).not.toBeNull()
    expect(errorMessage(duplicateError)).toMatch(/attendance_key|unique|duplicate/i)
  })

  test("employee names are unique case-insensitively", async () => {
    const [created] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .insert(employees)
        .values({
          tenantId: A.tenantId,
          name: "Karim Belhadj",
          active: true,
        })
        .returning()
    )
    if (!created) throw new Error("failed to insert employee")

    // Same name in different casing in Tenant A fails
    let duplicateError: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx.insert(employees).values({
          tenantId: A.tenantId,
          name: "karim belhadj",
          active: true,
        })
      )
    } catch (err) {
      duplicateError = err
    }
    expect(duplicateError).not.toBeNull()
    expect(errorMessage(duplicateError)).toMatch(/employees_tenant_name_ci|unique|duplicate/i)

    // Same name in Tenant B succeeds (tenant isolation)
    const [createdB] = await runAsTenant(testDb.db, B, null, (tx) =>
      tx
        .insert(employees)
        .values({
          tenantId: B.tenantId,
          name: "karim belhadj",
          active: true,
        })
        .returning()
    )
    expect(createdB?.id).toBeDefined()
  })

  test("monthly terms need a salary", async () => {
    const [emp] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .insert(employees)
        .values({
          tenantId: A.tenantId,
          name: "Khaled Meziane",
          active: true,
        })
        .returning()
    )
    if (!emp) throw new Error("failed to insert employee")

    // Monthly terms with null salary must be rejected by check constraint
    let nullSalaryError: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx.insert(employeePayTerms).values({
          tenantId: A.tenantId,
          employeeId: emp.id,
          payType: "monthly",
          monthlySalary: null,
          effectiveFrom: "2026-01-01",
        })
      )
    } catch (err) {
      nullSalaryError = err
    }
    expect(nullSalaryError).not.toBeNull()
    expect(errorMessage(nullSalaryError)).toMatch(/employee_pay_terms_salary_check|check/i)

    // Monthly terms with zero salary must be rejected by check constraint
    let zeroSalaryError: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx.insert(employeePayTerms).values({
          tenantId: A.tenantId,
          employeeId: emp.id,
          payType: "monthly",
          monthlySalary: 0n,
          effectiveFrom: "2026-02-01",
        })
      )
    } catch (err) {
      zeroSalaryError = err
    }
    expect(zeroSalaryError).not.toBeNull()
    expect(errorMessage(zeroSalaryError)).toMatch(/employee_pay_terms_salary_check|check/i)

    // Monthly terms with positive salary succeeds
    const [validMonthly] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .insert(employeePayTerms)
        .values({
          tenantId: A.tenantId,
          employeeId: emp.id,
          payType: "monthly",
          monthlySalary: 3000000n,
          effectiveFrom: "2026-01-01",
        })
        .returning()
    )
    expect(validMonthly?.monthlySalary).toBe(3000000n)

    // Contract terms without monthly salary succeeds
    const [validContract] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .insert(employeePayTerms)
        .values({
          tenantId: A.tenantId,
          employeeId: emp.id,
          payType: "contract",
          monthlySalary: null,
          effectiveFrom: "2026-06-01",
        })
        .returning()
    )
    expect(validContract?.payType).toBe("contract")
  })
})
