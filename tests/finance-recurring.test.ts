import assert from "node:assert/strict";
import test from "node:test";
import { Prisma, RecurringExpenseInterval } from "@prisma/client";
import { calculateRecurringExpenseForecast, getNextRecurringDate } from "../lib/finance-recurring";

const next = (date: string, interval: RecurringExpenseInterval) =>
  getNextRecurringDate(new Date(`${date}T00:00:00.000Z`), interval).toISOString().slice(0, 10);

test("monthly recurring expenses preserve month-end dates without skipping a month", () => {
  assert.equal(next("2025-01-31", RecurringExpenseInterval.MONTHLY), "2025-02-28");
  assert.equal(next("2024-01-31", RecurringExpenseInterval.MONTHLY), "2024-02-29");
});

test("quarterly, yearly and weekly schedules advance in UTC calendar dates", () => {
  assert.equal(next("2025-10-31", RecurringExpenseInterval.QUARTERLY), "2026-01-31");
  assert.equal(next("2024-02-29", RecurringExpenseInterval.YEARLY), "2025-02-28");
  assert.equal(next("2025-03-01", RecurringExpenseInterval.WEEKLY), "2025-03-08");
});

test("recurring expense forecast includes one overdue draft and future due dates", () => {
  const amount = new Prisma.Decimal("125.50");
  const total = calculateRecurringExpenseForecast([
    { amount, interval: RecurringExpenseInterval.MONTHLY, nextDueAt: new Date("2025-01-31T00:00:00.000Z"), isActive: true },
    { amount, interval: RecurringExpenseInterval.WEEKLY, nextDueAt: new Date("2025-03-01T00:00:00.000Z"), isActive: false },
  ], new Date("2025-02-01T00:00:00.000Z"), new Date("2025-03-31T23:59:59.999Z"));
  assert.equal(total.toFixed(2), "376.50");
});
