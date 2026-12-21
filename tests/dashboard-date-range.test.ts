import assert from "node:assert/strict";
import test from "node:test";
import { getDashboardDateRanges } from "../lib/dashboard-date-range";

test("dashboard period presets use UTC calendar days and compare equal-length periods", () => {
  const ranges = getDashboardDateRanges("7d", undefined, undefined, new Date("2027-01-15T12:00:00.000Z"));
  assert.equal(ranges.from, "2027-01-09");
  assert.equal(ranges.to, "2027-01-15");
  assert.equal(ranges.current.end.toISOString(), "2027-01-16T00:00:00.000Z");
  assert.equal(ranges.previous.start.toISOString(), "2027-01-02T00:00:00.000Z");
  assert.equal(ranges.previous.end.toISOString(), "2027-01-09T00:00:00.000Z");
});

test("custom dashboard ranges include both selected dates and reject invalid or reversed values", () => {
  const now = new Date("2027-01-15T12:00:00.000Z");
  const custom = getDashboardDateRanges("custom", "2026-12-30", "2027-01-02", now);
  assert.equal(custom.period, "custom");
  assert.equal(custom.current.start.toISOString(), "2026-12-30T00:00:00.000Z");
  assert.equal(custom.current.end.toISOString(), "2027-01-03T00:00:00.000Z");

  const invalid = getDashboardDateRanges("custom", "2027-02-30", "2027-01-02", now);
  assert.equal(invalid.period, "month");
  assert.equal(invalid.from, "2027-01-01");
  assert.equal(invalid.to, "2027-01-15");
  assert.equal(invalid.notice, "Invalid custom date range. Showing month to date.");
});
