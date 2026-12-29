export type LensEye = "RIGHT" | "LEFT" | "PAIR";
export type LensSourcing = "FINISHED_STOCK" | "SEMI_FINISHED" | "CUSTOM_MADE";

export type PrescriptionEye = {
  sph: string;
  cyl: string;
  axis?: string;
  add?: string;
};

export type LensProcurementFulfillmentEvidence = {
  status: string;
  quantity: number;
  productId: string;
  supplierId: string;
  receivedAt: Date | null;
  verifiedSpecifications: unknown;
  purchaseOrder: {
    organizationId: string;
    branchId: string;
    supplierId: string;
    status: string;
    items: { productId: string; quantityReceived: number }[];
  } | null;
};

export type LensVariantCandidate = {
  id: string;
  sku: string;
  lensEyeSide: LensEye | null;
  stockUnit: "LENS" | "PAIR" | "PACK";
  sph: string | null;
  cyl: string | null;
  axis: number | null;
  addPower: string | null;
  diameter: string | null;
  rightSph: string | null;
  rightCyl: string | null;
  rightAxis: number | null;
  rightAddPower: string | null;
  leftSph: string | null;
  leftCyl: string | null;
  leftAxis: number | null;
  leftAddPower: string | null;
  available: number;
  retailPrice: string | null;
  purchaseCost: string | null;
};

export type LensMatchResult = {
  status: string;
  fulfillment: LensSourcing | null;
  rightAvailable: number;
  leftAvailable: number;
  options: { variantId: string; sku: string; eye: LensEye; quantity: number; unitPrice: string; unitCost: string }[];
  professionalReviewRequired: true;
  expectedLeadTimeDays: number | null;
};

function scaled(value: string | null | undefined) {
  if (value === null || value === undefined || value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) : null;
}

export function customLensReceiptMismatches(input: {
  expected: PrescriptionEye;
  minimumDiameter: string;
  familySku: string;
  manufacturer: string | null;
  observed: {
    sph: string;
    cyl: string;
    axis: string;
    add: string;
    diameter: string;
    familySku: string;
    manufacturer: string;
  };
  eyeIdentityConfirmed: boolean;
  familySpecificationsConfirmed: boolean;
}) {
  const mismatches: string[] = [];
  if (scaled(input.expected.sph) === null || scaled(input.expected.sph) !== scaled(input.observed.sph)) mismatches.push("SPH does not match the order.");
  if (scaled(input.expected.cyl) === null || scaled(input.expected.cyl) !== scaled(input.observed.cyl)) mismatches.push("CYL does not match the order.");
  const expectedAxis = input.expected.axis === undefined || input.expected.axis === "" ? null : Number(input.expected.axis);
  const observedAxis = input.observed.axis === "" ? null : Number(input.observed.axis);
  if (expectedAxis !== observedAxis) mismatches.push("AXIS does not match the order.");
  const expectedAdd = input.expected.add === undefined || input.expected.add === "" ? null : scaled(input.expected.add);
  const observedAdd = input.observed.add === "" ? null : scaled(input.observed.add);
  if (expectedAdd !== observedAdd) mismatches.push("ADD does not match the order.");
  const minimumDiameter = Number(input.minimumDiameter);
  const receivedDiameter = Number(input.observed.diameter);
  if (!Number.isFinite(minimumDiameter) || !Number.isFinite(receivedDiameter) || receivedDiameter < minimumDiameter) {
    mismatches.push("Received diameter is below the measured minimum.");
  }
  if (!input.eyeIdentityConfirmed) mismatches.push("Right/left identity was not confirmed.");
  if (!input.familySpecificationsConfirmed) mismatches.push("Lens family, material, index, coatings or treatments were not confirmed.");
  if (input.observed.familySku.trim().toLocaleUpperCase() !== input.familySku.trim().toLocaleUpperCase()) {
    mismatches.push("Received family SKU does not match the ordered catalog family.");
  }
  const expectedManufacturer = input.manufacturer?.trim().toLocaleLowerCase() ?? "";
  if (expectedManufacturer !== input.observed.manufacturer.trim().toLocaleLowerCase()) {
    mismatches.push("Received manufacturer does not match the ordered family.");
  }
  return mismatches;
}

