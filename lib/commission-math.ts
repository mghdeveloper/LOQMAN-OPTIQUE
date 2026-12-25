import { Prisma } from "@prisma/client";

export function computeCommissionAmount(
  netRevenueExclTax: Prisma.Decimal | number | string,
  commissionRatePercent: Prisma.Decimal | number | string,
): Prisma.Decimal {
  const revenue = new Prisma.Decimal(netRevenueExclTax);
  const rate = new Prisma.Decimal(commissionRatePercent);
  if (revenue.lessThanOrEqualTo(0) || rate.lessThanOrEqualTo(0)) {
    return new Prisma.Decimal(0);
  }
  return revenue.mul(rate).div(100).toDecimalPlaces(2);
}

/**
 * Computes a negative commission reversal amount proportional to the refunded
 * net (excl. tax) value. Always returns 0 or a negative Decimal.
 */
export function computeCommissionReversal(input: {
  refundedNetExclTax: Prisma.Decimal | number | string;
  commissionRatePercent: Prisma.Decimal | number | string;
}): Prisma.Decimal {
  const amount = computeCommissionAmount(input.refundedNetExclTax, input.commissionRatePercent);
  if (amount.isZero()) return new Prisma.Decimal(0);
  return amount.negated().toDecimalPlaces(2);
}

export function computePayrollEntryNetPay(input: {
  baseSalary: Prisma.Decimal | number | string;
  bonusAmount: Prisma.Decimal | number | string;
  commissionAmount: Prisma.Decimal | number | string;
  deductionAmount: Prisma.Decimal | number | string;
}): Prisma.Decimal {
  return new Prisma.Decimal(input.baseSalary)
    .plus(input.bonusAmount)
    .plus(input.commissionAmount)
    .minus(input.deductionAmount)
    .toDecimalPlaces(2);
}
