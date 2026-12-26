import assert from "node:assert/strict";
import test from "node:test";
import { calculateSlaElapsedSeconds, escalationLevelForElapsedMinutes } from "../lib/optical-sla";
import { filterDisabledNotificationRecipients } from "../lib/notification-policy";

test("SLA elapsed time subtracts the union of configured supplier and material waiting intervals", () => {
  const start = new Date("2026-01-01T00:00:00Z");
  const now = new Date("2026-01-01T04:00:00Z");
  const elapsed = calculateSlaElapsedSeconds(start, now, ["WAIT_SUPPLIER", "WAIT_MATERIAL"], [
    { sessionType: "WAIT_SUPPLIER", startedAt: new Date("2026-01-01T01:00:00Z"), endedAt: new Date("2026-01-01T03:00:00Z") },
    { sessionType: "WAIT_MATERIAL", startedAt: new Date("2026-01-01T02:00:00Z"), endedAt: new Date("2026-01-01T03:30:00Z") },
  ]);
  assert.equal(elapsed, 5400);
});

test("SLA excludes only configured waits and pauses an open external wait", () => {
  const start = new Date("2026-01-01T00:00:00Z");
  const now = new Date("2026-01-01T02:00:00Z");
  assert.equal(calculateSlaElapsedSeconds(start, now, ["WAIT_CUSTOMER"], [
    { sessionType: "WAIT_INTERNAL_APPROVAL", startedAt: start, endedAt: new Date("2026-01-01T00:30:00Z") },
    { sessionType: "WAIT_CUSTOMER", startedAt: new Date("2026-01-01T01:00:00Z"), endedAt: null },
  ]), 3600);
});

test("escalation levels advance only at configured thresholds", () => {
  assert.equal(escalationLevelForElapsedMinutes(119, 60, [0, 60, 240]), 1);
  assert.equal(escalationLevelForElapsedMinutes(300, 60, [0, 60, 240]), 3);
});

test("notification preferences deduplicate recipients and omit disabled users", () => {
  assert.deepEqual(filterDisabledNotificationRecipients(["u1", "u2", "u1", "u3"], ["u2"]), ["u1", "u3"]);
});
