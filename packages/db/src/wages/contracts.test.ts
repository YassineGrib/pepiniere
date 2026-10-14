import { DEFAULT_ROLES, ValidationError } from "@workspace/domain"
import { afterEach, beforeEach, describe, expect, test } from "vitest"

import { createTestDb } from "../client.ts"
import { tenants } from "../schema.ts"
import type { TenantContext } from "../tenant.ts"
import {
  cancelContract,
  completeContract,
  createContract,
  getContract,
  listContracts,
  updateContract,
} from "./contracts.ts"
import { createEmployee } from "./employees.ts"
import { recordPayment, reversePayment } from "./payments.ts"
import {
  WagesContractClosedError,
  WagesContractHasPaymentsError,
  WagesContractNotCompletedError,
  WagesNotContractError,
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

describe("wage contracts repository", () => {
  test("contract for a non-contract worker is refused", async () => {
    const monthlyWorker = await createEmployee(testDb.db, A, {
      name: "Monthly Worker",
      terms: {
        payType: "monthly",
        monthlySalaryDzd: "30000",
        effectiveFrom: "2026-05-01",
      },
    })

    await expect(
      createContract(testDb.db, A, {
        employeeId: monthlyWorker.id,
        description: "Peinture hangar",
        agreedAmountDzd: "4800",
        startDate: "2026-05-10",
        deadline: "2026-05-20",
      })
    ).rejects.toBeInstanceOf(WagesNotContractError)
  })

  test("contract settlement net of advances", async () => {
    const worker = await createEmployee(testDb.db, A, {
      name: "Contract Worker",
      terms: {
        payType: "contract",
        effectiveFrom: "2026-05-01",
      },
    })

    // 1. Create contract: 4 800 agreed
    const contract = await createContract(testDb.db, A, {
      employeeId: worker.id,
      description: "Taille des haies parcelle C",
      agreedAmountDzd: "4 800",
      startDate: "2026-05-01",
      deadline: "2026-05-31",
    })

    expect(contract.agreedAmount).toBe(480_000n)
    expect(contract.status).toBe("open")
    expect(contract.net).toBe(480_000n)
    expect(contract.remaining).toBe(480_000n)

    // Payment while open is refused (errors.wages.contractNotCompleted)
    await expect(
      recordPayment(testDb.db, A, {
        requestId: crypto.randomUUID(),
        employeeId: worker.id,
        payDate: "2026-05-05",
        kind: "payment",
        amountDzd: "2800",
        method: "cash",
        targetType: "contract",
        targetRef: contract.id,
      })
    ).rejects.toBeInstanceOf(WagesContractNotCompletedError)

    // 2. Advance of 2 000 targeted to contract
    const advance = await recordPayment(testDb.db, A, {
      requestId: crypto.randomUUID(),
      employeeId: worker.id,
      payDate: "2026-05-10",
      kind: "advance",
      amountDzd: "2 000",
      method: "cash",
      targetType: "contract",
      targetRef: contract.id,
    })
    expect(advance.amount).toBe(200_000n)

    // 3. Complete the contract
    const completed = await completeContract(testDb.db, A, contract.id)
    expect(completed.status).toBe("completed")
    expect(completed.advances).toBe(200_000n)
    expect(completed.net).toBe(280_000n) // 4 800 - 2 000 = 2 800 DZD
    expect(completed.remaining).toBe(280_000n)

    // 4. Paying 2 801 DZD is refused (overpayment)
    await expect(
      recordPayment(testDb.db, A, {
        requestId: crypto.randomUUID(),
        employeeId: worker.id,
        payDate: "2026-05-20",
        kind: "payment",
        amountDzd: "2 801",
        method: "bank",
        targetType: "contract",
        targetRef: contract.id,
      })
    ).rejects.toThrowError(
      expect.objectContaining({
        fieldErrors: expect.objectContaining({ amount: "errors.wages.overpayment" }),
      })
    )

    // 5a. Partial payment of 1 000 DZD leaves contract completed
    const partPay = await recordPayment(testDb.db, A, {
      requestId: crypto.randomUUID(),
      employeeId: worker.id,
      payDate: "2026-05-18",
      kind: "payment",
      amountDzd: "1 000",
      method: "bank",
      targetType: "contract",
      targetRef: contract.id,
    })
    expect(partPay.amount).toBe(100_000n)

    const partialContract = await getContract(testDb.db, A, contract.id)
    expect(partialContract.status).toBe("completed")
    expect(partialContract.paid).toBe(100_000n)
    expect(partialContract.remaining).toBe(180_000n)

    // 5b. Cancelling a completed contract with payments is refused with WagesContractHasPaymentsError
    await expect(
      cancelContract(testDb.db, A, contract.id, "Cancel reason")
    ).rejects.toBeInstanceOf(WagesContractHasPaymentsError)

    // 5c. Payment of remaining 1 800 DZD succeeds and settles it
    const pay = await recordPayment(testDb.db, A, {
      requestId: crypto.randomUUID(),
      employeeId: worker.id,
      payDate: "2026-05-20",
      kind: "payment",
      amountDzd: "1 800",
      method: "bank",
      targetType: "contract",
      targetRef: contract.id,
    })
    expect(pay.amount).toBe(180_000n)

    const settled = await getContract(testDb.db, A, contract.id)
    expect(settled.status).toBe("settled")
    expect(settled.settledAt).not.toBeNull()
    expect(settled.paid).toBe(280_000n)
    expect(settled.remaining).toBe(0n)

    // 6. Cancelling a settled contract is refused with WagesContractClosedError
    await expect(
      cancelContract(testDb.db, A, contract.id, "Cancel reason")
    ).rejects.toBeInstanceOf(WagesContractClosedError)

    // 7. Reversing the settling payment moves contract back to completed
    await reversePayment(testDb.db, A, pay.id, "Correction")
    const backToCompleted = await getContract(testDb.db, A, contract.id)
    expect(backToCompleted.status).toBe("completed")
    expect(backToCompleted.settledAt).toBeNull()
    expect(backToCompleted.paid).toBe(100_000n)
    expect(backToCompleted.remaining).toBe(180_000n)
  })

  test("settles immediately upon completion when net <= 0", async () => {
    const worker = await createEmployee(testDb.db, A, {
      name: "Worker Full Advance",
      terms: {
        payType: "contract",
        effectiveFrom: "2026-05-01",
      },
    })

    const contract = await createContract(testDb.db, A, {
      employeeId: worker.id,
      description: "Nettoyage serres",
      agreedAmountDzd: "3000",
      startDate: "2026-05-01",
      deadline: "2026-05-15",
    })

    // Advance equals agreed amount
    await recordPayment(testDb.db, A, {
      requestId: crypto.randomUUID(),
      employeeId: worker.id,
      payDate: "2026-05-02",
      kind: "advance",
      amountDzd: "3000",
      method: "cash",
      targetType: "contract",
      targetRef: contract.id,
    })

    const completed = await completeContract(testDb.db, A, contract.id)
    expect(completed.status).toBe("settled")
    expect(completed.settledAt).not.toBeNull()
    expect(completed.remaining).toBe(0n)
  })

  test("updateContract requires note when amount changes and is only allowed while open", async () => {
    const worker = await createEmployee(testDb.db, A, {
      name: "Worker Update Contract",
      terms: {
        payType: "contract",
        effectiveFrom: "2026-05-01",
      },
    })

    const contract = await createContract(testDb.db, A, {
      employeeId: worker.id,
      description: "Initial task",
      agreedAmountDzd: "2000",
      startDate: "2026-05-01",
      deadline: "2026-05-10",
    })

    // Changing amount without note -> error
    let updateErr: unknown
    try {
      await updateContract(testDb.db, A, contract.id, {
        employeeId: worker.id,
        description: "Initial task updated",
        agreedAmountDzd: "2500",
        startDate: "2026-05-01",
        deadline: "2026-05-10",
      })
    } catch (err) {
      updateErr = err
    }
    expect(updateErr).toBeInstanceOf(ValidationError)
    expect((updateErr as ValidationError).fieldErrors.note).toBe("errors.field.required")

    // Changing amount with note -> succeeds
    const updated = await updateContract(testDb.db, A, contract.id, {
      employeeId: worker.id,
      description: "Initial task updated",
      agreedAmountDzd: "2500",
      startDate: "2026-05-01",
      deadline: "2026-05-10",
      note: "Added extra area",
    })
    expect(updated.agreedAmount).toBe(250_000n)
    expect(updated.notes).toBe("Added extra area")

    await completeContract(testDb.db, A, contract.id)

    // Updating a completed contract is refused
    await expect(
      updateContract(testDb.db, A, contract.id, {
        employeeId: worker.id,
        description: "Trying update when completed",
        agreedAmountDzd: "2500",
        startDate: "2026-05-01",
        deadline: "2026-05-10",
      })
    ).rejects.toBeInstanceOf(WagesContractClosedError)
  })

  test("listContracts computes overdue flag", async () => {
    const worker = await createEmployee(testDb.db, A, {
      name: "Worker Overdue",
      terms: {
        payType: "contract",
        effectiveFrom: "2020-01-01",
      },
    })

    // Past deadline contract
    const overdueContract = await createContract(testDb.db, A, {
      employeeId: worker.id,
      description: "Overdue task",
      agreedAmountDzd: "1000",
      startDate: "2020-01-01",
      deadline: "2020-01-10",
    })

    // Future deadline contract
    const activeContract = await createContract(testDb.db, A, {
      employeeId: worker.id,
      description: "Future task",
      agreedAmountDzd: "1500",
      startDate: "2026-01-01",
      deadline: "2030-01-01",
    })

    const overdueList = await listContracts(testDb.db, A, { overdue: true })
    expect(overdueList.some((c) => c.id === overdueContract.id)).toBe(true)
    expect(overdueList.some((c) => c.id === activeContract.id)).toBe(false)

    const notOverdueList = await listContracts(testDb.db, A, { overdue: false })
    expect(notOverdueList.some((c) => c.id === overdueContract.id)).toBe(false)
    expect(notOverdueList.some((c) => c.id === activeContract.id)).toBe(true)
  })
})
