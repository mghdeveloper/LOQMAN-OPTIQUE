import { Prisma, RecurringExpenseInterval } from "@prisma/client";

export function getNextRecurringDate(date: Date, interval: RecurringExpenseInterval): Date {
  const next = new Date(date);
  if (interval === RecurringExpenseInterval.WEEKLY) {
    next.setUTCDate(next.getUTCDate() + 7);
    return next;
  }
  const monthIncrement = interval === RecurringExpenseInterval.MONTHLY ? 1
    : interval === RecurringExpenseInterval.QUARTERLY ? 3 : 12;
  const day = next.getUTCDate();
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + monthIncrement);
  const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
  next.setUTCDate(Math.min(day, lastDay));
  return next;
}

export function calculateRecurringExpenseForecast(
  schedules: { amount: Prisma.Decimal; interval: RecurringExpenseInterval; nextDueAt: Date; isActive: boolean }[],
  startAt: Date,
  endAt: Date,
) {
  const start = Date.UTC(startAt.getUTCFullYear(), startAt.getUTCMonth(), startAt.getUTCDate());
  const end = Date.UTC(endAt.getUTCFullYear(), endAt.getUTCMonth(), endAt.getUTCDate());
  return schedules.reduce((total, schedule) => {
    if (!schedule.isActive) return total;
    let due = new Date(schedule.nextDueAt);
    if (due.getTime() < start) {
      total = total.plus(schedule.amount);
      let catchUpLimit = 0;
      while (due.getTime() < start && catchUpLimit < 1200) {
        due = getNextRecurringDate(due, schedule.interval);
        catchUpLimit += 1;
      }
    }
    let forecastLimit = 0;
    while (due.getTime() <= end && forecastLimit < 100) {
      total = total.plus(schedule.amount);
      due = getNextRecurringDate(due, schedule.interval);
      forecastLimit += 1;
    }
    return total;
  }, new Prisma.Decimal(0)).toDecimalPlaces(2);
}
