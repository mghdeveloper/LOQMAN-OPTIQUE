export type OpticalIssueImpactSnapshot = {
  id: string;
  issueNumber: string;
  category: string;
  severity: string;
  status: string;
  description: string;
  blockScope: string;
  stageId: string | null;
  affectedResources: unknown;
  affectedTaskCodes: unknown;
};

const terminalIssueStatuses = new Set(["VERIFIED", "CLOSED", "CANCELLED", "REJECTED_AS_INVALID"]);

export function isOpenOpticalIssue(status: string) {
  return !terminalIssueStatuses.has(status);
}

function values(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

const resourceStageImpact: Record<string, readonly string[]> = {
  FRAME: ["FRAME_REQUEST", "ASSEMBLY", "FINAL_ASSEMBLY", "FINAL_QUALITY_CONTROL", "FINAL_QC", "READY_FOR_CUSTOMER", "CUSTOMER_DELIVERY", "DELIVERED"],
  LENS: ["LENS_SPECS_FORWARD", "LENS_SUPPLIER_ORDER", "LENS_PROCUREMENT", "LENS_VERIFICATION", "LAB_CUTTING_FITTING", "ASSEMBLY", "FINAL_ASSEMBLY", "FINAL_QUALITY_CONTROL", "FINAL_QC", "READY_FOR_CUSTOMER", "CUSTOMER_DELIVERY", "DELIVERED"],
  PRESCRIPTION: ["LENS_SPECS_FORWARD", "LENS_SUPPLIER_ORDER", "LENS_PROCUREMENT", "LENS_VERIFICATION", "LAB_CUTTING_FITTING", "ASSEMBLY", "FINAL_ASSEMBLY", "FINAL_QUALITY_CONTROL", "FINAL_QC", "READY_FOR_CUSTOMER", "CUSTOMER_DELIVERY", "DELIVERED"],
  INSURANCE: ["INSURANCE_PROCESSING", "CUSTOMER_DELIVERY", "DELIVERED"],
  INSURANCE_DOCUMENT: ["INSURANCE_PROCESSING", "CUSTOMER_DELIVERY", "DELIVERED"],
  SHIPMENT: ["OUTBOUND_DELIVERY", "MAIN_BRANCH_RECEPTION", "RETURN_DELIVERY", "BRANCH_RECEPTION", "CUSTOMER_DELIVERY", "DELIVERED"],
  CUSTOMER: ["CUSTOMER_NOTIFICATION", "CUSTOMER_DELIVERY", "DELIVERED"],
};

const qualityReleaseStages = new Set(["FINAL_QUALITY_CONTROL", "FINAL_QC", "READY_FOR_CUSTOMER", "BRANCH_RECEPTION", "CUSTOMER_DELIVERY", "DELIVERED"]);
const deliveryStages = new Set(["OUTBOUND_DELIVERY", "MAIN_BRANCH_RECEPTION", "RETURN_DELIVERY", "BRANCH_RECEPTION", "CUSTOMER_NOTIFICATION", "CUSTOMER_DELIVERY", "DELIVERED"]);
const financialStages = new Set(["CUSTOMER_DELIVERY", "DELIVERED"]);

export function opticalIssueBlocksStage(issue: OpticalIssueImpactSnapshot, stage: { id: string; code: string }) {
  if (!isOpenOpticalIssue(issue.status)) return false;
  const affectedCodes = values(issue.affectedTaskCodes);
  const criticalQualityDefect = issue.severity === "CRITICAL" && /QUALITY|SAFETY|MANUFACTURING_DEFECT|PRESCRIPTION_MEASUREMENT/.test(issue.category);
  if (issue.blockScope === "ORDER") return true;
  if (issue.blockScope === "TASK") return issue.stageId === stage.id || affectedCodes.includes(stage.code) || (criticalQualityDefect && qualityReleaseStages.has(stage.code));
  if (issue.blockScope === "QUALITY") return qualityReleaseStages.has(stage.code);
  if (issue.blockScope === "DELIVERY") return deliveryStages.has(stage.code);
  if (issue.blockScope === "FINANCIAL") return financialStages.has(stage.code);
  if (issue.blockScope === "RESOURCE") {
    if (issue.stageId === stage.id || affectedCodes.includes(stage.code)) return true;
    return values(issue.affectedResources).some((resource) => resourceStageImpact[resource]?.includes(stage.code) ?? false) || (criticalQualityDefect && qualityReleaseStages.has(stage.code));
  }
  if (issue.stageId === stage.id || affectedCodes.includes(stage.code)) return true;
  return criticalQualityDefect && qualityReleaseStages.has(stage.code);
}

export function opticalIssueBlockingReason(issues: readonly OpticalIssueImpactSnapshot[], stage: { id: string; code: string }) {
  const blocking = issues.filter((issue) => opticalIssueBlocksStage(issue, stage));
  if (!blocking.length) return null;
  const first = blocking[0]!;
  return blocking.length === 1
    ? `${first.issueNumber} (${first.severity}): ${first.description}`
    : `${blocking.length} unresolved issues block this task, including ${first.issueNumber}: ${first.description}`;
}
