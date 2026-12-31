import "dotenv/config";

import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is not configured.");
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });

async function main() {
  const organization = await prisma.organization.upsert({
    where: { code: "LOQMAN-MA" },
    update: {},
    create: { name: "Loqman Optique Morocco", code: "LOQMAN-MA" },
  });

  await prisma.permission.createMany({
    skipDuplicates: true,
    data: [
      { code: "view_customers", description: "View customer profiles" },
      { code: "create_sales", description: "Create sales" },
      { code: "manage_inventory", description: "Manage branch inventory" },
      { code: "approve_purchase_orders", description: "Approve purchase orders" },
      { code: "view_finances", description: "View financial records" },
      { code: "manage_payments", description: "Record and reconcile operational financial payments" },
      { code: "collect_invoice_payments", description: "Collect outstanding invoice payments within assigned branches" },
      { code: "manage_bank_accounts", description: "Manage organization and branch bank accounts" },
      { code: "manage_customer_credit", description: "Record customer advances and allocate customer credits" },
      { code: "manage_accounting", description: "Manage chart of accounts, fiscal periods and journals" },
      { code: "manage_employees", description: "Manage employee records and HR workflows" },
      { code: "view_reports", description: "View management reports" },
      { code: "export_reports", description: "Export management reports" },
      { code: "manage_roles", description: "Manage roles and permissions" },
      { code: "view_audit_logs", description: "View audit logs" },
      { code: "manage_branches", description: "Manage branches" },
      { code: "view_all_branches", description: "View and operate across all organization branches" },
      { code: "invite_users", description: "Invite and activate organization users" },
      { code: "approve_branch_activation", description: "Review and activate branches after readiness validation" },
      { code: "create_purchase_orders", description: "Create supplier purchase orders" },
      { code: "receive_goods", description: "Receive and record supplier goods" },
      { code: "adjust_inventory", description: "Record controlled stock adjustments" },
      { code: "manage_prices", description: "Set and approve product selling prices" },
      { code: "customer_refunds", description: "Authorize customer refunds" },
      { code: "view_warehouses", description: "View branch warehouses" },
      { code: "manage_warehouses", description: "Create and manage warehouses within assigned branches" },
      { code: "view_budgets", description: "View planned budgets and actual variance" },
      { code: "manage_budgets", description: "Create and update branch and department budgets" },
      { code: "approve_budgets", description: "Approve budgets and controlled budget overruns" },
      { code: "view_targets_commissions", description: "View employee and branch targets and commissions" },
      { code: "manage_targets_commissions", description: "Manage targets, commissions and performance incentives" },
      { code: "approve_commissions", description: "Approve employee commission payouts" },
      { code: "pay_commissions", description: "Record approved commission payouts in finance" },
      { code: "view_marketing_loyalty", description: "View customer campaigns, offers and loyalty records" },
      { code: "manage_marketing_loyalty", description: "Manage marketing campaigns, offers and loyalty rules" },
      { code: "view_logistics", description: "View logistics and shipment information" },
      { code: "manage_logistics", description: "Manage carrier, dispatch and delivery operations" },
      { code: "view_workflows", description: "View approval workflows and pending approvals" },
      { code: "manage_workflows", description: "Configure organization approval workflow rules" },
      { code: "view_customer_support", description: "View customer support cases" },
      { code: "manage_customer_support", description: "Manage customer support cases and resolutions" },
      { code: "view_insurance_requests", description: "View insurance paperwork requests within assigned branches" },
      { code: "create_insurance_requests", description: "Create customer insurance paperwork requests" },
      { code: "manage_insurance_requests", description: "Process and update insurance paperwork requests within assigned branches" },
      { code: "dataset_branch_entry", description: "Enter branch orange-sheet daily sales records" },
      { code: "dataset_reception_entry", description: "Enter reception invoice cost records" },
      { code: "dataset_lens_entry", description: "Enter lens staff invoice cost records" },
      { code: "dataset_network_entry", description: "Enter network daily invoice and payment records" },
      { code: "dataset_view", description: "View daily dataset reconciliation across branches" },
    ],
  });

  await prisma.role.upsert({
    where: { organizationId_name: { organizationId: organization.id, name: "Super Administrator" } },
    update: {},
    create: { organizationId: organization.id, name: "Super Administrator", description: "Full organization access" },
  });

  for (const name of ["Optical Frames", "Prescription Lenses", "Sunglasses", "Contact Lenses", "Accessories"]) {
    await prisma.productCategory.upsert({
      where: { organizationId_name: { organizationId: organization.id, name } },
      create: { organizationId: organization.id, name },
      update: {},
    });
  }

  console.log(`Seeded organization ${organization.code}`);
}

main().finally(() => prisma.$disconnect());
