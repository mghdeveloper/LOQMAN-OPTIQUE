import { Prisma } from "@prisma/client";

export function marginSellingPrice(cost: Prisma.Decimal, targetMarginPercent: Prisma.Decimal): Prisma.Decimal {
  if (cost.lessThanOrEqualTo(0)) throw new Error("Cost must be greater than zero.");
  const margin = targetMarginPercent.div(100);
  if (margin.greaterThanOrEqualTo(1)) throw new Error("Target gross margin must be below 100 percent.");
  return cost.div(new Prisma.Decimal(1).minus(margin)).toDecimalPlaces(2);
}

export function markupSellingPrice(cost: Prisma.Decimal, markupPercent: Prisma.Decimal): Prisma.Decimal {
  if (cost.lessThanOrEqualTo(0)) throw new Error("Cost must be greater than zero.");
  return cost.mul(new Prisma.Decimal(1).plus(markupPercent.div(100))).toDecimalPlaces(2);
}

export function validateSellingPrice(input: {
  originalPrice: Prisma.Decimal;
  requestedPrice: Prisma.Decimal;
  minimumPrice: Prisma.Decimal | null;
  targetPrice: Prisma.Decimal | null;
  maximumDiscountPercent: Prisma.Decimal | null;
  approved: boolean;
}) {
  if (input.requestedPrice.lessThanOrEqualTo(0)) return "Selling price must be greater than zero.";
  if (input.minimumPrice && input.requestedPrice.lessThan(input.minimumPrice)) {
    if (!input.approved) return "This price is below the permitted minimum and requires approval.";
  }
  if (input.maximumDiscountPercent && input.requestedPrice.lessThan(input.originalPrice)) {
    const discount = input.originalPrice.minus(input.requestedPrice).div(input.originalPrice).mul(100);
    if (discount.greaterThan(input.maximumDiscountPercent) && !input.approved) {
      return `Discount exceeds the authorized ${input.maximumDiscountPercent.toFixed(2)} percent maximum.`;
    }
  }
  if (input.targetPrice && input.requestedPrice.lessThan(input.targetPrice) && !input.approved) {
    return "A price below the target requires manager approval.";
  }
  return null;
}

export function movingWeightedAverage(existingQuantity: number, existingCost: Prisma.Decimal, receiptQuantity: number, receiptCost: Prisma.Decimal): Prisma.Decimal {
  const quantity = existingQuantity + receiptQuantity;
  if (quantity <= 0) return new Prisma.Decimal(0);
  const existingValue = existingCost.mul(existingQuantity);
  const receiptValue = receiptCost.mul(receiptQuantity);
  return existingValue.plus(receiptValue).div(quantity).toDecimalPlaces(2);
}

export function landedUnitCost(goodsValue: Prisma.Decimal, eligibleCosts: Prisma.Decimal, discounts: Prisma.Decimal, quantity: number): Prisma.Decimal {
  if (quantity <= 0) throw new Error("Quantity must be greater than zero.");
  return goodsValue.plus(eligibleCosts).minus(discounts).div(quantity).toDecimalPlaces(2);
}

export function grossProfit(salesRevenue: Prisma.Decimal, costOfGoodsSold: Prisma.Decimal) {
  const profit = salesRevenue.minus(costOfGoodsSold);
  const margin = salesRevenue.greaterThan(0) ? profit.div(salesRevenue).mul(100).toDecimalPlaces(2) : new Prisma.Decimal(0);
  return { profit: profit.toDecimalPlaces(2), margin };
}
