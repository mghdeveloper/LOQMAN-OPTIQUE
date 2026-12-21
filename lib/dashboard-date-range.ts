export type DashboardDateRange = { start: Date; end: Date };

export type DashboardDateRanges = {
  period: string;
  current: DashboardDateRange;
  previous: DashboardDateRange;
  from: string;
  to: string;
  notice: string | null;
};

const dateInputValue = (date: Date) => date.toISOString().slice(0, 10);

function isValidDateInput(value?: string) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function getDashboardDateRanges(
  period: string,
  from?: string,
  to?: string,
  now = new Date(),
): DashboardDateRanges {
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const end = new Date(today);
  end.setUTCDate(end.getUTCDate() + 1);
  let start: Date;
  let currentPeriod = ["7d", "30d", "month", "quarter", "year", "custom"].includes(period) ? period : "month";
  let notice: string | null = null;

  if (currentPeriod === "custom" && isValidDateInput(from) && isValidDateInput(to) && from! <= to!) {
    start = new Date(`${from}T00:00:00.000Z`);
    end.setTime(new Date(`${to}T00:00:00.000Z`).getTime());
    end.setUTCDate(end.getUTCDate() + 1);
  } else if (currentPeriod === "custom") {
    currentPeriod = "month";
    start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    notice = "Invalid custom date range. Showing month to date.";
  } else if (currentPeriod === "7d" || currentPeriod === "30d") {
    start = new Date(today);
    start.setUTCDate(start.getUTCDate() - (currentPeriod === "7d" ? 6 : 29));
  } else if (currentPeriod === "quarter") {
    start = new Date(Date.UTC(now.getUTCFullYear(), Math.floor(now.getUTCMonth() / 3) * 3, 1));
  } else if (currentPeriod === "year") {
    start = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
  } else {
    currentPeriod = "month";
    start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  }

  const duration = end.getTime() - start.getTime();
  const previous = { start: new Date(start.getTime() - duration), end: new Date(start) };
  return {
    period: currentPeriod,
    current: { start, end },
    previous,
    from: dateInputValue(start),
    to: dateInputValue(new Date(end.getTime() - 86400000)),
    notice,
  };
}
