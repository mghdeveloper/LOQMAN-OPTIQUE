export const WORKFLOW_STEP_PERMISSIONS = [
  "workflow_step_intake",
  "workflow_step_outbound_delivery",
  "workflow_step_main_reception",
  "workflow_step_forward_lens_specs",
  "workflow_step_supplier_lens_order",
  "workflow_step_verify_lenses",
  "workflow_step_lab_cutting",
  "workflow_step_final_assembly",
  "workflow_step_final_qc",
  "workflow_step_return_delivery",
  "workflow_step_branch_reception",
  "workflow_step_customer_delivery",
] as const;

export type WorkflowStepPermission = (typeof WORKFLOW_STEP_PERMISSIONS)[number];

export const WORKFLOW_MANUAL_PRICE_OVERRIDE_PERMISSION = "workflow_manual_price_override";
export const WORKFLOW_SKIP_PRICE_APPROVAL_PERMISSION = "workflow_skip_price_approval";

export const ALL_WORKFLOW_PERMISSIONS = [
  ...WORKFLOW_STEP_PERMISSIONS,
  WORKFLOW_MANUAL_PRICE_OVERRIDE_PERMISSION,
  WORKFLOW_SKIP_PRICE_APPROVAL_PERMISSION,
] as const;

/**
 * Maps every workflow stage code (both legacy standard stages and hub-and-spoke stages)
 * to the explicit permission that grants any employee the ability to perform that step.
 */
export const STAGE_CODE_TO_PERMISSION: Record<string, WorkflowStepPermission> = {
  // Real-life hub-and-spoke workflow stages
  ORDER_REGISTRATION: "workflow_step_intake",
  DOCUMENT_PREPARATION: "workflow_step_intake",
  OUTBOUND_DELIVERY: "workflow_step_outbound_delivery",
  MAIN_BRANCH_RECEPTION: "workflow_step_main_reception",
  LENS_SPECS_FORWARD: "workflow_step_forward_lens_specs",
  LENS_SUPPLIER_ORDER: "workflow_step_supplier_lens_order",
  LENS_VERIFICATION: "workflow_step_verify_lenses",
  LAB_CUTTING_FITTING: "workflow_step_lab_cutting",
  FINAL_ASSEMBLY: "workflow_step_final_assembly",
  FINAL_QC: "workflow_step_final_qc",
  RETURN_DELIVERY: "workflow_step_return_delivery",
  BRANCH_RECEPTION: "workflow_step_branch_reception",
  CUSTOMER_DELIVERY: "workflow_step_customer_delivery",
  // Legacy / shared stages
  FRAME_REQUEST: "workflow_step_intake",
  INSURANCE_PROCESSING: "workflow_step_customer_delivery",
  LENS_PROCUREMENT: "workflow_step_supplier_lens_order",
  ACCESSORIES: "workflow_step_final_assembly",
  ASSEMBLY: "workflow_step_final_assembly",
  FINAL_QUALITY_CONTROL: "workflow_step_final_qc",
  READY_FOR_CUSTOMER: "workflow_step_final_qc",
  CUSTOMER_NOTIFICATION: "workflow_step_customer_delivery",
  DELIVERED: "workflow_step_customer_delivery",
};

/**
 * Permissions that involve handling orders originating from satellite branches
 * while working from the main branch hub or as a courier.
 */
export const HUB_CROSS_BRANCH_PERMISSIONS: readonly WorkflowStepPermission[] = [
  "workflow_step_outbound_delivery",
  "workflow_step_main_reception",
  "workflow_step_forward_lens_specs",
  "workflow_step_supplier_lens_order",
  "workflow_step_verify_lenses",
  "workflow_step_lab_cutting",
  "workflow_step_final_assembly",
  "workflow_step_final_qc",
  "workflow_step_return_delivery",
];

export type WorkspaceQueueKey =
  | "ALL"
  | "INTAKE"
  | "DELIVERIES"
  | "RECEPTION"
  | "SUPPLIER"
  | "LAB"
  | "ASSEMBLY_QC"
  | "CUSTOMER";

