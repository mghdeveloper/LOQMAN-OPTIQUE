import assert from "node:assert/strict";
import test from "node:test";
import { Prisma } from "@prisma/client";
import { getFinanceDateRange } from "../lib/finance-date-range";
import { getFinanceApprovalDecision } from "../lib/finance-approval";
import { calculateCashMovementBalance, calculateCashSessionBalance, calculateMovementTotals, calculateOutstandingBalance, calculateSimplifiedOperatingResult } from "../lib/finance-metrics";

const decimal = (value: string) => new Prisma.Decimal(value);

test("finance date presets resolve to UTC month, quarter, and year ranges", () => {
  const now = new Date("2026-12-21T15:00:00.000Z");
  assert.deepEqual(
    [getFinanceDateRange({ period: "month" }, now).dateFrom, getFinanceDateRange({ period: "month" }, now).dateTo],
    ["2026-12-01", "2026-12-31"],
  );
  assert.deepEqual(
    [getFinanceDateRange({ period: "quarter" }, now).dateFrom, getFinanceDateRange({ period: "quarter" }, now).dateTo],
    ["2026-10-01", "2026-12-31"],
  );
  assert.deepEqual(
    [getFinanceDateRange({ period: "year" }, now).dateFrom, getFinanceDateRange({ period: "year" }, now).dateTo],
    ["2026-01-01", "2026-12-31"],
  );
});

test("custom finance date ranges reject malformed and reversed dates with a visible fallback notice", () => {
  const result = getFinanceDateRange({ period: "custom", dateFrom: "2026-02-30", dateTo: "2026-01-01" }, new Date("2026-12-21T00:00:00Z"));
  assert.equal(result.period, "month");
  assert.equal(result.notice, "Invalid date range. Showing the current month instead.");
});

test("simplified operating result subtracts cost of goods sold and operating expenses", () => {
  assert.equal(calculateSimplifiedOperatingResult({
    salesRevenue: decimal("1000.00"),
    costOfGoodsSold: decimal("450.00"),
    otherIncome: decimal("25.00"),
    operatingExpenses: decimal("100.00"),
  }).toFixed(2), "475.00");
});

test("outstanding balances never become negative and cash uses exact decimal arithmetic", () => {
  assert.equal(calculateOutstandingBalance(decimal("100.00"), decimal("125.00")).toFixed(2), "0.00");
  assert.equal(calculateCashSessionBalance([
    { type: "OPENING", amount: decimal("100.10") },
    { type: "INCOME", amount: decimal("20.25") },
    { type: "EXPENSE", amount: decimal("10.05") },
  ]).toFixed(2), "110.30");
});

test("cash movement summary excludes openings and closings from period cash flows", () => {
  const totals = calculateMovementTotals([
    { type: "OPENING", amount: decimal("100") },
    { type: "INCOME", amount: decimal("20") },
    { type: "EXPENSE", amount: decimal("5") },
    { type: "CLOSING", amount: decimal("0") },
  ]);
  assert.equal(totals.inflows.toFixed(2), "20.00");
  assert.equal(totals.outflows.toFixed(2), "5.00");
});

test("cash withdrawals cannot be allowed to overdraw a register", () => {
  assert.equal(calculateCashMovementBalance(decimal("15.00"), "WITHDRAWAL", decimal("20.00")).toFixed(2), "-5.00");
  assert.equal(calculateCashMovementBalance(decimal("15.00"), "ADJUSTMENT", decimal("-5.00")).toFixed(2), "10.00");
});

test("internal transfers are excluded from revenue and expense totals", () => {
  const totals = calculateMovementTotals([
    { type: "INTERNAL_TRANSFER_IN", amount: decimal("250") },
    { type: "INTERNAL_TRANSFER_OUT", amount: decimal("250") },
    { type: "DEPOSIT", amount: decimal("250") },
    { type: "WITHDRAWAL", amount: decimal("250") },
  ]);
  assert.equal(totals.inflows.toFixed(2), "0.00");
  assert.equal(totals.outflows.toFixed(2), "0.00");
});

test("finance approval rules prefer branch rules and choose the highest satisfied threshold", () => {
  const globalRule = { id: "global", branchId: null, thresholdAmount: decimal("100"), approverPermission: "approve_finance_entries" };
  const branchRule = { id: "branch", branchId: "branch-1", thresholdAmount: decimal("500"), approverPermission: "approve_finance_entries" };
  assert.equal(getFinanceApprovalDecision([globalRule, branchRule], "branch-1", decimal("400")).requiresApproval, false);
  assert.equal(getFinanceApprovalDecision([globalRule, branchRule], "branch-1", decimal("500")).rule?.id, "branch");
  assert.equal(getFinanceApprovalDecision([globalRule], "branch-2", decimal("100")).rule?.id, "global");
});

test("finance entries require approval by default when no workflow rules exist", () => {
  const result = getFinanceApprovalDecision([], "branch-1", decimal("1"));
  assert.equal(result.requiresApproval, true);
  assert.equal(result.rule, null);
});
