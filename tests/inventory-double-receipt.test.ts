import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_COUNTRIES, DEFAULT_CURRENCIES, INVENTORY_ADJUSTMENT_REASONS } from "../lib/reference-data";

test("default countries and currencies start with Morocco (+212) and MAD", () => {
  assert.equal(DEFAULT_COUNTRIES[0]?.code, "MA");
  assert.equal(DEFAULT_COUNTRIES[0]?.dialCode, "+212");
  assert.equal(DEFAULT_CURRENCIES[0]?.code, "MAD");
});

test("inventory adjustment reasons include opening stock, direct supplier, and linked PO", () => {
  const codes = INVENTORY_ADJUSTMENT_REASONS.map((entry) => entry.code);
  assert.ok(codes.includes("OPENING_STOCK"));
  assert.ok(codes.includes("FROM_SUPPLIER"));
  assert.ok(codes.includes("LINKED_PURCHASE_ORDER"));
});
