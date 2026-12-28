import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateLensOrderPrice,
  computeSpherePower,
  findLensPricingRuleConflict,
  redactLensPricingForStaff,
  splitPairSellingPrice,
  type LensPricingRuleInput,
} from "../lib/lens-pricing";

const baseRules: LensPricingRuleInput[] = [
  { id: "r-prog", supplierId: null, productId: null, category: "BASE_TYPE", code: "PROGRESSIVE", label: "Progressive", minValue: null, maxValue: null, costAmount: "350", sellingAmount: "700", perEye: true, isActive: true, priority: 0 },
  { id: "r-mat", supplierId: null, productId: null, category: "MATERIAL", code: "MAT_160", label: "Material 1.60", minValue: null, maxValue: null, costAmount: "90", sellingAmount: "200", perEye: true, isActive: true, priority: 0 },
  { id: "r-coat", supplierId: null, productId: null, category: "COATING", code: "AR_COAT", label: "Anti-reflective coating", minValue: null, maxValue: null, costAmount: "20", sellingAmount: "50", perEye: true, isActive: true, priority: 0 },
  { id: "r-sph", supplierId: null, productId: null, category: "SPH_RANGE", code: "SPH_225_400", label: "Sphere 2.25-4.00", minValue: "2.25", maxValue: "4.00", costAmount: "20", sellingAmount: "50", perEye: true, isActive: true, priority: 0 },
  { id: "r-cyl", supplierId: null, productId: null, category: "CYL_RANGE", code: "CYL_0_200", label: "CYL up to 2.00", minValue: "0.00", maxValue: "2.00", costAmount: "20", sellingAmount: "40", perEye: true, isActive: true, priority: 0 },
];

test("Part 3 exact lens pricing test case: cost 1000, selling 2080, profit 1080", () => {
  assert.equal(computeSpherePower("-3.00", "-1.00").toFixed(2), "4.00");
  assert.equal(computeSpherePower("-2.50", "-0.50").toFixed(2), "3.00");

  const result = calculateLensOrderPrice({
    rules: baseRules,
    right: { sph: "-3.00", cyl: "-1.00" },
    left: { sph: "-2.50", cyl: "-0.50" },
    selection: {
      baseTypeCode: "PROGRESSIVE",
      materialCode: "MAT_160",
      coatingCodes: ["AR_COAT"],
      taxRate: "20",
    },
  });

  assert.equal(result.ok, true);
  if (!result.ok) return;

  assert.equal(result.breakdown.right.spherePower, "4.00");
  assert.equal(result.breakdown.left.spherePower, "3.00");
  assert.equal(result.breakdown.right.cost, "500.00");
  assert.equal(result.breakdown.right.selling, "1040.00");
  assert.equal(result.breakdown.left.cost, "500.00");
  assert.equal(result.breakdown.left.selling, "1040.00");
  assert.equal(result.breakdown.totalCost, "1000.00");
  assert.equal(result.breakdown.netSellingExclTax, "2080.00");
  assert.equal(result.breakdown.taxAmount, "416.00");
  assert.equal(result.breakdown.totalInclTax, "2496.00");
  assert.equal(result.breakdown.profit, "1080.00");
});

