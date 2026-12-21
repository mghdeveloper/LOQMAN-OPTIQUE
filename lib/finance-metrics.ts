import { Prisma } from "@prisma/client";

const zero = () => new Prisma.Decimal(0);

export function calculateSimplifiedOperatingResult(input: {
  salesRevenue: Prisma.Decimal;
  costOfGoodsSold: Prisma.Decimal;
  otherIncome: Prisma.Decimal;
  operatingExpenses: Prisma.Decimal;
}) {
  return input.salesRevenue
    .minus(input.costOfGoodsSold)
    .plus(input.otherIncome)
    .minus(input.operatingExpenses)
    .toDecimalPlaces(2);
}

export function calculateOutstandingBalance(total: Prisma.Decimal, paid: Prisma.Decimal) {
  return Prisma.Decimal.max(total.minus(paid), zero()).toDecimalPlaces(2);
}

export function calculateCashSessionBalance(movements: { type: string; amount: Prisma.Decimal }[]) {
  return movements.reduce((balance, movement) => {
    if (["OPENING", "INCOME", "DEPOSIT"].includes(movement.type)) return balance.plus(movement.amount);
    if (["EXPENSE", "WITHDRAWAL", "CLOSING"].includes(movement.type)) return balance.minus(movement.amount);
    return balance.plus(movement.amount);
  }, zero()).toDecimalPlaces(2);
}

export function calculateCashMovementBalance(currentBalance: Prisma.Decimal, type: string, amount: Prisma.Decimal) {
  if (type === "ADJUSTMENT") return currentBalance.plus(amount).toDecimalPlaces(2);
  if (["EXPENSE", "WITHDRAWAL"].includes(type)) return currentBalance.minus(amount).toDecimalPlaces(2);
  return currentBalance.plus(amount).toDecimalPlaces(2);
}

export function calculateMovementTotals(movements: { type: string; amount: Prisma.Decimal }[]) {
  return movements.reduce((totals, movement) => {
    const amount = movement.type === "ADJUSTMENT" ? movement.amount
      : movement.type === "EXPENSE" ? movement.amount.negated()
        : movement.type === "INCOME" ? movement.amount
          : zero();
    return amount.greaterThanOrEqualTo(0)
      ? { ...totals, inflows: totals.inflows.plus(amount) }
      : { ...totals, outflows: totals.outflows.plus(amount.abs()) };
  }, { inflows: zero(), outflows: zero() });
}
