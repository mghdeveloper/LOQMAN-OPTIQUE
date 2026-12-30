const permissionCodes = [
  "view_dashboard", "manage_branches", "view_branches", "manage_products", "view_products",
  "manage_inventory", "view_inventory", "transfer_inventory", "manage_suppliers", "view_suppliers",
  "approve_purchase_orders", "view_purchasing", "create_customers", "view_customers", "edit_customers",
  "view_prescriptions", "create_sales", "view_sales", "approve_account_requests", "approve_stock_transfers",
  "manage_roles", "view_finances", "manage_payments", "collect_invoice_payments", "manage_bank_accounts",
  "manage_customer_credit", "view_reports", "export_reports", "manage_employees", "view_audit_logs",
  "manage_company_settings", "manage_accounting", "view_orders", "view_lab_jobs", "manage_appointments",
  "manage_returns", "view_notifications", "view_all_branches", "invite_users", "approve_branch_activation",
  "create_purchase_orders", "receive_goods", "adjust_inventory", "manage_prices", "customer_refunds",
  "view_warehouses", "manage_warehouses", "view_budgets", "manage_budgets", "approve_budgets",
  "view_targets_commissions", "manage_targets_commissions", "approve_commissions", "pay_commissions",
  "view_marketing_loyalty", "manage_marketing_loyalty", "view_logistics", "manage_logistics",
  "view_workflows", "manage_workflows", "view_customer_support", "manage_customer_support",
  "view_insurance_requests", "create_insurance_requests", "manage_insurance_requests",
  "view_optical_workflow", "manage_optical_workflow", "workflow_manual_price_override",
  "workflow_step_intake", "workflow_step_outbound_delivery", "workflow_step_main_reception",
  "workflow_step_forward_lens_specs", "workflow_step_supplier_lens_order", "workflow_step_verify_lenses",
  "workflow_step_lab_cutting", "workflow_step_final_assembly", "workflow_step_final_qc",
  "workflow_step_return_delivery", "workflow_step_branch_reception", "workflow_step_customer_delivery",
  "approve_finance_entries", "reassign_attribution",
] as const;

const systemRoles = [
  "Super Administrator", "Group Administrator", "Global Operations Manager", "Regional Manager",
  "Company Administrator", "Branch Manager", "Sales Manager", "Optical Specialist", "Sales Employee",
  "Cashier", "Purchasing Manager", "Inventory Manager", "Finance Manager", "Accountant",
  "Warehouse Employee", "HR Manager", "Auditor", "Read-only Executive",
] as const;

const resourceNames: Record<string, string> = {
  dashboard: "Overview", branches: "Branches", products: "Products & pricing", inventory: "Inventory",
  stock_transfers: "Stock transfers", suppliers: "Suppliers", purchase_orders: "Purchasing",
  purchasing: "Purchasing", customers: "Customers", prescriptions: "Prescriptions", sales: "Sales & refunds",
  account_requests: "Account requests", users: "Users & roles", finances: "Finance", payments: "Finance",
  accounting: "Accounting", reports: "Reports", employees: "Human resources", audit_logs: "Audit logs",
  company_settings: "Company settings", orders: "Customer orders", lab_jobs: "Laboratory",
  appointments: "Appointments", returns: "Returns", notifications: "Notifications", all_branches: "Organization scope",
  warehouses: "Warehouses", budgets: "Budgets", targets_commissions: "Targets & commissions",
  commissions: "Targets & commissions", marketing_loyalty: "Marketing & loyalty", logistics: "Logistics",
  workflows: "Workflows", customer_support: "Customer support", insurance_requests: "Insurance requests",
  branch_activation: "Branch activation", customer_refunds: "Customer refunds", goods: "Goods",
  finance_entries: "Finance entries", reassign_attribution: "Reassign Attribution",
  optical_workflow: "Optical Workflow",
};

export const permissionI18nKeys = [
  ...permissionCodes.map((code) => `Permission label: ${code}`),
  ...Array.from(new Set([...Object.values(resourceNames), "Optical workflow steps"]), (area) => `Permission area: ${area}`),
  ...systemRoles.map((role) => `System role: ${role}`),
];

export function permissionLabelKey(code: string): string {
  return `Permission label: ${code}`;
}

export function permissionAreaKey(area: string): string {
  return `Permission area: ${area}`;
}

export function resourceForPermission(code: string): string {
  if (
    code.startsWith("workflow_step_")
    || code === "workflow_manual_price_override"
    || code === "workflow_skip_price_approval"
  ) {
    return "Optical workflow steps";
  }
  const resource = code.replace(/^(view|create|edit|manage|approve|export|invite|receive|adjust|transfer|delete)_/, "");
  return resourceNames[resource] ?? resource.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}
