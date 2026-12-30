export type BranchReadinessSnapshot = {
  branchExists: boolean;
  hasAddress: boolean;
  hasWarehouse: boolean;
  hasManager: boolean;
  hasActiveManager: boolean;
  hasSupplier: boolean;
  hasProducts: boolean;
  pricingApproved: boolean;
  hasOpeningStock: boolean;
  openingInventoryApproved: boolean;
  hasCashRegister: boolean;
  hasPaymentMethods: boolean;
  hasInvoiceConfiguration: boolean;
  hasTaxConfiguration: boolean;
  hasAccountingConfiguration: boolean;
  hasActiveCashier: boolean;
  singleStaffManagerCashier?: boolean;
  hasIntegrationValidation: boolean;
  hasTestSaleValidation: boolean;
};

const restrictedCashierPermissions = new Set([
  "create_purchase_orders", "approve_purchase_orders", "receive_goods", "manage_inventory",
  "adjust_inventory", "transfer_inventory", "approve_stock_transfers", "manage_prices",
  "customer_refunds", "manage_payments", "view_finances", "manage_accounting", "manage_roles",
  "manage_branches", "view_all_branches", "manage_company_settings", "approve_branch_activation",
  "manage_suppliers", "view_suppliers", "view_purchasing", "manage_products", "manage_employees",
  "view_audit_logs", "export_reports", "approve_account_requests", "invite_users", "view_prescriptions",
]);

export function cashierPermissionsAreRestricted(permissions: string[]) {
  return permissions.every((permission) => !restrictedCashierPermissions.has(permission));
}

export function isBranchOperational(status: string, onboardingStatus: string) {
  return status === "ACTIVE" && onboardingStatus === "ACTIVE";
}

export function getBranchSetupStepBlocker(stepKey: string, snapshot: BranchReadinessSnapshot): string | null | undefined {
  switch (stepKey) {
    case "branch_created":
      if (!snapshot.branchExists) return "Branch profile is missing.";
      return snapshot.hasAddress ? null : "Add a branch address.";
    case "warehouse":
      return snapshot.hasWarehouse ? null : "Create an active warehouse for this branch.";
    case "management_users":
      if (!snapshot.hasManager) return "Assign a branch manager.";
      if (!snapshot.hasActiveManager) return "The assigned branch manager needs an active user account.";
      if (snapshot.hasActiveCashier) return null;
      return snapshot.singleStaffManagerCashier
        ? "Give the assigned branch manager POS access (create_sales) for single-staff setup."
        : "Invite and activate a branch-scoped cashier with POS access.";
    case "suppliers":
      return snapshot.hasSupplier ? null : "Register at least one active supplier.";
    case "catalog":
      return snapshot.hasProducts ? null : "Add at least one active optical product with a positive selling price.";
    case "cash_configuration":
      if (!snapshot.hasCashRegister) return "Configure a named cash register.";
      if (!snapshot.hasPaymentMethods) return "Configure at least one payment method.";
      if (!snapshot.hasInvoiceConfiguration) return "Configure the branch invoice prefix.";
      return snapshot.hasTaxConfiguration ? null : "Configure the branch tax settings.";
    case "access_control":
      if (snapshot.hasActiveCashier) return null;
      return snapshot.singleStaffManagerCashier
        ? "Give the assigned branch manager POS access (create_sales) for single-staff setup."
        : "Activate a branch-scoped Cashier role with POS access.";
    default:
      return undefined;
  }
}

export function collectBranchReadinessBlockers(snapshot: BranchReadinessSnapshot) {
  const blockers: string[] = [];
  if (!snapshot.branchExists) blockers.push("Branch profile is missing.");
  if (!snapshot.hasAddress) blockers.push("Add a branch address.");
  if (!snapshot.hasWarehouse) blockers.push("Create an active warehouse for this branch.");
  if (!snapshot.hasManager) blockers.push("Assign a branch manager.");
  else if (!snapshot.hasActiveManager) blockers.push("The assigned branch manager needs an active user account.");
  if (!snapshot.hasProducts) blockers.push("Add at least one active optical product with a positive selling price.");
  if (!snapshot.pricingApproved) blockers.push("Approve the branch selling prices.");
  if (!snapshot.hasOpeningStock) blockers.push("Record opening inventory or receive valid goods.");
  else if (!snapshot.openingInventoryApproved) blockers.push("Approve the recorded opening inventory.");
  if (!snapshot.hasCashRegister) blockers.push("Configure a named cash register.");
  if (!snapshot.hasPaymentMethods) blockers.push("Configure at least one payment method.");
  if (!snapshot.hasInvoiceConfiguration) blockers.push("Configure the branch invoice prefix.");
  if (!snapshot.hasTaxConfiguration) blockers.push("Configure the branch tax settings.");
  if (!snapshot.hasAccountingConfiguration) blockers.push("Configure the chart of accounts and an open fiscal period.");
  if (!snapshot.hasActiveCashier) {
    blockers.push(
      snapshot.singleStaffManagerCashier
        ? "Give the assigned branch manager POS access (create_sales) for single-staff setup."
        : "Invite and activate a branch-scoped cashier with POS access.",
    );
  }
  if (!snapshot.hasIntegrationValidation) blockers.push("Validate the branch inventory and financial integrations.");
  if (!snapshot.hasTestSaleValidation) blockers.push("Run and record an isolated POS test (it will not post a real sale).");
  return blockers;
}