export function areLensProcurementRequirementsFulfilled(
  requirements: LensProcurementFulfillmentEvidence[],
  organizationId: string,
  branchId: string,
) {
  return requirements.length > 0 && requirements.every((requirement) => {
    const purchaseOrder = requirement.purchaseOrder;
    const verification = requirement.verifiedSpecifications;
    const acceptedVerification = verification !== null && typeof verification === "object" && !Array.isArray(verification)
      && "decision" in verification && verification.decision === "ACCEPTED";
    const receivedQuantity = purchaseOrder?.items
      .filter((item) => item.productId === requirement.productId)
      .reduce((sum, item) => sum + item.quantityReceived, 0) ?? 0;

    return requirement.status === "RECEIVED"
      && requirement.quantity > 0
      && requirement.receivedAt !== null
      && acceptedVerification
      && purchaseOrder !== null
      && purchaseOrder.organizationId === organizationId
      && purchaseOrder.branchId === branchId
      && purchaseOrder.supplierId === requirement.supplierId
      && ["PARTIALLY_RECEIVED", "RECEIVED"].includes(purchaseOrder.status)
      && receivedQuantity >= requirement.quantity;
  });
}

export function areOpticalOrderLensRequirementsFulfilled(input: {
  requirements: LensProcurementFulfillmentEvidence[];
  unregisteredRequestStatus: string | null;
  organizationId: string;
  branchId: string;
}) {
  const hasRegisteredRequirements = input.requirements.length > 0;
  const hasUnregisteredRequest = input.unregisteredRequestStatus !== null;
  return (hasRegisteredRequirements || hasUnregisteredRequest)
    && (!hasRegisteredRequirements || areLensProcurementRequirementsFulfilled(input.requirements, input.organizationId, input.branchId))
    && (!hasUnregisteredRequest || input.unregisteredRequestStatus === "RECEIVED");
}

export type LensSupplierPurchaseOrderEvidence = {
  status: string;
  productId: string;
  supplierId: string;
  quantity: number;
  supplierActive: boolean;
  expectedAt: Date | null;
  purchaseOrder: null | {
    organizationId: string;
    branchId: string;
    supplierId: string;
    status: string;
    expectedAt: Date | null;
    items: { productId: string; quantityOrdered: number; unitCost: unknown }[];
  };
};

export function isLensSupplierPurchaseOrderValid(requirement: LensSupplierPurchaseOrderEvidence, organizationId: string, branchId: string) {
  const po = requirement.purchaseOrder;
  const item = po?.items.find((row) => row.productId === requirement.productId);
  return Boolean(po && item && requirement.supplierActive
    && requirement.quantity > 0
    && ["ORDERED", "RECEIVED"].includes(requirement.status)
    && po.organizationId === organizationId
    && po.branchId === branchId
    && po.supplierId === requirement.supplierId
    && ["APPROVED", "PARTIALLY_RECEIVED", "RECEIVED"].includes(po.status)
    && item.quantityOrdered >= requirement.quantity
    && Number(item.unitCost) > 0
    && requirement.expectedAt instanceof Date
    && po.expectedAt instanceof Date);
}

function eyeSpecs(variant: LensVariantCandidate, eye: "RIGHT" | "LEFT") {
  if (variant.lensEyeSide === "PAIR") {
    return eye === "RIGHT"
      ? { sph: variant.rightSph, cyl: variant.rightCyl, axis: variant.rightAxis, add: variant.rightAddPower }
      : { sph: variant.leftSph, cyl: variant.leftCyl, axis: variant.leftAxis, add: variant.leftAddPower };
  }
  return { sph: variant.sph, cyl: variant.cyl, axis: variant.axis, add: variant.addPower };
}

