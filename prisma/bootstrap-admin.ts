import "dotenv/config";

import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { hash } from "bcryptjs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is not configured.");

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
const permissions = [
  "view_dashboard", "manage_branches", "view_branches", "manage_products", "view_products",
  "manage_inventory", "view_inventory", "transfer_inventory", "manage_suppliers",
  "view_suppliers", "approve_purchase_orders", "view_purchasing", "create_customers",
  "view_customers", "edit_customers", "view_prescriptions", "create_sales", "view_sales",
  "approve_account_requests", "approve_stock_transfers", "manage_roles", "view_finances", "manage_payments", "collect_invoice_payments", "manage_bank_accounts", "manage_customer_credit",
  "view_reports", "export_reports", "manage_employees", "view_audit_logs",
  "manage_company_settings", "manage_accounting", "view_orders", "view_lab_jobs", "manage_appointments",
  "manage_returns", "view_notifications", "view_all_branches", "invite_users", "approve_branch_activation",
  "create_purchase_orders", "receive_goods", "adjust_inventory", "manage_prices", "customer_refunds",
  "view_warehouses", "manage_warehouses", "view_budgets", "manage_budgets", "approve_budgets",
  "view_targets_commissions", "manage_targets_commissions", "view_marketing_loyalty", "manage_marketing_loyalty",
  "view_logistics", "manage_logistics", "view_workflows", "manage_workflows", "view_customer_support", "manage_customer_support",
  "view_insurance_requests", "create_insurance_requests", "manage_insurance_requests",
  "view_optical_workflow", "manage_optical_workflow",
  "workflow_step_intake", "workflow_step_outbound_delivery", "workflow_step_main_reception",
  "workflow_step_forward_lens_specs", "workflow_step_supplier_lens_order", "workflow_step_verify_lenses",
  "workflow_step_lab_cutting", "workflow_step_final_assembly", "workflow_step_final_qc",
  "workflow_step_return_delivery", "workflow_step_branch_reception", "workflow_step_customer_delivery",
  "workflow_manual_price_override",
  "workflow_skip_price_approval",
  "approve_commissions", "pay_commissions",
];
const rolePermissions: Record<string, string[]> = {
  "Group Administrator": permissions.filter((code) => code !== "manage_roles" && code !== "approve_account_requests"),
  "Global Operations Manager": ["view_dashboard", "view_branches", "view_all_branches", "manage_products", "view_products", "manage_inventory", "view_inventory", "transfer_inventory", "view_suppliers", "view_purchasing", "approve_purchase_orders", "view_customers", "view_sales", "view_orders", "view_lab_jobs", "view_optical_workflow", "manage_appointments", "manage_returns", "view_reports", "export_reports", "view_notifications", "view_warehouses", "view_logistics", "view_targets_commissions"],
  "Regional Manager": ["view_dashboard", "view_branches", "view_products", "view_inventory", "transfer_inventory", "view_suppliers", "view_purchasing", "view_customers", "view_sales", "view_orders", "view_lab_jobs", "view_optical_workflow", "manage_appointments", "manage_returns", "view_reports", "view_notifications", "view_warehouses", "view_budgets", "view_targets_commissions", "view_logistics", "view_customer_support"],
  "Company Administrator": ["view_dashboard", "manage_branches", "view_branches", "view_all_branches", "manage_products", "manage_prices", "view_products", "manage_inventory", "adjust_inventory", "receive_goods", "view_inventory", "transfer_inventory", "approve_stock_transfers", "manage_suppliers", "view_suppliers", "create_purchase_orders", "approve_purchase_orders", "view_purchasing", "create_customers", "view_customers", "edit_customers", "view_prescriptions", "create_sales", "view_sales", "collect_invoice_payments", "manage_customer_credit", "manage_bank_accounts", "approve_account_requests", "invite_users", "approve_branch_activation", "manage_roles", "view_finances", "manage_payments", "manage_accounting", "view_reports", "export_reports", "manage_employees", "view_audit_logs", "manage_company_settings", "view_orders", "view_lab_jobs", "view_optical_workflow", "manage_optical_workflow", "manage_appointments", "manage_returns", "customer_refunds", "view_notifications", "view_warehouses", "manage_warehouses", "view_budgets", "manage_budgets", "approve_budgets", "view_targets_commissions", "manage_targets_commissions", "approve_commissions", "pay_commissions", "view_marketing_loyalty", "manage_marketing_loyalty", "view_logistics", "manage_logistics", "view_workflows", "manage_workflows", "view_customer_support", "manage_customer_support", "view_insurance_requests", "create_insurance_requests", "manage_insurance_requests"],
  "Branch Manager": ["view_dashboard", "view_branches", "view_products", "manage_inventory", "adjust_inventory", "receive_goods", "view_inventory", "transfer_inventory", "approve_stock_transfers", "view_suppliers", "view_purchasing", "approve_purchase_orders", "create_customers", "view_customers", "edit_customers", "view_prescriptions", "create_sales", "view_sales", "collect_invoice_payments", "manage_customer_credit", "view_orders", "view_lab_jobs", "view_optical_workflow", "manage_optical_workflow", "workflow_step_intake", "workflow_step_main_reception", "workflow_step_forward_lens_specs", "workflow_step_verify_lenses", "workflow_step_lab_cutting", "workflow_step_final_assembly", "workflow_step_final_qc", "workflow_step_branch_reception", "workflow_step_customer_delivery", "workflow_manual_price_override", "manage_appointments", "manage_returns", "view_reports", "view_notifications", "view_warehouses", "manage_warehouses", "view_budgets", "view_targets_commissions", "view_marketing_loyalty", "view_logistics", "view_customer_support", "view_insurance_requests", "create_insurance_requests", "manage_insurance_requests"],
  "Finance Manager": ["view_dashboard", "view_finances", "view_sales", "manage_payments", "manage_bank_accounts", "manage_customer_credit", "manage_accounting", "view_reports", "export_reports", "view_budgets", "manage_budgets", "approve_budgets", "approve_commissions", "pay_commissions"],
  Accountant: ["view_finances", "view_sales", "manage_payments", "manage_bank_accounts", "manage_customer_credit", "manage_accounting", "view_reports", "export_reports", "view_budgets"],
  "Purchasing Manager": ["view_dashboard", "view_products", "view_inventory", "view_suppliers", "manage_suppliers", "view_purchasing", "create_purchase_orders", "approve_purchase_orders", "receive_goods", "view_reports", "view_warehouses", "manage_warehouses", "view_logistics", "manage_logistics", "workflow_step_supplier_lens_order"],
  "Inventory Manager": ["view_dashboard", "view_products", "manage_inventory", "adjust_inventory", "receive_goods", "view_inventory", "transfer_inventory", "view_suppliers", "view_purchasing", "view_reports", "view_warehouses", "manage_warehouses", "view_logistics", "manage_logistics"],
  "Sales Manager": ["view_dashboard", "view_products", "view_inventory", "create_customers", "view_customers", "edit_customers", "view_prescriptions", "create_sales", "view_sales", "collect_invoice_payments", "view_orders", "view_lab_jobs", "view_optical_workflow", "manage_optical_workflow", "workflow_step_intake", "workflow_step_branch_reception", "workflow_step_customer_delivery", "workflow_manual_price_override", "manage_appointments", "manage_returns", "view_reports", "view_targets_commissions", "manage_targets_commissions", "view_marketing_loyalty", "manage_marketing_loyalty", "view_customer_support", "manage_customer_support", "view_insurance_requests", "create_insurance_requests", "manage_insurance_requests"],
  "Optical Specialist": ["view_products", "create_customers", "view_customers", "edit_customers", "view_prescriptions", "create_sales", "view_sales", "collect_invoice_payments", "view_orders", "view_lab_jobs", "view_optical_workflow", "manage_optical_workflow", "workflow_step_intake", "workflow_step_main_reception", "workflow_step_forward_lens_specs", "workflow_step_verify_lenses", "workflow_step_lab_cutting", "workflow_step_final_assembly", "workflow_step_final_qc", "workflow_step_branch_reception", "workflow_step_customer_delivery", "manage_appointments", "manage_returns", "create_insurance_requests"],
  "Sales Employee": ["view_products", "create_customers", "view_customers", "create_sales", "view_sales", "collect_invoice_payments", "view_orders", "view_optical_workflow", "workflow_step_intake", "workflow_step_branch_reception", "workflow_step_customer_delivery", "view_notifications", "view_marketing_loyalty", "view_customer_support", "create_insurance_requests"],
  Cashier: ["view_products", "create_customers", "view_customers", "create_sales", "view_sales", "collect_invoice_payments", "workflow_step_customer_delivery", "create_insurance_requests"],
  "Warehouse Employee": ["view_products", "view_inventory", "manage_inventory", "adjust_inventory", "transfer_inventory"],
  "HR Manager": ["manage_employees", "view_targets_commissions", "manage_targets_commissions"],
  Auditor: ["view_finances", "view_sales", "view_reports", "export_reports", "view_audit_logs"],
  "Read-only Executive": ["view_dashboard", "view_branches", "view_products", "view_inventory", "view_suppliers", "view_customers", "view_sales", "view_finances", "view_reports", "view_notifications", "view_warehouses", "view_budgets", "view_targets_commissions", "view_marketing_loyalty", "view_logistics", "view_optical_workflow"],
};

