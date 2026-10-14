import { contractSettlement, DEFAULT_ROLES } from "@workspace/domain"
import { eq } from "drizzle-orm"
import { afterEach, beforeEach, describe, expect, test } from "vitest"

import { createTestDb } from "../client.ts"
import { wageRules, tenants } from "../schema.ts"
import type { TenantContext } from "../tenant.ts"
import { createContract, getContract } from "./contracts.ts"
import { addPayTerms, createEmployee } from "./employees.ts"
import { approveLaborEntries, createManualLabor, getLaborEntry, listLaborEntries } from "./labor.ts"
import { recordPayment } from "./payments.ts"
import { getPieceBalance, getPieceStatement, listPieceBalances } from "./piece.ts"
import { WagesNotPieceError } from "./shared.ts"

let testDb: Awaited<ReturnType<typeof createTestDb>>
let A: TenantContext
let recordOnlyA: TenantContext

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
  recordOnlyA = { tenantId: tenantA, userId: "record-only", permissions: ["wages.record"] }
})

afterEach(async () => {
  await testDb.close()
})

async function seedRule(
  task: string,
  basis: string,
  rateCentimes: bigint,
  payOn = "produced",
  minDailyCentimes: bigint | null = null
) {
  return testDb.asAdmin(async (admin) => {
    const [row] = await admin
      .insert(wageRules)
      .values({
        tenantId: A.tenantId,
        task,
        basis,
        rate: rateCentimes,
        payOn,
        minDaily: minDailyCentimes,
      })
      .returning()
    if (!row) throw new Error("Failed to seed wage rule")
    return row
  })
}