function matches(variant: LensVariantCandidate, eye: "RIGHT" | "LEFT", prescription: PrescriptionEye) {
  if (variant.lensEyeSide !== eye && variant.lensEyeSide !== "PAIR") return false;
  if (scaled(prescription.sph) === null || scaled(prescription.cyl) === null) return false;
  const specs = eyeSpecs(variant, eye);
  if (scaled(specs.sph) !== scaled(prescription.sph) || scaled(specs.cyl) !== scaled(prescription.cyl)) return false;
  if (prescription.axis !== undefined ? specs.axis === null || specs.axis !== Number(prescription.axis) : specs.axis !== null) return false;
  if (prescription.add !== undefined ? scaled(specs.add) !== scaled(prescription.add) : scaled(specs.add) !== null) return false;
  return true;
}

function diameterMatches(variant: LensVariantCandidate, minimumDiameter?: string | null) {
  if (!minimumDiameter) return true;
  return variant.diameter !== null && Number(variant.diameter) >= Number(minimumDiameter);
}

function inRange(value: string, minimum?: string, maximum?: string) {
  const target = scaled(value);
  const low = scaled(minimum);
  const high = scaled(maximum);
  return target !== null && low !== null && high !== null && target >= low && target <= high;
}

export function matchLensAvailability(input: {
  source: LensSourcing | null;
  variants: LensVariantCandidate[];
  right: PrescriptionEye;
  left: PrescriptionEye;
  ranges: Record<string, string | undefined>;
  minimumDiameter?: string | null;
  supplierAvailable: boolean;
  manufacturingEnabled: boolean;
  expectedLeadTimeDays: number | null;
}): LensMatchResult {
  const variants = input.variants.filter((variant) => variant.stockUnit !== "PACK");
  const rightMatches = variants.filter((variant) => matches(variant, "RIGHT", input.right) && diameterMatches(variant, input.minimumDiameter));
  const leftMatches = variants.filter((variant) => matches(variant, "LEFT", input.left) && diameterMatches(variant, input.minimumDiameter));
  const pairMatches = variants.filter((variant) =>
    variant.lensEyeSide === "PAIR" && variant.stockUnit === "PAIR" && variant.available > 0 &&
    matches(variant, "RIGHT", input.right) && matches(variant, "LEFT", input.left) && diameterMatches(variant, input.minimumDiameter),
  );
  const rightAvailable = rightMatches.filter((variant) => variant.lensEyeSide === "RIGHT").reduce((sum, variant) => sum + variant.available, 0)
    + pairMatches.reduce((sum, variant) => sum + variant.available, 0);
  const leftAvailable = leftMatches.filter((variant) => variant.lensEyeSide === "LEFT").reduce((sum, variant) => sum + variant.available, 0)
    + pairMatches.reduce((sum, variant) => sum + variant.available, 0);

  if (pairMatches.length) {
    const pair = pairMatches[0];
    return {
      status: "Both lenses available as a verified pair.",
      fulfillment: "FINISHED_STOCK",
      rightAvailable: pair.available,
      leftAvailable: pair.available,
      options: [{ variantId: pair.id, sku: pair.sku, eye: "PAIR", quantity: 1, unitPrice: pair.retailPrice ?? "0", unitCost: pair.purchaseCost ?? "0" }],
      professionalReviewRequired: true,
      expectedLeadTimeDays: null,
    };
  }

  const right = rightMatches.find((variant) => variant.lensEyeSide === "RIGHT" && variant.available > 0);
  const left = leftMatches.find((variant) => variant.lensEyeSide === "LEFT" && variant.available > 0);
  if (right && left) {
    return {
      status: "Both lenses available.",
      fulfillment: "FINISHED_STOCK",
      rightAvailable,
      leftAvailable,
      options: [
        { variantId: right.id, sku: right.sku, eye: "RIGHT", quantity: 1, unitPrice: right.retailPrice ?? "0", unitCost: right.purchaseCost ?? "0" },
        { variantId: left.id, sku: left.sku, eye: "LEFT", quantity: 1, unitPrice: left.retailPrice ?? "0", unitCost: left.purchaseCost ?? "0" },
      ],
      professionalReviewRequired: true,
      expectedLeadTimeDays: null,
    };
  }

  const blankPair = input.variants.find((variant) =>
    input.source === "SEMI_FINISHED" && variant.lensEyeSide === "PAIR" && variant.stockUnit === "PAIR" &&
    variant.available > 0 && variant.rightSph === null && variant.leftSph === null && diameterMatches(variant, input.minimumDiameter),
  );
  const rightBlank = input.variants.find((variant) => input.source === "SEMI_FINISHED" && variant.lensEyeSide === "RIGHT" && variant.stockUnit === "LENS" && variant.sph === null && variant.available > 0 && diameterMatches(variant, input.minimumDiameter));
  const leftBlank = input.variants.find((variant) => input.source === "SEMI_FINISHED" && variant.lensEyeSide === "LEFT" && variant.stockUnit === "LENS" && variant.sph === null && variant.available > 0 && diameterMatches(variant, input.minimumDiameter));
  const rangeCapable = inRange(input.right.sph, input.ranges.sphMin, input.ranges.sphMax)
    && inRange(input.left.sph, input.ranges.sphMin, input.ranges.sphMax)
    && inRange(input.right.cyl, input.ranges.cylMin, input.ranges.cylMax)
    && inRange(input.left.cyl, input.ranges.cylMin, input.ranges.cylMax)
    && (!input.minimumDiameter || inRange(input.minimumDiameter, input.ranges.diameterMin, input.ranges.diameterMax))
    && ((!input.ranges.addMin && !input.ranges.addMax) || (!!input.right.add && !!input.left.add))
    && (!input.right.add || inRange(input.right.add, input.ranges.addMin, input.ranges.addMax))
    && (!input.left.add || inRange(input.left.add, input.ranges.addMin, input.ranges.addMax));
  if (rangeCapable && (blankPair || (rightBlank && leftBlank))) {
    const blanks = blankPair
      ? [{ variantId: blankPair.id, sku: blankPair.sku, eye: "PAIR" as const, quantity: 1, unitPrice: blankPair.retailPrice ?? "0", unitCost: blankPair.purchaseCost ?? "0" }]
      : [
        { variantId: rightBlank!.id, sku: rightBlank!.sku, eye: "RIGHT" as const, quantity: 1, unitPrice: rightBlank!.retailPrice ?? "0", unitCost: rightBlank!.purchaseCost ?? "0" },
        { variantId: leftBlank!.id, sku: leftBlank!.sku, eye: "LEFT" as const, quantity: 1, unitPrice: leftBlank!.retailPrice ?? "0", unitCost: leftBlank!.purchaseCost ?? "0" },
      ];
    return { status: "Semi-finished stock is available; laboratory processing is required.", fulfillment: "SEMI_FINISHED", rightAvailable, leftAvailable, options: blanks, professionalReviewRequired: true, expectedLeadTimeDays: null };
  }

  if (input.source === "CUSTOM_MADE" && rangeCapable && input.manufacturingEnabled && input.supplierAvailable) {
    return {
      status: "Custom manufacturing is supported; supplier confirmation is required.",
      fulfillment: "CUSTOM_MADE",
      rightAvailable,
      leftAvailable,
      options: [],
      professionalReviewRequired: true,
      expectedLeadTimeDays: input.expectedLeadTimeDays,
    };
  }

  const status = !rightAvailable && !leftAvailable
    ? "Neither lens is available from exact stock."
    : !rightAvailable
      ? "Left lens available; right lens unavailable."
      : !leftAvailable
        ? "Right lens available; left lens unavailable."
        : "Exact stock is unavailable for one or both eyes.";
  return { status, fulfillment: null, rightAvailable, leftAvailable, options: [], professionalReviewRequired: true, expectedLeadTimeDays: null };
}
