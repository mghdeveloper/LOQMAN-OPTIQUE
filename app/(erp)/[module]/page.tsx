import { Building2, Package, UsersRound, Truck, Boxes, ArrowLeftRight, ShoppingCart, Eye, ClipboardList, FlaskConical, CalendarDays, RotateCcw, WalletCards, Landmark, BarChart3, Bell, ShieldCheck, Settings, CheckCircle2, Warehouse, BadgeDollarSign, Target, Megaphone, ShieldAlert, Workflow, Headset } from "lucide-react";
import { requireAnyPermission, requirePermission } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";
import { BranchOnboardingStatus, Prisma } from "@prisma/client";
import { RecordCreator } from "@/components/record-creator";
import { ModuleTable } from "@/components/module-table";
import { AccountRequestsManager } from "@/components/account-requests-manager";
import { PosCheckout } from "@/components/pos-checkout";
import { InventoryAdjustmentPanel } from "@/components/inventory-adjustment-panel";
import { BranchDirectory } from "@/components/branch-directory";
import { StockTransferWorkspace } from "@/components/stock-transfer-workspace";
import { PurchaseOrderWorkspace } from "@/components/purchase-order-workspace";
import { LensProcurementWorkspace } from "@/components/lens-procurement-workspace";
import { ProductCatalog } from "@/components/product-catalog";
import { SupplierDirectory } from "@/components/supplier-directory";
import { InventoryLifecycleWorkspace } from "@/components/inventory-lifecycle-workspace";
import { CustomerWorkspace } from "@/components/customer-workspace";
import { PrescriptionWorkspace } from "@/components/prescription-workspace";
import { OpticalOrderWorkspace } from "@/components/optical-order-workspace";
import { AppointmentWorkspace } from "@/components/appointment-workspace";
import { ReturnsWorkspace } from "@/components/returns-workspace";
import { FinanceWorkspace } from "@/components/finance-workspace";
import { AccountingWorkspace } from "@/components/accounting-workspace";
import { HrWorkspace } from "@/components/hr-workspace";
import { ManagementReportsWorkspace } from "@/components/management-reports-workspace";
import { UserAccessManager } from "@/components/user-access-manager";
import { ProductCreator } from "@/components/product-creator";
import { ProductMasterManager } from "@/components/product-master-manager";
import { WarehouseWorkspace } from "@/components/warehouse-workspace";
import { AuditCenterWorkspace } from "@/components/audit-center-workspace";
import { OperationsWorkspace } from "@/components/operations-workspace";
import { WarehouseLocationWorkspace } from "@/components/warehouse-location-workspace";
import { LocalizedText } from "@/components/language-provider";
import { InsuranceRequestsWorkspace } from "@/components/insurance-requests-workspace";

export const instant = false;

const pages: Record<string, { title: string; subtitle: string; icon: typeof Building2; permission: string; creator?: string }> = {
  branches: { title: "Branch Management", subtitle: "Manage legal entities, regions and operating locations.", icon: Building2, permission: "view_branches", creator: "branches" },
  products: { title: "Product Catalog", subtitle: "Optical frames, lenses, contact lenses and accessories.", icon: Package, permission: "view_products", creator: "products" },
  inventory: { title: "Inventory", subtitle: "Branch stock levels and recorded inventory movements.", icon: Boxes, permission: "view_inventory" },
  warehouses: { title: "Warehouses", subtitle: "Branch warehouses and current inventory coverage.", icon: Warehouse, permission: "view_warehouses" },
  transfers: { title: "Stock Transfers", subtitle: "Inter-branch stock movements and their approval state.", icon: ArrowLeftRight, permission: "transfer_inventory" },
  suppliers: { title: "Suppliers", subtitle: "Supplier contacts and outstanding account balances.", icon: Truck, permission: "view_suppliers", creator: "suppliers" },
  purchasing: { title: "Purchasing", subtitle: "Purchase requests, purchase orders and receiving.", icon: ShoppingCart, permission: "view_purchasing" },
  customers: { title: "Customers", subtitle: "Customer profiles and contact records.", icon: UsersRound, permission: "view_customers", creator: "customers" },
  prescriptions: { title: "Prescriptions", subtitle: "Sensitive prescription records. Access is permission-controlled and audited.", icon: Eye, permission: "view_prescriptions" },
  pos: { title: "Point of Sale", subtitle: "Completed sales, invoices and recorded payments.", icon: ClipboardList, permission: "view_sales" },
  orders: { title: "Customer Orders", subtitle: "Optical orders from configuration to customer delivery.", icon: ClipboardList, permission: "view_orders" },
  laboratory: { title: "Laboratory Jobs", subtitle: "Lab order status, production tracking and quality control.", icon: FlaskConical, permission: "view_lab_jobs" },
  appointments: { title: "Appointments", subtitle: "Scheduled customer services and eye-care visits.", icon: CalendarDays, permission: "manage_appointments" },
  returns: { title: "Returns & Warranties", subtitle: "Returns, repairs, product exchanges and warranty claims.", icon: RotateCcw, permission: "manage_returns" },
  finance: { title: "Finance", subtitle: "Supplier balances and financial records.", icon: WalletCards, permission: "view_finances" },
  accounting: { title: "Accounting", subtitle: "Financial reporting and accounting foundations.", icon: Landmark, permission: "view_finances" },
  hr: { title: "Human Resources", subtitle: "Employee records and organization access.", icon: UsersRound, permission: "manage_employees" },
  reports: { title: "Reports & Analytics", subtitle: "Export records currently available to your account.", icon: BarChart3, permission: "view_reports" },
  budgets: { title: "Budgets", subtitle: "Planned budgets, actual spend, variance and approvals.", icon: BadgeDollarSign, permission: "view_budgets" },
  "targets-commissions": { title: "Targets & Commissions", subtitle: "Branch and employee sales targets, commissions and performance rewards.", icon: Target, permission: "view_targets_commissions" },
  "marketing-loyalty": { title: "Marketing & Loyalty", subtitle: "Campaigns, coupons, customer segments, offers and loyalty points.", icon: Megaphone, permission: "view_marketing_loyalty" },
  logistics: { title: "Logistics", subtitle: "Shipments, carriers, tracking, delivery and transport costs.", icon: Truck, permission: "view_logistics" },
  "audit-center": { title: "Audit Center", subtitle: "Review sensitive operations, approvals, financial changes and activity.", icon: ShieldAlert, permission: "view_audit_logs" },
  "workflow-center": { title: "Workflow Center", subtitle: "Configure approval rules, responsibilities, thresholds and sequences.", icon: Workflow, permission: "view_workflows" },
  "customer-support": { title: "Customer Support", subtitle: "Customer complaints, support tickets, resolution and satisfaction.", icon: Headset, permission: "view_customer_support" },
  insurance: { title: "Insurance Requests", subtitle: "Review and process customer insurance paperwork requests.", icon: ShieldCheck, permission: "view_insurance_requests" },
  notifications: { title: "Notifications", subtitle: "Important operational events and approvals.", icon: Bell, permission: "view_notifications" },
  users: { title: "Users & Roles", subtitle: "Employee access, roles and account approval requests.", icon: ShieldCheck, permission: "manage_roles" },
  "account-requests": { title: "Account Requests", subtitle: "Review requests and assign a role before inviting the employee.", icon: ShieldCheck, permission: "approve_account_requests" },
  settings: { title: "System Settings", subtitle: "Organization configuration and system administration.", icon: Settings, permission: "manage_company_settings" },
};

const dateLabel = (date: Date) => new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(date);
const money = (amount: unknown) => `${new Intl.NumberFormat("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(amount))} MAD`;
const productVariantLabel = (variant: { color: string | null; size: string | null; sph: Prisma.Decimal | null; cyl: Prisma.Decimal | null; axis: number | null; baseCurve: Prisma.Decimal | null; diameter: Prisma.Decimal | null }) =>
  [variant.color, variant.size, variant.sph ? `SPH ${variant.sph}` : "", variant.cyl ? `CYL ${variant.cyl}` : "", variant.axis ? `AXIS ${variant.axis}` : "", variant.baseCurve ? `BC ${variant.baseCurve}` : "", variant.diameter ? `DIA ${variant.diameter}` : ""].filter(Boolean).join(" ");

