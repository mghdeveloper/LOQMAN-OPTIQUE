import assert from "node:assert/strict";
import test from "node:test";
import { Prisma } from "@prisma/client";
import { getInvoiceCostSummary } from "../lib/invoice-cost";

const amount = (value: string) => new Prisma.Decimal(value);

test("manual invoice cost total resolves invoice-level profit without allocating item costs", () => {
  const summary = getInvoiceCostSummary({
    subtotal: amount("1200"),
    recordedCost: amount("350"),
    manualCostTotal: amount("700"),
    hasPendingItemCosts: true,
  });

  assert.equal(summary.cost.toFixed(2), "700.00");
  assert.equal(summary.grossProfit?.toFixed(2), "500.00");
  assert.equal(summary.isPending, false);
});

test("zero manual invoice cost is a recorded value rather than a pending-cost marker", () => {
  const summary = getInvoiceCostSummary({
    subtotal: amount("1200"),
    recordedCost: amount("350"),
    manualCostTotal: amount("0"),
    hasPendingItemCosts: true,
  });

  assert.equal(summary.cost.toFixed(2), "0.00");
  assert.equal(summary.grossProfit?.toFixed(2), "1200.00");
  assert.equal(summary.isPending, false);
});

test("pending item costs keep profit pending when no invoice total was entered", () => {
  const summary = getInvoiceCostSummary({
    subtotal: amount("1200"),
    recordedCost: amount("350"),
    manualCostTotal: null,
    hasPendingItemCosts: true,
  });

  assert.equal(summary.cost.toFixed(2), "350.00");
  assert.equal(summary.grossProfit, null);
  assert.equal(summary.isPending, true);
});

test("resolved item costs calculate profit when using per-item mode", () => {
  const summary = getInvoiceCostSummary({
    subtotal: amount("1200"),
    recordedCost: amount("700"),
    manualCostTotal: null,
    hasPendingItemCosts: false,
  });

  assert.equal(summary.grossProfit?.toFixed(2), "500.00");
  assert.equal(summary.isPending, false);
});
