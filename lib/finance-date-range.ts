export type FinancePeriod = "month" | "quarter" | "year" | "custom" | "all";

export type FinanceDateRange = {
  period: FinancePeriod;
  dateFrom: string;
  dateTo: string;
  startAt: Date | null;
  endBefore: Date | null;
  notice: string | null;
};

function isDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function dateString(date: Date) {
  return date.toISOString().slice(0, 10);
}

function utcDate(year: number, month: number, day: number) {
  return new Date(Date.UTC(year, month, day));
}

export function getFinanceDateRange(
  input: { period?: string; dateFrom?: string; dateTo?: string },
  now = new Date(),
): FinanceDateRange {
  const requestedPeriod = input.period ?? "month";
  const validPeriods: FinancePeriod[] = ["month", "quarter", "year", "custom", "all"];
  const period = validPeriods.includes(requestedPeriod as FinancePeriod) ? requestedPeriod as FinancePeriod : "month";
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();

  if (period === "all") {
    return { period, dateFrom: "", dateTo: "", startAt: null, endBefore: null, notice: null };
  }

  let startAt: Date;
  let lastDay: Date;
  if (period === "custom") {
    const validFrom = input.dateFrom && isDate(input.dateFrom);
    const validTo = input.dateTo && isDate(input.dateTo);
    if (!validFrom || !validTo || input.dateFrom! > input.dateTo!) {
      const start = utcDate(year, month, 1);
      const end = utcDate(year, month + 1, 0);
      return {
        period: "month",
        dateFrom: dateString(start),
        dateTo: dateString(end),
        startAt: start,
        endBefore: utcDate(year, month + 1, 1),
        notice: "Invalid date range. Showing the current month instead.",
      };
    }
    startAt = new Date(`${input.dateFrom}T00:00:00.000Z`);
    lastDay = new Date(`${input.dateTo}T00:00:00.000Z`);
  } else {
    const startMonth = period === "year" ? 0 : period === "quarter" ? Math.floor(month / 3) * 3 : month;
    const monthCount = period === "year" ? 12 : period === "quarter" ? 3 : 1;
    startAt = utcDate(year, startMonth, 1);
    lastDay = utcDate(year, startMonth + monthCount, 0);
  }

  return {
    period,
    dateFrom: dateString(startAt),
    dateTo: dateString(lastDay),
    startAt,
    endBefore: utcDate(lastDay.getUTCFullYear(), lastDay.getUTCMonth(), lastDay.getUTCDate() + 1),
    notice: null,
  };
}
