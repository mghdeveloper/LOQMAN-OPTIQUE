import { Prisma } from "@prisma/client";

type FinanceApprovalRule = {
  id: string;
  branchId: string | null;
  thresholdAmount: Prisma.Decimal;
  approverPermission: string;
};

export function getFinanceApprovalDecision(
  rules: FinanceApprovalRule[],
  branchId: string,
  amount: Prisma.Decimal,
) {
  const branchRules = rules.filter((rule) => rule.branchId === branchId);
  const applicableRules = branchRules.length ? branchRules : rules.filter((rule) => rule.branchId === null);
  const matchingRule = applicableRules
    .filter((rule) => amount.greaterThanOrEqualTo(rule.thresholdAmount))
    .sort((left, right) => right.thresholdAmount.comparedTo(left.thresholdAmount))[0] ?? null;
  return {
    rule: matchingRule,
    requiresApproval: applicableRules.length === 0 || matchingRule !== null,
  };
}
