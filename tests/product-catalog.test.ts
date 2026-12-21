import assert from "node:assert/strict";
import test from "node:test";
import { getProductFields, validateProductAttributes } from "../lib/product-catalog";

const fieldKeys = (type: Parameters<typeof getProductFields>[0]) => new Set(getProductFields(type).map(({ key }) => key));
const errorMessage = (result: ReturnType<typeof validateProductAttributes>): string => "error" in result ? result.error ?? "" : "";

test("frame and ophthalmic lens types expose distinct technical attributes", () => {
  const frame = fieldKeys("OPTICAL_FRAME");
  const lens = fieldKeys("OPHTHALMIC_LENS");
  assert.ok(frame.has("bridgeSize"));
  assert.ok(frame.has("frameShape"));
  assert.ok(!frame.has("lensIndex"));
  assert.ok(!frame.has("sphMin"));
  assert.ok(lens.has("lensIndex"));
  assert.ok(lens.has("sphMin"));
  assert.ok(!lens.has("bridgeSize"));
  assert.ok(!lens.has("frameShape"));
});

test("sunglasses omit prescription fields and complete glasses separate component attributes", () => {
  const sunglasses = fieldKeys("SUNGLASSES");
  const complete = fieldKeys("COMPLETE_PRESCRIPTION_GLASSES");
  assert.ok(sunglasses.has("uvCategory"));
  assert.ok(sunglasses.has("polarized"));
  assert.ok(!sunglasses.has("sphMin"));
  assert.ok(complete.has("completeFrameShape"));
  assert.ok(complete.has("completeLensType"));
  assert.ok(complete.has("assemblyCost"));
});

test("backend validation requires type-specific fields and rejects unknown or malformed values", () => {
  assert.match(errorMessage(validateProductAttributes("UNCLASSIFIED", {})), /Select a product type/);
  assert.match(errorMessage(validateProductAttributes("OPHTHALMIC_LENS", {})), /Lens type is required/);
  assert.match(errorMessage(validateProductAttributes("OPTICAL_FRAME", { sphMin: "1" })), /unsupported attribute/);
  assert.match(errorMessage(validateProductAttributes("OPTICAL_FRAME", { bridgeSize: "-1" })), /valid bridge size/);
  assert.match(errorMessage(validateProductAttributes("OPTICAL_FRAME", { frameShape: "not-an-id" })), /Select a valid frame shape/);
  assert.ok(!("error" in validateProductAttributes("OPTICAL_FRAME", { frameShape: "12e4b7f1-1b4e-4e16-8a3c-f1b2f3c4d5e6", bridgeSize: "18" })));
});

test("master data labels retain existing localized and organization-scoped option shapes", () => {
  const frameMaterial = getProductFields("OPTICAL_FRAME").find(({ key }) => key === "frameMaterial");
  const taxConfiguration = getProductFields("OPTICAL_SERVICE").find(({ key }) => key === "taxConfiguration");
  assert.equal(frameMaterial?.control, "master");
  assert.equal(frameMaterial?.masterKind, "FRAME_MATERIAL");
  assert.equal(taxConfiguration?.masterKind, "TAX_CONFIGURATION");
});
