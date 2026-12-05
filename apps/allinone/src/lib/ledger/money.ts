// Aggregate values may exceed the safe integer range, even when individual records do not.
export function decimalUnits(value: string): bigint {
  if (!/^[+-]?\d+(?:\.\d{1,2})?$/.test(value)) {
    throw new Error("Invalid monetary decimal stored in ledger.");
  }
  const negative = value.startsWith("-");
  const [whole, fraction = ""] = value.replace(/^[+-]/, "").split(".");
  const units = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  return negative ? -units : units;
}

export function decimalText(value: bigint): string {
  const absolute = value < 0n ? -value : value;
  return `${value < 0n ? "-" : ""}${absolute / 100n}.${String(absolute % 100n).padStart(2, "0")}`;
}

export function grossMarginPercent(grossProfit: string, revenue: string): string | null {
  const netRevenue = decimalUnits(revenue);
  if (netRevenue <= 0n) return null;

  const profit = decimalUnits(grossProfit);
  const magnitude = profit < 0n ? -profit : profit;
  // Use hundredths of a percentage point and round ties away from zero.
  const rounded = (magnitude * 10_000n + netRevenue / 2n) / netRevenue;
  return decimalText(profit < 0n ? -rounded : rounded);
}