test("supplier-specific rule overrides global rule and profit excludes tax after discount", () => {
  const rules: LensPricingRuleInput[] = [
    ...baseRules,
    { id: "r-coat-sup", supplierId: "sup-1", productId: null, category: "COATING", code: "AR_COAT", label: "Supplier AR", minValue: null, maxValue: null, costAmount: "30", sellingAmount: "70", perEye: true, isActive: true, priority: 0 },
  ];
  const result = calculateLensOrderPrice({
    rules,
    right: { sph: "-3.00", cyl: "-1.00" },
    left: { sph: "-2.50", cyl: "-0.50" },
    selection: {
      supplierId: "sup-1",
      baseTypeCode: "PROGRESSIVE",
      materialCode: "MAT_160",
      coatingCodes: ["AR_COAT"],
      discountAmount: "80",
      taxRate: "20",
    },
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.breakdown.totalCost, "1020.00");
  assert.equal(result.breakdown.grossSelling, "2120.00");
  assert.equal(result.breakdown.netSellingExclTax, "2040.00");
  assert.equal(result.breakdown.profit, "1020.00");
});

test("unmatched SPH or CYL range blocks pricing and never assumes 0", () => {
  const outOfRangeSph = calculateLensOrderPrice({
    rules: baseRules,
    right: { sph: "-5.00", cyl: "-1.00" },
    left: { sph: "-2.50", cyl: "-0.50" },
    selection: { baseTypeCode: "PROGRESSIVE" },
  });
  assert.equal(outOfRangeSph.ok, false);
  if (!outOfRangeSph.ok) {
    assert.equal(outOfRangeSph.missingCategory, "SPH_RANGE");
    assert.equal(outOfRangeSph.eye, "RIGHT");
  }

  const outOfRangeCyl = calculateLensOrderPrice({
    rules: baseRules,
    right: { sph: "-3.00", cyl: "-2.50" },
    left: { sph: "-2.50", cyl: "-0.50" },
    selection: { baseTypeCode: "PROGRESSIVE" },
  });
  assert.equal(outOfRangeCyl.ok, false);
  if (!outOfRangeCyl.ok) {
    assert.equal(outOfRangeCyl.missingCategory, "SPH_RANGE");
  }

  const highCylOnly = calculateLensOrderPrice({
    rules: [
      ...baseRules,
      { id: "r-sph-high", supplierId: null, productId: null, category: "SPH_RANGE", code: "SPH_425_600", label: "Sphere 4.25-6.00", minValue: "4.25", maxValue: "6.00", costAmount: "40", sellingAmount: "90", perEye: true, isActive: true, priority: 0 },
    ],
    right: { sph: "-2.00", cyl: "-2.50" },
    left: { sph: "-2.50", cyl: "-0.50" },
    selection: { baseTypeCode: "PROGRESSIVE" },
  });
  assert.equal(highCylOnly.ok, false);
  if (!highCylOnly.ok) {
    assert.equal(highCylOnly.missingCategory, "CYL_RANGE");
    assert.equal(highCylOnly.eye, "RIGHT");
  }
});

test("staff redaction removes cost and profit values completely", () => {
  const result = calculateLensOrderPrice({
    rules: baseRules,
    right: { sph: "-3.00", cyl: "-1.00" },
    left: { sph: "-2.50", cyl: "-0.50" },
    selection: { baseTypeCode: "PROGRESSIVE", materialCode: "MAT_160", coatingCodes: ["AR_COAT"] },
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const redacted = redactLensPricingForStaff(result.breakdown);
  assert.equal(redacted.totalCost, null);
  assert.equal(redacted.profit, null);
  assert.equal(redacted.right.cost, null);
  assert.equal(redacted.left.cost, null);
  assert.equal(redacted.netSellingExclTax, "2080.00");
});

test("matrix priority selects one option, duplicate selections charge once, and applied versions are recorded", () => {
  const rules: LensPricingRuleInput[] = [
    ...baseRules,
    {
      id: "r-coat-high",
      supplierId: null,
      productId: null,
      category: "COATING",
      code: "AR_COAT",
      label: "Premium anti-reflective coating",
      minValue: null,
      maxValue: null,
      costAmount: "35",
      sellingAmount: "80",
      perEye: true,
      isActive: true,
      priority: 0,
      matrixId: "matrix-high",
      matrixName: "Premium matrix",
      matrixPriority: 5,
      versionId: "version-high",
      versionNumber: 2,
      currencyCode: "MAD",
    },
  ];
  const result = calculateLensOrderPrice({
    rules,
    right: { sph: "-3.00", cyl: "-1.00" },
    left: { sph: "-3.00", cyl: "-1.00" },
    selection: { baseTypeCode: "PROGRESSIVE", coatingCodes: ["AR_COAT", "AR_COAT"] },
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.breakdown.right.lines.filter((line) => line.category === "COATING").length, 1);
  assert.equal(result.breakdown.right.selling, "870.00");
  assert.deepEqual(result.breakdown.appliedVersions, [{
    matrixId: "matrix-high",
    matrixName: "Premium matrix",
    versionId: "version-high",
    version: 2,
    currencyCode: "MAD",
  }]);
});

test("equally ranked duplicate rules and mixed currencies block pricing", () => {
  const ambiguousBase = calculateLensOrderPrice({
    rules: [
      ...baseRules,
      { ...baseRules[0], id: "r-prog-duplicate", sellingAmount: "999" },
    ],
    right: { sph: "-3.00", cyl: "-1.00" },
    left: { sph: "-3.00", cyl: "-1.00" },
    selection: { baseTypeCode: "PROGRESSIVE" },
  });
  assert.equal(ambiguousBase.ok, false);
  if (!ambiguousBase.ok) assert.match(ambiguousBase.error, /equally prioritized/);

  const mixedCurrency = calculateLensOrderPrice({
    rules: baseRules.map((rule) => ({
      ...rule,
      matrixId: `matrix-${rule.id}`,
      matrixName: rule.label,
      versionId: `version-${rule.id}`,
      versionNumber: 1,
      currencyCode: rule.category === "SPH_RANGE" ? "EUR" : "MAD",
    })),
    right: { sph: "-3.00", cyl: "-1.00" },
    left: { sph: "-3.00", cyl: "-1.00" },
    selection: { baseTypeCode: "PROGRESSIVE", materialCode: "MAT_160" },
  });
  assert.equal(mixedCurrency.ok, false);
  if (!mixedCurrency.ok) assert.match(mixedCurrency.error, /different currencies/);
});

test("matrix publication rejects overlapping power ranges at the same scope and priority", () => {
  const candidate: LensPricingRuleInput = {
    id: "r-overlap",
    supplierId: null,
    productId: null,
    category: "SPH_RANGE",
    code: "SPH_350_500",
    label: "Sphere 3.50-5.00",
    minValue: "3.50",
    maxValue: "5.00",
    costAmount: "30",
    sellingAmount: "75",
    perEye: true,
    isActive: true,
    priority: 0,
  };
  assert.match(findLensPricingRuleConflict(baseRules, candidate) ?? "", /overlaps/);
  assert.equal(findLensPricingRuleConflict(baseRules, { ...candidate, priority: 1 }), null);
});

test("tax rounds per pair line to match the optical invoice", () => {
  const result = calculateLensOrderPrice({
    rules: [
      { id: "base", supplierId: null, productId: null, category: "BASE_TYPE", code: "SINGLE", label: "Single vision", minValue: null, maxValue: null, costAmount: "0.01", sellingAmount: "0.05", perEye: true, isActive: true, priority: 0 },
      { id: "sph", supplierId: null, productId: null, category: "SPH_RANGE", code: "SPH_ZERO", label: "Zero sphere", minValue: "0", maxValue: "0", costAmount: "0", sellingAmount: "0", perEye: true, isActive: true, priority: 0 },
    ],
    right: { sph: "0", cyl: "0" },
    left: { sph: "0", cyl: "0" },
    selection: { baseTypeCode: "SINGLE", taxRate: "10" },
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.breakdown.grossSelling, "0.10");
  assert.equal(result.breakdown.taxAmount, "0.02");
  assert.equal(result.breakdown.totalInclTax, "0.12");
});

test("manual pair selling price is split exactly across eye-specific invoice lines", () => {
  const even = splitPairSellingPrice("120.00");
  assert.equal(even.right.toFixed(2), "60.00");
  assert.equal(even.left.toFixed(2), "60.00");

  const oddCents = splitPairSellingPrice("120.01");
  assert.equal(oddCents.right.plus(oddCents.left).toFixed(2), "120.01");
  assert.equal(oddCents.right.toFixed(2), "60.00");
  assert.equal(oddCents.left.toFixed(2), "60.01");

  assert.throws(() => splitPairSellingPrice("not-a-price"));
  assert.throws(() => splitPairSellingPrice("-1"));
});
