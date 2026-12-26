import test from "node:test";
import assert from "node:assert/strict";
import { countOrdersWithParallelStageWork, isManagementReportDateIncluded } from "../lib/management-analytics";

test("management date range includes both selected dates and excludes undated rows in a bounded range", () => {
  assert.equal(isManagementReportDateIncluded("2026-12-01T23:00:00.000Z", "2026-12-01", "2026-12-02"), true);
  assert.equal(isManagementReportDateIncluded("2026-12-03T00:00:00.000Z", "2026-12-01", "2026-12-02"), false);
  assert.equal(isManagementReportDateIncluded(null, "2026-12-01", ""), false);
  assert.equal(isManagementReportDateIncluded(null, "", ""), true);
});

test("parallel stage utilization counts overlapping intervals per order and not touching intervals", () => {
  const now = Date.parse("2026-12-26T12:00:00.000Z");
  const stages = [
    { orderId: "parallel", startedAt: "2026-12-26T09:00:00.000Z", completedAt: "2026-12-26T10:00:00.000Z" },
    { orderId: "parallel", startedAt: "2026-12-26T09:30:00.000Z", completedAt: "2026-12-26T11:00:00.000Z" },
    { orderId: "sequential", startedAt: "2026-12-26T09:00:00.000Z", completedAt: "2026-12-26T10:00:00.000Z" },
    { orderId: "sequential", startedAt: "2026-12-26T10:00:00.000Z", completedAt: "2026-12-26T11:00:00.000Z" },
  ];
  assert.equal(countOrdersWithParallelStageWork(stages, now), 1);
});