export default async function ModulePage({ params }: { params: Promise<{ module: string }> }) {
  const { module } = await params;
  const config = pages[module];
  if (!config) {
    await requirePermission("view_dashboard");
    return <div className="workspace"><div className="empty-state"><LocalizedText>This module is not available.</LocalizedText></div></div>;
  }

  const user = module === "insurance"
    ? await requireAnyPermission(["view_insurance_requests", "manage_insurance_requests"])
    : await requirePermission(config.permission);
  const prisma = getPrisma();
  let columns: string[] = [];
  let rows: string[][] = [];
  let posContent: React.ReactNode = null;
  let inventoryAdjustment: React.ReactNode = null;
  let branchDirectory: React.ReactNode = null;
  let operationsContent: React.ReactNode = null;
  let productCatalog: React.ReactNode = null;
  let productCreator: React.ReactNode = null;
  let productMasterManager: React.ReactNode = null;
  let supplierDirectory: React.ReactNode = null;
  let inventoryLifecycle: React.ReactNode = null;
  let opticalSalesContent: React.ReactNode = null;
  let customerContent: React.ReactNode = null;
  let financeContent: React.ReactNode = null;
  let accountingContent: React.ReactNode = null;
  let hrContent: React.ReactNode = null;
  let reportsContent: React.ReactNode = null;
  let usersContent: React.ReactNode = null;
  let insuranceRequestsContent: React.ReactNode = null;
  let emptyMessage = `No ${config.title.toLocaleLowerCase()} records have been created yet.`;

  if (module === "branches") {
    const [data, inventory, monthlySales] = await Promise.all([
      prisma.branch.findMany({
      where: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { id: { in: user.branchIds } } : {}) },
      include: {
        _count: { select: { employees: true, warehouses: true } },
        manager: { include: { user: { select: { fullName: true } } } },
      },
      orderBy: { name: "asc" },
      }),
      prisma.inventoryBalance.findMany({
        where: { branch: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { id: { in: user.branchIds } } : {}) } },
        select: { branchId: true, onHand: true, product: { select: { purchaseCost: true } }, variant: { select: { purchaseCost: true } } },
      }),
      prisma.sale.groupBy({
        by: ["branchId"],
        where: {
          organizationId: user.organizationId,
          createdAt: { gte: new Date(new Date().getFullYear(), new Date().getMonth(), 1) },
          ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}),
        },
        _sum: { total: true },
      }),
    ]);
    const inventoryByBranch = new Map<string, { units: number; value: number }>();
    for (const balance of inventory) {
      const current = inventoryByBranch.get(balance.branchId) ?? { units: 0, value: 0 };
      current.units += balance.onHand;
      current.value += balance.onHand * Number(balance.variant?.purchaseCost ?? balance.product.purchaseCost);
      inventoryByBranch.set(balance.branchId, current);
    }
    const salesByBranch = new Map(monthlySales.map((sale) => [sale.branchId, sale._sum.total?.toString() ?? "0"]));
    branchDirectory = <BranchDirectory branches={data.map((branch) => ({
      id: branch.id,
      name: branch.name,
      code: branch.code,
      city: branch.city,
      countryCode: branch.countryCode,
      address: branch.address,
      phone: branch.phone,
      status: branch.status,
      onboardingStatus: branch.onboardingStatus,
      currencyCode: branch.currencyCode,
      manager: branch.manager?.user?.fullName ?? "Not assigned",
      employees: branch._count.employees,
      warehouses: branch._count.warehouses,
      stockUnits: inventoryByBranch.get(branch.id)?.units ?? 0,
      inventoryValue: String(inventoryByBranch.get(branch.id)?.value ?? 0),
      monthSales: salesByBranch.get(branch.id) ?? "0",
    }))}/>;
  } else if (module === "products") {
    columns = ["SKU", "Product", "Category", "Brand", "Retail price", "Status"];
    const [data, categories, brands, options, suppliers, organization] = await Promise.all([
      prisma.product.findMany({
      where: { organizationId: user.organizationId },
      include: {
        category: { select: { name: true } },
        brand: { select: { name: true } },
        manufacturerOption: { select: { id: true, name: true } },
        supplier: { select: { name: true } },
        attributes: { include: { masterData: { select: { name: true } } } },
        components: { select: { role: true, componentProductId: true, costOverride: true, componentProduct: { select: { name: true, sku: true } } } },
        inventory: { where: { variantId: null, ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}) }, select: { onHand: true } },
        variants: {
          include: { inventory: { where: { ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}) }, select: { onHand: true } } },
          orderBy: { sku: "asc" },
        },
      },
      orderBy: { name: "asc" },
      }),
      prisma.productCategory.findMany({ where: { organizationId: user.organizationId }, select: { id: true, name: true, nameAr: true, nameFr: true, isActive: true }, orderBy: { name: "asc" }, take: 1000 }),
      prisma.brand.findMany({ where: { organizationId: user.organizationId }, select: { id: true, name: true, nameAr: true, nameFr: true, isActive: true }, orderBy: { name: "asc" }, take: 1000 }),
      prisma.productMasterData.findMany({ where: { organizationId: user.organizationId }, select: { id: true, kind: true, name: true, nameAr: true, nameFr: true, description: true, isActive: true }, orderBy: [{ kind: "asc" }, { name: "asc" }], take: 2000 }),
      prisma.supplier.findMany({ where: { organizationId: user.organizationId, status: "ACTIVE" }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
      prisma.organization.findUnique({ where: { id: user.organizationId }, select: { baseCurrencyCode: true } }),
    ]);
    if (!organization) throw new Error("Organization not found while loading product pricing.");
    rows = data.map((record) => [record.sku, record.name, record.category.name, record.brand?.name ?? "—", new Intl.NumberFormat("en", { style: "currency", currency: record.currencyCode }).format(Number(record.retailPrice)), record.status]);
    const canManageProducts = user.roles.includes("Super Administrator") || user.permissions.has("manage_products");
    const canManagePrices = user.roles.includes("Super Administrator") || user.permissions.has("manage_prices");
    if (canManageProducts) {
      productMasterManager = <ProductMasterManager records={[
        ...categories.map((record) => ({ ...record, target: "category" as const, kind: null, description: null })),
        ...brands.map((record) => ({ ...record, target: "brand" as const, kind: null, description: null })),
        ...options.map((record) => ({ ...record, target: "option" as const })),
      ]}/>;
    }
    if (canManageProducts && canManagePrices) {
      productCreator = <ProductCreator categories={categories} brands={brands} options={options} suppliers={suppliers} products={data.map((record) => ({ id: record.id, name: record.name, sku: record.sku, productType: record.productType }))} baseCurrencyCode={organization.baseCurrencyCode}/>;
    }
    productCatalog = <ProductCatalog
      canManage={canManageProducts}
      canManagePrices={canManagePrices}
      canViewCosts={user.roles.includes("Super Administrator") || user.permissions.has("manage_prices") || user.permissions.has("view_finances")}
      baseCurrencyCode={organization.baseCurrencyCode}
      categories={categories}
      brands={brands}
      options={options}
      suppliers={suppliers}
      products={data.map((record) => ({
        id: record.id,
        sku: record.sku,
        barcode: record.barcode,
        images: Array.isArray(record.images) ? record.images.filter((image): image is string => typeof image === "string") : [],
        name: record.name,
        nameAr: record.nameAr,
        nameFr: record.nameFr,
        category: record.category.name,
        categoryId: record.categoryId,
        brand: record.brand?.name ?? "Unbranded",
        brandId: record.brandId,
        manufacturerId: record.manufacturerMasterDataId,
        supplierId: record.supplierId,
        manufacturer: record.manufacturerOption?.name ?? record.manufacturer ?? "—",
        supplier: record.supplier?.name ?? "—",
        model: record.model,
        description: record.description,
        productType: record.productType,
        lensSourcingType: record.lensSourcingType,
        lensProcessingFee: record.lensProcessingFee?.toString() ?? null,
        lensProcessingCost: record.lensProcessingCost?.toString() ?? null,
        inventoryTracked: record.inventoryTracked,
        attributes: record.attributes.map((attribute) => ({
          key: attribute.key,
          textValue: attribute.textValue,
          numberValue: attribute.numberValue?.toString() ?? null,
          booleanValue: attribute.booleanValue,
          masterDataId: attribute.masterDataId,
          masterName: attribute.masterData?.name ?? null,
        })),
        retailPrice: record.retailPrice.toString(),
        purchaseCost: record.purchaseCost.toString(),
        currencyCode: record.currencyCode,
        wholesalePrice: record.wholesalePrice?.toString() ?? null,
        minimumPrice: record.minimumPrice?.toString() ?? null,
        taxRate: record.taxRate.toString(),
        status: record.status,
        onHand: record.inventory.reduce((sum, balance) => sum + balance.onHand, 0),
        componentFrameProductId: record.components.find((component) => component.role === "FRAME")?.componentProductId ?? "",
        componentFrameName: record.components.find((component) => component.role === "FRAME")?.componentProduct ? `${record.components.find((component) => component.role === "FRAME")?.componentProduct?.sku} · ${record.components.find((component) => component.role === "FRAME")?.componentProduct?.name}` : null,
        componentFrameCost: record.components.find((component) => component.role === "FRAME")?.costOverride?.toString() ?? "",
        componentLensCost: record.components.find((component) => component.role === "LENS")?.costOverride?.toString() ?? "",
        variants: record.variants.map((variant) => ({
          id: variant.id,
          sku: variant.sku,
          barcode: variant.barcode,
          color: variant.color,
          size: variant.size,
          sph: variant.sph?.toString() ?? null,
          cyl: variant.cyl?.toString() ?? null,
          axis: variant.axis,
          addPower: variant.addPower?.toString() ?? null,
          baseCurve: variant.baseCurve?.toString() ?? null,
          diameter: variant.diameter?.toString() ?? null,
          packQuantity: variant.packQuantity,
          lensEyeSide: variant.lensEyeSide,
          stockUnit: variant.stockUnit,
          unitsPerStockUnit: variant.unitsPerStockUnit,
          rightSph: variant.rightSph?.toString() ?? null,
          rightCyl: variant.rightCyl?.toString() ?? null,
          rightAxis: variant.rightAxis,
          rightAddPower: variant.rightAddPower?.toString() ?? null,
          leftSph: variant.leftSph?.toString() ?? null,
          leftCyl: variant.leftCyl?.toString() ?? null,
          leftAxis: variant.leftAxis,
          leftAddPower: variant.leftAddPower?.toString() ?? null,
          manufacturerParameters: variant.manufacturerParameters,
          status: variant.status,
          retailPrice: variant.retailPrice?.toString() ?? null,
          purchaseCost: variant.purchaseCost?.toString() ?? null,
          onHand: variant.inventory.reduce((sum, balance) => sum + balance.onHand, 0),
        })),
      }))}
    />;
  } else if (module === "customers") {
    const branchIds = user.branchIds;
    const canViewMedical = user.roles.includes("Super Administrator") || user.permissions.has("view_prescriptions");
    const canViewInsuranceRequests = user.roles.includes("Super Administrator") || user.permissions.has("view_insurance_requests") || user.permissions.has("manage_insurance_requests");
    const canCreateInsuranceRequests = user.roles.includes("Super Administrator") || user.permissions.has("create_insurance_requests");
    const canManageInsuranceRequests = user.roles.includes("Super Administrator") || user.permissions.has("manage_insurance_requests");
    const customerScope = user.scopeAllBranches ? {} : { OR: [
      { registeredBranchId: { in: branchIds } },
      { sales: { some: { branchId: { in: branchIds } } } },
      { opticalOrders: { some: { branchId: { in: branchIds } } } },
      { appointments: { some: { branchId: { in: branchIds } } } },
      { returns: { some: { branchId: { in: branchIds } } } },
      { insuranceRequests: { some: { branchId: { in: branchIds } } } },
      { prescriptions: { some: { branchId: { in: branchIds } } } },
    ] };
    const scopedRecordBranch = user.scopeAllBranches ? {} : { branchId: { in: branchIds } };
    const [data, salesSummary, saleKeys, returnSummary, insuranceCompanyRecords] = await Promise.all([
      prisma.customer.findMany({
        where: { organizationId: user.organizationId, ...customerScope },
        include: {
          registeredBranch: { select: { name: true } },
          assignedEmployee: { include: { user: { select: { fullName: true } } } },
          timelineEvents: {
            where: { ...scopedRecordBranch, ...(!canViewMedical ? { NOT: { type: "PRESCRIPTION" } } : {}) },
            orderBy: { createdAt: "desc" },
            take: 25,
            select: { id: true, type: true, title: true, description: true, createdAt: true },
          },
          ...(canViewMedical ? { prescriptions: { where: scopedRecordBranch, select: { id: true, date: true }, orderBy: { date: "desc" }, take: 20 } } : {}),
          sales: {
            where: { organizationId: user.organizationId, ...scopedRecordBranch },
            include: {
              branch: { select: { name: true } },
              items: { include: { product: { select: { sku: true, name: true } }, variant: { select: { sku: true } } } },
            },
            orderBy: { createdAt: "desc" },
            take: 30,
          },
        },
        orderBy: { createdAt: "desc" },
        take: 200,
      }),
      prisma.sale.groupBy({
        by: ["customerId"],
        where: { organizationId: user.organizationId, customerId: { not: null }, ...scopedRecordBranch },
        _count: { _all: true },
        _sum: { total: true },
        _max: { createdAt: true },
      }),
      prisma.sale.findMany({
        where: { organizationId: user.organizationId, customerId: { not: null }, ...scopedRecordBranch },
        select: { id: true, customerId: true },
      }),
      prisma.customerReturn.groupBy({
        by: ["customerId"],
        where: { organizationId: user.organizationId, ...scopedRecordBranch, status: { notIn: ["REJECTED", "CANCELLED"] } },
        _count: { _all: true },
      }),
      canCreateInsuranceRequests ? prisma.insuranceClaimRequest.findMany({
        where: { organizationId: user.organizationId, ...scopedRecordBranch },
        select: { insurerName: true },
        distinct: ["insurerName"],
        orderBy: { insurerName: "asc" },
      }) : Promise.resolve([]),
    ]);
    const insuranceRequests = canViewInsuranceRequests && data.length ? await prisma.insuranceClaimRequest.findMany({
      where: {
        organizationId: user.organizationId,
        customerId: { in: data.map(({ id }) => id) },
        ...scopedRecordBranch,
      },
      include: {
        sale: {
          include: {
            branch: { select: { name: true } },
            items: { include: { product: { select: { sku: true, name: true } }, variant: { select: { sku: true } } } },
          },
        },
      },
      orderBy: { requestedAt: "desc" },
      take: 2000,
    }) : [];
    const insuranceRequestsByCustomer = new Map<string, typeof insuranceRequests>();
    for (const request of insuranceRequests) {
      const customerRequests = insuranceRequestsByCustomer.get(request.customerId) ?? [];
      if (customerRequests.length < 10) customerRequests.push(request);
      insuranceRequestsByCustomer.set(request.customerId, customerRequests);
    }
    const paymentSummary = saleKeys.length ? await prisma.salePayment.groupBy({
      by: ["saleId"],
      where: { saleId: { in: saleKeys.map((sale) => sale.id) } },
      _sum: { amount: true },
    }) : [];
    const paymentByCustomer = new Map<string, number>();
    const customerBySale = new Map(saleKeys.map((sale) => [sale.id, sale.customerId]).filter((entry): entry is [string, string] => Boolean(entry[1])));
    for (const payment of paymentSummary) {
      const customerId = customerBySale.get(payment.saleId);
      if (customerId) paymentByCustomer.set(customerId, (paymentByCustomer.get(customerId) ?? 0) + Number(payment._sum.amount ?? 0));
    }
    const summaryByCustomer = new Map(salesSummary.filter((summary) => summary.customerId).map((summary) => [summary.customerId!, summary]));
    const returnsByCustomer = new Map(returnSummary.map((summary) => [summary.customerId, summary._count._all]));
    const insuranceCompanies = [...new Set(insuranceCompanyRecords.map(({ insurerName }) => insurerName.trim()).filter(Boolean))]
      .sort((left, right) => left.localeCompare(right));
    customerContent = <CustomerWorkspace
      canEdit={user.roles.includes("Super Administrator") || user.permissions.has("edit_customers")}
      canViewInsuranceRequests={canViewInsuranceRequests}
      canCreateInsuranceRequests={canCreateInsuranceRequests}
      canManageInsuranceRequests={canManageInsuranceRequests}
      insuranceCompanies={insuranceCompanies}
      customers={data.map((customer) => {
      const summary = summaryByCustomer.get(customer.id);
      const saleTotal = Number(summary?._sum.total ?? 0);
      return {
        id: customer.id,
        customerNumber: customer.customerNumber,
        fullName: customer.fullName,
        phone: customer.phone,
        email: customer.email,
        address: customer.address,
        countryCode: customer.countryCode,
        city: customer.city,
        dateOfBirth: customer.dateOfBirth?.toISOString() ?? null,
        preferredLanguage: customer.preferredLanguage,
        notes: customer.notes,
        createdAt: customer.createdAt.toISOString(),
        registeredBranch: customer.registeredBranch?.name ?? null,
        assignedEmployee: customer.assignedEmployee?.user?.fullName ?? null,
        saleCount: summary?._count._all ?? 0,
        purchaseTotal: String(saleTotal),
        paidTotal: String(paymentByCustomer.get(customer.id) ?? 0),
        averageInvoice: String(summary?._count._all ? saleTotal / summary._count._all : 0),
        outstanding: String(Math.max(0, saleTotal - (paymentByCustomer.get(customer.id) ?? 0))),
        lastPurchase: summary?._max.createdAt?.toISOString() ?? null,
        returnCount: returnsByCustomer.get(customer.id) ?? 0,
        loyaltyPoints: customer.loyaltyPoints,
        timeline: [
          ...customer.timelineEvents.map((event) => ({ ...event, createdAt: event.createdAt.toISOString() })),
          ...customer.sales.filter((sale) => !customer.timelineEvents.some((event) => event.type === "SALE" && event.title.includes(sale.number))).map((sale) => ({
            id: `sale-${sale.id}`,
            type: "SALE",
            title: `Purchase ${sale.number}`,
            description: `${sale.items.length} line item${sale.items.length === 1 ? "" : "s"} · ${sale.total.toString()} MAD.`,
            createdAt: sale.createdAt.toISOString(),
          })),
          ...("prescriptions" in customer ? customer.prescriptions.map((prescription) => ({
            id: `prescription-${prescription.id}`,
            type: "PRESCRIPTION",
            title: "Prescription recorded",
            description: `Prescription dated ${dateLabel(prescription.date)}.`,
            createdAt: prescription.date.toISOString(),
          })) : []),
        ].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 40),
        sales: customer.sales.map((sale) => ({ id: sale.id, number: sale.number, createdAt: sale.createdAt.toISOString(), total: sale.total.toString(), branch: sale.branch.name })),
        claims: (insuranceRequestsByCustomer.get(customer.id) ?? []).map((claim) => ({
          id: claim.id,
          number: claim.number,
          insurerName: claim.insurerName,
          policyNumber: claim.policyNumber,
          memberNumber: claim.memberNumber,
          status: claim.status,
          claimReference: claim.claimReference,
          notes: claim.notes,
          createdAt: claim.requestedAt.toISOString(),
          sale: {
            number: claim.sale.number,
            total: claim.sale.total.toString(),
            createdAt: claim.sale.createdAt.toISOString(),
            branch: claim.sale.branch.name,
            items: claim.sale.items.map((item) => ({
              description: `${item.variant?.sku ?? item.product.sku} · ${item.product.name}`,
              quantity: item.quantity,
              total: (Number(item.unitPrice) * item.quantity + Number(item.taxAmount)).toFixed(2),
            })),
          },
        })),
      };
    })}/>;
  } else if (module === "insurance") {
    const requests = await prisma.insuranceClaimRequest.findMany({
      where: {
        organizationId: user.organizationId,
        ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}),
      },
      include: {
        branch: { select: { name: true } },
        customer: { select: { id: true, customerNumber: true, fullName: true, phone: true, email: true } },
        sale: { select: { id: true, number: true, total: true, balanceAmount: true, status: true, createdAt: true } },
        createdBy: { select: { fullName: true, email: true } },
      },
      orderBy: [{ status: "asc" }, { requestedAt: "asc" }],
      take: 500,
    });
    insuranceRequestsContent = <InsuranceRequestsWorkspace
      canManage={user.roles.includes("Super Administrator") || user.permissions.has("manage_insurance_requests")}
      canViewCustomers={user.roles.includes("Super Administrator") || user.permissions.has("view_customers")}
      canViewSales={user.roles.includes("Super Administrator") || user.permissions.has("view_sales")}
      requests={requests.map((request) => ({
        id: request.id,
        number: request.number,
        insurerName: request.insurerName,
        policyNumber: request.policyNumber,
        memberNumber: request.memberNumber,
        claimReference: request.claimReference,
        status: request.status,
        notes: request.notes,
        requestedAt: request.requestedAt.toISOString(),
        completedAt: request.completedAt?.toISOString() ?? null,
        branch: request.branch.name,
        customer: { ...request.customer },
        sale: {
          ...request.sale,
          total: request.sale.total.toString(),
          balanceAmount: request.sale.balanceAmount.toString(),
          createdAt: request.sale.createdAt.toISOString(),
        },
        createdBy: request.createdBy.fullName,
      }))}
    />;
  } else if (module === "prescriptions") {
    const branchFilter = user.scopeAllBranches ? {} : { branchId: { in: user.branchIds } };
    const customerScope = user.scopeAllBranches ? {} : { OR: [
      { registeredBranchId: { in: user.branchIds } },
      { sales: { some: { branchId: { in: user.branchIds } } } },
    ] };
    const [prescriptions, branches, customers] = await Promise.all([
      prisma.customerPrescription.findMany({
        where: { customer: { organizationId: user.organizationId }, ...branchFilter },
        include: {
          customer: { select: { id: true, fullName: true, customerNumber: true } },
          branch: { select: { name: true } },
          revisions: { include: { changedBy: { select: { fullName: true } } }, orderBy: { createdAt: "desc" }, take: 10 },
        },
        orderBy: { date: "desc" },
        take: 300,
      }),
      prisma.branch.findMany({ where: { organizationId: user.organizationId, status: "ACTIVE", ...(!user.scopeAllBranches ? { id: { in: user.branchIds } } : {}) }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
      prisma.customer.findMany({ where: { organizationId: user.organizationId, status: "ACTIVE", ...customerScope }, select: { id: true, fullName: true, customerNumber: true }, orderBy: { fullName: "asc" }, take: 500 }),
    ]);
    if (prescriptions.length) {
      await prisma.prescriptionAccessLog.createMany({ data: prescriptions.map((prescription) => ({ prescriptionId: prescription.id, actorId: user.id, action: "VIEWED" })) });
    }
    const eyeValues = (value: Prisma.JsonValue) => {
      const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
      const get = (key: string) => {
        const field = (source as Record<string, Prisma.JsonValue>)[key];
        return field === null || field === undefined ? "" : String(field);
      };
      return { sph: get("sph"), cyl: get("cyl"), axis: get("axis"), add: get("add"), pd: get("pd"), nearPd: get("nearPd"), prism: get("prism"), base: get("base") };
    };
    opticalSalesContent = <PrescriptionWorkspace
      canEdit={user.roles.includes("Super Administrator") || user.permissions.has("edit_customers")}
      customers={customers.map((customer) => ({ id: customer.id, label: `${customer.customerNumber} · ${customer.fullName}` }))}
      branches={branches.map((branch) => ({ id: branch.id, label: branch.name }))}
      prescriptions={prescriptions.map((prescription) => ({
        id: prescription.id,
        customerId: prescription.customerId,
        customerName: prescription.customer.fullName,
        customerNumber: prescription.customer.customerNumber,
        branchName: prescription.branch?.name ?? "Unassigned branch",
        date: prescription.date.toISOString(),
        expiresAt: prescription.expiresAt?.toISOString() ?? null,
        nextExamAt: prescription.nextExamAt?.toISOString() ?? null,
        doctorName: prescription.doctorName,
        pd: prescription.pd?.toString() ?? null,
        attachmentUrl: prescription.attachmentUrl,
        notes: prescription.notes,
        status: prescription.status,
        od: eyeValues(prescription.od),
        os: eyeValues(prescription.os),
        revisions: prescription.revisions.map((revision) => {
          const snapshot = revision.snapshot && typeof revision.snapshot === "object" && !Array.isArray(revision.snapshot) ? revision.snapshot : {};
          const date = snapshot.date;
          const pd = snapshot.pd;
          return {
            id: revision.id,
            reason: revision.reason,
            createdAt: revision.createdAt.toISOString(),
            changedBy: revision.changedBy.fullName,
            date: typeof date === "string" ? date : null,
            pd: typeof pd === "string" ? pd : null,
            od: eyeValues(snapshot.od ?? {}),
            os: eyeValues(snapshot.os ?? {}),
          };
        }),
      }))}
    />;
  } else if (module === "suppliers") {
    columns = ["Supplier", "Country", "Email", "Phone", "Balance", "Status"];
    const [data, orderSummaries, invoices] = await Promise.all([
      prisma.supplier.findMany({ where: { organizationId: user.organizationId }, orderBy: { name: "asc" }, take: 500 }),
      prisma.purchaseOrder.groupBy({
        by: ["supplierId", "status"],
        where: { organizationId: user.organizationId, status: { not: "CANCELLED" }, ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}) },
        _sum: { total: true },
        _count: { _all: true },
        _max: { createdAt: true },
      }),
      prisma.supplierInvoice.findMany({
        where: { organizationId: user.organizationId, status: { not: "VOID" }, ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}) },
        select: { id: true, supplierId: true, supplierInvoiceNumber: true, total: true, paidAmount: true, status: true, dueAt: true },
        orderBy: { issuedAt: "desc" },
        take: 500,
      }),
    ]);
    rows = data.map((record) => [record.name, record.countryCode, record.email ?? "—", record.phone ?? "—", money(record.balance), record.status]);
    const summaryBySupplier = new Map<string, { total: number; orders: number; openOrders: number; lastPurchase: Date | null }>();
    for (const summary of orderSummaries) {
      const current = summaryBySupplier.get(summary.supplierId) ?? { total: 0, orders: 0, openOrders: 0, lastPurchase: null };
      current.total += Number(summary._sum.total ?? 0);
      current.orders += summary._count._all;
      if (summary.status !== "RECEIVED" && summary.status !== "CANCELLED") current.openOrders += summary._count._all;
      if (summary._max.createdAt && (!current.lastPurchase || summary._max.createdAt > current.lastPurchase)) current.lastPurchase = summary._max.createdAt;
      summaryBySupplier.set(summary.supplierId, current);
    }
    supplierDirectory = <SupplierDirectory invoices={invoices.map((invoice) => ({
      id: invoice.id,
      supplierId: invoice.supplierId,
      number: invoice.supplierInvoiceNumber,
      total: invoice.total.toString(),
      paidAmount: invoice.paidAmount.toString(),
      status: invoice.status,
      dueAt: invoice.dueAt?.toISOString() ?? null,
    }))} suppliers={data.map((supplier) => {
      const summary = summaryBySupplier.get(supplier.id);
      return {
        id: supplier.id,
        name: supplier.name,
        legalName: supplier.legalName,
        countryCode: supplier.countryCode,
        city: supplier.city,
        contactName: supplier.contactName,
        phone: supplier.phone,
        email: supplier.email,
        website: supplier.website,
        currencyCode: supplier.currencyCode,
        paymentTermsDays: supplier.paymentTermsDays,
        leadTimeDays: supplier.leadTimeDays,
        balance: supplier.balance.toString(),
        status: supplier.status,
        qualityRating: supplier.qualityRating,
        deliveryRating: supplier.deliveryRating,
        priceRating: supplier.priceRating,
        purchaseTotal: String(summary?.total ?? 0),
        orderCount: summary?.orders ?? 0,
        openOrders: summary?.openOrders ?? 0,
        lastPurchase: summary?.lastPurchase?.toISOString() ?? null,
      };
    })}/>;
  } else if (module === "warehouses") {
    const [warehouses, branches, locationData, stockData] = await Promise.all([
      prisma.warehouse.findMany({
        where: { branch: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { id: { in: user.branchIds } } : {}) } },
        include: { branch: { select: { name: true, city: true } }, _count: { select: { inventory: true } } },
        orderBy: [{ branch: { name: "asc" } }, { code: "asc" }],
        take: 1000,
      }),
      prisma.branch.findMany({
        where: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { id: { in: user.branchIds } } : {}) },
        select: { id: true, name: true, city: true },
        orderBy: { name: "asc" },
      }),
      prisma.warehouseLocation.findMany({
        where: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}) },
        orderBy: [{ branchId: "asc" }, { warehouseId: "asc" }, { code: "asc" }],
        take: 2000,
      }),
      prisma.inventoryBalance.findMany({
        where: { branch: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { id: { in: user.branchIds } } : {}) } },
        include: { branch: { select: { name: true } }, warehouse: { select: { name: true } }, product: { select: { name: true, sku: true } }, variant: { select: { sku: true } } },
        orderBy: [{ branch: { name: "asc" } }, { product: { name: "asc" } }],
        take: 3000,
      }),
    ]);
    const warehouseNameById = new Map(warehouses.map((warehouse) => [warehouse.id, warehouse.name]));
    const locationIds = locationData.map((location) => location.id);
    const inventoryIds = stockData.map((stock) => stock.id);
    const [locationBalances, locationTotals, stockLocationTotals, movementData] = await Promise.all([
      locationIds.length ? prisma.inventoryLocationBalance.findMany({ where: { locationId: { in: locationIds } }, select: { locationId: true, inventoryBalanceId: true, quantity: true }, take: 10000 }) : Promise.resolve([]),
      locationIds.length ? prisma.inventoryLocationBalance.groupBy({ by: ["locationId"], where: { locationId: { in: locationIds } }, _sum: { quantity: true } }) : Promise.resolve([]),
      inventoryIds.length ? prisma.inventoryLocationBalance.groupBy({ by: ["inventoryBalanceId"], where: { inventoryBalanceId: { in: inventoryIds } }, _sum: { quantity: true } }) : Promise.resolve([]),
      prisma.warehouseLocationMovement.findMany({
        where: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}) },
        orderBy: { createdAt: "desc" }, take: 300,
      }),
    ]);
    const locationUseById = new Map(locationTotals.map((entry) => [entry.locationId, entry._sum.quantity ?? 0]));
    const allocatedByStockId = new Map(stockLocationTotals.map((entry) => [entry.inventoryBalanceId, entry._sum.quantity ?? 0]));
    const movementStockIds = [...new Set(movementData.map((movement) => movement.inventoryBalanceId))];
    const [movementStocks, movementActors] = await Promise.all([
      movementStockIds.length ? prisma.inventoryBalance.findMany({
        where: { id: { in: movementStockIds }, branch: { organizationId: user.organizationId } },
        include: { product: { select: { sku: true } }, variant: { select: { sku: true } } },
      }) : Promise.resolve([]),
      movementData.length ? prisma.user.findMany({
        where: { id: { in: [...new Set(movementData.map((movement) => movement.actorId))] }, organizationId: user.organizationId },
        select: { id: true, fullName: true },
      }) : Promise.resolve([]),
    ]);
    const movementSkuByBalanceId = new Map(movementStocks.map((balance) => [balance.id, balance.variant?.sku ?? balance.product.sku]));
    const movementActorById = new Map(movementActors.map((actor) => [actor.id, actor.fullName]));
    const locationNameById = new Map(locationData.map((location) => [location.id, location.code]));
    operationsContent = <><WarehouseWorkspace
      warehouses={warehouses.map((item) => ({
        id: item.id,
        code: item.code,
        name: item.name,
        address: item.address,
        status: item.status,
        branchName: item.branch.name,
        branchCity: item.branch.city,
        balanceCount: item._count.inventory,
      }))}
      branches={branches}
      canManage={user.roles.includes("Super Administrator") || user.permissions.has("manage_warehouses") || user.permissions.has("manage_branches")}
    />
    <WarehouseLocationWorkspace
      branches={branches.map(({ id, name }) => ({ id, name }))}
      warehouses={warehouses.map((item) => ({ id: item.id, branchId: item.branchId, name: item.name }))}
      locations={locationData.map((item) => ({
        id: item.id, branchId: item.branchId, warehouseId: item.warehouseId,
        warehouse: warehouseNameById.get(item.warehouseId) ?? "Warehouse",
        code: item.code, name: item.name, kind: item.kind, capacityUnits: item.capacityUnits,
        usedUnits: locationUseById.get(item.id) ?? 0, isActive: item.isActive,
      }))}
      stocks={stockData.map((item) => ({
        id: item.id, branchId: item.branchId, warehouseId: item.warehouseId,
        label: `${item.product.name}${item.variant?.sku ? ` · ${item.variant.sku}` : ""}`,
        sku: item.variant?.sku ?? item.product.sku, onHand: item.onHand,
        allocated: allocatedByStockId.get(item.id) ?? 0,
      }))}
      locationStocks={locationBalances}
      movements={movementData.map((movement) => ({
        id: movement.id, type: movement.type, sku: movementSkuByBalanceId.get(movement.inventoryBalanceId) ?? "Inventory",
        quantity: movement.quantity, from: movement.fromLocationId ? locationNameById.get(movement.fromLocationId) ?? "Location" : "Unallocated stock",
        to: movement.toLocationId ? locationNameById.get(movement.toLocationId) ?? "Location" : "Unallocated stock",
        actor: movementActorById.get(movement.actorId) ?? "User", reason: movement.reason ?? "",
        createdAt: movement.createdAt.toISOString(),
      }))}
      canManage={user.roles.includes("Super Administrator") || user.permissions.has("manage_warehouses")}
    /></>;
  } else if (module === "inventory") {
    columns = ["SKU", "Product", "Branch / warehouse", "On hand", "Reserved", "Available", "Reorder at"];
    const data = await prisma.inventoryBalance.findMany({
      where: { branch: { organizationId: user.organizationId }, ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}) },
      include: { branch: { select: { name: true } }, warehouse: { select: { name: true } }, product: { select: { name: true, sku: true } }, variant: { select: { sku: true, color: true, size: true } } },
      orderBy: [{ branch: { name: "asc" } }, { product: { name: "asc" } }, { warehouse: { name: "asc" } }],
      take: 500,
    });
    rows = data.map((record) => [
      record.variant?.sku ?? record.product.sku,
      `${record.product.name}${record.variant ? ` · ${[record.variant.color, record.variant.size].filter(Boolean).join(" ") || record.variant.sku}` : ""}`,
      `${record.branch.name} · ${record.warehouse.name}`,
      String(record.onHand), String(record.reserved), String(record.onHand - record.reserved), String(record.reorderAt),
    ]);
    emptyMessage = "No inventory balances exist yet. Receive stock or enter an opening balance to start tracking.";
    if (user.roles.includes("Super Administrator") || user.permissions.has("manage_inventory")) {
      const branchScope = user.scopeAllBranches ? {} : { id: { in: user.branchIds } };
      const [branches, openingStockBranches, products] = await Promise.all([
        prisma.branch.findMany({ where: { organizationId: user.organizationId, status: "ACTIVE", ...branchScope }, select: { id: true, name: true, warehouses: { where: { status: "ACTIVE" }, select: { id: true, name: true }, orderBy: { code: "asc" } } }, orderBy: { name: "asc" } }),
        prisma.branch.findMany({
          where: {
            organizationId: user.organizationId,
            ...branchScope,
            OR: [
              { status: "ACTIVE" },
              {
                status: "INACTIVE",
                onboardingStatus: { in: [BranchOnboardingStatus.DRAFT, BranchOnboardingStatus.SETUP_IN_PROGRESS] },
              },
            ],
          },
          select: { id: true, name: true, warehouses: { where: { status: "ACTIVE" }, select: { id: true, name: true }, orderBy: { code: "asc" } } },
          orderBy: { name: "asc" },
        }),
        prisma.product.findMany({ where: { organizationId: user.organizationId, status: "ACTIVE" }, select: { id: true, sku: true, name: true, variants: { where: { status: "ACTIVE" }, select: { id: true, sku: true, color: true, size: true }, orderBy: { sku: "asc" } } }, orderBy: { name: "asc" }, take: 500 }),
      ]);
      inventoryAdjustment = <InventoryAdjustmentPanel branches={openingStockBranches.map(({ id, name, warehouses }) => ({ id, label: name, warehouses: warehouses.map(({ id: warehouseId, name: warehouseName }) => ({ id: warehouseId, label: warehouseName })) }))} products={products.map(({ id, sku, name, variants }) => ({ id, label: `${sku} · ${name}`, variants: variants.map((variant) => ({ id: variant.id, label: `${variant.sku} · ${variant.color ?? ""} ${variant.size ?? ""}`.trim() })) }))}/>;
      const [counts, batches] = await Promise.all([
        prisma.inventoryCount.findMany({
          where: { organizationId: user.organizationId, status: "DRAFT", ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}) },
          include: { branch: { select: { name: true } }, warehouse: { select: { name: true } }, items: { include: { inventoryBalance: { include: { product: { select: { sku: true, name: true } }, variant: { select: { sku: true, color: true, size: true } } } } } } },
          orderBy: { startedAt: "desc" },
          take: 10,
        }),
        prisma.inventoryBatch.findMany({
          where: { organizationId: user.organizationId, status: "ACTIVE", quantityRemaining: { gt: 0 }, expiryDate: { not: null }, branch: { ...(user.scopeAllBranches ? {} : { id: { in: user.branchIds } }) } },
          include: { branch: { select: { name: true } }, warehouse: { select: { name: true } }, product: { select: { sku: true, name: true } }, variant: { select: { sku: true } } },
          orderBy: [{ expiryDate: "asc" }, { receivedAt: "asc" }],
          take: 200,
        }),
      ]);
      inventoryLifecycle = <InventoryLifecycleWorkspace
        branches={branches.map(({ id, name, warehouses }) => ({ id, label: name, warehouses: warehouses.map(({ id: warehouseId, name: warehouseName }) => ({ id: warehouseId, label: warehouseName })) }))}
        counts={counts.map((count) => ({
          id: count.id,
          number: count.number,
          startedAt: count.startedAt.toISOString(),
          branchName: count.branch.name,
          warehouseName: count.warehouse.name,
          items: count.items.map((item) => ({
            id: item.id,
            expectedQuantity: item.expectedQuantity,
            countedQuantity: item.countedQuantity,
            sku: item.inventoryBalance.variant?.sku ?? item.inventoryBalance.product.sku,
            name: item.inventoryBalance.product.name,
          })),
        }))}
        batches={batches.map((batch) => ({
          id: batch.id,
          lotNumber: batch.lotNumber,
          expiryDate: batch.expiryDate!.toISOString(),
          quantityRemaining: batch.quantityRemaining,
          branchName: batch.branch.name,
          warehouseName: batch.warehouse.name,
          sku: batch.variant?.sku ?? batch.product.sku,
          productName: batch.product.name,
        }))}
      />;
    }
  } else if (module === "transfers") {
    const branchFilter = user.scopeAllBranches ? {} : { id: { in: user.branchIds } };
    const [branches, products, transfers] = await Promise.all([
      prisma.branch.findMany({ where: { organizationId: user.organizationId, status: "ACTIVE", ...branchFilter }, select: { id: true, name: true, city: true }, orderBy: { name: "asc" } }),
      prisma.product.findMany({
        where: { organizationId: user.organizationId, status: "ACTIVE" },
        select: { id: true, sku: true, name: true, variants: { where: { status: "ACTIVE" }, select: { id: true, sku: true, color: true, size: true }, orderBy: { sku: "asc" } } },
        orderBy: { name: "asc" }, take: 500,
      }),
      prisma.stockTransfer.findMany({
        where: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { OR: [{ sourceBranchId: { in: user.branchIds } }, { destinationBranchId: { in: user.branchIds } }] } : {}) },
        include: { sourceBranch: { select: { id: true, name: true, city: true } }, destinationBranch: { select: { id: true, name: true, city: true } }, items: { include: { product: { select: { id: true, sku: true, name: true } }, variant: { select: { sku: true } } } } },
        orderBy: { requestedAt: "desc" }, take: 100,
      }),
    ]);
    const requesterIds = [...new Set(transfers.map((transfer) => transfer.requestedBy))];
    const requesters = requesterIds.length ? await prisma.user.findMany({ where: { id: { in: requesterIds } }, select: { id: true, fullName: true } }) : [];
    const requesterNames = new Map(requesters.map((requester) => [requester.id, requester.fullName]));
    operationsContent = <StockTransferWorkspace branches={branches} products={products.flatMap((product) => [
      { id: product.id, sku: product.sku, name: product.name },
      ...product.variants.map((variant) => ({ id: product.id, variantId: variant.id, sku: variant.sku, name: `${product.name}${variant.color || variant.size ? ` · ${[variant.color, variant.size].filter(Boolean).join(" ")}` : ""}` })),
    ])} canApprove={user.roles.includes("Super Administrator") || user.permissions.has("approve_stock_transfers")} transfers={transfers.map((transfer) => ({
      ...transfer,
      requestedAt: transfer.requestedAt.toISOString(),
      expectedAt: transfer.expectedAt?.toISOString() ?? null,
      requestedByName: requesterNames.get(transfer.requestedBy) ?? "Former user",
    }))}/>;
  } else if (module === "purchasing") {
    const branchFilter = user.scopeAllBranches ? {} : { id: { in: user.branchIds } };
    const canViewLensDetails = user.roles.includes("Super Administrator") || user.permissions.has("view_prescriptions");
    const [branches, suppliers, products, orders, lensRequirements, organization] = await Promise.all([
      prisma.branch.findMany({ where: { organizationId: user.organizationId, status: "ACTIVE", ...branchFilter }, select: { id: true, name: true, city: true }, orderBy: { name: "asc" } }),
      prisma.supplier.findMany({ where: { organizationId: user.organizationId, status: "ACTIVE" }, select: { id: true, name: true, currencyCode: true }, orderBy: { name: "asc" }, take: 300 }),
      prisma.product.findMany({ where: { organizationId: user.organizationId, status: "ACTIVE" }, select: { id: true, sku: true, name: true, purchaseCost: true, taxRate: true }, orderBy: { name: "asc" }, take: 500 }),
      prisma.purchaseOrder.findMany({
        where: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}) },
        include: {
          supplier: { select: { id: true, name: true, currencyCode: true } },
          branch: { select: { id: true, name: true, city: true } },
          items: { include: { product: { select: { id: true, sku: true, name: true, purchaseCost: true, taxRate: true } } } },
          lensProcurementRequirements: { select: { id: true } },
        },
        orderBy: { createdAt: "desc" }, take: 100,
      }),
      canViewLensDetails
        ? prisma.lensProcurementRequirement.findMany({
          where: {
            organizationId: user.organizationId,
            status: { not: "CANCELLED" },
            opticalOrder: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}) },
          },
          include: {
            product: { select: { sku: true, name: true } },
            supplier: { select: { name: true, currencyCode: true } },
            purchaseOrder: { select: { number: true, status: true } },
            opticalOrder: {
              select: {
                id: true,
                number: true,
                branchId: true,
                prescriptionId: true,
                lensOrderDetails: true,
                customer: { select: { fullName: true } },
                branch: { select: { name: true } },
              },
            },
          },
          orderBy: { createdAt: "desc" },
          take: 200,
        })
        : Promise.resolve([]),
      prisma.organization.findUnique({ where: { id: user.organizationId }, select: { baseCurrencyCode: true } }),
    ]);
    if (!organization) throw new Error("Organization not found while loading purchasing.");
    if (canViewLensDetails && lensRequirements.length) {
      const prescriptionIds = [...new Set(lensRequirements.flatMap((requirement) => requirement.opticalOrder.prescriptionId ? [requirement.opticalOrder.prescriptionId] : []))];
      if (prescriptionIds.length) {
        await prisma.prescriptionAccessLog.createMany({
          data: prescriptionIds.map((prescriptionId) => ({ prescriptionId, actorId: user.id, action: "LENS_PROCUREMENT_VIEWED" })),
        });
      }
    }
    operationsContent = <PurchaseOrderWorkspace
      branches={branches}
      suppliers={suppliers}
      products={products.map((product) => ({ ...product, purchaseCost: product.purchaseCost.toString(), taxRate: product.taxRate.toString() }))}
      canApprove={user.roles.includes("Super Administrator") || user.permissions.has("approve_purchase_orders")}
      orders={orders.map((order) => ({
        ...order,
        isLensProcurement: order.lensProcurementRequirements.length > 0,
        total: order.total.toString(),
        expectedAt: order.expectedAt?.toISOString() ?? null,
        createdAt: order.createdAt.toISOString(),
        items: order.items.map((item) => ({
          ...item,
          unitCost: item.unitCost.toString(),
          taxRate: item.taxRate.toString(),
          product: { ...item.product, purchaseCost: item.product.purchaseCost.toString(), taxRate: item.product.taxRate.toString() },
        })),
      }))}
    />;
    if (canViewLensDetails && lensRequirements.length) {
      const readRecord = (value: Prisma.JsonValue | null | undefined): Prisma.JsonObject | null =>
        value !== null && value !== undefined && typeof value === "object" && !Array.isArray(value) ? value : null;
      const readString = (record: Prisma.JsonObject | null, key: string) => {
        const value = record?.[key];
        return value === null || value === undefined ? "" : String(value);
      };
      operationsContent = <>
        {operationsContent}
        <LensProcurementWorkspace
          requirements={lensRequirements.map((requirement) => {
            const details = readRecord(requirement.opticalOrder.lensOrderDetails);
            const eye = readRecord(details?.[requirement.eye === "RIGHT" ? "right" : "left"]);
            const family = readRecord(details?.family);
            const verification = readRecord(requirement.verifiedSpecifications);
            const mismatches = verification?.mismatches;
            const specifications = family?.specifications;
            return {
              id: requirement.id,
              orderNumber: requirement.opticalOrder.number,
              customerName: requirement.opticalOrder.customer.fullName,
              branchName: requirement.opticalOrder.branch.name,
              eye: requirement.eye,
              productSku: requirement.product.sku,
              productName: requirement.product.name,
              manufacturer: readString(family, "manufacturer"),
              supplierName: requirement.supplier.name,
              currencyCode: requirement.supplier.currencyCode,
              baseCurrencyCode: organization.baseCurrencyCode,
              status: requirement.status,
              expectedCost: requirement.expectedCost.toString(),
              quotedCost: requirement.quotedCost?.toString() ?? null,
              quotedExchangeRate: requirement.quotedExchangeRate?.toString() ?? "1",
              quotedIncludesProcessing: requirement.quotedIncludesProcessing,
              quoteSubmittedById: requirement.quoteSubmittedById,
              supplierReference: requirement.supplierReference ?? "",
              expectedLeadTimeDays: requirement.expectedLeadTimeDays,
              expectedAt: requirement.expectedAt?.toISOString() ?? null,
              purchaseOrderNumber: requirement.purchaseOrder?.number ?? null,
              purchaseOrderStatus: requirement.purchaseOrder?.status ?? null,
              sph: readString(eye, "sph"),
              cyl: readString(eye, "cyl"),
              axis: readString(eye, "axis"),
              add: readString(eye, "add"),
              minimumDiameter: readString(details, "minimumDiameter"),
              familySpecifications: Array.isArray(specifications) ? specifications.filter((value): value is string => typeof value === "string") : [],
              lastVerificationFailure: Array.isArray(mismatches) ? mismatches.filter((value): value is string => typeof value === "string").join(" ") : null,
            };
          })}
          canQuote={user.roles.includes("Super Administrator") || user.permissions.has("create_purchase_orders")}
          canApprove={user.roles.includes("Super Administrator") || user.permissions.has("approve_purchase_orders")}
          canReceive={user.roles.includes("Super Administrator") || user.permissions.has("receive_goods")}
          currentUserId={user.id}
        />
      </>;
    }
  } else if (module === "pos") {
    columns = ["Invoice", "Customer", "Date", "Items", "Total", "Status"];
    const [data, branches, organization, bankAccounts] = await Promise.all([
      prisma.sale.findMany({
      where: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}) },
      include: { customer: { select: { fullName: true } }, items: { select: { quantity: true } } },
      orderBy: { createdAt: "desc" }, take: 200,
      }),
      prisma.branch.findMany({
        where: { organizationId: user.organizationId, status: "ACTIVE", onboardingStatus: "ACTIVE", ...(!user.scopeAllBranches ? { id: { in: user.branchIds } } : {}) },
        select: { id: true, name: true, operationalConfig: { select: { paymentMethods: true } } }, orderBy: { name: "asc" },
      }),
      prisma.organization.findUnique({ where: { id: user.organizationId }, select: { baseCurrencyCode: true } }),
      prisma.bankAccount.findMany({
        where: {
          organizationId: user.organizationId,
          isActive: true,
          ...(user.scopeAllBranches ? {} : { OR: [{ branchId: null }, { branchId: { in: user.branchIds } }] }),
        },
        select: { id: true, name: true, accountLastFour: true, currencyCode: true },
        orderBy: { name: "asc" },
      }),
    ]);
    if (!organization) throw new Error("Organization not found while loading point of sale.");
    rows = data.map((record) => [record.number, record.customer?.fullName ?? "Walk-in", dateLabel(record.createdAt), String(record.items.reduce((total, item) => total + item.quantity, 0)), new Intl.NumberFormat("en", { style: "currency", currency: record.currencyCode }).format(Number(record.total)), record.status]);
    emptyMessage = "No completed sales have been recorded yet.";
    const canCreateSale = user.roles.includes("Super Administrator") || user.permissions.has("create_sales");
    if (canCreateSale) {
      const branchIds = branches.map((branch) => branch.id);
      const canViewPrescriptions = user.roles.includes("Super Administrator") || user.permissions.has("view_prescriptions");
      const canEditPrescriptions = canViewPrescriptions && (user.roles.includes("Super Administrator") || user.permissions.has("edit_customers"));
      const customerScope = user.scopeAllBranches ? {} : { OR: [
        { registeredBranchId: { in: branchIds } },
        { sales: { some: { branchId: { in: branchIds } } } },
        { opticalOrders: { some: { branchId: { in: branchIds } } } },
      ] };
      const today = new Date(new Date().toISOString().slice(0, 10));
      const [products, customers, lensFamilies, prescriptions] = await Promise.all([
        prisma.product.findMany({
          where: { organizationId: user.organizationId, status: "ACTIVE", productType: { notIn: ["COMPLETE_PRESCRIPTION_GLASSES", "OPHTHALMIC_LENS"] }, OR: [{ inventoryTracked: true }, { productType: "OPTICAL_SERVICE" }] },
          select: {
            id: true, sku: true, name: true, productType: true, barcode: true, images: true, retailPrice: true, taxRate: true, inventoryTracked: true, lensProcessingFee: true,
            inventory: { where: { branchId: { in: branchIds }, variantId: null }, select: { branchId: true, onHand: true, reserved: true, batches: { where: { status: "ACTIVE", quantityRemaining: { gt: 0 } }, select: { expiryDate: true, quantityRemaining: true } } } },
            variants: {
              where: { status: "ACTIVE" },
              select: { id: true, sku: true, color: true, size: true, sph: true, cyl: true, axis: true, baseCurve: true, diameter: true, packQuantity: true, barcode: true, retailPrice: true, inventory: { where: { branchId: { in: branchIds } }, select: { branchId: true, onHand: true, reserved: true, batches: { where: { status: "ACTIVE", quantityRemaining: { gt: 0 } }, select: { expiryDate: true, quantityRemaining: true } } } } },
              orderBy: { sku: "asc" },
            },
          },
          orderBy: { name: "asc" }, take: 500,
        }),
        prisma.customer.findMany({
          where: {
            organizationId: user.organizationId,
            status: "ACTIVE",
            ...customerScope,
          },
          select: { id: true, fullName: true, customerNumber: true, phone: true },
          orderBy: { fullName: "asc" }, take: 500,
        }),
        canViewPrescriptions ? prisma.product.findMany({
          where: { organizationId: user.organizationId, status: "ACTIVE", productType: "OPHTHALMIC_LENS", lensSourcingType: { not: null } },
          select: {
            id: true, sku: true, name: true, manufacturer: true, lensSourcingType: true, retailPrice: true, lensProcessingFee: true,
            manufacturerOption: { select: { name: true } },
            attributes: { select: { key: true, textValue: true, numberValue: true, booleanValue: true, masterData: { select: { name: true } } } },
          },
          orderBy: { name: "asc" }, take: 500,
        }) : Promise.resolve([]),
        canViewPrescriptions ? prisma.customerPrescription.findMany({
          where: {
            status: "ACTIVE",
            OR: [{ expiresAt: null }, { expiresAt: { gte: today } }],
            ...(user.scopeAllBranches ? {} : { AND: [{ OR: [{ branchId: null }, { branchId: { in: branchIds } }] }] }),
            customer: { organizationId: user.organizationId, ...customerScope },
          },
          select: { id: true, customerId: true, date: true },
          orderBy: { date: "desc" }, take: 1000,
        }) : Promise.resolve([]),
      ]);
      const byBranch = (balances: { branchId: string; onHand: number; reserved: number; batches: { expiryDate: Date | null; quantityRemaining: number }[] }[]) => {
        const totals = new Map<string, { branchId: string; onHand: number; reserved: number; available: number }>();
        for (const balance of balances) {
          const current = totals.get(balance.branchId) ?? { branchId: balance.branchId, onHand: 0, reserved: 0, available: 0 };
          const tracked = balance.batches.reduce((sum, batch) => sum + batch.quantityRemaining, 0);
          const expired = balance.batches.filter((batch) => batch.expiryDate && batch.expiryDate <= new Date(new Date().toISOString().slice(0, 10))).reduce((sum, batch) => sum + batch.quantityRemaining, 0);
          const saleable = Math.max(0, balance.onHand - tracked + tracked - expired);
          current.onHand += saleable;
          current.reserved += balance.reserved;
          current.available += Math.max(0, saleable - balance.reserved);
          totals.set(balance.branchId, current);
        }
        return [...totals.values()];
      };
      if (canViewPrescriptions && prescriptions.length) {
        await prisma.prescriptionAccessLog.createMany({
          data: prescriptions.map((prescription) => ({ prescriptionId: prescription.id, actorId: user.id, action: "POS_LIST" })),
        });
      }
      posContent = <PosCheckout currencyCode={organization.baseCurrencyCode} bankAccounts={bankAccounts} branches={branches.map((branch) => ({
        id: branch.id,
        name: branch.name,
        paymentMethods: Array.isArray(branch.operationalConfig?.paymentMethods)
          ? branch.operationalConfig.paymentMethods.filter((method): method is string => typeof method === "string")
          : [],
      }))} products={products.flatMap((product) => [
        { id: product.id, sku: product.sku, barcode: product.barcode, image: Array.isArray(product.images) ? product.images.find((image): image is string => typeof image === "string") ?? null : null, name: product.name, retailPrice: product.retailPrice.toString(), taxRate: product.taxRate.toString(), inventoryTracked: product.inventoryTracked, inventory: byBranch(product.inventory) },
        ...product.variants.map((variant) => ({
          id: product.id,
          variantId: variant.id,
          sku: variant.sku,
          barcode: variant.barcode,
          image: Array.isArray(product.images) ? product.images.find((image): image is string => typeof image === "string") ?? null : null,
          name: `${product.name}${productVariantLabel(variant) ? ` · ${productVariantLabel(variant)}` : ""}`,
          retailPrice: (variant.retailPrice ?? product.retailPrice).toString(),
          taxRate: product.taxRate.toString(),
          inventoryTracked: product.inventoryTracked,
          inventory: byBranch(variant.inventory),
        })),
      ])} customers={customers}
        lensFamilies={lensFamilies.map((family) => ({
          id: family.id,
          sku: family.sku,
          name: family.name,
          manufacturer: family.manufacturerOption?.name ?? family.manufacturer,
          lensSourcingType: family.lensSourcingType,
          retailPrice: family.retailPrice.toString(),
          processingFee: family.lensProcessingFee?.toString() ?? null,
          specifications: family.attributes.map((attribute) => ({
            key: attribute.key,
            value: attribute.masterData?.name ?? attribute.textValue ?? attribute.numberValue?.toString() ?? String(attribute.booleanValue ?? ""),
          })).filter((attribute) => attribute.value.length > 0),
        }))}
        prescriptions={prescriptions.map((prescription) => ({ id: prescription.id, customerId: prescription.customerId, label: dateLabel(prescription.date) }))}
        frames={products.filter((product) => product.productType === "OPTICAL_FRAME" || product.productType === "SUNGLASSES").map((product) => ({
          id: product.id,
          sku: product.sku,
          name: product.name,
          retailPrice: product.retailPrice.toString(),
          variants: product.variants.map((variant) => ({ id: variant.id, sku: variant.sku, retailPrice: variant.retailPrice?.toString() ?? null })),
        }))}
        canCreateOpticalOrder={canViewPrescriptions}
        canEditPrescriptions={canEditPrescriptions}
      />;
    }
  } else if (module === "orders" || module === "laboratory") {
    const branchFilter = user.scopeAllBranches ? {} : { id: { in: user.branchIds } };
    const orderBranchFilter = user.scopeAllBranches ? {} : { branchId: { in: user.branchIds } };
    const customerScope = user.scopeAllBranches ? {} : { OR: [
      { registeredBranchId: { in: user.branchIds } },
      { sales: { some: { branchId: { in: user.branchIds } } } },
      { opticalOrders: { some: { branchId: { in: user.branchIds } } } },
    ] };
    const canViewMedical = user.roles.includes("Super Administrator") || user.permissions.has("view_prescriptions");
    const [branches, customers, employees, products, orders, prescriptionRows] = await Promise.all([
      prisma.branch.findMany({ where: { organizationId: user.organizationId, status: "ACTIVE", ...branchFilter }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
      prisma.customer.findMany({ where: { organizationId: user.organizationId, status: "ACTIVE", ...customerScope }, select: { id: true, fullName: true }, orderBy: { fullName: "asc" }, take: 500 }),
      prisma.employee.findMany({ where: { status: "ACTIVE", branch: { organizationId: user.organizationId, ...branchFilter } }, include: { user: { select: { fullName: true } } }, orderBy: { employeeNumber: "asc" }, take: 300 }),
      prisma.product.findMany({
        where: { organizationId: user.organizationId, status: "ACTIVE" },
        select: { id: true, sku: true, name: true, retailPrice: true, variants: { where: { status: "ACTIVE" }, select: { id: true, sku: true, color: true, size: true, retailPrice: true }, orderBy: { sku: "asc" } } },
        orderBy: { name: "asc" }, take: 500,
      }),
      prisma.opticalOrder.findMany({
        where: { organizationId: user.organizationId, ...orderBranchFilter },
        include: {
          customer: { select: { id: true, fullName: true } },
          branch: { select: { name: true } },
          items: { orderBy: { id: "asc" } },
          events: { orderBy: { createdAt: "desc" }, take: 15 },
          payments: { orderBy: { paidAt: "desc" }, take: 10 },
          labJobs: { include: { events: { orderBy: { createdAt: "desc" }, take: 15 } }, take: 1 },
        },
        orderBy: { createdAt: "desc" }, take: 300,
      }),
      canViewMedical
        ? prisma.customerPrescription.findMany({ where: { customer: { organizationId: user.organizationId }, ...orderBranchFilter }, select: { id: true, customerId: true, date: true, doctorName: true }, orderBy: { date: "desc" }, take: 500 })
        : Promise.resolve([]),
    ]);
    opticalSalesContent = <OpticalOrderWorkspace
      view={module}
      canCreate={user.roles.includes("Super Administrator") || user.permissions.has("create_sales")}
      branches={branches.map((branch) => ({ id: branch.id, label: branch.name }))}
      customers={customers.map((customer) => ({ id: customer.id, label: customer.fullName }))}
      employees={employees.map((employee) => ({ id: employee.id, label: employee.user?.fullName ?? employee.employeeNumber, branchId: employee.branchId }))}
      products={products.map((product) => ({
        id: product.id,
        sku: product.sku,
        name: product.name,
        price: product.retailPrice.toString(),
        variants: product.variants.map((variant) => ({ id: variant.id, sku: variant.sku, color: variant.color, size: variant.size, price: variant.retailPrice?.toString() ?? null })),
      }))}
      prescriptions={prescriptionRows.map((prescription) => ({ id: prescription.id, customerId: prescription.customerId, label: `${prescription.date.toLocaleDateString()}${prescription.doctorName ? ` · ${prescription.doctorName}` : ""}` }))}
      orders={orders.map((order) => {
        const job = order.labJobs[0];
        return {
          id: order.id,
          number: order.number,
          status: order.status,
          total: order.total.toString(),
          deposit: order.deposit.toString(),
          paidAmount: order.paidAmount.toString(),
          expectedAt: order.expectedAt?.toISOString() ?? null,
          createdAt: order.createdAt.toISOString(),
          branch: order.branch.name,
          customer: order.customer.fullName,
          customerId: order.customerId,
          prescriptionId: order.prescriptionId,
          notes: order.notes,
          items: order.items.map((item) => ({ id: item.id, description: item.description, quantity: item.quantity, unitPrice: item.unitPrice.toString() })),
          events: order.events.map((event) => ({ id: event.id, status: event.status, description: event.description, createdAt: event.createdAt.toISOString() })),
          payments: order.payments.map((payment) => ({ id: payment.id, amount: payment.amount.toString(), method: payment.method, createdAt: payment.paidAt.toISOString() })),
          labJob: job ? {
            id: job.id,
            number: job.number,
            status: job.status,
            cost: job.cost.toString(),
            dueDate: job.dueDate?.toISOString() ?? null,
            trackingNumber: job.trackingNumber,
            lensSpecifications: JSON.stringify(job.lensSpecifications ?? ""),
            qualityCheck: job.qualityCheck && typeof job.qualityCheck === "object" && !Array.isArray(job.qualityCheck) ? {
              prescriptionVerified: job.qualityCheck.prescriptionVerified === true,
              rightLeftVerified: job.qualityCheck.rightLeftVerified === true,
              markingsVerified: job.qualityCheck.markingsVerified === true,
              edgingAndFitVerified: job.qualityCheck.edgingAndFitVerified === true,
              opticalQualityPassed: job.qualityCheck.opticalQualityPassed === true,
              physicalQualityPassed: job.qualityCheck.physicalQualityPassed === true,
              notes: typeof job.qualityCheck.notes === "string" ? job.qualityCheck.notes : "",
            } : null,
            events: job.events.map((event) => ({ id: event.id, status: event.status, note: event.note, createdAt: event.createdAt.toISOString() })),
          } : null,
        };
      })}
    />;
  } else if (module === "appointments") {
    const branchFilter = user.scopeAllBranches ? {} : { id: { in: user.branchIds } };
    const customerScope = user.scopeAllBranches ? {} : { OR: [
      { registeredBranchId: { in: user.branchIds } },
      { sales: { some: { branchId: { in: user.branchIds } } } },
    ] };
    const [appointments, branches, customers, employees] = await Promise.all([
      prisma.appointment.findMany({
        where: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}) },
        include: { customer: { select: { id: true, fullName: true } }, branch: { select: { id: true, name: true } }, employee: { include: { user: { select: { fullName: true } } } } },
        orderBy: { startsAt: "asc" }, take: 500,
      }),
      prisma.branch.findMany({ where: { organizationId: user.organizationId, status: "ACTIVE", ...branchFilter }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
      prisma.customer.findMany({ where: { organizationId: user.organizationId, status: "ACTIVE", ...customerScope }, select: { id: true, fullName: true }, orderBy: { fullName: "asc" }, take: 500 }),
      prisma.employee.findMany({ where: { status: "ACTIVE", branch: { organizationId: user.organizationId, ...branchFilter } }, include: { user: { select: { fullName: true } } }, orderBy: { employeeNumber: "asc" }, take: 300 }),
    ]);
    opticalSalesContent = <AppointmentWorkspace
      now={new Date().toISOString()}
      canManage={user.roles.includes("Super Administrator") || user.permissions.has("manage_appointments")}
      appointments={appointments.map((appointment) => ({
        id: appointment.id,
        type: appointment.type,
        status: appointment.status,
        startsAt: appointment.startsAt.toISOString(),
        endsAt: appointment.endsAt.toISOString(),
        notes: appointment.notes,
        customerId: appointment.customerId,
        customer: appointment.customer.fullName,
        branchId: appointment.branchId,
        branch: appointment.branch.name,
        employeeId: appointment.employeeId,
        employee: appointment.employee?.user?.fullName ?? null,
      }))}
      customers={customers.map((customer) => ({ id: customer.id, label: customer.fullName }))}
      branches={branches.map((branch) => ({ id: branch.id, label: branch.name }))}
      employees={employees.map((employee) => ({ id: employee.id, label: employee.user?.fullName ?? employee.employeeNumber, branchId: employee.branchId }))}
    />;
  } else if (module === "returns") {
    const branchFilter = user.scopeAllBranches ? {} : { branchId: { in: user.branchIds } };
    const [sales, returns] = await Promise.all([
      prisma.sale.findMany({
        where: { organizationId: user.organizationId, customerId: { not: null }, status: { notIn: ["VOID"] }, ...branchFilter },
        include: {
          customer: { select: { id: true, fullName: true } },
          branch: { select: { name: true } },
          items: { include: { product: { select: { sku: true, name: true } }, variant: { select: { sku: true } } } },
        },
        orderBy: { createdAt: "desc" }, take: 500,
      }),
      prisma.customerReturn.findMany({
        where: { organizationId: user.organizationId, ...branchFilter },
        include: {
          customer: { select: { fullName: true } },
          branch: { select: { name: true } },
          sale: { select: { number: true } },
          creditNote: { select: { number: true } },
          items: { include: { saleItem: { include: { product: { select: { sku: true, name: true } }, variant: { select: { sku: true } } } } } },
        },
        orderBy: { createdAt: "desc" }, take: 300,
      }),
    ]);
    const returnBankAccounts = await prisma.bankAccount.findMany({
      where: {
        organizationId: user.organizationId,
        isActive: true,
        ...(user.scopeAllBranches ? {} : { OR: [{ branchId: null }, { branchId: { in: user.branchIds } }] }),
      },
      select: { id: true, name: true, bankName: true, accountLastFour: true, currencyCode: true },
      orderBy: { name: "asc" },
    });
    opticalSalesContent = <ReturnsWorkspace
      canManage={user.roles.includes("Super Administrator") || user.permissions.has("manage_returns")}
      canIssueRefunds={user.roles.includes("Super Administrator") || user.permissions.has("customer_refunds")}
      bankAccounts={returnBankAccounts}
      sales={sales.map((sale) => ({
        id: sale.id,
        number: sale.number,
        customer: sale.customer?.fullName ?? "Unknown customer",
        customerId: sale.customerId ?? "",
        branch: sale.branch.name,
        createdAt: sale.createdAt.toISOString(),
        items: sale.items.map((item) => ({ id: item.id, sku: item.variant?.sku ?? item.product.sku, name: item.product.name, quantity: item.quantity, unitPrice: item.unitPrice.toString(), taxAmount: item.taxAmount.toString() })),
      }))}
      returns={returns.map((record) => ({
        id: record.id,
        number: record.number,
        type: record.type,
        reason: record.reason,
        status: record.status,
        refundAmount: record.refundAmount.toString(),
        createdAt: record.createdAt.toISOString(),
        customer: record.customer.fullName,
        branch: record.branch.name,
        saleNumber: record.sale.number,
        creditNoteNumber: record.creditNote?.number ?? null,
        resolution: record.resolution,
        items: record.items.map((item) => ({
          id: item.id,
          quantity: item.quantity,
          sku: item.saleItem.variant?.sku ?? item.saleItem.product.sku,
          name: item.saleItem.product.name,
          restock: item.restock,
          itemCondition: item.itemCondition,
        })),
      }))}
    />;
  } else if (module === "finance" || module === "accounting") {
    const branchFilter = user.scopeAllBranches ? {} : { branchId: { in: user.branchIds } };
    if (module === "finance") {
      const monthStart = new Date();
      monthStart.setDate(1);
      monthStart.setHours(0, 0, 0, 0);
      const [branches, entries, legacyExpenses, cashSessions, sales, purchases, supplierInvoices, customerPayments, expenseSums, receivablesSales] = await Promise.all([
        prisma.branch.findMany({ where: { organizationId: user.organizationId, status: "ACTIVE", ...(!user.scopeAllBranches ? { id: { in: user.branchIds } } : {}) }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
        prisma.financeEntry.findMany({ where: { organizationId: user.organizationId, ...branchFilter }, include: { branch: { select: { name: true } }, recordedBy: { select: { fullName: true } } }, orderBy: { incurredAt: "desc" }, take: 250 }),
        prisma.expense.findMany({ where: { organizationId: user.organizationId, ...branchFilter, status: { not: "VOID" } }, orderBy: { incurredAt: "desc" }, take: 250 }),
        prisma.cashSession.findMany({ where: { organizationId: user.organizationId, ...branchFilter }, include: { branch: { select: { name: true } }, openedBy: { select: { fullName: true } }, movements: { orderBy: { createdAt: "desc" } } }, orderBy: { openedAt: "desc" }, take: 100 }),
        prisma.sale.aggregate({ where: { organizationId: user.organizationId, ...branchFilter, status: { not: "VOID" }, createdAt: { gte: monthStart } }, _sum: { total: true } }),
        prisma.supplierInvoice.aggregate({ where: { organizationId: user.organizationId, ...branchFilter, issuedAt: { gte: monthStart } }, _sum: { total: true } }),
        prisma.supplierInvoice.aggregate({ where: { organizationId: user.organizationId, ...branchFilter, status: { in: ["OPEN", "PARTIALLY_PAID"] } }, _sum: { total: true, paidAmount: true } }),
        prisma.salePayment.aggregate({ where: { sale: { organizationId: user.organizationId, ...branchFilter, status: { not: "VOID" } } }, _sum: { amount: true } }),
        Promise.all([
          prisma.financeEntry.aggregate({ where: { organizationId: user.organizationId, ...branchFilter, type: "EXPENSE", incurredAt: { gte: monthStart } }, _sum: { amount: true } }),
          prisma.expense.aggregate({ where: { organizationId: user.organizationId, ...branchFilter, incurredAt: { gte: monthStart }, status: { not: "VOID" } }, _sum: { amount: true } }),
          prisma.financeEntry.aggregate({ where: { organizationId: user.organizationId, ...branchFilter, type: "INCOME", incurredAt: { gte: monthStart } }, _sum: { amount: true } }),
        ]),
        prisma.sale.aggregate({ where: { organizationId: user.organizationId, ...branchFilter, status: { not: "VOID" } }, _sum: { total: true } }),
      ]);
      const openCashSessions = cashSessions.filter((session) => session.status === "OPEN");
      const cashBalance = openCashSessions.reduce((total, session) => total + session.movements.reduce((balance, movement) => {
        if (["OPENING", "INCOME", "DEPOSIT"].includes(movement.type)) return balance + Number(movement.amount);
        if (["EXPENSE", "WITHDRAWAL"].includes(movement.type)) return balance - Number(movement.amount);
        return balance + Number(movement.amount);
      }, 0), 0);
      const revenue = Number(sales._sum.total ?? 0);
      const expenseTotal = Number(expenseSums[0]._sum.amount ?? 0) + Number(expenseSums[1]._sum.amount ?? 0);
      const incomeTotal = Number(expenseSums[2]._sum.amount ?? 0);
      const payables = Math.max(0, Number(supplierInvoices._sum?.total ?? 0) - Number(supplierInvoices._sum?.paidAmount ?? 0));
      const receivables = Math.max(0, Number(receivablesSales._sum.total ?? 0) - Number(customerPayments._sum.amount ?? 0));
      const branchNames = new Map(branches.map((branch) => [branch.id, branch.name]));
      financeContent = <FinanceWorkspace
        branches={branches}
        entries={[...entries.map((entry) => ({ id: entry.id, type: entry.type, category: entry.category, description: entry.description, amount: entry.amount.toString(), method: entry.method, reference: entry.reference, incurredAt: entry.incurredAt.toISOString(), branch: entry.branch.name, recorder: entry.recordedBy.fullName })), ...legacyExpenses.map((entry) => ({ id: entry.id, type: "EXPENSE", category: entry.category, description: "Legacy expense record", amount: entry.amount.toString(), method: "LEGACY", reference: null, incurredAt: entry.incurredAt.toISOString(), branch: branchNames.get(entry.branchId) ?? "Branch", recorder: "Legacy expense" }))].sort((a, b) => b.incurredAt.localeCompare(a.incurredAt)).slice(0, 250)}
        sessions={cashSessions.map((session) => {
          const expected = session.status === "OPEN" ? session.movements.reduce((balance, movement) => {
            if (["OPENING", "INCOME", "DEPOSIT"].includes(movement.type)) return balance + Number(movement.amount);
            if (["EXPENSE", "WITHDRAWAL", "CLOSING"].includes(movement.type)) return balance - Number(movement.amount);
            return balance + Number(movement.amount);
          }, 0) : Number(session.expectedBalance ?? 0);
          return {
            id: session.id, branchId: session.branchId, branch: session.branch.name, status: session.status,
            openingBalance: session.openingBalance.toString(), expectedBalance: session.status === "OPEN" ? expected.toFixed(2) : session.expectedBalance?.toString() ?? null,
            countedBalance: session.countedBalance?.toString() ?? null, difference: session.difference?.toString() ?? null,
            openedAt: session.openedAt.toISOString(), openedBy: session.openedBy.fullName,
            movements: session.movements.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()).map((movement) => ({ id: movement.id, type: movement.type, amount: movement.amount.toString(), description: movement.description, reference: movement.reference, createdAt: movement.createdAt.toISOString() })),
          };
        })}
        metrics={{ revenue: revenue.toFixed(2), purchases: Number(purchases._sum.total ?? 0).toFixed(2), expenses: expenseTotal.toFixed(2), grossProfit: (revenue + incomeTotal - expenseTotal).toFixed(2), receivables: receivables.toFixed(2), payables: payables.toFixed(2), cashBalance: cashBalance.toFixed(2), otherIncome: incomeTotal.toFixed(2), cashFlow: (incomeTotal - expenseTotal).toFixed(2) }}
        canManage={user.permissions.has("manage_payments")}
      />;
    } else {
      const journalScope = { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { OR: [{ branchId: null }, { branchId: { in: user.branchIds } }] } : {}) };
      const [accounts, periods, journals, branches, accountTotals, postedCount] = await Promise.all([
        prisma.account.findMany({ where: { organizationId: user.organizationId }, orderBy: { code: "asc" } }),
        prisma.fiscalPeriod.findMany({ where: { organizationId: user.organizationId }, orderBy: { startsAt: "desc" } }),
        prisma.journalEntry.findMany({ where: { ...journalScope }, include: { lines: { include: { account: { select: { id: true, code: true, name: true } } } } }, orderBy: { entryDate: "desc" }, take: 300 }),
        prisma.branch.findMany({ where: { organizationId: user.organizationId, status: "ACTIVE", ...(!user.scopeAllBranches ? { id: { in: user.branchIds } } : {}) }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
        prisma.journalLine.groupBy({ by: ["accountId"], where: { entry: { ...journalScope, status: "POSTED" } }, _sum: { debit: true, credit: true } }),
        prisma.journalEntry.count({ where: { ...journalScope, status: "POSTED" } }),
      ]);
      const accountTotalById = new Map(accountTotals.map((total) => [total.accountId, Number(total._sum.debit ?? 0) - Number(total._sum.credit ?? 0)]));
      accountingContent = <AccountingWorkspace
        accounts={accounts.map((account) => ({ id: account.id, code: account.code, name: account.name, type: account.type, isActive: account.isActive, balance: accountTotalById.get(account.id) ?? 0 }))}
        periods={periods.map((period) => ({ id: period.id, name: period.name, startsAt: period.startsAt.toISOString(), endsAt: period.endsAt.toISOString(), status: period.status }))}
        journals={journals.map((journal) => ({ id: journal.id, number: journal.number, description: journal.description, status: journal.status, entryDate: journal.entryDate.toISOString(), debitTotal: journal.lines.reduce((sum, line) => sum.plus(line.debit), new Prisma.Decimal(0)).toString(), creditTotal: journal.lines.reduce((sum, line) => sum.plus(line.credit), new Prisma.Decimal(0)).toString(), lines: journal.lines.map((line) => ({ accountId: line.accountId, code: line.account.code, account: line.account.name, debit: line.debit.toString(), credit: line.credit.toString(), description: line.description })) }))}
        branches={branches}
        postedCount={postedCount}
        canManage={user.permissions.has("manage_accounting")}
      />;
    }
  } else if (module === "hr") {
    const attendanceSince = new Date();
    attendanceSince.setDate(attendanceSince.getDate() - 60);
    const [data, branches, attendance, shifts, leaves, reviews, employeeHistory] = await Promise.all([
      prisma.employee.findMany({
      where: { branch: { organizationId: user.organizationId }, ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}) },
      include: { user: { select: { fullName: true, email: true } }, branch: { select: { id: true, name: true } }, department: { select: { name: true } } },
      orderBy: { employeeNumber: "asc" }, take: 300,
      }),
      prisma.branch.findMany({ where: { organizationId: user.organizationId, status: "ACTIVE", ...(!user.scopeAllBranches ? { id: { in: user.branchIds } } : {}) }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
      prisma.attendance.findMany({ where: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}), workDate: { gte: attendanceSince } }, include: { employee: { include: { user: { select: { fullName: true } } } }, branch: { select: { name: true } } }, orderBy: { workDate: "desc" }, take: 500 }),
      prisma.employeeShift.findMany({ where: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}), startsAt: { gte: attendanceSince } }, include: { employee: { include: { user: { select: { fullName: true } } } }, branch: { select: { name: true } } }, orderBy: { startsAt: "asc" }, take: 300 }),
      prisma.leaveRequest.findMany({ where: { organizationId: user.organizationId, employee: { branch: user.scopeAllBranches ? {} : { id: { in: user.branchIds } } } }, include: { employee: { include: { user: { select: { fullName: true } }, branch: { select: { name: true } } } } }, orderBy: { createdAt: "desc" }, take: 300 }),
      prisma.performanceReview.findMany({ where: { organizationId: user.organizationId, employee: { branch: user.scopeAllBranches ? {} : { id: { in: user.branchIds } } } }, include: { employee: { include: { user: { select: { fullName: true } }, branch: { select: { name: true } } } } }, orderBy: { createdAt: "desc" }, take: 200 }),
      prisma.auditLog.findMany({ where: { organizationId: user.organizationId, entity: "Employee", ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}) }, include: { actor: { select: { fullName: true } } }, orderBy: { createdAt: "desc" }, take: 300 }),
    ]);
    const employeeById = new Map(data.map((record) => [record.id, record]));
    const branchNameById = new Map(branches.map((branch) => [branch.id, branch.name]));
    hrContent = <HrWorkspace
      employees={data.map((record) => ({ id: record.id, number: record.employeeNumber, name: record.user?.fullName ?? record.fullName ?? "Pending account", email: record.user?.email ?? record.email ?? "", phone: record.phone ?? "", address: record.address ?? "", countryCode: record.countryCode ?? "", emergencyContactName: record.emergencyContactName ?? "", emergencyContactPhone: record.emergencyContactPhone ?? "", photoUrl: record.photoUrl ?? "", position: record.position, department: record.department?.name ?? "", branchId: record.branch.id, branch: record.branch.name, managerId: record.managerId ?? "", status: record.status, joiningDate: record.joiningDate.toISOString() }))}
      branches={branches}
      attendance={attendance.map((record) => ({ id: record.id, date: record.workDate.toISOString(), status: record.status, checkIn: record.checkIn?.toISOString() ?? null, checkOut: record.checkOut?.toISOString() ?? null, employee: record.employee.user?.fullName ?? record.employee.employeeNumber, branch: record.branch.name }))}
      shifts={shifts.map((record) => ({ id: record.id, startsAt: record.startsAt.toISOString(), endsAt: record.endsAt.toISOString(), breakMinutes: record.breakMinutes, status: record.status, notes: record.notes, employee: record.employee.user?.fullName ?? record.employee.fullName ?? record.employee.employeeNumber, branch: record.branch.name }))}
      leaves={leaves.map((record) => ({ id: record.id, startsAt: record.startsAt.toISOString(), endsAt: record.endsAt.toISOString(), reason: record.reason, status: record.status, reviewerNote: record.reviewerNote, employee: record.employee.user?.fullName ?? record.employee.employeeNumber, branch: record.employee.branch.name }))}
      reviews={reviews.map((record) => ({ id: record.id, periodStart: record.periodStart.toISOString(), periodEnd: record.periodEnd.toISOString(), notes: record.notes, employee: record.employee.user?.fullName ?? record.employee.employeeNumber, branch: record.employee.branch.name, metrics: record.metrics as { salesTarget?: string; branchSales?: string; branchSaleCount?: number; serviceQuality?: number; punctuality?: number; completedOrders?: number } }))}
      history={employeeHistory.map((event) => ({ id: event.id, createdAt: event.createdAt.toISOString(), action: event.action, employee: employeeById.get(event.entityId ?? "")?.user?.fullName ?? employeeById.get(event.entityId ?? "")?.fullName ?? "Employee profile", branch: branchNameById.get(event.branchId ?? "") ?? "Branch", actor: event.actor?.fullName ?? "System" }))}
      canManage={user.permissions.has("manage_employees")}
    />;
  } else if (["budgets", "targets-commissions", "marketing-loyalty", "logistics", "workflow-center", "customer-support"].includes(module)) {
    const branchFilter = user.scopeAllBranches ? {} : { id: { in: user.branchIds } };
    const [branchData, employeeData, customerData] = await Promise.all([
      prisma.branch.findMany({ where: { organizationId: user.organizationId, ...branchFilter }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
      ["targets-commissions", "customer-support"].includes(module)
        ? prisma.employee.findMany({ where: { branch: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { id: { in: user.branchIds } } : {}) }, status: "ACTIVE" }, include: { user: { select: { id: true, fullName: true } } }, orderBy: { employeeNumber: "asc" }, take: 1000 })
        : Promise.resolve([]),
      ["marketing-loyalty", "customer-support"].includes(module)
        ? prisma.customer.findMany({
          where: {
            organizationId: user.organizationId,
            ...(!user.scopeAllBranches ? { OR: [
              { registeredBranchId: { in: user.branchIds } },
              { sales: { some: { branchId: { in: user.branchIds } } } },
            ] } : {}),
          },
          select: { id: true, fullName: true, phone: true, loyaltyPoints: true }, orderBy: { fullName: "asc" }, take: 1000,
        })
        : Promise.resolve([]),
    ]);
    const branches = branchData.map(({ id, name }) => ({ id, name }));
    const employees = employeeData.map((employee) => ({ id: employee.id, branchId: employee.branchId, name: employee.user?.fullName ?? employee.fullName ?? employee.employeeNumber }));
    const customers = customerData.map((customer) => ({ id: customer.id, name: customer.fullName, phone: customer.phone, loyaltyPoints: customer.loyaltyPoints }));
    const branchNameById = new Map(branches.map((branch) => [branch.id, branch.name]));
    const canManageByModule: Record<string, boolean> = {
      budgets: user.permissions.has("manage_budgets"),
      "targets-commissions": user.permissions.has("manage_targets_commissions"),
      "marketing-loyalty": user.permissions.has("manage_marketing_loyalty"),
      logistics: user.permissions.has("manage_logistics"),
      "workflow-center": user.permissions.has("manage_workflows"),
      "customer-support": user.permissions.has("manage_customer_support"),
    };
    if (module === "budgets") {
      const data = await prisma.budget.findMany({
        where: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}) },
        orderBy: [{ periodStart: "desc" }, { createdAt: "desc" }], take: 300,
      });
      const budgetIds = data.map((budget) => budget.id);
      const actuals = budgetIds.length ? await prisma.financeEntry.groupBy({
        by: ["sourceId"],
        where: { organizationId: user.organizationId, sourceType: "BUDGET_SPEND", sourceId: { in: budgetIds }, type: "EXPENSE" },
        _sum: { amount: true },
      }) : [];
      const actualByBudget = new Map(actuals.flatMap((entry) => entry.sourceId ? [[entry.sourceId, entry._sum.amount?.toString() ?? "0"] as const] : []));
      const actualBudgetRows = data.map((budget) => ({
        id: budget.id, title: budget.title, department: budget.department ?? "", branchId: budget.branchId,
        branch: branchNameById.get(budget.branchId) ?? "Branch", startsAt: budget.periodStart.toISOString(),
        endsAt: budget.periodEnd.toISOString(), amount: budget.plannedAmount.toString(),
        actual: actualByBudget.get(budget.id) ?? "0", status: budget.status,
      }));
      operationsContent = <OperationsWorkspace module={module} branches={branches} employees={employees} customers={customers}
        budgets={actualBudgetRows} canManage={canManageByModule[module]}
        canSpend={user.permissions.has("manage_payments") && user.permissions.has("manage_budgets")}
      />;
    } else if (module === "targets-commissions") {
      const [targets, payouts] = await Promise.all([
        prisma.salesTarget.findMany({
        where: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}) },
        orderBy: [{ periodStart: "desc" }, { createdAt: "desc" }], take: 200,
        }),
        prisma.commissionPayout.findMany({
          where: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}) },
          orderBy: { createdAt: "desc" }, take: 300,
        }),
      ]);
      const sales = targets.length ? await prisma.sale.findMany({
        where: {
          organizationId: user.organizationId, status: { not: "VOID" },
          branchId: { in: [...new Set(targets.map((target) => target.branchId))] },
          createdAt: { gte: new Date(Math.min(...targets.map((target) => target.periodStart.getTime()))), lte: new Date(Math.max(...targets.map((target) => target.periodEnd.getTime()))) },
        },
        select: { branchId: true, salesEmployeeId: true, total: true, createdAt: true }, take: 10000,
      }) : [];
      const employeeNames = new Map(employees.map((employee) => [employee.id, employee.name]));
      const payoutEmployeeRecords = payouts.length ? await prisma.employee.findMany({
        where: { id: { in: [...new Set(payouts.map((payout) => payout.employeeId))] }, branch: { organizationId: user.organizationId } },
        include: { user: { select: { fullName: true } } },
      }) : [];
      const payoutEmployeeNames = new Map(payoutEmployeeRecords.map((employee) => [employee.id, employee.user?.fullName ?? employee.fullName ?? employee.employeeNumber]));
      operationsContent = <OperationsWorkspace module={module} branches={branches} employees={employees} customers={customers}
        targets={targets.map((target) => {
          const matchingSales = sales.filter((sale) => sale.branchId === target.branchId &&
            sale.createdAt >= target.periodStart && sale.createdAt <= target.periodEnd &&
            (!target.employeeId || sale.salesEmployeeId === target.employeeId));
          return {
            id: target.id, title: target.title, branchId: target.branchId,
            branch: branchNameById.get(target.branchId) ?? "Branch", employeeId: target.employeeId,
            employee: target.employeeId ? employeeNames.get(target.employeeId) ?? "Employee" : "All branch sales",
            startsAt: target.periodStart.toISOString(), endsAt: target.periodEnd.toISOString(),
            revenueTarget: target.revenueTarget.toString(), salesCountTarget: target.salesCountTarget,
            commissionRate: target.commissionRate.toString(),
            actualRevenue: matchingSales.reduce((sum, sale) => sum + Number(sale.total), 0).toFixed(2),
            actualSales: matchingSales.length,
          };
        })}
        payouts={payouts.map((payout) => ({
          id: payout.id, targetId: payout.targetId, branch: branchNameById.get(payout.branchId) ?? "Branch",
          employee: payoutEmployeeNames.get(payout.employeeId) ?? "Employee", amount: payout.amount.toString(),
          salesRevenue: payout.salesRevenue.toString(), salesCount: payout.salesCount, status: payout.status,
        }))}
        canManage={canManageByModule[module]}
        canApproveCommissions={user.permissions.has("approve_commissions")}
        canPayCommissions={user.permissions.has("pay_commissions") && user.permissions.has("manage_payments")}
      />;
    } else if (module === "marketing-loyalty") {
      const [campaigns, coupons, ledger] = await Promise.all([
        prisma.marketingCampaign.findMany({ where: { organizationId: user.organizationId }, orderBy: { startsAt: "desc" }, take: 200 }),
        prisma.marketingCoupon.findMany({ where: { organizationId: user.organizationId }, orderBy: { createdAt: "desc" }, take: 300 }),
        prisma.loyaltyLedgerEntry.findMany({ where: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}) }, orderBy: { createdAt: "desc" }, take: 200 }),
      ]);
      const customerIds = [...new Set(ledger.map((entry) => entry.customerId))];
      const ledgerCustomers = customerIds.length ? await prisma.customer.findMany({ where: { id: { in: customerIds }, organizationId: user.organizationId }, select: { id: true, fullName: true, phone: true, loyaltyPoints: true } }) : [];
      const customerById = new Map(ledgerCustomers.map((customer) => [customer.id, customer]));
      const campaignNameById = new Map(campaigns.map((campaign) => [campaign.id, campaign.name]));
      operationsContent = <OperationsWorkspace module={module} branches={branches} employees={employees} customers={customers}
        campaigns={campaigns.map((campaign) => ({
          id: campaign.id, name: campaign.name, description: campaign.description ?? "", channel: campaign.channel,
          audienceSegment: campaign.audienceSegment,
          budget: campaign.budgetAmount.toString(), startsAt: campaign.startsAt.toISOString(), endsAt: campaign.endsAt.toISOString(), status: campaign.status,
        }))}
        coupons={coupons.map((coupon) => ({
          id: coupon.id, campaignId: coupon.campaignId, campaign: coupon.campaignId ? campaignNameById.get(coupon.campaignId) ?? "Campaign" : "",
          code: coupon.code, discountType: coupon.discountType, discountValue: coupon.discountValue.toString(),
          redeemed: coupon.redeemedCount, usageLimit: coupon.usageLimit, startsAt: coupon.startsAt.toISOString(),
          endsAt: coupon.endsAt.toISOString(), status: coupon.status,
        }))}
        loyaltyEntries={ledger.map((entry) => {
          const customer = customerById.get(entry.customerId);
          return {
            id: entry.id, customer: customer?.fullName ?? "Customer", customerId: entry.customerId,
            phone: customer?.phone ?? "", points: entry.points, balance: customer?.loyaltyPoints ?? 0,
            type: entry.type, description: entry.description, createdAt: entry.createdAt.toISOString(),
          };
        })}
        canManage={canManageByModule[module]}
      />;
    } else if (module === "logistics") {
      const shipments = await prisma.shipment.findMany({
        where: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}) },
        orderBy: { createdAt: "desc" }, take: 500,
      });
      const shipmentEvents = shipments.length ? await prisma.shipmentEvent.findMany({
        where: { shipmentId: { in: shipments.map((shipment) => shipment.id) } }, orderBy: { createdAt: "asc" }, take: 5000,
      }) : [];
      const shipmentActors = shipmentEvents.length ? await prisma.user.findMany({
        where: { id: { in: [...new Set(shipmentEvents.map((event) => event.actorId))] }, organizationId: user.organizationId },
        select: { id: true, fullName: true },
      }) : [];
      const shipmentActorNames = new Map(shipmentActors.map((actor) => [actor.id, actor.fullName]));
      const eventsByShipment = new Map<string, typeof shipmentEvents>();
      for (const event of shipmentEvents) eventsByShipment.set(event.shipmentId, [...(eventsByShipment.get(event.shipmentId) ?? []), event]);
      operationsContent = <OperationsWorkspace module={module} branches={branches} employees={employees} customers={customers}
        shipments={shipments.map((shipment) => ({
          id: shipment.id, branchId: shipment.branchId, branch: branchNameById.get(shipment.branchId) ?? "Branch",
          carrier: shipment.carrier, trackingNumber: shipment.trackingNumber ?? "",
          reference: shipment.referenceType ? `${shipment.referenceType} · ${shipment.referenceId ?? ""}` : "",
          recipient: shipment.recipientName, destination: shipment.destination, cost: shipment.transportCost.toString(),
          status: shipment.status, expectedAt: shipment.expectedAt?.toISOString() ?? null, createdAt: shipment.createdAt.toISOString(),
          events: (eventsByShipment.get(shipment.id) ?? []).map((event) => ({
            id: event.id, status: event.status, note: event.note ?? "",
            actor: shipmentActorNames.get(event.actorId) ?? "User", createdAt: event.createdAt.toISOString(),
          })),
        }))}
        canManage={canManageByModule[module]}
      />;
    } else if (module === "workflow-center") {
      const [rules, requests] = await Promise.all([
        prisma.workflowRule.findMany({ where: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { OR: [{ branchId: null }, { branchId: { in: user.branchIds } }] } : {}) }, orderBy: [{ entityType: "asc" }, { thresholdAmount: "asc" }], take: 300 }),
        prisma.workflowRequest.findMany({ where: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { OR: [{ branchId: { in: user.branchIds } }, { branchId: null }] } : {}) }, orderBy: { requestedAt: "desc" }, take: 500 }),
      ]);
      const userIds = [...new Set(requests.map((request) => request.requestedById))];
      const requestUsers = userIds.length ? await prisma.user.findMany({ where: { id: { in: userIds }, organizationId: user.organizationId }, select: { id: true, fullName: true } }) : [];
      const requestUserNames = new Map(requestUsers.map((entry) => [entry.id, entry.fullName]));
      operationsContent = <OperationsWorkspace module={module} branches={branches} employees={employees} customers={customers}
        workflowRules={rules.map((rule) => ({
          id: rule.id, name: rule.name, entityType: rule.entityType, threshold: rule.thresholdAmount.toString(),
          permission: rule.approverPermission, branch: rule.branchId ? branchNameById.get(rule.branchId) ?? "Branch" : "",
        }))}
        workflowRequests={requests.map((request) => ({
          id: request.id, branchId: request.branchId, entityType: request.entityType, title: request.title,
          amount: request.amount.toString(), permission: request.approverPermission, status: request.status,
          requester: requestUserNames.get(request.requestedById) ?? "User", requestedAt: request.requestedAt.toISOString(),
          decisionNote: request.decisionNote,
        }))}
        manageableApprovals={["approve_budgets", "approve_purchase_orders", "approve_stock_transfers", "manage_payments"].filter((permission) => user.permissions.has(permission))}
        canManage={canManageByModule[module]}
      />;
    } else {
      const tickets = await prisma.supportTicket.findMany({
        where: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}) },
        orderBy: [{ priority: "desc" }, { createdAt: "desc" }], take: 500,
      });
      const ticketMessages = tickets.length ? await prisma.supportTicketMessage.findMany({ where: { ticketId: { in: tickets.map((ticket) => ticket.id) } }, orderBy: { createdAt: "asc" }, take: 5000 }) : [];
      const [ticketCustomers, assignedUsers, ticketUsers] = await Promise.all([
        tickets.length ? prisma.customer.findMany({ where: { id: { in: tickets.flatMap((ticket) => ticket.customerId ? [ticket.customerId] : []) }, organizationId: user.organizationId }, select: { id: true, fullName: true } }) : Promise.resolve([]),
        tickets.length ? prisma.user.findMany({ where: { id: { in: tickets.flatMap((ticket) => ticket.assignedToId ? [ticket.assignedToId] : []) }, organizationId: user.organizationId }, select: { id: true, fullName: true } }) : Promise.resolve([]),
        tickets.length ? prisma.user.findMany({ where: { id: { in: [...new Set([...tickets.map((ticket) => ticket.createdById), ...ticketMessages.map((message) => message.authorId)])] }, organizationId: user.organizationId }, select: { id: true, fullName: true } }) : Promise.resolve([]),
      ]);
      const customerNames = new Map(ticketCustomers.map((customer) => [customer.id, customer.fullName]));
      const assignedNames = new Map(assignedUsers.map((employee) => [employee.id, employee.fullName]));
      const ticketUserNames = new Map(ticketUsers.map((entry) => [entry.id, entry.fullName]));
      const ticketMessagesById = new Map<string, typeof ticketMessages>();
      for (const message of ticketMessages) ticketMessagesById.set(message.ticketId, [...(ticketMessagesById.get(message.ticketId) ?? []), message]);
      operationsContent = <OperationsWorkspace module={module} branches={branches} employees={employees} customers={customers}
        tickets={tickets.map((ticket) => ({
          id: ticket.id, branchId: ticket.branchId, branch: branchNameById.get(ticket.branchId) ?? "Branch",
          number: ticket.ticketNumber, customerId: ticket.customerId, customer: ticket.customerId ? customerNames.get(ticket.customerId) ?? "Customer" : "Walk-in",
          subject: ticket.subject, description: ticket.description, category: ticket.category, priority: ticket.priority,
          status: ticket.status, assignedToId: ticket.assignedToId, assignee: ticket.assignedToId ? assignedNames.get(ticket.assignedToId) ?? "Employee" : "",
          satisfaction: ticket.satisfaction, resolution: ticket.resolution, createdAt: ticket.createdAt.toISOString(),
          messages: (ticketMessagesById.get(ticket.id) ?? []).map((message) => ({
            id: message.id, author: ticketUserNames.get(message.authorId) ?? "User", message: message.message,
            isInternal: message.isInternal, createdAt: message.createdAt.toISOString(),
          })),
        }))}
        canManage={canManageByModule[module]}
      />;
    }
  } else if (module === "audit-center") {
    const entries = await prisma.auditLog.findMany({
      where: {
        organizationId: user.organizationId,
        ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}),
      },
      include: { actor: { select: { fullName: true } } },
      orderBy: { createdAt: "desc" },
      take: 500,
    });
    const auditBranchIds = [...new Set(entries.flatMap(({ branchId }) => branchId ? [branchId] : []))];
    const auditBranches = auditBranchIds.length
      ? await prisma.branch.findMany({ where: { id: { in: auditBranchIds }, organizationId: user.organizationId }, select: { id: true, name: true } })
      : [];
    const auditBranchNames = new Map(auditBranches.map((branch) => [branch.id, branch.name]));
    operationsContent = <AuditCenterWorkspace entries={entries.map((entry) => ({
      id: entry.id,
      action: entry.action,
      entity: entry.entity,
      entityId: entry.entityId,
      actor: entry.actor?.fullName ?? "System",
      branch: entry.branchId ? auditBranchNames.get(entry.branchId) ?? "Branch" : "Organization",
      createdAt: entry.createdAt.toISOString(),
      metadata: entry.metadata,
    }))}/>;
  } else if (module === "reports") {
    const branchFilter = user.scopeAllBranches ? {} : { branchId: { in: user.branchIds } };
    const [sales, balances, invoices, financeEntries, customers, labJobs, legacyExpenses, reportBranches] = await Promise.all([
      prisma.sale.findMany({ where: { organizationId: user.organizationId, ...branchFilter, status: { not: "VOID" } }, include: { branch: { select: { name: true } }, customer: { select: { fullName: true } } }, orderBy: { createdAt: "desc" }, take: 2000 }),
      prisma.inventoryBalance.findMany({ where: { branch: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { id: { in: user.branchIds } } : {}) } }, include: { branch: { select: { name: true } }, product: { select: { name: true, sku: true, purchaseCost: true } }, variant: { select: { sku: true, purchaseCost: true } }, warehouse: { select: { name: true } } }, orderBy: { onHand: "asc" }, take: 2000 }),
      prisma.supplierInvoice.findMany({ where: { organizationId: user.organizationId, ...branchFilter }, include: { supplier: { select: { name: true } }, branch: { select: { name: true } }, purchaseOrder: { select: { number: true } } }, orderBy: { issuedAt: "desc" }, take: 2000 }),
      prisma.financeEntry.findMany({ where: { organizationId: user.organizationId, ...branchFilter }, include: { branch: { select: { name: true } } }, orderBy: { incurredAt: "desc" }, take: 2000 }),
      prisma.customer.findMany({ where: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { registeredBranchId: { in: user.branchIds } } : {}) }, include: { registeredBranch: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 2000 }),
      prisma.labJob.findMany({ where: { organizationId: user.organizationId, ...branchFilter }, include: { branch: { select: { name: true } }, customer: { select: { fullName: true } } }, orderBy: { createdAt: "desc" }, take: 2000 }),
      prisma.expense.findMany({ where: { organizationId: user.organizationId, ...branchFilter, status: { not: "VOID" } }, orderBy: { incurredAt: "desc" }, take: 2000 }),
      prisma.branch.findMany({ where: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { id: { in: user.branchIds } } : {}) }, select: { id: true, name: true } }),
    ]);
    const reportBranchNames = new Map(reportBranches.map((branch) => [branch.id, branch.name]));
    reportsContent = <ManagementReportsWorkspace reports={[
      { id: "sales", title: "Sales", description: "Invoices by branch; drill into individual sale records. Includes the 2,000 most recent matching invoices.", records: sales.map((record) => ({ id: record.id, group: record.branch.name, title: record.number, detail: record.customer?.fullName ?? "Walk-in customer", amount: Number(record.total), status: record.status, date: record.createdAt.toISOString() })) },
      { id: "inventory", title: "Inventory", description: "Current stock valuation using purchase cost. The item detail shows the 2,000 lowest-on-hand balances.", records: balances.map((record) => ({ id: record.id, group: record.branch.name, title: `${record.variant?.sku ?? record.product.sku} · ${record.product.name}`, detail: `${record.warehouse.name} · ${record.onHand} on hand · ${record.reserved} reserved`, amount: record.onHand * Number(record.variant?.purchaseCost ?? record.product.purchaseCost), status: record.onHand <= record.reorderAt ? "LOW STOCK" : "IN STOCK", date: "" })) },
      { id: "purchasing", title: "Purchasing", description: "Supplier invoice commitments grouped by supplier; recent 2,000 invoices.", records: invoices.map((record) => ({ id: record.id, group: record.supplier.name, title: record.supplierInvoiceNumber, detail: `${record.purchaseOrder.number} · ${record.branch.name} · Paid ${record.paidAmount.toString()} MAD`, amount: Number(record.total), status: record.status, date: record.issuedAt.toISOString() })) },
      { id: "finance", title: "Finance", description: "Recorded finance entries and legacy expense records. Review the source and status before reconciliation.", records: [...financeEntries.map((record) => ({ id: record.id, group: `${record.type === "INCOME" ? "Income" : "Expenses"} · ${record.branch.name}`, title: record.category, detail: record.description, amount: Number(record.amount), status: record.type, date: record.incurredAt.toISOString() })), ...legacyExpenses.map((record) => ({ id: record.id, group: `Legacy expenses · ${reportBranchNames.get(record.branchId) ?? "Branch"}`, title: record.category, detail: "Legacy expense record", amount: Number(record.amount), status: record.status, date: record.incurredAt.toISOString() }))] },
      { id: "customers", title: "Customers", description: "Customer registrations by branch. The record count is the primary measure.", records: customers.map((record) => ({ id: record.id, group: record.registeredBranch?.name ?? "Unassigned branch", title: record.fullName, detail: record.phone, amount: 1, status: "REGISTERED", date: record.createdAt.toISOString() })) },
      { id: "laboratory", title: "Laboratory", description: "Lab jobs grouped by workflow status; costs and due dates are shown for each job.", records: labJobs.map((record) => ({ id: record.id, group: record.status, title: record.number, detail: `${record.customer.fullName} · ${record.branch?.name ?? "Unassigned branch"}${record.dueDate ? ` · Due ${dateLabel(record.dueDate)}` : ""}`, amount: Number(record.cost), status: record.status, date: record.createdAt.toISOString() })) },
    ]}/>;
  } else if (module === "account-requests") {
    const [requests, roles, branches] = await Promise.all([
      prisma.accountRequest.findMany({
        where: {
          organizationId: user.organizationId,
          ...(!user.scopeAllBranches ? { requestedBranchId: { in: user.branchIds } } : {}),
        },
        include: {
          requestedBranch: { select: { id: true, name: true, city: true } },
          assignedBranch: { select: { id: true, name: true, city: true } },
          assignedRole: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 200,
      }),
      prisma.role.findMany({ where: { organizationId: user.organizationId, name: { not: "Super Administrator" } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
      prisma.branch.findMany({
        where: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { id: { in: user.branchIds } } : {}) },
        select: { id: true, name: true, city: true },
        orderBy: { name: "asc" },
      }),
    ]);
    const reviewerIds = requests.flatMap((request) => request.reviewedBy ? [request.reviewedBy] : []);
    const reviewers = reviewerIds.length ? await prisma.user.findMany({ where: { id: { in: reviewerIds }, organizationId: user.organizationId }, select: { id: true, fullName: true } }) : [];
    const reviewerById = new Map(reviewers.map((reviewer) => [reviewer.id, reviewer.fullName]));
    return (
      <div className="workspace">
        <div className="page-heading"><div><h1><LocalizedText>{config.title}</LocalizedText></h1><p><LocalizedText>{config.subtitle}</LocalizedText></p></div><div className="heading-tag"><ShieldCheck size={16}/><LocalizedText>Admin verification required</LocalizedText></div></div>
        <section className="panel"><AccountRequestsManager requests={requests.map((record) => ({
          id: record.id,
          fullName: record.fullName,
          email: record.email,
          phone: record.phone,
          requestedPosition: record.requestedPosition,
          reason: record.reason,
          status: record.status,
          createdAt: record.createdAt.toISOString(),
          reviewedAt: record.reviewedAt?.toISOString() ?? null,
          reviewedByName: record.reviewedBy ? reviewerById.get(record.reviewedBy) ?? null : null,
          reviewerNote: record.reviewerNote,
          applicantResponse: record.applicantResponse,
          requestedBranch: record.requestedBranch,
          assignedBranch: record.assignedBranch,
          assignedRole: record.assignedRole,
        }))} roles={roles} branches={branches}/></section>
      </div>
    );
  } else if (module === "users") {
    columns = ["Employee", "Email", "Position", "Branch", "Access roles", "Status"];
    const [data, roles, permissions, branches] = await Promise.all([
      prisma.employee.findMany({
        where: { branch: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { id: { in: user.branchIds } } : {}) } },
        include: {
          user: {
            include: {
              roles: { include: { role: { select: { id: true, name: true } } } },
              branches: { include: { branch: { select: { name: true, city: true } } } },
              permissionOverrides: { select: { permissionId: true, granted: true } },
              sessions: { where: { revokedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" }, take: 5, select: { id: true, userAgent: true, createdAt: true } },
              auditLogs: { orderBy: { createdAt: "desc" }, take: 5, select: { action: true, createdAt: true } },
            },
          },
          branch: { select: { name: true } },
        },
        orderBy: { employeeNumber: "asc" },
        take: 300,
      }),
      prisma.role.findMany({
        where: { organizationId: user.organizationId },
        include: { permissions: { select: { permissionId: true } }, _count: { select: { users: true } } },
        orderBy: { name: "asc" },
      }),
      prisma.permission.findMany({ select: { id: true, code: true, description: true }, orderBy: { code: "asc" } }),
      prisma.branch.findMany({
        where: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { id: { in: user.branchIds } } : {}) },
        select: { id: true, name: true, city: true },
        orderBy: { name: "asc" },
      }),
    ]);
    const userIds = data.flatMap((record) => record.user ? [record.user.id] : []);
    const [activeSessionCounts, lastLoginRows] = userIds.length ? await Promise.all([
      prisma.session.groupBy({
        by: ["userId"],
        where: { userId: { in: userIds }, revokedAt: null, expiresAt: { gt: new Date() } },
        _count: { _all: true },
      }),
      prisma.auditLog.groupBy({
        by: ["actorId"],
        where: { organizationId: user.organizationId, actorId: { in: userIds }, action: "auth.login" },
        _max: { createdAt: true },
      }),
    ]) : [[], []];
    const activeSessionCountByUser = new Map(activeSessionCounts.map((record) => [record.userId, record._count._all]));
    const lastLoginByUser = new Map(lastLoginRows.flatMap((record) => record.actorId && record._max.createdAt
      ? [[record.actorId, record._max.createdAt.toISOString()] as const]
      : []));
    rows = data.map((record) => [record.user?.fullName ?? record.employeeNumber, record.user?.email ?? "Not activated", record.position, record.branch.name, record.user?.roles.map(({ role }) => role.name).join(", ") || "—", record.user?.status ?? record.status]);
    usersContent = <UserAccessManager currentUserId={user.id} assignablePermissionIds={permissions
      .filter(({ code }) => user.roles.includes("Super Administrator") || user.permissions.has(code))
      .map(({ id }) => id)} users={data.flatMap((record) => record.user ? [{
      id: record.user.id,
      fullName: record.user.fullName,
      email: record.user.email,
      createdAt: record.user.createdAt.toISOString(),
      phone: record.user.phone,
      position: record.position,
      branch: record.branch.name,
      branchIds: record.user.branches.map(({ branchId }) => branchId),
      branchNames: record.user.branches.map(({ branch }) => `${branch.name} · ${branch.city}`),
      roleIds: record.user.roles.map(({ role }) => role.id),
      roles: record.user.roles.map(({ role }) => role.name),
      status: record.user.status,
      onboardingStatus: record.user.onboardingStatus,
      overrides: record.user.permissionOverrides,
      activeSessions: activeSessionCountByUser.get(record.user.id) ?? 0,
      devices: record.user.sessions.map(({ userAgent, createdAt }) => ({ userAgent, createdAt: createdAt.toISOString() })),
      lastLoginAt: lastLoginByUser.get(record.user.id) ?? null,
      recentActivity: record.user.auditLogs.map(({ action, createdAt }) => ({ action, createdAt: createdAt.toISOString() })),
      canManageAccount: user.scopeAllBranches || (
        record.user.branches.length > 0 && record.user.branches.every(({ branchId }) => user.branchIds.includes(branchId))
      ),
    }] : [])} roles={roles.map((role) => ({
      id: role.id,
      name: role.name,
      description: role.description,
      permissionIds: role.permissions.map(({ permissionId }) => permissionId),
      userCount: role._count.users,
    }))} permissions={permissions} branches={branches} canManageOrganizationRoles={user.scopeAllBranches}/>;
  }

  const Icon = config.icon;
  const supported = ["branches", "customers", "suppliers"].includes(module);
  const showTable = !["branches", "products", "suppliers", "transfers", "purchasing", "customers", "prescriptions", "orders", "laboratory", "appointments", "returns", "finance", "accounting", "hr", "reports", "users", "warehouses", "audit-center", "budgets", "targets-commissions", "marketing-loyalty", "logistics", "workflow-center", "customer-support", "insurance"].includes(module);
  const unconnectedModuleMessages: Record<string, string> = {
    budgets: "Budget planning, variance tracking and approval records do not yet have a dedicated data model.",
    "targets-commissions": "Sales target dashboards reuse HR performance records; commission and payout workflows are not connected yet.",
    "marketing-loyalty": "Campaign, coupon, segmentation and loyalty point records are not connected yet.",
    logistics: "Purchase and stock-transfer workflows exist, but carrier bookings, tracking and delivery records are not connected yet.",
    "workflow-center": "Approvals are handled within existing purchasing, transfer and onboarding workflows; configurable approval rules are not connected yet.",
    "customer-support": "Customer profiles and returns exist, but support tickets, complaint resolution and satisfaction records are not connected yet.",
  };
  return (
    <div className="workspace">
      <div className="page-heading">
        <div className="heading-title"><div className="heading-icon"><Icon size={20}/></div><div><h1><LocalizedText>{config.title}</LocalizedText></h1><p><LocalizedText>{config.subtitle}</LocalizedText></p></div></div>
        <div className="heading-actions">{module === "products" && productMasterManager}{module === "products" && productCreator}{supported && <RecordCreator moduleName={config.creator ?? module}/>}</div>
      </div>
      <section className="panel">
        {inventoryAdjustment}
        {inventoryLifecycle}
        {posContent}
        {branchDirectory}
        {operationsContent}
        {productCatalog}
        {supplierDirectory}
        {customerContent}
        {opticalSalesContent}
        {financeContent}
        {accountingContent}
        {hrContent}
        {reportsContent}
        {usersContent}
        {insuranceRequestsContent}
        {showTable && <ModuleTable columns={columns} rows={rows} emptyMessage={emptyMessage}/>}
        {!supported && !["branches", "products", "customers", "suppliers", "inventory", "warehouses", "pos", "prescriptions", "orders", "laboratory", "appointments", "returns", "finance", "accounting", "hr", "reports", "users", "audit-center", "budgets", "targets-commissions", "marketing-loyalty", "logistics", "workflow-center", "customer-support"].includes(module) && (
          <div className="module-info"><CheckCircle2 size={16}/>{unconnectedModuleMessages[module] ?? "This area is permission-protected. Its records will populate when the corresponding business workflow is connected."}</div>
        )}
      </section>
    </div>
  );
}
