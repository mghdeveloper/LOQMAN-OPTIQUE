import assert from "node:assert/strict";
import test from "node:test";
import { areLensProcurementRequirementsFulfilled, areOpticalOrderLensRequirementsFulfilled, customLensReceiptMismatches, isLensSupplierPurchaseOrderValid, matchLensAvailability, type LensProcurementFulfillmentEvidence, type LensVariantCandidate, type PrescriptionEye } from "../lib/lens-fulfillment";

const right: PrescriptionEye = { sph: "-2.00", cyl: "-0.50", axis: "90" };
const left: PrescriptionEye = { sph: "-1.50", cyl: "-0.25", axis: "80" };
const variant = (input: Partial<LensVariantCandidate> & Pick<LensVariantCandidate, "id" | "sku" | "lensEyeSide">): LensVariantCandidate => ({
  stockUnit: input.lensEyeSide === "PAIR" ? "PAIR" : "LENS",
  sph: null, cyl: null, axis: null, addPower: null,
  diameter: null,
  rightSph: null, rightCyl: null, rightAxis: null, rightAddPower: null,
  leftSph: null, leftCyl: null, leftAxis: null, leftAddPower: null,
  available: 0, retailPrice: "100", purchaseCost: "40",
  ...input,
});

test("lens supplier order stage rejects missing, unapproved, wrong-branch, duplicate-product and under-quantity records", () => {
  const expectedAt = new Date("2026-12-30T12:00:00Z");
  const requirement = {
    status: "ORDERED", productId: "lens-family", supplierId: "supplier-a", quantity: 2,
    supplierActive: true, expectedAt,
    purchaseOrder: { organizationId: "org-a", branchId: "branch-a", supplierId: "supplier-a", status: "APPROVED", expectedAt, items: [{ productId: "lens-family", quantityOrdered: 2, unitCost: "120.00" }] },
  };
  assert.equal(isLensSupplierPurchaseOrderValid(requirement, "org-a", "branch-a"), true);
  assert.equal(isLensSupplierPurchaseOrderValid({ ...requirement, purchaseOrder: null }, "org-a", "branch-a"), false);
  assert.equal(isLensSupplierPurchaseOrderValid({ ...requirement, purchaseOrder: { ...requirement.purchaseOrder, status: "PENDING_APPROVAL" } }, "org-a", "branch-a"), false);
  assert.equal(isLensSupplierPurchaseOrderValid({ ...requirement, purchaseOrder: { ...requirement.purchaseOrder, branchId: "branch-b" } }, "org-a", "branch-a"), false);
  assert.equal(isLensSupplierPurchaseOrderValid({ ...requirement, purchaseOrder: { ...requirement.purchaseOrder, items: [{ productId: "other-lens", quantityOrdered: 2, unitCost: "120" }] } }, "org-a", "branch-a"), false);
  assert.equal(isLensSupplierPurchaseOrderValid({ ...requirement, purchaseOrder: { ...requirement.purchaseOrder, items: [{ productId: "lens-family", quantityOrdered: 1, unitCost: "120" }] } }, "org-a", "branch-a"), false);
});
const match = (variants: LensVariantCandidate[], minimumDiameter?: string) => matchLensAvailability({
  source: "FINISHED_STOCK",
  variants,
  right,
  left,
  ranges: { sphMin: "-3", sphMax: "0", cylMin: "-1", cylMax: "0" },
  minimumDiameter,
  supplierAvailable: false,
  manufacturingEnabled: false,
  expectedLeadTimeDays: null,
});

test("matches right and left lenses independently within one reusable family", () => {
  const result = match([
    variant({ id: "r", sku: "FAMILY-R", lensEyeSide: "RIGHT", sph: "-2", cyl: "-0.5", axis: 90, available: 1 }),
    variant({ id: "l", sku: "FAMILY-L", lensEyeSide: "LEFT", sph: "-1.5", cyl: "-0.25", axis: 80, available: 1 }),
  ]);
  assert.equal(result.fulfillment, "FINISHED_STOCK");
  assert.deepEqual(result.options.map((option) => [option.eye, option.variantId]), [["RIGHT", "r"], ["LEFT", "l"]]);
});

