import { Prisma } from "@prisma/client";

export type LensPricingCategory =
  | "BASE_TYPE"
  | "MATERIAL"
  | "INDEX"
  | "COATING"
  | "TINT"
  | "SPH_RANGE"
  | "CYL_RANGE"
  | "ADD_RANGE"
  | "CUSTOM_OPTION"
  | "FITTING_FEE";

export type LensPricingRuleInput = {
  id: string;
  supplierId: string | null;
  productId: string | null;
  category: LensPricingCategory;
  code: string;
  label: string;
  minValue: Prisma.Decimal | number | string | null;
  maxValue: Prisma.Decimal | number | string | null;
  costAmount: Prisma.Decimal | number | string;
  sellingAmount: Prisma.Decimal | number | string;
  perEye: boolean;
  isActive: boolean;
  priority: number;
  matrixId?: string;
  matrixName?: string;
  matrixPriority?: number;
  matrixIsDefault?: boolean;
  versionId?: string;
  versionNumber?: number;
  currencyCode?: string;
};

export type LensEyePrescriptionInput = {
  sph: string | number;
  cyl: string | number;
  axis?: string | number | null;
  add?: string | number | null;
};

export type LensSelectionInput = {
  baseTypeCode: string;
  materialCode?: string | null;
  indexCode?: string | null;
  coatingCodes?: string[];
  tintCode?: string | null;
  customOptionCodes?: string[];
  fittingFeeCode?: string | null;
  supplierId?: string | null;
  productId?: string | null;
  currencyCode?: string;
  discountAmount?: Prisma.Decimal | number | string;
  taxRate?: Prisma.Decimal | number | string;
};

export type PricedRuleLine = {
  ruleId: string;
  category: LensPricingCategory;
  code: string;
  label: string;
  scope: "PRODUCT" | "SUPPLIER" | "GLOBAL";
  cost: string;
  selling: string;
  matrixId?: string;
  matrixName?: string;
  versionId?: string;
  versionNumber?: number;
  currencyCode?: string;
};

export type AppliedLensPricingVersion = {
  matrixId: string;
  matrixName: string;
  versionId: string;
  version: number;
  currencyCode: string;
};

export type EyePricingBreakdown = {
  eye: "RIGHT" | "LEFT";
  sph: string;
  cyl: string;
  axis: string | null;
  add: string | null;
  spherePower: string;
  absCyl: string;
  lines: PricedRuleLine[];
  cost: string;
  selling: string;
};

export type LensPricingBreakdown = {
  right: EyePricingBreakdown;
  left: EyePricingBreakdown;
  sharedLines: PricedRuleLine[];
  totalCost: string;
  grossSelling: string;
  discountAmount: string;
  netSellingExclTax: string;
  taxRate: string;
  taxAmount: string;
  totalInclTax: string;
  profit: string;
  appliedVersions: AppliedLensPricingVersion[];
};

export type LensPricingResult =
  | { ok: true; breakdown: LensPricingBreakdown }
  | { ok: false; error: string; missingCategory?: LensPricingCategory; eye?: "RIGHT" | "LEFT" };

