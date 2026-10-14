import { DEFAULT_ROLES } from "@workspace/domain"
import { afterEach, beforeEach, describe, expect, test } from "vitest"

import { createTestDb } from "../client.ts"
import { tenants } from "../schema.ts"
import type { TenantContext } from "../tenant.ts"
import { createEmployee, setEmployeeActive } from "./employees.ts"
import { closeMonth, previewMonth, reopenMonth } from "./payroll.ts"
import { listPayments, recordPayment, reversePayment } from "./payments.ts"
import {
  WagesAlreadyReversedError,
  WagesInactiveEmployeeError,
  WagesMonthClosedError,
  WagesMonthNotClosedError,
  WagesNotMonthlyError,
} from "./shared.ts"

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

describe("payments repository", () => {
  test("payment only on a closed month", async () => {
    const worker = await createEmployee(testDb.db, A, {
      name: "Worker Pay Check",
      terms: {
        payType: "monthly",
        monthlySalaryDzd: "30000",
        effectiveFrom: "2026-05-01",
      },
    })

    // Advance to an open month is allowed
    const adv = await recordPayment(testDb.db, A, {
      employeeId: worker.id,
      payDate: "2026-05-10",
      kind: "advance",
      amountDzd: "5000",
      method: "cash",
      targetType: "month",
      targetRef: "2026-05",
    })
    expect(adv.kind).toBe("advance")
    expect(adv.amount).toBe(500000n)

    // Payment to an open month is REFUSED with errors.wages.monthNotClosed
    await expect(
      recordPayment(testDb.db, A, {
        employeeId: worker.id,
        payDate: "2026-05-31",
        kind: "payment",
        amountDzd: "25000",
        method: "bank",
        targetType: "month",
        targetRef: "2026-05",
      })
    ).rejects.toBeInstanceOf(WagesMonthNotClosedError)

    // Close the month
    await closeMonth(testDb.db, A, "2026-05", [{ employeeId: worker.id, absentHalfDays: 0 }])

    // After closing the month, payment succeeds
    const pay = await recordPayment(testDb.db, A, {
      employeeId: worker.id,
      payDate: "2026-05-31",
      kind: "payment",
      amountDzd: "25000",
      method: "bank",
      targetType: "month",
      targetRef: "2026-05",
    })
    expect(pay.kind).toBe("payment")
    expect(pay.amount).toBe(2500000n)

    // Once closed, new advances to that month are refused
    await expect(
      recordPayment(testDb.db, A, {
        employeeId: worker.id,
        payDate: "2026-06-01",
        kind: "advance",
        amountDzd: "1000",
        method: "cash",
        targetType: "month",
        targetRef: "2026-05",
      })
    ).rejects.toBeInstanceOf(WagesMonthClosedError)
  })

  test("reversed advance is not deducted", async () => {
    const worker = await createEmployee(testDb.db, A, {
      name: "Worker Reversal",
      terms: {
        payType: "monthly",
        monthlySalaryDzd: "30000",
        effectiveFrom: "2026-05-01",
      },
    })

    // Record two advances: 2 000 DZD and 3 000 DZD
    const adv1 = await recordPayment(testDb.db, A, {
      employeeId: worker.id,
      payDate: "2026-05-10",
      kind: "advance",
      amountDzd: "2000",
      method: "cash",
      targetType: "month",
      targetRef: "2026-05",
    })
    await recordPayment(testDb.db, A, {
      employeeId: worker.id,
      payDate: "2026-05-15",
      kind: "advance",
      amountDzd: "3000",
      method: "cash",
      targetType: "month",
      targetRef: "2026-05",
    })

    // Before reversal: preview shows 5 000 DZD advances, net 25 000 DZD
    const prevBefore = await previewMonth(testDb.db, A, "2026-05")
    const pBefore = prevBefore.find((p) => p.employeeId === worker.id)
    expect(pBefore?.advances).toBe(500000n)
    expect(pBefore?.net).toBe(2500000n)

    // Reverse the 2 000 DZD advance
    const rev = await reversePayment(testDb.db, A, adv1.id, "Entered in error")
    expect(rev.isReversal).toBe(true)
    expect(rev.reversesId).toBe(adv1.id)

    // Reversing a second time is refused
    await expect(
      reversePayment(testDb.db, A, adv1.id, "Second attempt")
    ).rejects.toBeInstanceOf(WagesAlreadyReversedError)

    // Reversing a reversal is also refused
    await expect(
      reversePayment(testDb.db, A, rev.id, "Cannot reverse reversal")
    ).rejects.toBeInstanceOf(WagesAlreadyReversedError)

    // After reversal: preview shows only 3 000 DZD advances, net 27 000 DZD
    const prevAfter = await previewMonth(testDb.db, A, "2026-05")
    const pAfter = prevAfter.find((p) => p.employeeId === worker.id)
    expect(pAfter?.advances).toBe(300000n)
    expect(pAfter?.net).toBe(2700000n)
  })

  test("reversing an advance of a closed month is refused until reopened", async () => {
    const worker = await createEmployee(testDb.db, A, {
      name: "Worker Advance Closed Month",
      terms: {
        payType: "monthly",
        monthlySalaryDzd: "30000",
        effectiveFrom: "2026-05-01",
      },
    })

    const adv = await recordPayment(testDb.db, A, {
      employeeId: worker.id,
      payDate: "2026-05-10",
      kind: "advance",
      amountDzd: "5000",
      method: "cash",
      targetType: "month",
      targetRef: "2026-05",
    })

    await closeMonth(testDb.db, A, "2026-05", [{ employeeId: worker.id, absentHalfDays: 0 }])

    // Reversing advance while month is closed is refused
    await expect(
      reversePayment(testDb.db, A, adv.id, "Correction")
    ).rejects.toBeInstanceOf(WagesMonthClosedError)

    // Reopen the month
    await reopenMonth(testDb.db, A, worker.id, "2026-05", "Reopening to reverse advance")

    // Now reversal is allowed
    await reversePayment(testDb.db, A, adv.id, "Correction")

    // Reclosing recomputes net without the reversed advance
    const reclosed = await closeMonth(testDb.db, A, "2026-05", [
      { employeeId: worker.id, absentHalfDays: 0 },
    ])
    expect(reclosed[0]?.advances).toBe(0n)
    expect(reclosed[0]?.net).toBe(3000000n)
  })

  test("inactive employee and non-monthly worker checks", async () => {
    const worker = await createEmployee(testDb.db, A, {
      name: "Worker Inactive",
      terms: {
        payType: "monthly",
        monthlySalaryDzd: "30000",
        effectiveFrom: "2026-05-01",
      },
    })
    await setEmployeeActive(testDb.db, A, worker.id, false)

    await expect(
      recordPayment(testDb.db, A, {
        employeeId: worker.id,
        payDate: "2026-05-10",
        kind: "advance",
        amountDzd: "2000",
        method: "cash",
        targetType: "month",
        targetRef: "2026-05",
      })
    ).rejects.toBeInstanceOf(WagesInactiveEmployeeError)

    const contractWorker = await createEmployee(testDb.db, A, {
      name: "Worker Contract Only",
      terms: {
        payType: "contract",
        effectiveFrom: "2026-05-01",
      },
    })

    // Target month requires employee to be monthly
    await expect(
      recordPayment(testDb.db, A, {
        employeeId: contractWorker.id,
        payDate: "2026-05-10",
        kind: "advance",
        amountDzd: "2000",
        method: "cash",
        targetType: "month",
        targetRef: "2026-05",
      })
    ).rejects.toBeInstanceOf(WagesNotMonthlyError)
  })

  test("listPayments filters by employeeId, dates, and kind", async () => {
    const worker = await createEmployee(testDb.db, A, {
      name: "Worker List Filter",
      terms: {
        payType: "monthly",
        monthlySalaryDzd: "30000",
        effectiveFrom: "2026-05-01",
      },
    })

    await recordPayment(testDb.db, A, {
      employeeId: worker.id,
      payDate: "2026-05-05",
      kind: "advance",
      amountDzd: "1000",
      method: "cash",
      targetType: "month",
      targetRef: "2026-05",
    })
    await recordPayment(testDb.db, A, {
      employeeId: worker.id,
      payDate: "2026-05-15",
      kind: "advance",
      amountDzd: "2000",
      method: "cash",
      targetType: "month",
      targetRef: "2026-05",
    })

    const listByDate = await listPayments(testDb.db, A, {
      employeeId: worker.id,
      from: "2026-05-10",
      to: "2026-05-20",
    })
    expect(listByDate).toHaveLength(1)
    expect(listByDate[0]?.payDate).toBe("2026-05-15")
  })
})