test("does not claim a pair is available when only one eye has exact stock", () => {
  const result = match([
    variant({ id: "r", sku: "FAMILY-R", lensEyeSide: "RIGHT", sph: "-2", cyl: "-0.5", axis: 90, available: 1 }),
    variant({ id: "l", sku: "FAMILY-L", lensEyeSide: "LEFT", sph: "-1.75", cyl: "-0.25", axis: 80, available: 3 }),
  ]);
  assert.equal(result.fulfillment, null);
  assert.equal(result.rightAvailable, 1);
  assert.equal(result.leftAvailable, 0);
  assert.match(result.status, /Right lens available; left lens unavailable/);
});

test("pair stock compares its distinct right and left prescriptions", () => {
  const pair = variant({
    id: "pair", sku: "FAMILY-PAIR", lensEyeSide: "PAIR", available: 1,
    rightSph: "-2", rightCyl: "-0.5", rightAxis: 90,
    leftSph: "-1.5", leftCyl: "-0.25", leftAxis: 80,
  });
  assert.equal(match([pair]).options[0]?.eye, "PAIR");
  assert.equal(match([{ ...pair, leftSph: "-1.75" }]).fulfillment, null);
});

test("stock matching requires a configured diameter that meets the measured minimum", () => {
  const result = match([
    variant({ id: "r", sku: "FAMILY-R", lensEyeSide: "RIGHT", sph: "-2", cyl: "-0.5", axis: 90, diameter: "60", available: 2 }),
    variant({ id: "l", sku: "FAMILY-L", lensEyeSide: "LEFT", sph: "-1.5", cyl: "-0.25", axis: 80, diameter: "70", available: 2 }),
  ], "65");
  assert.equal(result.fulfillment, null);
  assert.equal(result.rightAvailable, 0);
  assert.equal(result.leftAvailable, 2);
});

test("stock with unrequested AXIS or ADD does not satisfy an incomplete prescription", () => {
  const result = matchLensAvailability({
    source: "FINISHED_STOCK",
    variants: [
      variant({ id: "r", sku: "FAMILY-R", lensEyeSide: "RIGHT", sph: "-2", cyl: "-0.5", axis: 90, addPower: "1.5", available: 1 }),
      variant({ id: "l", sku: "FAMILY-L", lensEyeSide: "LEFT", sph: "-1.5", cyl: "-0.25", axis: 80, available: 1 }),
    ],
    right: { sph: "-2", cyl: "-0.5" },
    left,
    ranges: {},
    supplierAvailable: false,
    manufacturingEnabled: false,
    expectedLeadTimeDays: null,
  });
  assert.equal(result.fulfillment, null);
  assert.equal(result.rightAvailable, 0);
});

test("custom manufacturing requires both configured capability and an active supplier", () => {
  const result = matchLensAvailability({
    source: "CUSTOM_MADE",
    variants: [],
    right,
    left,
    ranges: { sphMin: "-3", sphMax: "0", cylMin: "-1", cylMax: "0" },
    supplierAvailable: true,
    manufacturingEnabled: true,
    expectedLeadTimeDays: 12,
  });
  assert.equal(result.fulfillment, "CUSTOM_MADE");
  assert.equal(result.expectedLeadTimeDays, 12);
});

test("custom manufacturing does not claim unsupported diameter capability", () => {
  const input = {
    source: "CUSTOM_MADE" as const,
    variants: [],
    right,
    left,
    minimumDiameter: "65",
    supplierAvailable: true,
    manufacturingEnabled: true,
    expectedLeadTimeDays: null,
  };
  assert.equal(matchLensAvailability({ ...input, ranges: {} }).fulfillment, null);
  assert.equal(matchLensAvailability({
    ...input,
    ranges: { sphMin: "-3", sphMax: "0", cylMin: "-1", cylMax: "0", diameterMin: "50", diameterMax: "80" },
  }).fulfillment, "CUSTOM_MADE");
});

test("custom lens receiving accepts only the ordered eye prescription and family", () => {
  const result = customLensReceiptMismatches({
    expected: { sph: "-2.00", cyl: "-0.50", axis: "90", add: "1.50" },
    minimumDiameter: "65",
    familySku: "PROG-167",
    manufacturer: "OptiLab",
    observed: { sph: "-2", cyl: "-0.5", axis: "90", add: "1.5", diameter: "70", familySku: "prog-167", manufacturer: "optilab" },
    eyeIdentityConfirmed: true,
    familySpecificationsConfirmed: true,
  });
  assert.deepEqual(result, []);
});

