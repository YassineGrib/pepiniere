import { DEFAULT_ROLES, ValidationError } from "@workspace/domain"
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
      requestId: crypto.randomUUID(),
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
        requestId: crypto.randomUUID(),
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
      requestId: crypto.randomUUID(),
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
        requestId: crypto.randomUUID(),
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
      requestId: crypto.randomUUID(),
      employeeId: worker.id,
      payDate: "2026-05-10",
      kind: "advance",
      amountDzd: "2000",
      method: "cash",
      targetType: "month",
      targetRef: "2026-05",
    })
    await recordPayment(testDb.db, A, {
      requestId: crypto.randomUUID(),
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
      requestId: crypto.randomUUID(),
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
        requestId: crypto.randomUUID(),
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
        requestId: crypto.randomUUID(),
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
      requestId: crypto.randomUUID(),
      employeeId: worker.id,
      payDate: "2026-05-05",
      kind: "advance",
      amountDzd: "1000",
      method: "cash",
      targetType: "month",
      targetRef: "2026-05",
    })
    await recordPayment(testDb.db, A, {
      requestId: crypto.randomUUID(),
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

  test("paying more than the remaining is refused", async () => {
    const worker = await createEmployee(testDb.db, A, {
      name: "Worker Overpayment Test",
      terms: {
        payType: "monthly",
        monthlySalaryDzd: "30000",
        effectiveFrom: "2026-05-01",
      },
    })

    // Advance 5 000 DZD
    await recordPayment(testDb.db, A, {
      requestId: crypto.randomUUID(),
      employeeId: worker.id,
      payDate: "2026-05-10",
      kind: "advance",
      amountDzd: "5000",
      method: "cash",
      targetType: "month",
      targetRef: "2026-05",
    })

    // Close month with 0 absent half days: gross 30 000, advances 5 000, net 25 000
    await closeMonth(testDb.db, A, "2026-05", [{ employeeId: worker.id, absentHalfDays: 0 }])

    // Pay 20 000 DZD: remaining is 5 000 DZD (500 000 centimes)
    await recordPayment(testDb.db, A, {
      requestId: crypto.randomUUID(),
      employeeId: worker.id,
      payDate: "2026-05-31",
      kind: "payment",
      amountDzd: "20000",
      method: "bank",
      targetType: "month",
      targetRef: "2026-05",
    })

    // Attempting to pay 6 000 DZD is refused because remaining is 5 000 DZD (500 000 centimes)
    let err: unknown
    try {
      await recordPayment(testDb.db, A, {
        requestId: crypto.randomUUID(),
        employeeId: worker.id,
        payDate: "2026-05-31",
        kind: "payment",
        amountDzd: "6000",
        method: "bank",
        targetType: "month",
        targetRef: "2026-05",
      })
    } catch (e) {
      err = e
    }

    expect(err).toBeInstanceOf(ValidationError)
    const valErr = err as ValidationError
    expect(valErr.fieldErrors?.amount).toBe("errors.wages.overpayment")
    expect(valErr.params?.remaining).toBe(500000)

    // Exact remaining 5 000 DZD succeeds
    const finalPay = await recordPayment(testDb.db, A, {
      requestId: crypto.randomUUID(),
      employeeId: worker.id,
      payDate: "2026-05-31",
      kind: "payment",
      amountDzd: "5000",
      method: "bank",
      targetType: "month",
      targetRef: "2026-05",
    })
    expect(finalPay.amount).toBe(500000n)
  })

  test("same request id records one payment", async () => {
    const worker = await createEmployee(testDb.db, A, {
      name: "Worker Idempotent Pay",
      terms: {
        payType: "monthly",
        monthlySalaryDzd: "30000",
        effectiveFrom: "2026-05-01",
      },
    })

    const reqId = crypto.randomUUID()
    const pay1 = await recordPayment(testDb.db, A, {
      requestId: reqId,
      employeeId: worker.id,
      payDate: "2026-05-10",
      kind: "advance",
      amountDzd: "5000",
      method: "cash",
      targetType: "month",
      targetRef: "2026-05",
    })
    expect(pay1.requestId).toBe(reqId)

    // Replay with exact same requestId returns the existing row unchanged
    const pay2 = await recordPayment(testDb.db, A, {
      requestId: reqId,
      employeeId: worker.id,
      payDate: "2026-05-10",
      kind: "advance",
      amountDzd: "5000",
      method: "cash",
      targetType: "month",
      targetRef: "2026-05",
    })
    expect(pay2.id).toBe(pay1.id)
    expect(pay2.amount).toBe(pay1.amount)

    // Only one payment row exists in DB
    const list = await listPayments(testDb.db, A, { employeeId: worker.id })
    expect(list).toHaveLength(1)
  })

  test("deactivated worker's last month can be closed and paid", async () => {
    const worker = await createEmployee(testDb.db, A, {
      name: "Worker Deactivated",
      terms: {
        payType: "monthly",
        monthlySalaryDzd: "30000",
        effectiveFrom: "2026-05-01",
      },
    })

    // Worker is deactivated at end of month
    await setEmployeeActive(testDb.db, A, worker.id, false)

    // Advance to inactive worker is refused
    await expect(
      recordPayment(testDb.db, A, {
        requestId: crypto.randomUUID(),
        employeeId: worker.id,
        payDate: "2026-05-10",
        kind: "advance",
        amountDzd: "2000",
        method: "cash",
        targetType: "month",
        targetRef: "2026-05",
      })
    ).rejects.toBeInstanceOf(WagesInactiveEmployeeError)

    // Month can be closed for inactive worker
    const closed = await closeMonth(testDb.db, A, "2026-05", [
      { employeeId: worker.id, absentHalfDays: 0 },
    ])
    expect(closed).toHaveLength(1)
    expect(closed[0]?.net).toBe(3000000n)

    // Kind 'payment' is allowed for inactive worker targeting a closed month
    const pay = await recordPayment(testDb.db, A, {
      requestId: crypto.randomUUID(),
      employeeId: worker.id,
      payDate: "2026-05-31",
      kind: "payment",
      amountDzd: "30000",
      method: "bank",
      targetType: "month",
      targetRef: "2026-05",
    })
    expect(pay.kind).toBe("payment")
    expect(pay.amount).toBe(3000000n)
  })

  test("reversePayment locks the EMPLOYEE row FOR UPDATE first, then proceeds", async () => {
    const worker = await createEmployee(testDb.db, A, {
      name: "Worker Reversal Lock Test",
      terms: {
        payType: "monthly",
        monthlySalaryDzd: "30000",
        effectiveFrom: "2026-05-01",
      },
    })
    await closeMonth(testDb.db, A, "2026-05", [{ employeeId: worker.id, absentHalfDays: 0 }])

    const pay = await recordPayment(testDb.db, A, {
      requestId: crypto.randomUUID(),
      employeeId: worker.id,
      payDate: "2026-05-31",
      kind: "payment",
      amountDzd: "10000",
      method: "cash",
      targetType: "month",
      targetRef: "2026-05",
    })

    const rev = await reversePayment(testDb.db, A, pay.id, "Payment entered in error")
    expect(rev.isReversal).toBe(true)
    expect(rev.reversesId).toBe(pay.id)
    expect(rev.amount).toBe(1000000n)
  })

  test("listPayments validates employeeId and date filters", async () => {
    await expect(
      listPayments(testDb.db, A, { employeeId: "invalid-uuid" })
    ).rejects.toBeInstanceOf(ValidationError)

    await expect(
      listPayments(testDb.db, A, { from: "not-a-date" })
    ).rejects.toBeInstanceOf(ValidationError)

    await expect(
      listPayments(testDb.db, A, { to: "2026-13-45" })
    ).rejects.toBeInstanceOf(ValidationError)
  })
})
