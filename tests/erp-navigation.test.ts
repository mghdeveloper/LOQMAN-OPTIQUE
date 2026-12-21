import assert from "node:assert/strict";
import test from "node:test";
import { getAccessibleLandingPath, getAccessibleNavigationPaths } from "../lib/erp-navigation";

test("users without dashboard permission land on their first accessible page", () => {
  const permissions = new Set(["view_customers"]);
  const paths = getAccessibleNavigationPaths(permissions, []);

  assert.deepEqual(paths, ["/customers"]);
  assert.equal(getAccessibleLandingPath(permissions, []), "/customers");
});

test("dashboard remains the landing page when the user can access it", () => {
  assert.equal(getAccessibleLandingPath(new Set(["view_dashboard", "view_sales"]), []), "/dashboard");
});

test("special navigation permissions grant their corresponding route", () => {
  const financePaths = getAccessibleNavigationPaths(new Set(["view_finances"]), []);
  const insurancePaths = getAccessibleNavigationPaths(new Set(["manage_insurance_requests"]), []);

  assert.equal(financePaths[0], "/notifications");
  assert.ok(financePaths.includes("/finance"));
  assert.ok(insurancePaths.includes("/insurance"));
});

test("users with no navigable access and admins resolve safely", () => {
  assert.equal(getAccessibleLandingPath(new Set(), []), "/unauthorized");
  assert.equal(getAccessibleLandingPath(new Set(), ["Super Administrator"]), "/dashboard");
});
