import assert from "node:assert/strict";
import test from "node:test";
import { resolveEffectivePermissions } from "../lib/permission-overrides";

test("user grants extend role permissions without changing the role", () => {
  const permissions = resolveEffectivePermissions(
    ["view_sales"],
    [{ code: "create_sales", granted: true }],
  );
  assert.deepEqual([...permissions].sort(), ["create_sales", "view_sales"]);
});

test("user denies override permissions inherited from every assigned role", () => {
  const permissions = resolveEffectivePermissions(
    ["view_sales", "create_sales"],
    [{ code: "create_sales", granted: false }],
  );
  assert.deepEqual([...permissions], ["view_sales"]);
});

test("later override entries determine the effective permission", () => {
  const permissions = resolveEffectivePermissions(
    ["view_sales"],
    [{ code: "view_sales", granted: false }, { code: "view_sales", granted: true }],
  );
  assert.deepEqual([...permissions], ["view_sales"]);
});