export const WORKSPACE_QUEUE_META: {
  key: WorkspaceQueueKey;
  label: string;
  stageCodes: readonly string[];
  permissions: readonly WorkflowStepPermission[];
}[] = [
  { key: "ALL", label: "All my work", stageCodes: [], permissions: [] },
  {
    key: "INTAKE",
    label: "Order intake",
    stageCodes: ["ORDER_REGISTRATION", "DOCUMENT_PREPARATION", "FRAME_REQUEST"],
    permissions: ["workflow_step_intake"],
  },
  {
    key: "DELIVERIES",
    label: "Deliveries",
    stageCodes: ["OUTBOUND_DELIVERY", "RETURN_DELIVERY"],
    permissions: ["workflow_step_outbound_delivery", "workflow_step_return_delivery"],
  },
  {
    key: "RECEPTION",
    label: "Main reception",
    stageCodes: ["MAIN_BRANCH_RECEPTION", "LENS_SPECS_FORWARD", "LENS_VERIFICATION"],
    permissions: ["workflow_step_main_reception", "workflow_step_forward_lens_specs", "workflow_step_verify_lenses"],
  },
  {
    key: "SUPPLIER",
    label: "Supplier lenses",
    stageCodes: ["LENS_SUPPLIER_ORDER", "LENS_PROCUREMENT"],
    permissions: ["workflow_step_supplier_lens_order"],
  },
  {
    key: "LAB",
    label: "Lab queue",
    stageCodes: ["LAB_CUTTING_FITTING"],
    permissions: ["workflow_step_lab_cutting"],
  },
  {
    key: "ASSEMBLY_QC",
    label: "Assembly & QC",
    stageCodes: ["FINAL_ASSEMBLY", "FINAL_QC", "ASSEMBLY", "FINAL_QUALITY_CONTROL", "ACCESSORIES", "READY_FOR_CUSTOMER"],
    permissions: ["workflow_step_final_assembly", "workflow_step_final_qc"],
  },
  {
    key: "CUSTOMER",
    label: "Ready for customer",
    stageCodes: ["BRANCH_RECEPTION", "CUSTOMER_DELIVERY", "CUSTOMER_NOTIFICATION", "DELIVERED", "INSURANCE_PROCESSING"],
    permissions: ["workflow_step_branch_reception", "workflow_step_customer_delivery"],
  },
];

export function hasAnyWorkflowStepPermission(permissions: ReadonlySet<string>) {
  return WORKFLOW_STEP_PERMISSIONS.some((code) => permissions.has(code));
}

export function getPermittedStageCodes(
  permissions: ReadonlySet<string>,
  roles: readonly string[],
): string[] | "ALL" {
  if (roles.includes("Super Administrator")) return "ALL";
  return Object.entries(STAGE_CODE_TO_PERMISSION)
    .filter(([, perm]) => permissions.has(perm))
    .map(([stageCode]) => stageCode);
}

export function canPerformWorkflowStageByPermission(input: {
  stageCode: string;
  permissions: ReadonlySet<string>;
  roles: readonly string[];
}) {
  if (input.roles.includes("Super Administrator")) return true;
  const required = STAGE_CODE_TO_PERMISSION[input.stageCode];
  if (!required) return input.permissions.has("manage_optical_workflow");
  return input.permissions.has(required);
}

export function canUserWorkCrossBranchAtHub(input: {
  isMainHubEmployee: boolean;
  permissions: ReadonlySet<string>;
  roles: readonly string[];
}) {
  if (input.roles.includes("Super Administrator") || input.permissions.has("view_all_branches")) return true;
  if (input.permissions.has("workflow_step_outbound_delivery") || input.permissions.has("workflow_step_return_delivery")) {
    return true;
  }
  return input.isMainHubEmployee && HUB_CROSS_BRANCH_PERMISSIONS.some((code) => input.permissions.has(code));
}

export function canOverrideOrderPrice(input: {
  permissions: ReadonlySet<string>;
  roles: readonly string[];
}) {
  return input.roles.includes("Super Administrator")
    || input.permissions.has(WORKFLOW_MANUAL_PRICE_OVERRIDE_PERMISSION)
    || input.permissions.has("manage_prices");
}

export function canSkipPriceApproval(input: {
  permissions: ReadonlySet<string>;
  roles: readonly string[];
}) {
  return input.roles.includes("Super Administrator")
    || input.permissions.has(WORKFLOW_SKIP_PRICE_APPROVAL_PERMISSION);
}