describe("piece-rate repository and wage calculations", () => {
  test("wage examples from the documentation", async () => {
    // 1. sieving 12 t × 400 DZD/t = 4 800 DZD
    await seedRule("sieving", "per_ton", 40_000n, "produced") // 400 DZD/t
    const siever = await createEmployee(testDb.db, A, {
      name: "Sieving Worker",
      terms: { payType: "piece", effectiveFrom: "2026-05-01" },
    })

    const sievingEntries = await createManualLabor(testDb.db, A, {
      requestId: crypto.randomUUID(),
      task: "sieving",
      workDate: "2026-05-10",
      perWorker: [
        {
          employeeId: siever.id,
          qtyProduced: "12000", // 12 t in kg
        },
      ],
    })
    expect(sievingEntries).toHaveLength(1)
    expect(sievingEntries[0]?.amount).toBe(480_000n) // 4 800 DZD

    // 2. filling 1 250 produced / 1 200 accepted × 2 DZD pay_on accepted = 2 400 DZD
    await seedRule("filling", "per_bag", 200n, "accepted") // 2 DZD per accepted bag
    const filler = await createEmployee(testDb.db, A, {
      name: "Filling Worker",
      terms: { payType: "piece", effectiveFrom: "2026-05-01" },
    })

    const fillingEntries = await createManualLabor(testDb.db, A, {
      requestId: crypto.randomUUID(),
      task: "filling",
      workDate: "2026-05-10",
      perWorker: [
        {
          employeeId: filler.id,
          qtyProduced: "1250",
          qtyAccepted: "1200",
        },
      ],
    })
    expect(fillingEntries).toHaveLength(1)
    expect(fillingEntries[0]?.amount).toBe(240_000n) // 2 400 DZD

    // 3. team irrigation 3 × 4 h × 150 DZD = 600 each
    await seedRule("irrigation", "per_hour", 15_000n, "produced", 100_000n) // 150 DZD/h, minDaily 1 000 DZD
    const irr1 = await createEmployee(testDb.db, A, {
      name: "Irrigator 1",
      terms: { payType: "piece", effectiveFrom: "2026-05-01" },
    })
    const irr2 = await createEmployee(testDb.db, A, {
      name: "Irrigator 2",
      terms: { payType: "piece", effectiveFrom: "2026-05-01" },
    })
    const irr3 = await createEmployee(testDb.db, A, {
      name: "Irrigator 3",
      terms: { payType: "piece", effectiveFrom: "2026-05-01" },
    })

    const irrEntries = await createManualLabor(testDb.db, A, {
      requestId: crypto.randomUUID(),
      task: "irrigation",
      workDate: "2026-05-10",
      employeeIds: [irr1.id, irr2.id, irr3.id],
      teamQty: "12", // 12 hours split 3 ways = 4 h each
    })
    expect(irrEntries).toHaveLength(3)
    for (const e of irrEntries) {
      expect(e.amount).toBe(60_000n) // 600 DZD each
    }

    // Approve irr1's entry to test daily minimum top-up
    const irrEntryId = irrEntries[0]?.id
    if (!irrEntryId) throw new Error("Missing entry id")
    await approveLaborEntries(testDb.db, A, [irrEntryId])

    // 4. min daily 1 000 with 600 earned → top-up 400
    const statement = await getPieceStatement(testDb.db, A, irr1.id, "2026-05-10")
    expect(statement.earnings).toBe(60_000n)
    expect(statement.topUps).toBe(40_000n) // 1 000 - 600 = 400 DZD top up
    expect(statement.balance).toBe(100_000n) // 600 + 400 = 1 000 DZD

    // 5. contract 4 800 with a 2 000 advance → net 2 800
    const settlement = contractSettlement(480_000n, 200_000n)
    expect(settlement.net).toBe(280_000n)
  })

  test("daily minimum tops up the day", async () => {
    // 600 earned, min 1 000 → 400; 1 200 earned → 0; draft entries ignored.
    await seedRule("misc", "per_hour", 10_000n, "produced", 100_000n) // 100 DZD/h, minDaily 1 000 DZD

    const worker = await createEmployee(testDb.db, A, {
      name: "Min Daily Worker",
      terms: { payType: "piece", effectiveFrom: "2026-05-01" },
    })

    // Day 1: 6 hours = 600 DZD earned
    const [eDay1] = await createManualLabor(testDb.db, A, {
      requestId: crypto.randomUUID(),
      task: "misc",
      workDate: "2026-05-11", // Monday
      perWorker: [{ employeeId: worker.id, qtyProduced: "6" }],
    })
    if (!eDay1) throw new Error("Failed to create day 1 entry")
    await approveLaborEntries(testDb.db, A, [eDay1.id])

    // Day 2: 12 hours = 1 200 DZD earned
    const [eDay2] = await createManualLabor(testDb.db, A, {
      requestId: crypto.randomUUID(),
      task: "misc",
      workDate: "2026-05-12", // Tuesday
      perWorker: [{ employeeId: worker.id, qtyProduced: "12" }],
    })
    if (!eDay2) throw new Error("Failed to create day 2 entry")
    await approveLaborEntries(testDb.db, A, [eDay2.id])

    // Day 3: 5 hours = 500 DZD earned, but stays in draft
    const [eDay3] = await createManualLabor(testDb.db, A, {
      requestId: crypto.randomUUID(),
      task: "misc",
      workDate: "2026-05-13", // Wednesday (draft)
      perWorker: [{ employeeId: worker.id, qtyProduced: "5" }],
    })
    if (!eDay3) throw new Error("Failed to create day 3 entry")

    const statement = await getPieceStatement(testDb.db, A, worker.id, "2026-05-11")
    // Day 1 has earned 600 DZD and top-up 400 DZD
    const day1 = statement.days.find((d) => d.workDate === "2026-05-11")
    expect(day1?.earned).toBe(60_000n)
    expect(day1?.topUp).toBe(40_000n)

    // Day 2 has earned 1 200 DZD and top-up 0 DZD
    const day2 = statement.days.find((d) => d.workDate === "2026-05-12")
    expect(day2?.earned).toBe(120_000n)
    expect(day2?.topUp).toBe(0n)

    // Day 3 (draft) is ignored: not in days, does not add to earnings
    const day3 = statement.days.find((d) => d.workDate === "2026-05-13")
    expect(day3).toBeUndefined()

    expect(statement.earnings).toBe(180_000n) // 600 + 1200
    expect(statement.topUps).toBe(40_000n) // 400
    expect(statement.balance).toBe(220_000n) // 1800 + 400
  })

  test("rule snapshot is frozen", async () => {
    // Rate changed after an entry → entry amount unchanged.
    const rule = await seedRule("sorting", "per_bag", 400n, "produced") // 4 DZD per bag

    const worker = await createEmployee(testDb.db, A, {
      name: "Snapshot Worker",
      terms: { payType: "piece", effectiveFrom: "2026-05-01" },
    })

    const [entry] = await createManualLabor(testDb.db, A, {
      requestId: crypto.randomUUID(),
      task: "sorting",
      workDate: "2026-05-15",
      perWorker: [{ employeeId: worker.id, qtyProduced: "100" }],
    })
    if (!entry) throw new Error("Failed to create entry")
    expect(entry.rate).toBe(400n)
    expect(entry.amount).toBe(40_000n)

    // Change rate in wageRules to 500n (5 DZD)
    await testDb.asAdmin(async (admin) => {
      await admin
        .update(wageRules)
        .set({ rate: 500n })
        .where(eq(wageRules.id, rule.id))
    })

    const fetched = await getLaborEntry(testDb.db, A, entry.id)
    expect(fetched.rate).toBe(400n)
    expect(fetched.amount).toBe(40_000n)
  })

  test("piece payment cannot exceed the balance", async () => {
    await seedRule("weeding", "per_day", 500_000n, "produced") // 5 000 DZD

    const worker = await createEmployee(testDb.db, A, {
      name: "Piece Pay Balance Worker",
      terms: { payType: "piece", effectiveFrom: "2026-05-01" },
    })

    const [entry] = await createManualLabor(testDb.db, A, {
      requestId: crypto.randomUUID(),
      task: "weeding",
      workDate: "2026-05-10",
      perWorker: [{ employeeId: worker.id, qtyProduced: "1" }],
    })
    if (!entry) throw new Error("Missing entry")
    await approveLaborEntries(testDb.db, A, [entry.id])

    const currentBalance = await getPieceBalance(testDb.db, A, worker.id)
    expect(currentBalance).toBe(500_000n) // 5 000 DZD

    // Paying 5 001 DZD is refused (overpayment)
    await expect(
      recordPayment(testDb.db, A, {
        requestId: crypto.randomUUID(),
        employeeId: worker.id,
        payDate: "2026-05-10",
        kind: "payment",
        amountDzd: "5001",
        method: "cash",
        targetType: "piece",
      })
    ).rejects.toThrowError(
      expect.objectContaining({
        fieldErrors: expect.objectContaining({ amount: "errors.wages.overpayment" }),
      })
    )

    // Paying 5 000 DZD succeeds
    const pay = await recordPayment(testDb.db, A, {
      requestId: crypto.randomUUID(),
      employeeId: worker.id,
      payDate: "2026-05-10",
      kind: "payment",
      amountDzd: "5000",
      method: "cash",
      targetType: "piece",
    })
    expect(pay.amount).toBe(500_000n)

    const newBalance = await getPieceBalance(testDb.db, A, worker.id)
    expect(newBalance).toBe(0n)

    // Another payment of 1 DZD is now refused
    await expect(
      recordPayment(testDb.db, A, {
        requestId: crypto.randomUUID(),
        employeeId: worker.id,
        payDate: "2026-05-10",
        kind: "payment",
        amountDzd: "1",
        method: "cash",
        targetType: "piece",
      })
    ).rejects.toThrowError(
      expect.objectContaining({
        fieldErrors: expect.objectContaining({ amount: "errors.wages.overpayment" }),
      })
    )
  })

  test("amounts hidden without wages.view", async () => {
    await seedRule("treatment", "per_hour", 30_000n, "produced") // 300 DZD

    const pieceWorker = await createEmployee(testDb.db, A, {
      name: "Secret Wages Worker",
      terms: { payType: "piece", effectiveFrom: "2026-05-01" },
    })

    const [entry] = await createManualLabor(testDb.db, A, {
      requestId: crypto.randomUUID(),
      task: "treatment",
      workDate: "2026-05-10",
      perWorker: [{ employeeId: pieceWorker.id, qtyProduced: "2" }],
    })
    if (!entry) throw new Error("Missing entry")
    await approveLaborEntries(testDb.db, A, [entry.id])

    // Query with recordOnlyA (lacks wages.view)
    const hiddenEntry = await getLaborEntry(testDb.db, recordOnlyA, entry.id)
    expect(hiddenEntry.rate).toBeNull()
    expect(hiddenEntry.amount).toBeNull()
    expect(hiddenEntry.bonus).toBeNull()

    const hiddenList = await listLaborEntries(testDb.db, recordOnlyA, {
      employeeId: pieceWorker.id,
    })
    expect(hiddenList[0]?.amount).toBeNull()

    const hiddenStatement = await getPieceStatement(
      testDb.db,
      recordOnlyA,
      pieceWorker.id,
      "2026-05-10"
    )
    expect(hiddenStatement.carriedBalance).toBeNull()
    expect(hiddenStatement.earnings).toBeNull()
    expect(hiddenStatement.topUps).toBeNull()
    expect(hiddenStatement.balance).toBeNull()

    const hiddenBalances = await listPieceBalances(testDb.db, recordOnlyA)
    const workerBalance = hiddenBalances.find((b) => b.employeeId === pieceWorker.id)
    expect(workerBalance?.balance).toBeNull()

    // Also contract money is hidden
    const contractWorker = await createEmployee(testDb.db, A, {
      name: "Secret Contract Worker",
      terms: { payType: "contract", effectiveFrom: "2026-05-01" },
    })
    const contract = await createContract(testDb.db, A, {
      employeeId: contractWorker.id,
      description: "Secret contract",
      agreedAmountDzd: "5000",
      startDate: "2026-05-01",
      deadline: "2026-05-31",
    })
    const hiddenContract = await getContract(testDb.db, recordOnlyA, contract.id)
    expect(hiddenContract.agreedAmount).toBeNull()
    expect(hiddenContract.net).toBeNull()
    expect(hiddenContract.remaining).toBeNull()
  })

  test("R8: worker switched piece -> monthly with 5 000 owed can be paid 5 000", async () => {
    await seedRule("weeding", "per_day", 500_000n, "produced") // 5 000 DZD

    const worker = await createEmployee(testDb.db, A, {
      name: "Switched Worker",
      terms: { payType: "piece", effectiveFrom: "2026-05-01" },
    })

    // Earns 5 000 DZD piece wage
    const [entry] = await createManualLabor(testDb.db, A, {
      requestId: crypto.randomUUID(),
      task: "weeding",
      workDate: "2026-05-10",
      perWorker: [{ employeeId: worker.id, qtyProduced: "1" }],
    })
    if (!entry) throw new Error("Missing entry")
    await approveLaborEntries(testDb.db, A, [entry.id])

    const balanceBefore = await getPieceBalance(testDb.db, A, worker.id)
    expect(balanceBefore).toBe(500_000n) // 5 000 DZD

    // Switch worker terms to monthly starting June 1st
    await addPayTerms(testDb.db, A, worker.id, {
      payType: "monthly",
      monthlySalaryDzd: "30000",
      effectiveFrom: "2026-06-01",
    })

    // On June 5th, piece advance is refused because worker is monthly on payDate
    await expect(
      recordPayment(testDb.db, A, {
        requestId: crypto.randomUUID(),
        employeeId: worker.id,
        payDate: "2026-06-05",
        kind: "advance",
        amountDzd: "1000",
        method: "cash",
        targetType: "piece",
      })
    ).rejects.toBeInstanceOf(WagesNotPieceError)

    // Overpayment guard: paying 5 001 is refused
    await expect(
      recordPayment(testDb.db, A, {
        requestId: crypto.randomUUID(),
        employeeId: worker.id,
        payDate: "2026-06-05",
        kind: "payment",
        amountDzd: "5001",
        method: "bank",
        targetType: "piece",
      })
    ).rejects.toMatchObject({
      fieldErrors: { amount: "errors.wages.overpayment" },
    })

    // Piece payment of 5 000 DZD succeeds even though worker is currently monthly!
    const payment = await recordPayment(testDb.db, A, {
      requestId: crypto.randomUUID(),
      employeeId: worker.id,
      payDate: "2026-06-05",
      kind: "payment",
      amountDzd: "5000",
      method: "bank",
      targetType: "piece",
    })
    expect(payment.amount).toBe(500_000n)

    const balanceAfter = await getPieceBalance(testDb.db, A, worker.id)
    expect(balanceAfter).toBe(0n)
  })

  test("R12: listPieceBalances computes all employees balances with set-based queries", async () => {
    await seedRule("treatment", "per_hour", 20_000n, "produced") // 200 DZD/h

    const w1 = await createEmployee(testDb.db, A, {
      name: "Set Worker 1",
      terms: { payType: "piece", effectiveFrom: "2026-05-01" },
    })
    const w2 = await createEmployee(testDb.db, A, {
      name: "Set Worker 2",
      terms: { payType: "piece", effectiveFrom: "2026-05-01" },
    })
    const w3 = await createEmployee(testDb.db, A, {
      name: "Set Worker 3 (Monthly)",
      terms: { payType: "monthly", monthlySalaryDzd: "30000", effectiveFrom: "2026-05-01" },
    })

    // Worker 1 works 5h -> 1 000 DZD (100 000 centimes)
    const [e1] = await createManualLabor(testDb.db, A, {
      requestId: crypto.randomUUID(),
      task: "treatment",
      workDate: "2026-05-10",
      perWorker: [{ employeeId: w1.id, qtyProduced: "5" }],
    })
    if (!e1) throw new Error("Missing e1")
    await approveLaborEntries(testDb.db, A, [e1.id])

    // Advance 400 DZD to worker 1
    await recordPayment(testDb.db, A, {
      requestId: crypto.randomUUID(),
      employeeId: w1.id,
      payDate: "2026-05-12",
      kind: "advance",
      amountDzd: "400",
      method: "cash",
      targetType: "piece",
    })

    // Worker 2 has 0 balance but is piece worker -> included with balance 0
    // Worker 3 is monthly with 0 piece balance -> not included

    const balances = await listPieceBalances(testDb.db, A)
    const b1 = balances.find((b) => b.employeeId === w1.id)
    const b2 = balances.find((b) => b.employeeId === w2.id)
    const b3 = balances.find((b) => b.employeeId === w3.id)

    expect(b1).toBeDefined()
    expect(b1?.balance).toBe(60_000n) // 1 000 - 400 = 600 DZD (60 000 centimes)

    expect(b2).toBeDefined()
    expect(b2?.balance).toBe(0n)

    expect(b3).toBeUndefined()
  })
})

