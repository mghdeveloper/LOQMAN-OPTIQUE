import { Prisma } from "@prisma/client";

export type OpticalWorkflowStageSeed = {
  code: string;
  label: string;
  sequence: number;
  required: boolean;
  dependsOnCodes: string[];
  status: "BLOCKED" | "READY" | "COMPLETED";
};

export function createOpticalWorkflowStages(options: {
  requiresFrame: boolean;
  requiresInsurance: boolean;
  requiresLens: boolean;
  requiresAccessories: boolean;
}): OpticalWorkflowStageSeed[] {
  const stages: OpticalWorkflowStageSeed[] = [
    { code: "ORDER_REGISTRATION", label: "Order registration", sequence: 10, required: true, dependsOnCodes: [], status: "COMPLETED" },
    { code: "DOCUMENT_PREPARATION", label: "Document preparation", sequence: 20, required: true, dependsOnCodes: ["ORDER_REGISTRATION"], status: "READY" },
  ];

  const componentStages: { code: string; label: string; sequence: number }[] = [];
  if (options.requiresFrame) componentStages.push({ code: "FRAME_REQUEST", label: "Frame production and inspection", sequence: 30 });
  if (options.requiresInsurance) componentStages.push({ code: "INSURANCE_PROCESSING", label: "Insurance processing", sequence: 40 });
  if (options.requiresLens) componentStages.push({ code: "LENS_PROCUREMENT", label: "Lens procurement and inspection", sequence: 50 });
  if (options.requiresAccessories) componentStages.push({ code: "ACCESSORIES", label: "Accessories availability", sequence: 60 });

  for (const stage of componentStages) {
    stages.push({
      ...stage,
      required: true,
      dependsOnCodes: ["DOCUMENT_PREPARATION"],
      status: "BLOCKED",
    });
  }

  const requiredBeforeAssembly = ["DOCUMENT_PREPARATION", ...componentStages.map(({ code }) => code)];
  stages.push(
    { code: "ASSEMBLY", label: "Assembly and fitting", sequence: 70, required: true, dependsOnCodes: requiredBeforeAssembly, status: "BLOCKED" },
    { code: "FINAL_QUALITY_CONTROL", label: "Final quality control", sequence: 80, required: true, dependsOnCodes: ["ASSEMBLY"], status: "BLOCKED" },
    { code: "READY_FOR_CUSTOMER", label: "Ready for customer", sequence: 90, required: true, dependsOnCodes: ["FINAL_QUALITY_CONTROL"], status: "BLOCKED" },
    { code: "CUSTOMER_NOTIFICATION", label: "Customer notification", sequence: 100, required: true, dependsOnCodes: ["READY_FOR_CUSTOMER"], status: "BLOCKED" },
    { code: "DELIVERED", label: "Delivered to customer", sequence: 110, required: true, dependsOnCodes: ["CUSTOMER_NOTIFICATION"], status: "BLOCKED" },
  );
  return stages;
}

export function isWorkflowStageUnlocked(
  dependsOnCodes: readonly string[],
  completedCodes: ReadonlySet<string>,
) {
  return dependsOnCodes.every((code) => completedCodes.has(code));
}

export function isOpticalOrderFullyPaid(total: Prisma.Decimal, paidAmount: Prisma.Decimal) {
  return paidAmount.greaterThanOrEqualTo(total);
}

export function isOpticalOrderReadyForHandover(status: string, total: Prisma.Decimal, paidAmount: Prisma.Decimal) {
  return status === "CUSTOMER_NOTIFIED" && isOpticalOrderFullyPaid(total, paidAmount);
}

const issueStatusTransitions: Record<string, readonly string[]> = {
  OPEN: ["UNDER_INVESTIGATION", "WAITING_FOR_SUPPLIER", "WAITING_FOR_EMPLOYEE", "CORRECTION_REQUIRED"],
  UNDER_INVESTIGATION: ["WAITING_FOR_SUPPLIER", "WAITING_FOR_EMPLOYEE", "CORRECTION_REQUIRED", "RESOLVED"],
  WAITING_FOR_SUPPLIER: ["UNDER_INVESTIGATION", "CORRECTION_REQUIRED", "RESOLVED"],
  WAITING_FOR_EMPLOYEE: ["UNDER_INVESTIGATION", "CORRECTION_REQUIRED", "RESOLVED"],
  CORRECTION_REQUIRED: ["UNDER_INVESTIGATION", "RESOLVED"],
  RESOLVED: ["VERIFIED", "UNDER_INVESTIGATION"],
  VERIFIED: ["CLOSED", "UNDER_INVESTIGATION"],
  CLOSED: [],
};

export function canTransitionOpticalIssue(from: string, to: string) {
  if (from === to) return true;
  return issueStatusTransitions[from]?.includes(to) ?? false;
}
