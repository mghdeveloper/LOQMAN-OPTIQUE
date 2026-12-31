import { WORKFLOW_STEP_PERMISSIONS } from "@/lib/optical-workflow-permissions";

const navigationAccess: { href: string; permission: string; anyPermissions?: readonly string[] }[] = [
  { href: "/dashboard", permission: "view_dashboard" },
  { href: "/my-workspace", permission: "view_orders", anyPermissions: ["view_lab_jobs", "view_optical_workflow", "manage_optical_workflow", "create_sales", ...WORKFLOW_STEP_PERMISSIONS] },
  { href: "/notifications", permission: "view_notifications", anyPermissions: ["view_finances", "manage_payments", "view_optical_workflow", "manage_optical_workflow", "dataset_view"] },
  { href: "/branches", permission: "view_branches" },
  { href: "/products", permission: "view_products" },
  { href: "/warehouses", permission: "view_warehouses" },
  { href: "/inventory", permission: "view_inventory" },
  { href: "/transfers", permission: "transfer_inventory" },
  { href: "/suppliers", permission: "view_suppliers" },
  { href: "/purchasing", permission: "view_purchasing" },
  { href: "/logistics", permission: "view_logistics" },
  { href: "/customers", permission: "view_customers" },
  { href: "/prescriptions", permission: "view_prescriptions" },
  { href: "/pos", permission: "view_sales" },
  { href: "/sales-dashboard", permission: "view_sales" },
  { href: "/dataset", permission: "dataset_branch_entry", anyPermissions: ["dataset_reception_entry", "dataset_lens_entry", "dataset_network_entry", "dataset_view"] },
  { href: "/dataset/review", permission: "dataset_view" },
  { href: "/invoices", permission: "view_sales" },
  { href: "/orders", permission: "view_orders" },
  { href: "/laboratory", permission: "view_lab_jobs" },
  { href: "/optical-guide", permission: "view_optical_workflow", anyPermissions: ["manage_optical_workflow", "view_orders", "view_lab_jobs"] },
  { href: "/appointments", permission: "manage_appointments" },
  { href: "/returns", permission: "manage_returns" },
  { href: "/insurance", permission: "view_insurance_requests", anyPermissions: ["manage_insurance_requests"] },
  { href: "/customer-support", permission: "view_customer_support" },
  { href: "/marketing-loyalty", permission: "view_marketing_loyalty" },
  { href: "/finance", permission: "view_finances" },
  { href: "/bank-accounts", permission: "manage_bank_accounts" },
  { href: "/budgets", permission: "view_budgets" },
  { href: "/accounting", permission: "view_finances" },
  { href: "/hr", permission: "manage_employees" },
  { href: "/targets-commissions", permission: "view_targets_commissions" },
  { href: "/reports", permission: "view_reports" },
  { href: "/setup", permission: "manage_company_settings" },
  { href: "/users", permission: "manage_roles" },
  { href: "/account-requests", permission: "approve_account_requests" },
  { href: "/audit-center", permission: "view_audit_logs" },
  { href: "/workflow-center", permission: "view_workflows" },
  { href: "/settings", permission: "manage_company_settings" },
];

export function canAccessNavigationPath(
  href: string,
  permissions: ReadonlySet<string>,
  roles: readonly string[],
) {
  if (roles.includes("Super Administrator")) return true;
  const access = navigationAccess.find((item) => item.href === href);
  return Boolean(access && [access.permission, ...(access.anyPermissions ?? [])].some((permission) => permissions.has(permission)));
}

export function getAccessibleNavigationPaths(
  permissions: ReadonlySet<string>,
  roles: readonly string[],
) {
  return navigationAccess
    .filter(({ href }) => canAccessNavigationPath(href, permissions, roles))
    .map(({ href }) => href);
}

export function getAccessibleLandingPath(
  permissions: ReadonlySet<string>,
  roles: readonly string[],
  workspaceOnly = false,
) {
  if (workspaceOnly) return "/my-workspace";
  return getAccessibleNavigationPaths(permissions, roles)[0] ?? "/unauthorized";
}
