import { ALL_WORKFLOW_STAGE_CODES } from "@/lib/optical-workflow";

export type WorkflowRequirementKind =
  | "MANUAL_CONFIRMATION"
  | "REQUIRED_TEXT"
  | "REQUIRED_DOCUMENT"
  | "REQUIRED_BUSINESS_RECORD"
  | "QUANTITY_VALIDATION"
  | "SYSTEM_VERIFICATION"
  | "APPROVAL"
  | "PHYSICAL_INSPECTION"
  | "EXTERNAL_CONFIRMATION";

export type WorkflowValidationPolicy = {
  kinds: readonly WorkflowRequirementKind[];
  minimumNoteLength?: number;
  businessRecord: string | null;
};

const manual: WorkflowValidationPolicy = { kinds: ["MANUAL_CONFIRMATION", "SYSTEM_VERIFICATION"], businessRecord: null };
const policies: Record<string, WorkflowValidationPolicy> = {
  ORDER_REGISTRATION: { kinds: ["SYSTEM_VERIFICATION", "REQUIRED_BUSINESS_RECORD"], businessRecord: "Validated customer, branch, order item and automatic registration event." },
  DOCUMENT_PREPARATION: { kinds: ["MANUAL_CONFIRMATION", "REQUIRED_DOCUMENT", "SYSTEM_VERIFICATION"], businessRecord: "Order documents, customer identity and prescription snapshot." },
  FRAME_REQUEST: { kinds: ["REQUIRED_TEXT", "PHYSICAL_INSPECTION", "REQUIRED_BUSINESS_RECORD"], minimumNoteLength: 10, businessRecord: "Frame request, purchase approval/receipt and order stock reservation when procurement is used." },
  OUTBOUND_DELIVERY: { kinds: ["REQUIRED_TEXT", "EXTERNAL_CONFIRMATION", "REQUIRED_BUSINESS_RECORD"], minimumNoteLength: 3, businessRecord: "Branch transfer dispatch and custody handover." },
  MAIN_BRANCH_RECEPTION: { kinds: ["REQUIRED_TEXT", "PHYSICAL_INSPECTION", "EXTERNAL_CONFIRMATION", "REQUIRED_BUSINESS_RECORD"], minimumNoteLength: 3, businessRecord: "Dispatched transfer receipt and receiving custody event." },
  LENS_SPECS_FORWARD: { kinds: ["REQUIRED_TEXT", "SYSTEM_VERIFICATION", "EXTERNAL_CONFIRMATION"], minimumNoteLength: 3, businessRecord: "Saved right/left prescription and lens characteristic snapshot." },
  LENS_SUPPLIER_ORDER: { kinds: ["REQUIRED_BUSINESS_RECORD", "APPROVAL", "QUANTITY_VALIDATION", "SYSTEM_VERIFICATION"], businessRecord: "Approved supplier purchase order linked to each active lens procurement requirement." },
  LENS_VERIFICATION: { kinds: ["REQUIRED_BUSINESS_RECORD", "QUANTITY_VALIDATION", "PHYSICAL_INSPECTION", "SYSTEM_VERIFICATION"], minimumNoteLength: 3, businessRecord: "Accepted receiving record and verified specifications for every required lens." },
  LENS_PROCUREMENT: { kinds: ["REQUIRED_BUSINESS_RECORD", "APPROVAL", "QUANTITY_VALIDATION", "SYSTEM_VERIFICATION"], businessRecord: "Organization/branch/supplier-matched purchase order, accepted received quantity and specifications." },
  LAB_CUTTING_FITTING: { kinds: ["REQUIRED_TEXT", "REQUIRED_BUSINESS_RECORD", "PHYSICAL_INSPECTION"], minimumNoteLength: 3, businessRecord: "Linked laboratory job and recorded cutting/fitting result." },
  ASSEMBLY: { kinds: ["REQUIRED_BUSINESS_RECORD", "PHYSICAL_INSPECTION"], minimumNoteLength: 3, businessRecord: "Linked lab job with assembly result." },
  FINAL_ASSEMBLY: { kinds: ["REQUIRED_TEXT", "PHYSICAL_INSPECTION"], minimumNoteLength: 3, businessRecord: "Recorded assembly, fit, cleanliness and pack-out result." },
  FINAL_QUALITY_CONTROL: { kinds: ["REQUIRED_BUSINESS_RECORD", "PHYSICAL_INSPECTION", "APPROVAL", "SYSTEM_VERIFICATION"], minimumNoteLength: 5, businessRecord: "Linked READY laboratory job with passing quality result and qualified inspector." },
  FINAL_QC: { kinds: ["REQUIRED_BUSINESS_RECORD", "PHYSICAL_INSPECTION", "APPROVAL", "SYSTEM_VERIFICATION"], minimumNoteLength: 5, businessRecord: "Linked laboratory result; every existing inspection must pass." },
  RETURN_DELIVERY: { kinds: ["REQUIRED_TEXT", "EXTERNAL_CONFIRMATION", "REQUIRED_BUSINESS_RECORD"], minimumNoteLength: 3, businessRecord: "Return transfer dispatch and custody handover to originating branch." },
  BRANCH_RECEPTION: { kinds: ["REQUIRED_TEXT", "PHYSICAL_INSPECTION", "EXTERNAL_CONFIRMATION", "REQUIRED_BUSINESS_RECORD"], minimumNoteLength: 3, businessRecord: "Dispatched return transfer receipt and receiving custody event." },
  INSURANCE_PROCESSING: { kinds: ["REQUIRED_BUSINESS_RECORD", "REQUIRED_DOCUMENT", "EXTERNAL_CONFIRMATION", "APPROVAL"], businessRecord: "Linked customer/order insurance request with current recorded outcome or authorized waiver." },
  ACCESSORIES: { kinds: ["MANUAL_CONFIRMATION", "PHYSICAL_INSPECTION", "SYSTEM_VERIFICATION"], businessRecord: "Applicable accessories are packed, or an authorized not-required reason is recorded." },
  READY_FOR_CUSTOMER: { kinds: ["SYSTEM_VERIFICATION", "REQUIRED_BUSINESS_RECORD"], businessRecord: "All mandatory release stages, quality and financial policies are satisfied." },
  CUSTOMER_NOTIFICATION: { kinds: ["REQUIRED_TEXT", "EXTERNAL_CONFIRMATION"], minimumNoteLength: 3, businessRecord: "Successful customer contact outcome with method, time and responsible employee." },
  CUSTOMER_DELIVERY: { kinds: ["REQUIRED_BUSINESS_RECORD", "EXTERNAL_CONFIRMATION", "APPROVAL", "SYSTEM_VERIFICATION"], minimumNoteLength: 3, businessRecord: "Confirmed custody handover, release eligibility and full payment." },
  DELIVERED: { kinds: ["REQUIRED_BUSINESS_RECORD", "EXTERNAL_CONFIRMATION", "APPROVAL", "SYSTEM_VERIFICATION"], minimumNoteLength: 3, businessRecord: "Confirmed custody handover, release eligibility and full payment." },
};

export function getOpticalWorkflowValidationPolicy(stageCode: string): WorkflowValidationPolicy {
  return policies[stageCode] ?? manual;
}

export function opticalWorkflowValidationPolicyCoverage() {
  return ALL_WORKFLOW_STAGE_CODES.every((code) => Object.hasOwn(policies, code));
}

export function validateOpticalWorkflowCompletionInput(stageCode: string, notes: string) {
  const policy = getOpticalWorkflowValidationPolicy(stageCode);
  if (policy.minimumNoteLength && notes.trim().length < policy.minimumNoteLength) {
    return `Record at least ${policy.minimumNoteLength} characters of stage evidence.`;
  }
  return null;
}
