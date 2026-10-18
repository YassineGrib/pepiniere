export function salesMargin(input: {
  dispatched: ReadonlyArray<{
    qty: number
    unitPrice: bigint
    unitCost: bigint
  }>
  returned: ReadonlyArray<{
    qty: number
    unitPrice: bigint
    unitCost: bigint
  }>
}): { revenue: bigint; costOfSales: bigint; margin: bigint } {
  let revenue = 0n
  let costOfSales = 0n

  for (const item of input.dispatched) {
    const q = BigInt(item.qty)
    revenue += q * item.unitPrice
    costOfSales += q * item.unitCost
  }

  for (const item of input.returned) {
    const q = BigInt(item.qty)
    revenue -= q * item.unitPrice
    costOfSales -= q * item.unitCost
  }

  const margin = revenue - costOfSales

  return {
    revenue,
    costOfSales,
    margin,
  }
}
