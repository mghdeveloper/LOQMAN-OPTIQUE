import assert from "node:assert/strict";
import test from "node:test";
import { completedSessionSeconds, convertToBaseCurrency, summarizeOpticalSessionHours } from "../lib/optical-accounting";

test("task session time uses recorded intervals and keeps work, waiting, and rework separate", () => {
  const hours = summarizeOpticalSessionHours([
    { sessionType: "ACTIVE_WORK", durationSeconds: 3600 },
    { sessionType: "WAIT_SUPPLIER", durationSeconds: 7200 },
    { sessionType: "REWORK", durationSeconds: 1800 },
    { sessionType: "ACTIVE_WORK", durationSeconds: 900 },
  ]);
  assert.equal(hours.ACTIVE_WORK, 1.25);
  assert.equal(hours.WAIT_SUPPLIER, 2);
  assert.equal(hours.REWORK, 0.5);
});

test("open sessions are excluded from completed duration", () => {
  assert.equal(completedSessionSeconds({ sessionType: "ACTIVE_WORK", durationSeconds: null, startedAt: new Date(0), endedAt: null }), 0);
});

test("currency conversion rounds to two base currency decimals", () => {
  assert.equal(convertToBaseCurrency(12.35, 10.25), 126.59);
  assert.throws(() => convertToBaseCurrency(4, 0));
});
