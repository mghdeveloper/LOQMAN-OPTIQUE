import assert from "node:assert/strict";
import test from "node:test";
import { opticalOrderLineSchema } from "../lib/optical-order-line-schema";

test("accepts unregistered non-lens items with a positive pre-tax price", () => {
  const parsed = opticalOrderLineSchema.safeParse({
    customProductType: "OPTICAL_SERVICE",
    description: "Frame adjustment service",
    quantity: 1,
    unitPrice: "120.00",
  });

  assert.equal(parsed.success, true);
});

test("allows a manual ophthalmic-lens line only as a typed custom line", () => {
  const parsed = opticalOrderLineSchema.safeParse({
    customProductType: "OPHTHALMIC_LENS",
    description: "Custom made lens",
    quantity: 1,
    unitPrice: "800.00",
  });

  assert.equal(parsed.success, true);
});

test("rejects manual order lines without a supported type or positive price", () => {
  const missingType = opticalOrderLineSchema.safeParse({
    description: "Unregistered frame",
    quantity: 1,
    unitPrice: "500.00",
  });
  const zeroPrice = opticalOrderLineSchema.safeParse({
    customProductType: "OPTICAL_FRAME",
    description: "Unregistered frame",
    quantity: 1,
    unitPrice: "0.00",
  });

  assert.equal(missingType.success, false);
  assert.equal(zeroPrice.success, false);
});

test("keeps registered product price overrides distinct from unregistered lines", () => {
  const registeredOverride = opticalOrderLineSchema.safeParse({
    productId: "d8705f42-45e0-4a81-8b38-e6b72a6e768e",
    description: "Registered frame",
    quantity: 1,
    unitPrice: "750.00",
    manualPriceOverride: true,
  });
  const invalidUnregisteredOverride = opticalOrderLineSchema.safeParse({
    customProductType: "OPTICAL_FRAME",
    description: "Unregistered frame",
    quantity: 1,
    unitPrice: "750.00",
    manualPriceOverride: true,
  });

  assert.equal(registeredOverride.success, true);
  assert.equal(invalidUnregisteredOverride.success, false);
});
