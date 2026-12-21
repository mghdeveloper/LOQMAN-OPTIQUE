import assert from "node:assert/strict";
import test from "node:test";
import { Prisma } from "@prisma/client";
import { calculateLatestCashBalances, reconcileControlBalance } from "../lib/accounting-reconciliation";

const decimal = (value: string) => new Prisma.Decimal(value);

test("cash control totals use the latest session for each branch register", () => {
  const result = calculateLatestCashBalances([
    {
      id: "latest",
      branchId: "branch-a",
      registerName: "Main",
      status: "OPEN",
      openingBalance: decimal("200"),
      expectedBalance: null,
      countedBalance: null,
      openedAt: new Date("2026-12-20T10:00:00Z"),
      movements: [{ type: "OPENING", amount: decimal("200") }, { type: "INCOME", amount: decimal("100") }],
    },
    {
      id: "old",
      branchId: "branch-a",
      registerName: "Main",
      status: "CLOSED",
      openingBalance: decimal("100"),
      expectedBalance: decimal("500"),
      countedBalance: decimal("490"),
      openedAt: new Date("2026-12-19T10:00:00Z"),
      movements: [],
    },
    {
      id: "branch-b",
      branchId: "branch-b",
      registerName: "Main",
      status: "CLOSED",
      openingBalance: decimal("50"),
      expectedBalance: decimal("50"),
      countedBalance: decimal("50"),
      openedAt: new Date("2026-12-19T11:00:00Z"),
      movements: [],
    },
  ]);
  assert.equal(result.balance.toFixed(2), "350.00");
  assert.equal(result.registers, 2);
});

test("control reconciliation reports signed variances exactly", () => {
  const equal = reconcileControlBalance(decimal("125.50"), decimal("125.50"));
  const short = reconcileControlBalance(decimal("120.25"), decimal("125.50"));
  assert.equal(equal.isReconciled, true);
  assert.equal(short.isReconciled, false);
  assert.equal(short.variance.toFixed(2), "-5.25");
});