async function main() {
  const prompt = createInterface({ input: stdin, output: stdout });
  try {
    const fullName = (process.env.BOOTSTRAP_ADMIN_NAME ?? await prompt.question("First administrator name: ")).trim();
    const email = (process.env.BOOTSTRAP_ADMIN_EMAIL ?? await prompt.question("Administrator email: ")).trim().toLowerCase();
    const password = process.env.BOOTSTRAP_ADMIN_PASSWORD ?? await prompt.question("Initial password (12+ characters): ");

    if (fullName.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 12) {
      throw new Error("Enter a name, valid email and password of at least 12 characters.");
    }

    const passwordHash = await hash(password, 12);
    await prisma.$transaction(async (tx) => {
      if (await tx.user.count() !== 0) {
        throw new Error("Bootstrap is disabled because an account already exists.");
      }

      const organization = await tx.organization.upsert({
        where: { code: "LOQMAN-MA" },
        create: { name: "Loqman Optique Morocco", code: "LOQMAN-MA", setupMode: true },
        update: { setupMode: true },
      });
      let entity = await tx.legalEntity.findFirst({ where: { organizationId: organization.id } });
      if (!entity) {
        entity = await tx.legalEntity.create({ data: { organizationId: organization.id, name: "Loqman Optique Morocco SARL", currencyCode: "MAD" } });
      }
      const branch = await tx.branch.upsert({
        where: { organizationId_code: { organizationId: organization.id, code: "LOQMAN-CASA" } },
        create: { organizationId: organization.id, entityId: entity.id, code: "LOQMAN-CASA", name: "Casablanca Centre", city: "Casablanca", status: "INACTIVE", onboardingStatus: "DRAFT", isMainHub: true },
        update: {},
      });
      const warehouse = await tx.warehouse.upsert({
        where: { branchId_code: { branchId: branch.id, code: "MAIN" } },
        create: { branchId: branch.id, code: "MAIN", name: "Casablanca Main Warehouse" },
        update: {},
      });
      const role = await tx.role.upsert({
        where: { organizationId_name: { organizationId: organization.id, name: "Super Administrator" } },
        create: { organizationId: organization.id, name: "Super Administrator", description: "Full organization administration" },
        update: {},
      });
      await tx.permission.createMany({ data: permissions.map((code) => ({ code })), skipDuplicates: true });
      for (const name of Object.keys(rolePermissions)) {
        await tx.role.upsert({
          where: { organizationId_name: { organizationId: organization.id, name } },
          create: { organizationId: organization.id, name },
          update: {},
        });
      }
      const permissionRows = await tx.permission.findMany({ where: { code: { in: permissions } }, select: { id: true, code: true } });
      await tx.rolePermission.createMany({
        data: permissionRows.map(({ id }) => ({ roleId: role.id, permissionId: id })),
        skipDuplicates: true,
      });
      const permissionId = new Map(permissionRows.map(({ id, code }) => [code, id]));
      const defaultRoles = await tx.role.findMany({ where: { organizationId: organization.id, name: { in: Object.keys(rolePermissions) } }, select: { id: true, name: true } });
      await tx.rolePermission.createMany({
        data: defaultRoles.flatMap((defaultRole) =>
          (rolePermissions[defaultRole.name] ?? []).flatMap((code) => {
            const permission = permissionId.get(code);
            return permission ? [{ roleId: defaultRole.id, permissionId: permission }] : [];
          }),
        ),
        skipDuplicates: true,
      });

      const user = await tx.user.create({
        data: {
          organizationId: organization.id,
          email,
          fullName,
          passwordHash,
          status: "ACTIVE",
          onboardingStatus: "ACTIVE",
          emailVerifiedAt: new Date(),
        },
      });
      await tx.opticalWorkflowTemplate.create({
        data: {
          organizationId: organization.id,
          name: "Standard optical order",
          description: "Default optical workflow. Configure component requirements and service targets for your operation.",
          isDefault: true,
          workflowMode: "HUB_SPOKE",
          createdById: user.id,
          updatedById: user.id,
        },
      });
      await tx.userRole.create({ data: { userId: user.id, roleId: role.id } });
      const organizationBranches = await tx.branch.findMany({ where: { organizationId: organization.id }, select: { id: true } });
      await tx.userBranchAccess.createMany({ data: organizationBranches.map(({ id }) => ({ userId: user.id, branchId: id })), skipDuplicates: true });
      const products = await tx.product.findMany({ where: { organizationId: organization.id, inventoryTracked: true }, select: { id: true } });
      await tx.inventoryBalance.createMany({
        data: products.map(({ id }) => ({ branchId: branch.id, productId: id, warehouseId: warehouse.id })),
        skipDuplicates: true,
      });
      await tx.employee.create({
        data: {
          userId: user.id,
          branchId: branch.id,
          employeeNumber: "EMP-INITIAL-ADMIN",
          position: "Super Administrator",
          joiningDate: new Date(),
        },
      });
      await tx.auditLog.create({
        data: { organizationId: organization.id, actorId: user.id, action: "auth.first_admin_bootstrap", entity: "User", entityId: user.id },
      });
    }, { isolationLevel: "Serializable", maxWait: 10_000, timeout: 30_000 });

    console.log("First administrator created and verified. Sign in at /login.");
  } finally {
    prompt.close();
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Administrator bootstrap failed.");
  process.exitCode = 1;
});