function toDec(value: Prisma.Decimal | number | string | null | undefined): Prisma.Decimal | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" && value.trim() === "") return null;
  try {
    const parsed = new Prisma.Decimal(value);
    return parsed.isFinite() ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Required optical transposition rule:
 * sphere_power = max(abs(SPH), abs(SPH + CYL))
 */
export function computeSpherePower(
  sph: Prisma.Decimal | number | string,
  cyl: Prisma.Decimal | number | string,
): Prisma.Decimal {
  const s = toDec(sph) ?? new Prisma.Decimal(0);
  const c = toDec(cyl) ?? new Prisma.Decimal(0);
  return Prisma.Decimal.max(s.abs(), s.plus(c).abs()).toDecimalPlaces(2);
}

export function splitPairSellingPrice(
  amount: Prisma.Decimal | number | string,
): { right: Prisma.Decimal; left: Prisma.Decimal } {
  const total = toDec(amount);
  if (total === null || total.lessThan(0)) {
    throw new Error("Pair selling price must be a non-negative amount.");
  }
  const roundedTotal = total.toDecimalPlaces(2);
  const right = roundedTotal.div(2).toDecimalPlaces(2, Prisma.Decimal.ROUND_DOWN);
  return { right, left: roundedTotal.minus(right).toDecimalPlaces(2) };
}

function ruleScopeRank(
  rule: LensPricingRuleInput,
  productId?: string | null,
  supplierId?: string | null,
): { rank: number; scope: "PRODUCT" | "SUPPLIER" | "GLOBAL" } | null {
  if (!rule.isActive) return null;
  if (rule.productId) {
    if (productId && rule.productId === productId) return { rank: 3, scope: "PRODUCT" };
    return null;
  }
  if (rule.supplierId) {
    if (supplierId && rule.supplierId === supplierId) return { rank: 2, scope: "SUPPLIER" };
    return null;
  }
  return { rank: 1, scope: "GLOBAL" };
}

type RuleCandidate = {
  rule: LensPricingRuleInput;
  rank: number;
  scope: "PRODUCT" | "SUPPLIER" | "GLOBAL";
};

function compareCandidates(a: RuleCandidate, b: RuleCandidate): number {
  return b.rank - a.rank
    || (b.rule.matrixPriority ?? 0) - (a.rule.matrixPriority ?? 0)
    || Number(Boolean(b.rule.matrixIsDefault)) - Number(Boolean(a.rule.matrixIsDefault))
    || b.rule.priority - a.rule.priority;
}

function sameCandidateRank(a: RuleCandidate, b: RuleCandidate): boolean {
  return a.rank === b.rank
    && (a.rule.matrixPriority ?? 0) === (b.rule.matrixPriority ?? 0)
    && Boolean(a.rule.matrixIsDefault) === Boolean(b.rule.matrixIsDefault)
    && a.rule.priority === b.rule.priority;
}

function pickBestCodeRule(
  rules: readonly LensPricingRuleInput[],
  category: LensPricingCategory,
  code: string,
  productId?: string | null,
  supplierId?: string | null,
): { ok: true; rule: LensPricingRuleInput; scope: "PRODUCT" | "SUPPLIER" | "GLOBAL" } | { ok: false; reason: "MISSING" | "AMBIGUOUS" } {
  const target = code.trim().toUpperCase();
  const candidates = rules
    .filter((r) => r.category === category && r.code.trim().toUpperCase() === target)
    .map((rule) => {
      const scopeInfo = ruleScopeRank(rule, productId, supplierId);
      return scopeInfo ? { rule, ...scopeInfo } : null;
    })
    .filter((c): c is NonNullable<typeof c> => c !== null)
    .sort(compareCandidates);
  if (!candidates.length) return { ok: false, reason: "MISSING" };
  if (candidates.length > 1 && sameCandidateRank(candidates[0], candidates[1])) return { ok: false, reason: "AMBIGUOUS" };
  return { ok: true, rule: candidates[0].rule, scope: candidates[0].scope };
}

function pickRangeRule(
  rules: readonly LensPricingRuleInput[],
  category: "SPH_RANGE" | "CYL_RANGE" | "ADD_RANGE",
  targetValue: Prisma.Decimal,
  productId?: string | null,
  supplierId?: string | null,
): { ok: true; rule: LensPricingRuleInput; scope: "PRODUCT" | "SUPPLIER" | "GLOBAL" } | { ok: false; reason: "MISSING" | "AMBIGUOUS" } {
  const matching = rules
    .filter((r) => r.category === category)
    .map((rule) => {
      const scopeInfo = ruleScopeRank(rule, productId, supplierId);
      if (!scopeInfo) return null;
      const min = toDec(rule.minValue);
      const max = toDec(rule.maxValue);
      if (min === null || max === null) return null;
      if (targetValue.greaterThanOrEqualTo(min) && targetValue.lessThanOrEqualTo(max)) {
        return { rule, ...scopeInfo };
      }
      return null;
    })
    .filter((c): c is NonNullable<typeof c> => c !== null);

  if (!matching.length) return { ok: false, reason: "MISSING" };
  matching.sort(compareCandidates);
  if (matching.length > 1 && sameCandidateRank(matching[0], matching[1])) return { ok: false, reason: "AMBIGUOUS" };
  return { ok: true, rule: matching[0].rule, scope: matching[0].scope };
}

function lineFromRule(rule: LensPricingRuleInput, scope: "PRODUCT" | "SUPPLIER" | "GLOBAL"): PricedRuleLine {
  const cost = (toDec(rule.costAmount) ?? new Prisma.Decimal(0)).toDecimalPlaces(2);
  const selling = (toDec(rule.sellingAmount) ?? new Prisma.Decimal(0)).toDecimalPlaces(2);
  return {
    ruleId: rule.id,
    category: rule.category,
    code: rule.code,
    label: rule.label,
    scope,
    cost: cost.toFixed(2),
    selling: selling.toFixed(2),
    ...(rule.matrixId && rule.matrixName && rule.versionId && rule.versionNumber !== undefined && rule.currencyCode
      ? {
          matrixId: rule.matrixId,
          matrixName: rule.matrixName,
          versionId: rule.versionId,
          versionNumber: rule.versionNumber,
          currencyCode: rule.currencyCode,
        }
      : {}),
  };
}

function hasAnyActiveRange(
  rules: readonly LensPricingRuleInput[],
  category: "SPH_RANGE" | "CYL_RANGE" | "ADD_RANGE",
  productId?: string | null,
  supplierId?: string | null,
) {
  return rules.some((r) => r.category === category && ruleScopeRank(r, productId, supplierId) !== null);
}

function ruleScopeKey(rule: LensPricingRuleInput): string {
  if (rule.productId) return `PRODUCT:${rule.productId}`;
  if (rule.supplierId) return `SUPPLIER:${rule.supplierId}`;
  return "GLOBAL";
}

export function findLensPricingRuleConflict(
  rules: readonly LensPricingRuleInput[],
  candidate: LensPricingRuleInput,
): string | null {
  if (!candidate.isActive) return null;
  const candidates = rules.filter((rule) =>
    rule.isActive
    && ruleScopeKey(rule) === ruleScopeKey(candidate)
    && rule.category === candidate.category
    && rule.priority === candidate.priority);

  if (candidate.category === "SPH_RANGE" || candidate.category === "CYL_RANGE" || candidate.category === "ADD_RANGE") {
    const candidateMin = toDec(candidate.minValue);
    const candidateMax = toDec(candidate.maxValue);
    if (candidateMin === null || candidateMax === null) return "Range rules require valid minimum and maximum values.";
    const conflict = candidates.find((rule) => {
      const min = toDec(rule.minValue);
      const max = toDec(rule.maxValue);
      return min !== null && max !== null
        && candidateMin.lessThanOrEqualTo(max)
        && min.lessThanOrEqualTo(candidateMax);
    });
    return conflict ? `This range overlaps "${conflict.label}" at the same priority.` : null;
  }

  const targetCode = candidate.code.trim().toUpperCase();
  const conflict = candidates.find((rule) => rule.code.trim().toUpperCase() === targetCode);
  return conflict ? `A rule for "${candidate.code}" already exists at the same priority.` : null;
}

/**
 * Pure server-authoritative lens pricing calculator.
 * Never assumes 0 for missing required rules or unmatched ranges: blocks with a clear error.
 */
export function calculateLensOrderPrice(input: {
  rules: readonly LensPricingRuleInput[];
  right: LensEyePrescriptionInput;
  left: LensEyePrescriptionInput;
  selection: LensSelectionInput;
}): LensPricingResult {
  const { rules, selection } = input;
  const { productId, supplierId } = selection;

  // Resolve base type (required)
  const baseMatch = pickBestCodeRule(rules, "BASE_TYPE", selection.baseTypeCode, productId, supplierId);
  if (!baseMatch.ok) {
    return {
      ok: false,
      missingCategory: "BASE_TYPE",
      error: baseMatch.reason === "AMBIGUOUS"
        ? `Multiple equally prioritized base prices match lens type "${selection.baseTypeCode}".`
        : `No active base price configured for lens type "${selection.baseTypeCode}".`,
    };
  }

  // Resolve customer-chosen non-prescription option rules
  const optionSelections: { category: LensPricingCategory; code: string }[] = [];
  if (selection.materialCode) optionSelections.push({ category: "MATERIAL", code: selection.materialCode });
  if (selection.indexCode) optionSelections.push({ category: "INDEX", code: selection.indexCode });
  if (selection.tintCode) optionSelections.push({ category: "TINT", code: selection.tintCode });
  for (const code of selection.coatingCodes ?? []) {
    if (code.trim()) optionSelections.push({ category: "COATING", code });
  }
  for (const code of selection.customOptionCodes ?? []) {
    if (code.trim()) optionSelections.push({ category: "CUSTOM_OPTION", code });
  }
  const uniqueOptions = [...new Map(optionSelections.map((option) => [
    `${option.category}:${option.code.trim().toUpperCase()}`,
    option,
  ])).values()];

  const perEyeOptions: PricedRuleLine[] = [];
  const sharedLines: PricedRuleLine[] = [];

  if (!baseMatch.rule.perEye) {
    sharedLines.push(lineFromRule(baseMatch.rule, baseMatch.scope));
  }

  for (const opt of uniqueOptions) {
    const matched = pickBestCodeRule(rules, opt.category, opt.code, productId, supplierId);
    if (!matched.ok) {
      return {
        ok: false,
        missingCategory: opt.category,
        error: matched.reason === "AMBIGUOUS"
          ? `Multiple equally prioritized rules match ${opt.category.replaceAll("_", " ").toLowerCase()} "${opt.code}".`
          : `No active pricing rule found for ${opt.category.replaceAll("_", " ").toLowerCase()} "${opt.code}".`,
      };
    }
    const line = lineFromRule(matched.rule, matched.scope);
    if (matched.rule.perEye) perEyeOptions.push(line);
    else sharedLines.push(line);
  }

  if (selection.fittingFeeCode) {
    const fitting = pickBestCodeRule(rules, "FITTING_FEE", selection.fittingFeeCode, productId, supplierId);
    if (!fitting.ok) {
      return {
        ok: false,
        missingCategory: "FITTING_FEE",
        error: fitting.reason === "AMBIGUOUS"
          ? `Multiple equally prioritized fitting fee rules match "${selection.fittingFeeCode}".`
          : `No active fitting fee rule found for "${selection.fittingFeeCode}".`,
      };
    }
    const line = lineFromRule(fitting.rule, fitting.scope);
    if (fitting.rule.perEye) perEyeOptions.push(line);
    else sharedLines.push(line);
  }

  const priceEye = (eye: "RIGHT" | "LEFT", rx: LensEyePrescriptionInput): { ok: true; data: EyePricingBreakdown } | { ok: false; error: string; missingCategory: LensPricingCategory } => {
    const sph = toDec(rx.sph);
    const cyl = toDec(rx.cyl);
    if (sph === null || cyl === null) {
      return {
        ok: false,
        missingCategory: "SPH_RANGE",
        error: `${eye} eye prescription is missing valid SPH or CYL values.`,
      };
    }
    const add = toDec(rx.add);
    const spherePower = computeSpherePower(sph, cyl);
    const absCyl = cyl.abs().toDecimalPlaces(2);
    const lines: PricedRuleLine[] = [];

    if (baseMatch.rule.perEye) {
      lines.push(lineFromRule(baseMatch.rule, baseMatch.scope));
    }
    lines.push(...perEyeOptions);

    // SPH range check (strictly required if any SPH ranges exist OR always required for priced lens orders)
    if (hasAnyActiveRange(rules, "SPH_RANGE", productId, supplierId)) {
      const sphRule = pickRangeRule(rules, "SPH_RANGE", spherePower, productId, supplierId);
      if (!sphRule.ok) {
        return {
          ok: false,
          missingCategory: "SPH_RANGE",
          error: sphRule.reason === "AMBIGUOUS"
            ? `Ambiguous overlapping SPH range rules match ${eye} eye effective sphere power ${spherePower.toFixed(2)}.`
            : `No SPH range rule covers ${eye} eye effective sphere power ${spherePower.toFixed(2)} (SPH ${sph.toFixed(2)}, CYL ${cyl.toFixed(2)}).`,
        };
      }
      lines.push(lineFromRule(sphRule.rule, sphRule.scope));
    } else {
      return {
        ok: false,
        missingCategory: "SPH_RANGE",
        error: `No SPH power ranges are configured for this lens/supplier. Add SPH ranges before pricing ${eye} eye (${spherePower.toFixed(2)}).`,
      };
    }

    // CYL range check (required when CYL != 0)
    if (absCyl.greaterThan(0)) {
      const cylRule = pickRangeRule(rules, "CYL_RANGE", absCyl, productId, supplierId);
      if (!cylRule.ok) {
        return {
          ok: false,
          missingCategory: "CYL_RANGE",
          error: cylRule.reason === "AMBIGUOUS"
            ? `Ambiguous overlapping CYL range rules match ${eye} eye cylinder ${absCyl.toFixed(2)}.`
            : `No CYL range rule covers ${eye} eye cylinder ${absCyl.toFixed(2)}.`,
        };
      }
      lines.push(lineFromRule(cylRule.rule, cylRule.scope));
    } else if (hasAnyActiveRange(rules, "CYL_RANGE", productId, supplierId)) {
      const cylRule = pickRangeRule(rules, "CYL_RANGE", absCyl, productId, supplierId);
      if (cylRule.ok) lines.push(lineFromRule(cylRule.rule, cylRule.scope));
    }

    // ADD range check (required when ADD != 0)
    if (add !== null && add.abs().greaterThan(0)) {
      const absAdd = add.abs().toDecimalPlaces(2);
      const addRule = pickRangeRule(rules, "ADD_RANGE", absAdd, productId, supplierId);
      if (!addRule.ok) {
        return {
          ok: false,
          missingCategory: "ADD_RANGE",
          error: addRule.reason === "AMBIGUOUS"
            ? `Ambiguous overlapping ADD range rules match ${eye} eye addition ${absAdd.toFixed(2)}.`
            : `No ADD range rule covers ${eye} eye addition ${absAdd.toFixed(2)}.`,
        };
      }
      lines.push(lineFromRule(addRule.rule, addRule.scope));
    }

    const eyeCost = lines.reduce((sum, line) => sum.plus(line.cost), new Prisma.Decimal(0)).toDecimalPlaces(2);
    const eyeSelling = lines.reduce((sum, line) => sum.plus(line.selling), new Prisma.Decimal(0)).toDecimalPlaces(2);
    return {
      ok: true,
      data: {
        eye,
        sph: sph.toFixed(2),
        cyl: cyl.toFixed(2),
        axis: rx.axis !== undefined && rx.axis !== null && String(rx.axis).trim() !== "" ? String(rx.axis) : null,
        add: add !== null ? add.toFixed(2) : null,
        spherePower: spherePower.toFixed(2),
        absCyl: absCyl.toFixed(2),
        lines,
        cost: eyeCost.toFixed(2),
        selling: eyeSelling.toFixed(2),
      },
    };
  };

  const rightResult = priceEye("RIGHT", input.right);
  if (!rightResult.ok) return { ok: false, error: rightResult.error, missingCategory: rightResult.missingCategory, eye: "RIGHT" };
  const leftResult = priceEye("LEFT", input.left);
  if (!leftResult.ok) return { ok: false, error: leftResult.error, missingCategory: leftResult.missingCategory, eye: "LEFT" };

  const allLines = [...rightResult.data.lines, ...leftResult.data.lines, ...sharedLines];
  const currencies = new Set(allLines.map((line) => line.currencyCode).filter((currency): currency is string => Boolean(currency)));
  if (currencies.size > 1) {
    return { ok: false, error: "The selected lens rules use different currencies. Align the matrices to one currency before pricing this order." };
  }
  if (selection.currencyCode && allLines.some((line) => line.currencyCode !== selection.currencyCode)) {
    return { ok: false, error: `The selected lens rules are not configured in ${selection.currencyCode}.` };
  }

  const sharedCost = sharedLines.reduce((sum, line) => sum.plus(line.cost), new Prisma.Decimal(0));
  const sharedSelling = sharedLines.reduce((sum, line) => sum.plus(line.selling), new Prisma.Decimal(0));

  const totalCost = new Prisma.Decimal(rightResult.data.cost)
    .plus(leftResult.data.cost)
    .plus(sharedCost)
    .toDecimalPlaces(2);
  const grossSelling = new Prisma.Decimal(rightResult.data.selling)
    .plus(leftResult.data.selling)
    .plus(sharedSelling)
    .toDecimalPlaces(2);

  const requestedDiscount = toDec(selection.discountAmount) ?? new Prisma.Decimal(0);
  const discountAmount = Prisma.Decimal.min(grossSelling, Prisma.Decimal.max(0, requestedDiscount)).toDecimalPlaces(2);
  const netSellingExclTax = grossSelling.minus(discountAmount).toDecimalPlaces(2);
  const taxRate = Prisma.Decimal.max(0, toDec(selection.taxRate) ?? new Prisma.Decimal(0)).toDecimalPlaces(2);
  const grossParts = [
    new Prisma.Decimal(rightResult.data.selling),
    new Prisma.Decimal(leftResult.data.selling),
    sharedSelling,
  ];
  const grossCents = grossParts.map((amount) => amount.mul(100));
  const discountCents = discountAmount.mul(100);
  const grossTotalCents = grossSelling.mul(100);
  const allocatedDiscountCents = grossCents.map((amount) =>
    grossTotalCents.greaterThan(0)
      ? discountCents.mul(amount).div(grossTotalCents).toDecimalPlaces(0, Prisma.Decimal.ROUND_DOWN)
      : new Prisma.Decimal(0));
  let remainingDiscountCents = discountCents.minus(
    allocatedDiscountCents.reduce((sum, amount) => sum.plus(amount), new Prisma.Decimal(0)),
  );
  const discountRemainderOrder = grossCents
    .map((amount, index) => ({
      index,
      remainder: grossTotalCents.greaterThan(0)
        ? discountCents.mul(amount).div(grossTotalCents).minus(allocatedDiscountCents[index])
        : new Prisma.Decimal(0),
    }))
    .sort((a, b) => b.remainder.comparedTo(a.remainder));
  for (const { index } of discountRemainderOrder) {
    if (!remainingDiscountCents.greaterThan(0)) break;
    if (allocatedDiscountCents[index].lessThan(grossCents[index])) {
      allocatedDiscountCents[index] = allocatedDiscountCents[index].plus(1);
      remainingDiscountCents = remainingDiscountCents.minus(1);
    }
  }
  const taxAmount = grossCents.reduce((sum, amount, index) => {
    const taxableAmount = amount.minus(allocatedDiscountCents[index]).div(100);
    return sum.plus(taxableAmount.mul(taxRate).div(100).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP));
  }, new Prisma.Decimal(0)).toDecimalPlaces(2);
  const totalInclTax = netSellingExclTax.plus(taxAmount).toDecimalPlaces(2);
  const profit = netSellingExclTax.minus(totalCost).toDecimalPlaces(2);
  const appliedVersions = new Map<string, AppliedLensPricingVersion>();
  for (const line of allLines) {
    if (line.matrixId && line.matrixName && line.versionId && line.versionNumber !== undefined && line.currencyCode) {
      appliedVersions.set(line.versionId, {
        matrixId: line.matrixId,
        matrixName: line.matrixName,
        versionId: line.versionId,
        version: line.versionNumber,
        currencyCode: line.currencyCode,
      });
    }
  }

  return {
    ok: true,
    breakdown: {
      right: rightResult.data,
      left: leftResult.data,
      sharedLines,
      totalCost: totalCost.toFixed(2),
      grossSelling: grossSelling.toFixed(2),
      discountAmount: discountAmount.toFixed(2),
      netSellingExclTax: netSellingExclTax.toFixed(2),
      taxRate: taxRate.toFixed(2),
      taxAmount: taxAmount.toFixed(2),
      totalInclTax: totalInclTax.toFixed(2),
      profit: profit.toFixed(2),
      appliedVersions: [...appliedVersions.values()],
    },
  };
}

/**
 * Strips supplier cost and profit figures from a breakdown before returning to non-admin staff.
 */
export function redactLensPricingForStaff(breakdown: LensPricingBreakdown) {
  return {
    right: {
      ...breakdown.right,
      cost: null,
      lines: breakdown.right.lines.map(({ cost: _cost, ...rest }) => {
        void _cost;
        return { ...rest, cost: null };
      }),
    },
    left: {
      ...breakdown.left,
      cost: null,
      lines: breakdown.left.lines.map(({ cost: _cost, ...rest }) => {
        void _cost;
        return { ...rest, cost: null };
      }),
    },
    sharedLines: breakdown.sharedLines.map(({ cost: _cost, ...rest }) => {
      void _cost;
      return { ...rest, cost: null };
    }),
    totalCost: null,
    grossSelling: breakdown.grossSelling,
    discountAmount: breakdown.discountAmount,
    netSellingExclTax: breakdown.netSellingExclTax,
    taxRate: breakdown.taxRate,
    taxAmount: breakdown.taxAmount,
    totalInclTax: breakdown.totalInclTax,
    profit: null,
    appliedVersions: breakdown.appliedVersions,
  };
}
