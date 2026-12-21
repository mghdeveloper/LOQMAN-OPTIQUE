const MONEY_PATTERN = /^\d{1,12}(?:\.\d{1,2})?$/;

export function currencyToMinorUnits(value: string) {
  if (!MONEY_PATTERN.test(value)) throw new Error("Enter a valid payment amount.");
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
}

export function sumPositivePaymentMinorUnits(amounts: readonly string[]) {
  const total = amounts.reduce((sum, amount) => {
    const minorUnits = currencyToMinorUnits(amount);
    if (minorUnits <= 0n) throw new Error("Each payment amount must be greater than zero.");
    return sum + minorUnits;
  }, 0n);
  if (!amounts.length) throw new Error("At least one payment is required.");
  return total;
}
