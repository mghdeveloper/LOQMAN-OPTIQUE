import { Prisma } from "@prisma/client";

export function getInvoiceCostSummary(input: {
  subtotal: Prisma.Decimal;
  recordedCost: Prisma.Decimal;
  manualCostTotal: Prisma.Decimal | null;
  hasPendingItemCosts: boolean;
}) {
  const cost = input.manualCostTotal ?? input.recordedCost;
  const isPending = input.manualCostTotal === null && input.hasPendingItemCosts;
  return {
    cost,
    isPending,
    grossProfit: isPending ? null : input.subtotal.minus(cost).toDecimalPlaces(2),
  };
}
