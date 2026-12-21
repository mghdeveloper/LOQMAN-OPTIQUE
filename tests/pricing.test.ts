import assert from "node:assert/strict";
import test from "node:test";
import { Prisma } from "@prisma/client";
import { grossProfit, landedUnitCost, marginSellingPrice, markupSellingPrice, movingWeightedAverage, validateSellingPrice } from "../lib/pricing";

test("landed cost calculates 120 MAD per frame", () => {
  const unit = landedUnitCost(new Prisma.Decimal("10000"), new Prisma.Decimal("2000"), new Prisma.Decimal("0"), 100);
  assert.equal(unit.toFixed(2), "120.00");
});

test("moving weighted average calculates 130 MAD", () => {
  const average = movingWeightedAverage(100, new Prisma.Decimal("120"), 100, new Prisma.Decimal("140"));
  assert.equal(average.toFixed(2), "130.00");
});

test("margin and markup formulas stay distinct", () => {
  assert.equal(marginSellingPrice(new Prisma.Decimal("120"), new Prisma.Decimal("60")).toFixed(2), "300.00");
  assert.equal(markupSellingPrice(new Prisma.Decimal("120"), new Prisma.Decimal("60")).toFixed(2), "192.00");
});

test("gross profit and margin use net revenue and cost of goods", () => {
  const result = grossProfit(new Prisma.Decimal("300"), new Prisma.Decimal("130"));
  assert.equal(result.profit.toFixed(2), "170.00");
  assert.equal(result.margin.toFixed(2), "56.67");
});

test("discount beyond authorization requires approval", () => {
  const error = validateSellingPrice({
    originalPrice: new Prisma.Decimal("300"),
    requestedPrice: new Prisma.Decimal("220"),
    minimumPrice: new Prisma.Decimal("200"),
    targetPrice: new Prisma.Decimal("300"),
    maximumDiscountPercent: new Prisma.Decimal("20"),
    approved: false,
  });
  assert.match(error ?? "", /exceeds|requires approval/i);
});