test("custom lens receiving rejects mismatched Rx, insufficient diameter, and catalog identity", () => {
  const result = customLensReceiptMismatches({
    expected: { sph: "-2", cyl: "-0.5", axis: "90" },
    minimumDiameter: "65",
    familySku: "PROG-167",
    manufacturer: "OptiLab",
    observed: { sph: "-1.75", cyl: "-0.5", axis: "80", add: "1", diameter: "60", familySku: "OTHER", manufacturer: "Different" },
    eyeIdentityConfirmed: false,
    familySpecificationsConfirmed: false,
  });
  assert.equal(result.length, 8);
  assert.ok(result.some((message) => message.includes("SPH")));
  assert.ok(result.some((message) => message.includes("diameter")));
  assert.ok(result.some((message) => message.includes("manufacturer")));
});

test("lens procurement completion requires a real, received supplier purchase-order line and accepted verification", () => {
  const requirement: LensProcurementFulfillmentEvidence = {
    status: "RECEIVED",
    quantity: 2,
    productId: "lens-product",
    supplierId: "supplier",
    receivedAt: new Date(),
    verifiedSpecifications: { decision: "ACCEPTED" },
    purchaseOrder: {
      organizationId: "organization",
      branchId: "branch",
      supplierId: "supplier",
      status: "PARTIALLY_RECEIVED",
      items: [{ productId: "lens-product", quantityReceived: 2 }],
    },
  };
  assert.equal(areLensProcurementRequirementsFulfilled([requirement], "organization", "branch"), true);
  assert.equal(areLensProcurementRequirementsFulfilled([{ ...requirement, purchaseOrder: null }], "organization", "branch"), false);
  assert.equal(areLensProcurementRequirementsFulfilled([{
    ...requirement,
    purchaseOrder: { ...requirement.purchaseOrder!, items: [{ productId: "lens-product", quantityReceived: 1 }] },
  }], "organization", "branch"), false);
  assert.equal(areLensProcurementRequirementsFulfilled([{
    ...requirement,
    verifiedSpecifications: { decision: "REJECTED" },
  }], "organization", "branch"), false);
  assert.equal(areLensProcurementRequirementsFulfilled([{
    ...requirement,
    purchaseOrder: { ...requirement.purchaseOrder!, supplierId: "different-supplier" },
  }], "organization", "branch"), false);
  assert.equal(areLensProcurementRequirementsFulfilled([{
    ...requirement,
    purchaseOrder: { ...requirement.purchaseOrder!, status: "PENDING_APPROVAL" },
  }], "organization", "branch"), false);
  assert.equal(areLensProcurementRequirementsFulfilled([], "organization", "branch"), false);
});

test("lens verification accepts registered or made-to-order requirements, but requires every present path to be received", () => {
  const registeredRequirement: LensProcurementFulfillmentEvidence = {
    status: "RECEIVED",
    quantity: 1,
    productId: "lens-product",
    supplierId: "supplier",
    receivedAt: new Date(),
    verifiedSpecifications: { decision: "ACCEPTED" },
    purchaseOrder: {
      organizationId: "organization",
      branchId: "branch",
      supplierId: "supplier",
      status: "RECEIVED",
      items: [{ productId: "lens-product", quantityReceived: 1 }],
    },
  };
  const evaluate = (requirements: LensProcurementFulfillmentEvidence[], unregisteredRequestStatus: string | null) =>
    areOpticalOrderLensRequirementsFulfilled({ requirements, unregisteredRequestStatus, organizationId: "organization", branchId: "branch" });

  assert.equal(evaluate([], null), false);
  assert.equal(evaluate([], "ORDERED"), false);
  assert.equal(evaluate([], "RECEIVED"), true);
  assert.equal(evaluate([registeredRequirement], null), true);
  assert.equal(evaluate([registeredRequirement], "ORDERED"), false);
  assert.equal(evaluate([registeredRequirement], "RECEIVED"), true);
});
