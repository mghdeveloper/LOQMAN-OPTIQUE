import { Building2, Package, UsersRound, Truck, Boxes, ArrowLeftRight, ShoppingCart, Eye, ClipboardList, FlaskConical, CalendarDays, RotateCcw, WalletCards, Landmark, BarChart3, Bell, ShieldCheck, Settings, CheckCircle2, Warehouse, BadgeDollarSign, Target, Megaphone, ShieldAlert, Workflow, Headset } from "lucide-react";
import { requireAnyPermission, requirePermission } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";
import { loadActiveLensPricingRules } from "@/lib/lens-pricing-matrices";
import { summarizeSaleableBatchStock } from "@/lib/inventory-batches";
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
import { LensPricingManager } from "@/components/lens-pricing-manager";
import { SupplierDirectory } from "@/components/supplier-directory";
import { InventoryLifecycleWorkspace } from "@/components/inventory-lifecycle-workspace";
import { CustomerWorkspace } from "@/components/customer-workspace";
import { PrescriptionWorkspace } from "@/components/prescription-workspace";
import { OpticalOrderWorkspace } from "@/components/optical-order-workspace";
import { AppointmentWorkspace } from "@/components/appointment-workspace";
import { ReturnsWorkspace } from "@/components/returns-workspace";
import { FinanceWorkspace } from "@/components/finance-workspace";
import { calculateRecurringExpenseForecast } from "@/lib/finance-recurring";
import { calculateLatestCashBalances, reconcileControlBalance } from "@/lib/accounting-reconciliation";
import { AccountingWorkspace } from "@/components/accounting-workspace";
import { HrWorkspace } from "@/components/hr-workspace";
import { ManagementReportsWorkspace } from "@/components/management-reports-workspace";
import { ManagementAnalyticsDashboard } from "@/components/management-analytics-dashboard";
import { hasPassedLaboratoryQualityCheck, type LaboratoryQualityCheck } from "@/lib/laboratory-qc";
import { UserAccessManager } from "@/components/user-access-manager";
import { ProductCreator } from "@/components/product-creator";
import { ProductMasterManager } from "@/components/product-master-manager";
import { WarehouseWorkspace } from "@/components/warehouse-workspace";
import { AuditCenterWorkspace } from "@/components/audit-center-workspace";
import { OperationsWorkspace } from "@/components/operations-workspace";
import { WarehouseLocationWorkspace } from "@/components/warehouse-location-workspace";
import { LocalizedText } from "@/components/language-provider";
import { InsuranceRequestsWorkspace } from "@/components/insurance-requests-workspace";
import { NotificationCenter } from "@/components/notification-center";
import { OpticalSlaPolicyManager } from "@/components/optical-sla-policy-manager";
import { SystemSettingsWorkspace } from "@/components/system-settings-workspace";
import { INSURANCE_TAX_SOURCE_TYPE } from "@/lib/insurance-tax";
import { getFinanceDateRange } from "@/lib/finance-date-range";
import { calculateCashSessionBalance, calculateMovementTotals, calculateOutstandingBalance, calculateSimplifiedOperatingResult } from "@/lib/finance-metrics";
import { canOverrideOrderPrice, canSkipPriceApproval, getPermittedStageCodes } from "@/lib/optical-workflow-permissions";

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

export default async function ModulePage({ params, searchParams }: {
  params: Promise<{ module: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { module } = await params;
  const config = pages[module];
  if (!config) {
    await requirePermission("view_dashboard");
    return <div className="workspace"><div className="empty-state"><LocalizedText>This module is not available.</LocalizedText></div></div>;
  }

  const user = module === "insurance"
    ? await requireAnyPermission(["view_insurance_requests", "manage_insurance_requests"])
    : module === "notifications"
      ? await requireAnyPermission(["view_notifications", "view_finances", "manage_payments", "view_optical_workflow", "manage_optical_workflow", "dataset_view"])
    : await requirePermission(config.permission);
  const prisma = getPrisma();
  let columns: string[] = [];
  let rows: string[][] = [];
  let posContent: React.ReactNode = null;
  let inventoryAdjustment: React.ReactNode = null;
  let branchDirectory: React.ReactNode = null;
  let operationsContent: React.ReactNode = null;
  let productCatalog: React.ReactNode = null;
  let productPricingManager: React.ReactNode = null;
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
  let settingsContent: React.ReactNode = null;
  let insuranceRequestsContent: React.ReactNode = null;
  let notificationContent: React.ReactNode = null;
  let slaPoliciesContent: React.ReactNode = null;
  let emptyMessage = `No ${config.title.toLocaleLowerCase()} records have been created yet.`;

  if (module === "notifications") {
    const [notifications, notificationPreferences] = await Promise.all([
      prisma.userNotification.findMany({
        where: { organizationId: user.organizationId, userId: user.id, dismissedAt: null, ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}) },
        orderBy: { createdAt: "desc" }, take: 200,
      }),
      prisma.notificationPreference.findMany({ where: { organizationId: user.organizationId, userId: user.id, channel: { in: ["IN_APP", "BROWSER"] } }, select: { eventType: true, channel: true, enabled: true } }),
    ]);
    notificationContent = <NotificationCenter browserNotificationsEnabled={notificationPreferences.find((preference) => preference.eventType === "*" && preference.channel === "BROWSER")?.enabled ?? false} preferences={Object.fromEntries(notificationPreferences.filter((preference) => preference.channel === "IN_APP").map((preference) => [preference.eventType, preference.enabled]))} notifications={notifications.map((notification) => ({
      id: notification.id,
      type: notification.type,
      title: notification.title,
      message: notification.message,
      href: notification.href,
      createdAt: notification.createdAt.toISOString(),
      readAt: notification.readAt?.toISOString() ?? null,
    }))}/>;
  } else if (module === "branches") {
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
    const canManageProducts = user.roles.includes("Super Administrator") || user.permissions.has("manage_products");
    const canManagePrices = user.roles.includes("Super Administrator") || user.permissions.has("manage_prices");
    const [data, categories, brands, options, suppliers, organization, lensPricingRules, lensPricingVersions] = await Promise.all([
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
      canManageProducts && canManagePrices
        ? loadActiveLensPricingRules(prisma, user.organizationId, new Date(), true)
        : Promise.resolve([]),
      canManageProducts && canManagePrices
        ? prisma.lensPricingMatrixVersion.findMany({
          where: { matrix: { organizationId: user.organizationId } },
          select: {
            id: true,
            matrixId: true,
            version: true,
            status: true,
            currencyCode: true,
            effectiveFrom: true,
            effectiveTo: true,
            matrix: { select: { name: true, productId: true, supplierId: true } },
            _count: { select: { rules: true } },
          },
          orderBy: [{ matrixId: "asc" }, { version: "desc" }],
          take: 1000,
        })
        : Promise.resolve([]),
    ]);
    if (!organization) throw new Error("Organization not found while loading product pricing.");
    rows = data.map((record) => [record.sku, record.name, record.category?.name ?? "Uncategorized", record.brand?.name ?? "—", new Intl.NumberFormat("en", { style: "currency", currency: record.currencyCode }).format(Number(record.retailPrice)), record.status]);
    if (canManageProducts) {
      productMasterManager = <ProductMasterManager records={[
        ...categories.map((record) => ({ ...record, target: "category" as const, kind: null, description: null })),
        ...brands.map((record) => ({ ...record, target: "brand" as const, kind: null, description: null })),
        ...options.map((record) => ({ ...record, target: "option" as const })),
      ]}/>;
    }
    const lensPricingRuleRows = lensPricingRules.map((rule) => ({
      id: rule.id,
      supplierId: rule.supplierId,
      supplierName: rule.supplierName,
      productId: rule.productId,
      productLabel: rule.productLabel,
      category: rule.category,
      code: rule.code,
      label: rule.label,
      minValue: rule.minValue?.toString() ?? "",
      maxValue: rule.maxValue?.toString() ?? "",
      costAmount: rule.costAmount.toString(),
      sellingAmount: rule.sellingAmount.toString(),
      perEye: rule.perEye,
      isActive: rule.isActive,
      priority: rule.priority,
      versionId: rule.versionId,
      versionNumber: rule.versionNumber,
    }));
    const lensPricingVersionRows = lensPricingVersions.map((version) => ({
      id: version.id,
      matrixId: version.matrixId,
      matrixName: version.matrix.name,
      productId: version.matrix.productId,
      supplierId: version.matrix.supplierId,
      version: version.version,
      status: version.status,
      currencyCode: version.currencyCode,
      effectiveFrom: version.effectiveFrom.toISOString(),
      effectiveTo: version.effectiveTo?.toISOString() ?? null,
      ruleCount: version._count.rules,
    }));
    if (canManageProducts && canManagePrices) {
      productCreator = <ProductCreator categories={categories} brands={brands} options={options} suppliers={suppliers} products={data.map((record) => ({ id: record.id, name: record.name, sku: record.sku, productType: record.productType }))} baseCurrencyCode={organization.baseCurrencyCode}/>;
      productPricingManager = <LensPricingManager
        rules={lensPricingRuleRows}
        versions={lensPricingVersionRows}
        suppliers={suppliers}
        lensProducts={data.filter((product) => product.productType === "OPHTHALMIC_LENS" && product.status === "ACTIVE").map((product) => ({ id: product.id, label: `${product.sku} · ${product.name}` }))}
        baseCurrencyCode={organization.baseCurrencyCode}
        canManage={canManagePrices}
      />;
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
      lensPricingRules={lensPricingRuleRows}
      lensPricingVersions={lensPricingVersionRows}
      products={data.map((record) => ({
        id: record.id,
        sku: record.sku,
        barcode: record.barcode,
        images: Array.isArray(record.images) ? record.images.filter((image): image is string => typeof image === "string") : [],
        name: record.name,
        nameAr: record.nameAr,
        nameFr: record.nameFr,
        category: record.category?.name ?? "Uncategorized",
        categoryId: record.categoryId ?? "",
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
        opticalOrder: {
          include: {
            branch: { select: { name: true } },
            items: { select: { description: true, quantity: true, unitPrice: true } },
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
          sale: claim.sale ? {
            number: claim.sale.number,
            total: claim.sale.total.toString(),
            createdAt: claim.sale.createdAt.toISOString(),
            branch: claim.sale.branch.name,
            items: claim.sale.items.map((item) => ({
              description: `${item.skuSnapshot ?? item.variant?.sku ?? item.product?.sku ?? ""} · ${item.descriptionSnapshot ?? item.product?.name ?? "Custom service"}`,
              quantity: item.quantity,
              total: (Number(item.unitPrice) * item.quantity + Number(item.taxAmount)).toFixed(2),
            })),
          } : null,
          opticalOrder: claim.opticalOrder ? {
            id: claim.opticalOrder.id,
            number: claim.opticalOrder.number,
            total: claim.opticalOrder.total.toString(),
            paidAmount: claim.opticalOrder.paidAmount.toString(),
            createdAt: claim.opticalOrder.createdAt.toISOString(),
            branch: claim.opticalOrder.branch.name,
            items: claim.opticalOrder.items.map((item) => ({
              description: item.description,
              quantity: item.quantity,
              total: (Number(item.unitPrice) * item.quantity).toFixed(2),
            })),
          } : null,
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
        opticalOrder: { select: { id: true, number: true, total: true, paidAmount: true, insuranceTaxAmount: true, createdAt: true, branch: { select: { name: true } } } },
        createdBy: { select: { fullName: true, email: true } },
      },
      orderBy: [{ status: "asc" }, { requestedAt: "asc" }],
      take: 500,
    });
    const insuranceTaxAgg = await prisma.financeEntry.aggregate({
      where: {
        organizationId: user.organizationId,
        sourceType: INSURANCE_TAX_SOURCE_TYPE,
        status: { not: "CANCELLED" },
        ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}),
      },
      _sum: { amount: true },
      _count: { _all: true },
    });
    insuranceRequestsContent = <>
      <div className="my-workspace-metrics" style={{ marginBottom: 16 }}>
        <article>
          <span><LocalizedText>Total insurance claims</LocalizedText></span>
          <strong>{requests.length}</strong>
        </article>
        <article>
          <span><LocalizedText>Automatic state insurance tax accrued</LocalizedText></span>
          <strong>{Number(insuranceTaxAgg._sum.amount ?? 0).toFixed(2)} MAD</strong>
          <small>{insuranceTaxAgg._count._all} <LocalizedText>tax entries posted to Finance</LocalizedText></small>
        </article>
      </div>
      <InsuranceRequestsWorkspace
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
        sale: request.sale ? {
          ...request.sale,
          total: request.sale.total.toString(),
          balanceAmount: request.sale.balanceAmount.toString(),
          createdAt: request.sale.createdAt.toISOString(),
        } : null,
        opticalOrder: request.opticalOrder ? {
          id: request.opticalOrder.id,
          number: request.opticalOrder.number,
          total: request.opticalOrder.total.toString(),
          balanceAmount: request.opticalOrder.total.sub(request.opticalOrder.paidAmount).toString(),
          createdAt: request.opticalOrder.createdAt.toISOString(),
          branch: request.opticalOrder.branch.name,
        } : null,
        createdBy: request.createdBy.fullName,
      }))}
    /></>;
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
        source: prescription.source,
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
    const [data, orderSummaries, invoices, paymentBranches, paymentBankAccounts, organization] = await Promise.all([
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
        select: { id: true, supplierId: true, branchId: true, supplierInvoiceNumber: true, total: true, paidAmount: true, status: true, dueAt: true },
        orderBy: { issuedAt: "desc" },
        take: 500,
      }),
      prisma.branch.findMany({
        where: { organizationId: user.organizationId, status: "ACTIVE", ...(!user.scopeAllBranches ? { id: { in: user.branchIds } } : {}) },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      }),
      prisma.bankAccount.findMany({
        where: { organizationId: user.organizationId, isActive: true, ...(!user.scopeAllBranches ? { OR: [{ branchId: null }, { branchId: { in: user.branchIds } }] } : {}) },
        select: { id: true, branchId: true, name: true, currencyCode: true },
        orderBy: { name: "asc" },
      }),
      prisma.organization.findUniqueOrThrow({ where: { id: user.organizationId }, select: { baseCurrencyCode: true } }),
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
    supplierDirectory = <SupplierDirectory branches={paymentBranches} bankAccounts={paymentBankAccounts} baseCurrencyCode={organization.baseCurrencyCode} invoices={invoices.map((invoice) => ({
      id: invoice.id,
      supplierId: invoice.supplierId,
      branchId: invoice.branchId,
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
      const [branches, openingStockBranches, products, suppliers, receivedPurchaseOrders] = await Promise.all([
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
        prisma.supplier.findMany({ where: { organizationId: user.organizationId, status: "ACTIVE" }, select: { id: true, name: true }, orderBy: { name: "asc" }, take: 200 }),
        prisma.purchaseOrder.findMany({
          where: { organizationId: user.organizationId, status: { in: ["RECEIVED", "PARTIALLY_RECEIVED"] } },
          select: { id: true, number: true, status: true, supplier: { select: { name: true } } },
          orderBy: { createdAt: "desc" },
          take: 200,
        }),
      ]);
      inventoryAdjustment = <InventoryAdjustmentPanel
        branches={openingStockBranches.map(({ id, name, warehouses }) => ({ id, label: name, warehouses: warehouses.map(({ id: warehouseId, name: warehouseName }) => ({ id: warehouseId, label: warehouseName })) }))}
        products={products.map(({ id, sku, name, variants }) => ({ id, label: `${sku} · ${name}`, variants: variants.map((variant) => ({ id: variant.id, label: `${variant.sku} · ${variant.color ?? ""} ${variant.size ?? ""}`.trim() })) }))}
        suppliers={suppliers.map(({ id, name }) => ({ id, label: name }))}
        purchaseOrders={receivedPurchaseOrders.map((po) => ({ id: po.id, label: `${po.number} · ${po.supplier.name} (${po.status})` }))}
      />;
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
    const [branches, suppliers, products, orders, lensRequirements, unregisteredLensRows, frameProcurements, workspaceLensStages, organization] = await Promise.all([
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
            purchaseOrder: { select: { id: true, number: true, status: true } },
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
      canViewLensDetails
        ? prisma.unregisteredLensProcurementRequest.findMany({
          where: {
            organizationId: user.organizationId,
            status: { not: "CANCELLED" },
            opticalOrder: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}) },
          },
          include: {
            supplier: { select: { name: true } },
            opticalOrder: {
              select: {
                id: true, number: true, branchId: true, prescriptionId: true,
                customer: { select: { fullName: true } },
                branch: { select: { name: true } },
              },
            },
          },
          orderBy: { createdAt: "desc" },
          take: 200,
        })
        : Promise.resolve([]),
      prisma.opticalFrameProcurementRequest.findMany({
        where: {
          organizationId: user.organizationId,
          ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}),
        },
        include: {
          opticalOrder: { select: { id: true, number: true, customer: { select: { fullName: true } } } },
          branch: { select: { name: true } },
          product: { select: { sku: true, name: true } },
          supplier: { select: { name: true, currencyCode: true } },
          purchaseOrder: { select: { id: true, number: true, status: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      prisma.opticalOrderWorkflowStage.findMany({
        where: {
          organizationId: user.organizationId,
          code: { in: ["LENS_SPECS_FORWARD", "LENS_SUPPLIER_ORDER", "LENS_VERIFICATION"] },
          ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}),
        },
        include: {
          order: {
            select: {
              id: true,
              number: true,
              status: true,
              customer: { select: { fullName: true } },
              branch: { select: { name: true } },
              events: { orderBy: { createdAt: "desc" }, take: 5, select: { description: true, createdAt: true } },
            },
          },
          assignedEmployee: { select: { fullName: true, user: { select: { fullName: true } } } },
        },
        orderBy: { updatedAt: "desc" },
        take: 150,
      }),
      prisma.organization.findUnique({ where: { id: user.organizationId }, select: { baseCurrencyCode: true } }),
    ]);
    if (!organization) throw new Error("Organization not found while loading purchasing.");
    if (canViewLensDetails && (lensRequirements.length || unregisteredLensRows.length)) {
      const prescriptionIds = [...new Set([
        ...lensRequirements.flatMap((requirement) => requirement.opticalOrder.prescriptionId ? [requirement.opticalOrder.prescriptionId] : []),
        ...unregisteredLensRows.flatMap((request) => request.opticalOrder.prescriptionId ? [request.opticalOrder.prescriptionId] : []),
      ])];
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
    if (canViewLensDetails && (lensRequirements.length || unregisteredLensRows.length)) {
      const readRecord = (value: Prisma.JsonValue | null | undefined): Prisma.JsonObject | null =>
        value !== null && value !== undefined && typeof value === "object" && !Array.isArray(value) ? value : null;
      const readString = (record: Prisma.JsonObject | null, key: string) => {
        const value = record?.[key];
        return value === null || value === undefined ? "" : String(value);
      };
      const readEye = (snapshot: Prisma.JsonObject | null, key: "right" | "left") => {
        const eye = readRecord(snapshot?.[key]);
        return { sph: readString(eye, "sph"), cyl: readString(eye, "cyl"), axis: readString(eye, "axis"), add: readString(eye, "add") };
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
              orderId: requirement.opticalOrder.id,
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
              purchaseOrderId: requirement.purchaseOrder?.id ?? null,
              purchaseOrderNumber: requirement.purchaseOrder?.number ?? null,
              purchaseOrderStatus: requirement.purchaseOrder?.status ?? null,
              sph: readString(eye, "sph"),
              cyl: readString(eye, "cyl"),
              axis: readString(eye, "axis"),
              add: readString(eye, "add"),
              minimumDiameter: readString(details, "minimumDiameter"),
              familySpecifications: Array.isArray(specifications) ? specifications.filter((value): value is string => typeof value === "string") : [],
              lastVerificationFailures: Array.isArray(mismatches) ? mismatches.filter((value): value is string => typeof value === "string") : [],
            };
          })}
          unregisteredRequests={unregisteredLensRows.map((request) => {
            const snapshot = readRecord(request.prescriptionSnapshot);
            const specifications = Array.isArray(request.specifications)
              ? request.specifications.flatMap((value) => {
                  const entry = readRecord(value);
                  const key = readString(entry, "key");
                  const specValue = readString(entry, "value");
                  return key && specValue ? [{ key, value: specValue }] : [];
                })
              : [];
            return {
              id: request.id,
              orderId: request.opticalOrder.id,
              orderNumber: request.opticalOrder.number,
              customerName: request.opticalOrder.customer.fullName,
              branchName: request.opticalOrder.branch.name,
              status: request.status,
              lensName: request.lensName,
              manufacturer: request.manufacturer ?? "",
              specifications,
              rightPrescription: readEye(snapshot, "right"),
              leftPrescription: readEye(snapshot, "left"),
              minimumDiameter: request.minimumDiameter?.toString() ?? "",
              supplierId: request.supplierId,
              supplierName: request.supplier?.name ?? null,
              currencyCode: request.currencyCode,
              requestReference: request.requestReference ?? "",
              supplierQuoteReference: request.supplierQuoteReference ?? "",
              quotedCost: request.quotedCost?.toString() ?? "",
              quotedExchangeRate: request.quotedExchangeRate.toString(),
              expectedLeadTimeDays: request.expectedLeadTimeDays,
              expectedAt: request.expectedAt?.toISOString() ?? null,
              quoteSubmittedById: request.quoteSubmittedById,
              supplierOrderReference: request.supplierOrderReference ?? "",
              deliveryReference: request.deliveryReference ?? "",
            };
          })}
          suppliers={suppliers.map((supplier) => ({ id: supplier.id, label: supplier.name, currencyCode: supplier.currencyCode }))}
          canQuote={user.roles.includes("Super Administrator") || user.permissions.has("create_purchase_orders")}
          canApprove={user.roles.includes("Super Administrator") || user.permissions.has("approve_purchase_orders") || canSkipPriceApproval(user)}
          canSkipPriceApproval={canSkipPriceApproval(user)}
          canReceive={user.roles.includes("Super Administrator") || user.permissions.has("receive_goods")}
          currentUserId={user.id}
        />
      </>;
    }
    if (frameProcurements.length || workspaceLensStages.length) {
      operationsContent = <>
        {operationsContent}
        {frameProcurements.length > 0 && <section className="panel" style={{ marginTop: 18, padding: 18 }}>
          <div className="panel-head"><h2 className="panel-title"><LocalizedText>Workspace frame procurement requests</LocalizedText> · {frameProcurements.length}</h2></div>
          <div className="table-wrap"><table className="data-table">
            <thead><tr><th><LocalizedText>Order</LocalizedText></th><th><LocalizedText>Customer</LocalizedText></th><th><LocalizedText>Branch</LocalizedText></th><th><LocalizedText>Frame</LocalizedText></th><th><LocalizedText>Supplier</LocalizedText></th><th><LocalizedText>PO</LocalizedText></th><th><LocalizedText>Status</LocalizedText></th></tr></thead>
            <tbody>{frameProcurements.map((req) => <tr key={req.id}>
              <td><a className="text-button" href={`/orders#optical-order-${req.opticalOrder.id}`}>{req.opticalOrder.number}</a></td>
              <td>{req.opticalOrder.customer.fullName}</td>
              <td>{req.branch.name}</td>
              <td>{req.product.sku} · {req.product.name} × {req.quantity}</td>
              <td>{req.supplier.name} ({req.supplier.currencyCode})</td>
              <td>{req.purchaseOrder?.number ?? "—"}</td>
              <td><span className={`status-pill status-${req.status.toLowerCase()}`}>{req.status.replaceAll("_", " ")}</span></td>
            </tr>)}</tbody>
          </table></div>
        </section>}
        {workspaceLensStages.length > 0 && <section className="panel" style={{ marginTop: 18, padding: 18 }}>
          <div className="panel-head"><h2 className="panel-title"><LocalizedText>Workspace supplier lens workflow queue</LocalizedText> · {workspaceLensStages.length}</h2></div>
          <div className="table-wrap"><table className="data-table">
            <thead><tr><th><LocalizedText>Order</LocalizedText></th><th><LocalizedText>Customer</LocalizedText></th><th><LocalizedText>Origin branch</LocalizedText></th><th><LocalizedText>Stage</LocalizedText></th><th><LocalizedText>Status</LocalizedText></th><th><LocalizedText>Handled by</LocalizedText></th><th><LocalizedText>Latest note / supplier ref</LocalizedText></th></tr></thead>
            <tbody>{workspaceLensStages.map((stage) => <tr key={stage.id}>
              <td><a className="text-button" href={`/orders#optical-order-${stage.order.id}`}>{stage.order.number}</a></td>
              <td>{stage.order.customer.fullName}</td>
              <td>{stage.order.branch.name}</td>
              <td><LocalizedText>{stage.label}</LocalizedText></td>
              <td><span className={`status-pill status-${stage.status.toLowerCase()}`}>{stage.status.replaceAll("_", " ")}</span></td>
              <td>{stage.assignedEmployee?.user?.fullName ?? stage.assignedEmployee?.fullName ?? "—"}</td>
              <td>{stage.order.events.find((e) => e.description?.includes("Supplier ref:"))?.description ?? stage.order.events[0]?.description ?? "—"}</td>
            </tr>)}</tbody>
          </table></div>
        </section>}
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
        select: { id: true, branchId: true, name: true, accountLastFour: true, currencyCode: true },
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
      const [products, customers, lensFamilies, prescriptions, lensPricingRules] = await Promise.all([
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
            id: true, sku: true, name: true, manufacturer: true, supplierId: true, lensSourcingType: true, retailPrice: true, taxRate: true, lensProcessingFee: true,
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
        canViewPrescriptions ? loadActiveLensPricingRules(prisma, user.organizationId) : Promise.resolve([]),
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
      ])} customers={customers} lensPricingRules={lensPricingRules.map((rule) => ({ category: rule.category, code: rule.code, label: rule.label, supplierId: rule.supplierId, productId: rule.productId, priority: rule.priority }))}
        lensFamilies={lensFamilies.map((family) => ({
          id: family.id,
          sku: family.sku,
          name: family.name,
          manufacturer: family.manufacturerOption?.name ?? family.manufacturer,
          supplierId: family.supplierId,
          lensSourcingType: family.lensSourcingType,
          retailPrice: family.retailPrice.toString(),
          taxRate: family.taxRate.toString(),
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
        canOverridePrices={canOverrideOrderPrice(user)}
        canUseUnregisteredLens={user.permissions.has("workflow_step_intake") || canOverrideOrderPrice(user)}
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
    const canCreateOpticalOrders = user.roles.includes("Super Administrator") || user.permissions.has("create_sales");
    const canViewWorkflow = user.roles.includes("Super Administrator") || user.permissions.has("view_optical_workflow") || user.permissions.has("manage_optical_workflow") || [...user.permissions].some((permission) => permission.startsWith("workflow_step_"));
    const canManageWorkflow = user.roles.includes("Super Administrator") || user.permissions.has("manage_optical_workflow");
    const canViewPurchasing = user.roles.includes("Super Administrator") || user.permissions.has("view_purchasing") || user.permissions.has("create_purchase_orders");
    const [branches, transferBranchOptions, customers, employees, products, orders, prescriptionRows, suppliers, organization, bankAccounts, labWorkstations, opticalTasks, custodyEvents, mainHubBranch] = await Promise.all([
      prisma.branch.findMany({ where: { organizationId: user.organizationId, status: "ACTIVE", ...branchFilter }, select: { id: true, name: true, isMainHub: true, taxSettings: true, operationalConfig: { select: { paymentMethods: true } } }, orderBy: { name: "asc" } }),
      canManageWorkflow
        ? prisma.branch.findMany({ where: { organizationId: user.organizationId, status: "ACTIVE" }, select: { id: true, name: true }, orderBy: { name: "asc" } })
        : Promise.resolve([]),
      prisma.customer.findMany({ where: { organizationId: user.organizationId, status: "ACTIVE", ...customerScope }, select: { id: true, fullName: true }, orderBy: { fullName: "asc" }, take: 500 }),
      prisma.employee.findMany({ where: { status: "ACTIVE", branch: { organizationId: user.organizationId, OR: [branchFilter, { isMainHub: true }] } }, include: { user: { select: { fullName: true } } }, orderBy: { employeeNumber: "asc" }, take: 500 }),
      prisma.product.findMany({
        where: { organizationId: user.organizationId, status: "ACTIVE" },
        select: {
          id: true, sku: true, name: true, retailPrice: true, purchaseCost: true, taxRate: true, productType: true, lensSourcingType: true, inventoryTracked: true,
          inventory: {
            where: { ...(user.scopeAllBranches ? {} : { branchId: { in: user.branchIds } }), warehouse: { status: "ACTIVE" } },
            select: {
              branchId: true, variantId: true, onHand: true, reserved: true,
              batches: { where: { status: "ACTIVE", quantityRemaining: { gt: 0 } }, select: { expiryDate: true, quantityRemaining: true } },
            },
          },
          variants: {
            where: { status: "ACTIVE" },
            select: {
              id: true, sku: true, color: true, size: true, retailPrice: true, purchaseCost: true,
              inventory: {
                where: { ...(user.scopeAllBranches ? {} : { branchId: { in: user.branchIds } }), warehouse: { status: "ACTIVE" } },
                select: {
                  branchId: true, onHand: true, reserved: true,
                  batches: { where: { status: "ACTIVE", quantityRemaining: { gt: 0 } }, select: { expiryDate: true, quantityRemaining: true } },
                },
              },
            },
            orderBy: { sku: "asc" },
          },
        },
        orderBy: { name: "asc" }, take: 500,
      }),
      prisma.opticalOrder.findMany({
        where: {
          organizationId: user.organizationId,
          ...(user.scopeAllBranches ? {} : {
            OR: [
              { branchId: { in: user.branchIds } },
              { branchTransfers: { some: { destinationBranchId: { in: user.branchIds }, status: { in: ["DISPATCHED", "RETURN_REQUIRED"] } } } },
              { workflowStages: { some: { assignedEmployee: { userId: user.id }, status: { in: ["READY", "IN_PROGRESS"] } } } },
            ],
          }),
        },
        include: {
          customer: { select: { id: true, fullName: true } },
          branch: { select: { name: true } },
          items: { orderBy: { id: "asc" } },
          events: { orderBy: { createdAt: "desc" }, take: 15 },
          payments: { orderBy: { paidAt: "desc" }, take: 10 },
          sale: { select: { id: true, number: true, paidAmount: true, payments: { orderBy: { paidAt: "desc" }, take: 10 } } },
          insuranceRequests: { orderBy: { requestedAt: "desc" }, take: 1 },
          opticalFrameProcurements: {
            include: {
              supplier: { select: { name: true } },
              product: { select: { sku: true, name: true } },
              purchaseOrder: { select: { id: true, number: true, status: true } },
              purchaseOrderItem: { select: { quantityReceived: true, quantityRejected: true, quantityDamaged: true } },
            },
            orderBy: { createdAt: "desc" },
          },
          stockReservations: { select: { productId: true, variantId: true, status: true } },
          labJobs: { include: { events: { orderBy: { createdAt: "desc" }, take: 15 } }, take: 1 },
          branchTransfers: {
            orderBy: { createdAt: "desc" },
            take: 1,
            include: {
              sourceBranch: { select: { name: true } },
              destinationBranch: { select: { name: true } },
              receiptDocuments: {
                where: { category: { in: ["TRANSFER_RECEIPT_PHOTO", "TRANSFER_RETURN_RECEIPT_PHOTO"] } },
                select: { id: true, category: true, originalName: true, mediaType: true, byteSize: true },
                orderBy: { uploadedAt: "desc" },
              },
            },
          },
        },
        orderBy: { createdAt: "desc" }, take: 300,
      }),
      canViewMedical
        ? prisma.customerPrescription.findMany({ where: { customer: { organizationId: user.organizationId }, ...orderBranchFilter }, select: { id: true, customerId: true, date: true, doctorName: true }, orderBy: { date: "desc" }, take: 500 })
        : Promise.resolve([]),
      canViewPurchasing
        ? prisma.supplier.findMany({ where: { organizationId: user.organizationId, status: "ACTIVE" }, select: { id: true, name: true, currencyCode: true }, orderBy: { name: "asc" }, take: 300 })
        : Promise.resolve([]),
      prisma.organization.findUnique({ where: { id: user.organizationId }, select: { baseCurrencyCode: true } }),
      canCreateOpticalOrders ? prisma.bankAccount.findMany({
        where: {
          organizationId: user.organizationId,
          isActive: true,
          ...(!user.scopeAllBranches ? { OR: [{ branchId: null }, { branchId: { in: user.branchIds } }] } : {}),
        },
        select: { id: true, branchId: true, name: true, accountLastFour: true, currencyCode: true },
        orderBy: { name: "asc" },
      }) : Promise.resolve([]),
      prisma.labWorkstation.findMany({
        where: { organizationId: user.organizationId, isActive: true, ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}) },
        select: { id: true, branchId: true, name: true, code: true },
        orderBy: { name: "asc" },
      }),
      prisma.opticalTask.findMany({
        where: { organizationId: user.organizationId, status: { notIn: ["COMPLETED", "CANCELLED"] }, ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}) },
        include: { assignee: { include: { user: { select: { fullName: true } } } }, order: { select: { number: true } }, labJob: { select: { number: true } } },
        orderBy: [{ dueAt: "asc" }, { priority: "desc" }],
        take: 300,
      }),
      prisma.opticalCustodyEvent.findMany({
        where: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}) },
        orderBy: { occurredAt: "desc" },
        take: 200,
      }),
      prisma.branch.findFirst({
        where: { organizationId: user.organizationId, status: "ACTIVE", isMainHub: true },
        select: { id: true, employees: { where: { status: "ACTIVE" }, select: { id: true, branchId: true, employeeNumber: true, fullName: true, user: { select: { fullName: true } } }, orderBy: { employeeNumber: "asc" } } },
      }),
    ]);
    const [workflowStages, workflowIssues] = canViewWorkflow && orders.length
      ? await Promise.all([
          prisma.opticalOrderWorkflowStage.findMany({
            where: { organizationId: user.organizationId, orderId: { in: orders.map(({ id }) => id) } },
            orderBy: [{ orderId: "asc" }, { sequence: "asc" }],
            select: {
              id: true, orderId: true, dependencySnapshot: true, dependencyEvaluation: true,
              code: true, label: true, status: true, required: true, assignedEmployeeId: true,
              assignedDepartment: true, assignedRoleId: true, assignedDepartmentId: true, dueAt: true,
              instructionsSnapshot: true, checklistSnapshot: true, checklistResults: true, executionCycle: true,
              assignedEmployee: { select: { employeeNumber: true, user: { select: { fullName: true } } } },
              assignedRole: { select: { id: true, name: true } },
              events: { orderBy: { createdAt: "desc" }, take: 25 },
            },
          }),
          prisma.opticalOrderIssue.findMany({
            where: { organizationId: user.organizationId, orderId: { in: orders.map(({ id }) => id) } },
            orderBy: { createdAt: "desc" },
            include: {
              reporter: { select: { fullName: true } },
              assignedEmployee: { include: { user: { select: { fullName: true } } } },
              evidence: { include: { document: { select: { id: true, originalName: true } }, uploadedBy: { select: { fullName: true } } }, orderBy: { createdAt: "desc" } },
              correctiveActions: { include: { assignee: { include: { user: { select: { fullName: true } } } } }, orderBy: { createdAt: "asc" } },
            },
          }),
        ])
      : [[], []];
    const workflowTemplateRows = canViewWorkflow || canManageWorkflow
        ? await prisma.opticalWorkflowTemplate.findMany({
            where: {
              organizationId: user.organizationId,
              ...(user.scopeAllBranches ? {} : { OR: [{ branchId: null }, { branchId: { in: user.branchIds } }] }),
            },
            include: { branch: { select: { name: true } } },
            orderBy: [{ branchId: "asc" }, { name: "asc" }],
          })
        : [];
    const [workflowDepartments, workflowRoles] = canManageWorkflow
      ? await Promise.all([
          prisma.department.findMany({
            where: { OR: [{ organizationId: user.organizationId }, { organizationId: null }] },
            select: { id: true, name: true },
            orderBy: { name: "asc" },
          }),
          prisma.role.findMany({
            where: { organizationId: user.organizationId },
            select: { id: true, name: true },
            orderBy: { name: "asc" },
          }),
        ])
      : [[], []];
    const workflowDocumentRows = canViewWorkflow && orders.length
        ? await prisma.opticalWorkflowDocument.findMany({
            where: {
              organizationId: user.organizationId,
              orderId: { in: orders.map(({ id }) => id) },
              branch: user.scopeAllBranches ? {} : { id: { in: user.branchIds } },
            },
            select: {
              id: true,
              orderId: true,
              documentKey: true,
              version: true,
              category: true,
              originalName: true,
              mediaType: true,
              byteSize: true,
              sha256: true,
              uploadedAt: true,
              uploadedBy: { select: { fullName: true } },
            },
            orderBy: [{ documentKey: "asc" }, { version: "desc" }],
          })
        : [];
    const workflowTaskRows = canViewWorkflow && module === "orders"
        ? await prisma.opticalOrderWorkflowStage.findMany({
            where: {
              organizationId: user.organizationId,
              branch: user.scopeAllBranches ? {} : { id: { in: user.branchIds } },
              status: { in: ["READY", "IN_PROGRESS"] },
              order: { status: { notIn: ["CANCELLED", "DELIVERED"] } },
            },
            select: {
              id: true,
              orderId: true,
              label: true,
              status: true,
              dueAt: true,
              assignedDepartment: true,
              assignedEmployee: { select: { employeeNumber: true, user: { select: { fullName: true } } } },
              order: { select: { number: true, customer: { select: { fullName: true } }, branch: { select: { name: true } } } },
            },
            orderBy: [{ dueAt: { sort: "asc", nulls: "last" } }, { updatedAt: "asc" }],
            take: 1000,
          })
        : [];
    const workflowTemplates = workflowTemplateRows.filter((template) => template.isActive).map((template) => ({
        id: template.id,
        branchId: template.branchId,
        branchName: template.branch?.name ?? null,
        name: template.name,
        description: template.description,
        revision: template.revision,
        isActive: template.isActive,
        isDefault: template.isDefault,
        requiresFrame: template.requiresFrame,
        requiresInsurance: template.requiresInsurance,
        requiresLens: template.requiresLens,
        requiresAccessories: template.requiresAccessories,
        defaultDueDays: template.defaultDueDays,
        escalationAfterDays: template.escalationAfterDays,
        defaultDepartment: template.defaultDepartment,
        stagePolicies: template.stagePolicies as Record<string, import("@/lib/optical-workflow").OpticalWorkflowStagePolicy>,
    }));
    const editableWorkflowTemplates = workflowTemplateRows
        .filter((template) => user.scopeAllBranches || Boolean(template.branchId && user.branchIds.includes(template.branchId)))
        .map((template) => ({
          id: template.id,
          branchId: template.branchId,
          branchName: template.branch?.name ?? null,
          name: template.name,
          description: template.description,
          revision: template.revision,
          isActive: template.isActive,
          isDefault: template.isDefault,
          requiresFrame: template.requiresFrame,
          requiresInsurance: template.requiresInsurance,
          requiresLens: template.requiresLens,
          requiresAccessories: template.requiresAccessories,
          defaultDueDays: template.defaultDueDays,
          escalationAfterDays: template.escalationAfterDays,
          defaultDepartment: template.defaultDepartment,
          stagePolicies: template.stagePolicies as Record<string, import("@/lib/optical-workflow").OpticalWorkflowStagePolicy>,
        }));
    const workflowStagesByOrder = new Map<string, typeof workflowStages>();
    for (const stage of workflowStages) workflowStagesByOrder.set(stage.orderId, [...(workflowStagesByOrder.get(stage.orderId) ?? []), stage]);
    const workflowIssuesByOrder = new Map<string, typeof workflowIssues>();
    for (const issue of workflowIssues) workflowIssuesByOrder.set(issue.orderId, [...(workflowIssuesByOrder.get(issue.orderId) ?? []), issue]);
    const workflowDocumentsByOrder = new Map<string, typeof workflowDocumentRows>();
    for (const document of workflowDocumentRows) workflowDocumentsByOrder.set(document.orderId, [...(workflowDocumentsByOrder.get(document.orderId) ?? []), document]);
    opticalSalesContent = <OpticalOrderWorkspace
      view={module}
      canCreate={user.roles.includes("Super Administrator") || user.permissions.has("create_sales")}
      canViewWorkflow={canViewWorkflow}
      canManageWorkflow={canManageWorkflow}
      permittedStageCodes={getPermittedStageCodes(user.permissions, user.roles)}
      currentEmployeeIds={employees.filter((employee) => employee.userId === user.id).map((employee) => employee.id)}
      canCreateInsuranceRequests={user.roles.includes("Super Administrator") || user.permissions.has("create_insurance_requests")}
      canManageInsuranceRequests={user.roles.includes("Super Administrator") || user.permissions.has("manage_insurance_requests")}
      canProcureFrames={canManageWorkflow && canViewPurchasing && (user.roles.includes("Super Administrator") || user.permissions.has("create_purchase_orders"))}
      canReceiveFrames={user.roles.includes("Super Administrator") || user.permissions.has("receive_goods")}
      suppliers={suppliers.map((supplier) => ({ id: supplier.id, label: supplier.name, currencyCode: supplier.currencyCode }))}
      baseCurrencyCode={organization?.baseCurrencyCode ?? "MAD"}
      workflowTemplates={workflowTemplates}
      editableWorkflowTemplates={editableWorkflowTemplates}
      canManageGlobalTemplates={user.scopeAllBranches}
      workflowDepartments={workflowDepartments.map((department) => ({ id: department.id, label: department.name }))}
      workflowRoles={workflowRoles.map((role) => ({ id: role.id, label: role.name }))}
      workflowTasksAsOf={new Date().toISOString()}
      workflowTasks={workflowTaskRows.map((task) => ({
        id: task.id,
        orderId: task.orderId,
        orderNumber: task.order.number,
        customer: task.order.customer.fullName,
        branch: task.order.branch.name,
        stageLabel: task.label,
        status: task.status,
        dueAt: task.dueAt?.toISOString() ?? null,
        assignee: task.assignedEmployee?.user?.fullName ?? task.assignedEmployee?.employeeNumber ?? null,
        department: task.assignedDepartment,
      }))}
      branches={branches.map((branch) => ({
        id: branch.id,
        label: branch.name,
        isMainHub: branch.isMainHub,
        defaultTaxRate:
          typeof branch.taxSettings === "object" &&
          branch.taxSettings !== null &&
          !Array.isArray(branch.taxSettings) &&
          typeof (branch.taxSettings as { standardRate?: unknown }).standardRate === "number" &&
          Number.isFinite((branch.taxSettings as { standardRate: number }).standardRate)
            ? (branch.taxSettings as { standardRate: number }).standardRate
            : 0,
        paymentMethods: Array.isArray(branch.operationalConfig?.paymentMethods)
          ? branch.operationalConfig.paymentMethods.filter((method): method is string => typeof method === "string")
          : [],
      }))}
      transferBranches={transferBranchOptions.map((branch) => ({ id: branch.id, label: branch.name }))}
      mainHubBranchId={mainHubBranch?.id ?? null}
      mainHubEmployees={mainHubBranch?.employees.map((employee) => ({ id: employee.id, label: employee.user?.fullName ?? employee.fullName ?? employee.employeeNumber, branchId: employee.branchId })) ?? []}
      customers={customers.map((customer) => ({ id: customer.id, label: customer.fullName }))}
      employees={employees.map((employee) => ({ id: employee.id, label: employee.user?.fullName ?? employee.employeeNumber, branchId: employee.branchId }))}
      products={products.map((product) => ({
        id: product.id,
        sku: product.sku,
        name: product.name,
        price: product.retailPrice.toString(),
        purchaseCost: product.purchaseCost.toString(),
        taxRate: product.taxRate.toString(),
        productType: product.productType,
        lensSourcingType: product.lensSourcingType,
        inventoryTracked: product.inventoryTracked,
        inventory: product.inventory.map((balance) => ({
          branchId: balance.branchId, variantId: balance.variantId,
          availableQuantity: summarizeSaleableBatchStock(balance, balance.batches).availableQuantity,
        })),
        variants: product.variants.map((variant) => ({
          id: variant.id, sku: variant.sku, color: variant.color, size: variant.size,
          price: variant.retailPrice?.toString() ?? null, purchaseCost: variant.purchaseCost?.toString() ?? null,
          inventory: variant.inventory.map((balance) => ({
            branchId: balance.branchId,
            availableQuantity: summarizeSaleableBatchStock(balance, balance.batches).availableQuantity,
          })),
        })),
      }))}
      bankAccounts={bankAccounts}
      labWorkstations={labWorkstations}
      opticalTasks={opticalTasks.map((task) => ({
        id: task.id,
        branchId: task.branchId,
        assigneeId: task.assigneeId,
        assignee: task.assignee?.fullName ?? task.assignee?.user?.fullName ?? null,
        orderNumber: task.order?.number ?? null,
        labJobNumber: task.labJob?.number ?? null,
        title: task.title,
        description: task.description,
        type: task.type,
        status: task.status,
        priority: task.priority,
        dueAt: task.dueAt?.toISOString() ?? null,
      }))}
      custodyEvents={custodyEvents.map((event) => ({
        id: event.id,
        orderId: event.orderId,
        eventType: event.eventType,
        status: event.status,
        handedToName: event.handedToName,
        receivedByName: event.receivedByName,
        identityRef: event.identityRef,
        occurredAt: event.occurredAt.toISOString(),
      }))}
      prescriptions={prescriptionRows.map((prescription) => ({ id: prescription.id, customerId: prescription.customerId, label: `${prescription.date.toLocaleDateString()}${prescription.doctorName ? ` · ${prescription.doctorName}` : ""}` }))}
      orders={orders.map((order) => {
        const job = order.labJobs[0];
        return {
          id: order.id,
          branchId: order.branchId,
          number: order.number,
          status: order.status,
          total: order.total.toString(),
          deposit: order.deposit.toString(),
          paidAmount: order.sale?.paidAmount.toString() ?? order.paidAmount.toString(),
          invoiceId: order.sale?.id ?? null,
          invoiceNumber: order.sale?.number ?? null,
          paperworkInvoiceReference: order.paperworkInvoiceReference,
          expectedAt: order.expectedAt?.toISOString() ?? null,
          createdAt: order.createdAt.toISOString(),
          branch: order.branch.name,
          customer: order.customer.fullName,
          customerId: order.customerId,
          prescriptionId: order.prescriptionId,
          lensOrderDetails: canViewMedical ? order.lensOrderDetails : null,
          notes: order.notes,
          insuranceRequest: order.insuranceRequests[0] ? {
            id: order.insuranceRequests[0].id,
            number: order.insuranceRequests[0].number,
            status: order.insuranceRequests[0].status,
            insurerName: order.insuranceRequests[0].insurerName,
            policyNumber: order.insuranceRequests[0].policyNumber,
            memberNumber: order.insuranceRequests[0].memberNumber,
            claimReference: order.insuranceRequests[0].claimReference,
            notes: order.insuranceRequests[0].notes,
          } : null,
          frameProcurement: order.opticalFrameProcurements[0] ? {
            id: order.opticalFrameProcurements[0].id,
            status: order.opticalFrameProcurements[0].status,
            productId: order.opticalFrameProcurements[0].productId,
            variantId: order.opticalFrameProcurements[0].variantId,
            quantity: order.opticalFrameProcurements[0].quantity,
            productName: order.opticalFrameProcurements[0].product.name,
            productSku: order.opticalFrameProcurements[0].product.sku,
            supplierName: order.opticalFrameProcurements[0].supplier.name,
            purchaseOrderId: order.opticalFrameProcurements[0].purchaseOrder?.id ?? null,
            purchaseOrderItemId: order.opticalFrameProcurements[0].purchaseOrderItemId,
            purchaseOrderNumber: order.opticalFrameProcurements[0].purchaseOrder?.number ?? null,
            purchaseOrderStatus: order.opticalFrameProcurements[0].purchaseOrder?.status ?? null,
            remainingQuantity: Math.max(0, order.opticalFrameProcurements[0].quantity
              - (order.opticalFrameProcurements[0].purchaseOrderItem?.quantityReceived ?? 0)
              - (order.opticalFrameProcurements[0].purchaseOrderItem?.quantityRejected ?? 0)
              - (order.opticalFrameProcurements[0].purchaseOrderItem?.quantityDamaged ?? 0)),
            stockReserved: order.stockReservations.some((reservation) =>
              reservation.productId === order.opticalFrameProcurements[0]?.productId &&
              reservation.variantId === order.opticalFrameProcurements[0]?.variantId &&
              ["RESERVED", "CONSUMED"].includes(reservation.status)
            ),
          } : null,
          workflowStages: (workflowStagesByOrder.get(order.id) ?? []).map((stage) => ({
            id: stage.id,
            code: stage.code,
            label: stage.label,
            status: stage.status,
            effectiveState: stage.dependencyEvaluation && typeof stage.dependencyEvaluation === "object" && !Array.isArray(stage.dependencyEvaluation) && typeof (stage.dependencyEvaluation as Prisma.JsonObject).state === "string"
              ? String((stage.dependencyEvaluation as Prisma.JsonObject).state)
              : stage.status === "BLOCKED" ? "LOCKED" : stage.status === "REJECTED" ? "FAILED" : stage.status === "SKIPPED" ? "NOT_APPLICABLE" : stage.status,
            readinessReasons: stage.dependencyEvaluation && typeof stage.dependencyEvaluation === "object" && !Array.isArray(stage.dependencyEvaluation) && Array.isArray((stage.dependencyEvaluation as Prisma.JsonObject).reasons)
              ? ((stage.dependencyEvaluation as Prisma.JsonObject).reasons as Prisma.JsonArray).flatMap((entry) => entry && typeof entry === "object" && !Array.isArray(entry) && typeof entry.explanation === "string" ? [entry.explanation] : [])
              : [],
            dependencyRules: (() => {
              const evaluation = stage.dependencyEvaluation && typeof stage.dependencyEvaluation === "object" && !Array.isArray(stage.dependencyEvaluation) ? stage.dependencyEvaluation as Prisma.JsonObject : null;
              const rules = Array.isArray(evaluation?.dependencies) ? evaluation.dependencies : Array.isArray(stage.dependencySnapshot) ? stage.dependencySnapshot : [];
              return rules.flatMap((entry) => entry && typeof entry === "object" && !Array.isArray(entry) ? [{ id: String(entry.id ?? ""), explanation: String(entry.explanation ?? ""), state: typeof entry.state === "string" ? entry.state : undefined, mandatory: entry.mandatory === true, overridePermissions: Array.isArray(entry.overridePermissions) ? entry.overridePermissions.filter((permission): permission is string => typeof permission === "string") : [] }] : []);
            })(),
            required: stage.required,
            assignedEmployeeId: stage.assignedEmployeeId,
            assignedEmployeeName: stage.assignedEmployee?.user?.fullName ?? stage.assignedEmployee?.employeeNumber ?? null,
            assignedDepartment: stage.assignedDepartment,
            assignedRoleId: stage.assignedRoleId,
            assignedRoleName: stage.assignedRole?.name ?? null,
            assignedDepartmentId: stage.assignedDepartmentId,
            dueAt: stage.dueAt?.toISOString() ?? null,
            instructions: stage.instructionsSnapshot ?? "",
            checklist: Array.isArray(stage.checklistSnapshot) ? stage.checklistSnapshot.filter((item): item is string => typeof item === "string") : [],
            checklistResults: stage.checklistResults && typeof stage.checklistResults === "object" && !Array.isArray(stage.checklistResults) ? stage.checklistResults as Record<string, boolean> : {},
            events: stage.events.map((event) => ({
              id: event.id,
              action: event.action,
              actorName: event.actorNameSnapshot,
              role: event.roleSnapshot,
              previousStatus: event.previousStatus,
              newStatus: event.newStatus,
              notes: event.notes,
              createdAt: event.createdAt.toISOString(),
              relatedEventId: event.relatedEventId,
              previousDueAt: event.previousDueAt?.toISOString() ?? null,
              newDueAt: event.newDueAt?.toISOString() ?? null,
              previousAssignee: event.previousAssignedEmployeeNameSnapshot,
              newAssignee: event.newAssignedEmployeeNameSnapshot,
            })),
          })),
          branchTransfer: order.branchTransfers[0] ? {
            id: order.branchTransfers[0].id,
            status: order.branchTransfers[0].status,
            sourceBranchId: order.branchTransfers[0].sourceBranchId,
            sourceBranchName: order.branchTransfers[0].sourceBranch.name,
            destinationBranchId: order.branchTransfers[0].destinationBranchId,
            destinationBranchName: order.branchTransfers[0].destinationBranch.name,
            requestNote: order.branchTransfers[0].requestNote,
            dispatchReference: order.branchTransfers[0].dispatchReference,
            dispatchNote: order.branchTransfers[0].dispatchNote,
            receiptNote: order.branchTransfers[0].receiptNote,
            receivedByName: order.branchTransfers[0].receivedByName,
            receiverIdentityRef: order.branchTransfers[0].receiverIdentityRef,
            receiverSignatureRef: order.branchTransfers[0].receiverSignatureRef,
            returnDispatchReference: order.branchTransfers[0].returnDispatchReference,
            returnHandedToName: order.branchTransfers[0].returnHandedToName,
            returnReceivedByName: order.branchTransfers[0].returnReceivedByName,
            returnIdentityRef: order.branchTransfers[0].returnIdentityRef,
            returnSignatureRef: order.branchTransfers[0].returnSignatureRef,
            returnNote: order.branchTransfers[0].returnNote,
            receiptDocuments: order.branchTransfers[0].receiptDocuments,
          } : null,
          workflowDocuments: (workflowDocumentsByOrder.get(order.id) ?? []).map((document) => ({
            id: document.id,
            documentKey: document.documentKey,
            version: document.version,
            category: document.category,
            originalName: document.originalName,
            mediaType: document.mediaType,
            byteSize: document.byteSize,
            sha256: document.sha256,
            uploadedAt: document.uploadedAt.toISOString(),
            uploadedBy: document.uploadedBy.fullName,
          })),
          issues: (workflowIssuesByOrder.get(order.id) ?? []).map((issue) => ({
            id: issue.id,
            issueNumber: issue.issueNumber,
            category: issue.category,
            subcategory: issue.subcategory,
            severity: issue.severity,
            status: issue.status,
            blockScope: issue.blockScope,
            affectedResources: issue.affectedResources,
            affectedTaskCodes: issue.affectedTaskCodes,
            supplierReference: issue.supplierReference,
            customerReference: issue.customerReference,
            shipmentReference: issue.shipmentReference,
            recurrenceOfId: issue.recurrenceOfId,
            description: issue.description,
            stageId: issue.stageId,
            linkedEventId: issue.linkedEventId,
            reporterName: issue.reporter.fullName,
            assignedEmployeeId: issue.assignedEmployeeId,
            assignedEmployeeName: issue.assignedEmployee?.user?.fullName ?? issue.assignedEmployee?.employeeNumber ?? null,
            rootCause: issue.rootCause,
            correctiveAction: issue.correctiveAction,
            resolutionNotes: issue.resolutionNotes,
            rootCauseCategory: issue.rootCauseCategory,
            investigationFindings: issue.investigationFindings,
            correctionPerformed: issue.correctionPerformed,
            preventiveAction: issue.preventiveAction,
            verificationMethod: issue.verificationMethod,
            verificationResult: issue.verificationResult,
            evidence: issue.evidence.map((row) => ({ id: row.id, documentId: row.documentId, documentName: row.document.originalName, evidenceType: row.evidenceType, description: row.description, uploadedBy: row.uploadedBy.fullName, createdAt: row.createdAt.toISOString() })),
            correctiveActions: issue.correctiveActions.map((row) => ({ id: row.id, type: row.type, title: row.title, description: row.description, status: row.status, assigneeName: row.assignee?.user?.fullName ?? row.assignee?.employeeNumber ?? null, dueAt: row.dueAt?.toISOString() ?? null, completionNotes: row.completionNotes })),
          })),
          items: order.items.map((item) => ({ id: item.id, description: item.description, quantity: item.quantity, unitPrice: item.unitPrice.toString() })),
          events: order.events.map((event) => ({ id: event.id, status: event.status, description: event.description, createdAt: event.createdAt.toISOString() })),
          payments: order.sale?.payments.map((payment) => ({ id: payment.id, amount: payment.amount.toString(), method: payment.method, createdAt: payment.paidAt.toISOString() }))
            ?? order.payments.map((payment) => ({ id: payment.id, amount: payment.amount.toString(), method: payment.method, createdAt: payment.paidAt.toISOString() })),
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
          opticalOrder: { select: { id: true, number: true, prescriptionSnapshot: true, prescription: { select: { source: true } } } },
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
          opticalOrder: { select: { id: true, number: true, prescriptionSnapshot: true, prescription: { select: { source: true } } } },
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
        opticalOrderId: sale.opticalOrder?.id ?? null,
        opticalOrderNumber: sale.opticalOrder?.number ?? null,
        branch: sale.branch.name,
        createdAt: sale.createdAt.toISOString(),
        items: sale.items.map((item) => ({
          id: item.id,
          sku: item.skuSnapshot ?? item.variant?.sku ?? item.product?.sku ?? "",
          name: item.descriptionSnapshot ?? item.product?.name ?? "Custom service",
          quantity: item.quantity,
          unitPrice: item.unitPrice.toString(),
          taxAmount: item.taxAmount.toString(),
          isCatalogProduct: item.productId !== null,
        })),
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
        opticalOrderNumber: record.opticalOrder?.number ?? null,
        prescriptionSource: (() => {
          const snap = record.opticalOrder?.prescriptionSnapshot;
          if (snap && typeof snap === "object" && !Array.isArray(snap) && typeof snap.source === "string") return snap.source;
          return record.opticalOrder?.prescription?.source ?? null;
        })(),
        creditNoteNumber: record.creditNote?.number ?? null,
        resolution: record.resolution,
        items: record.items.map((item) => ({
          id: item.id,
          quantity: item.quantity,
          sku: item.saleItem.variant?.sku ?? item.saleItem.product?.sku ?? item.saleItem.skuSnapshot ?? "",
          name: item.saleItem.descriptionSnapshot ?? item.saleItem.product?.name ?? "Custom service",
          restock: item.restock,
          itemCondition: item.itemCondition,
        })),
      }))}
    />;
  } else if (module === "finance" || module === "accounting") {
    if (module === "finance") {
      const filters = await searchParams;
      const branches = await prisma.branch.findMany({
        where: { organizationId: user.organizationId, status: "ACTIVE", ...(!user.scopeAllBranches ? { id: { in: user.branchIds } } : {}) },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      });
      const requestedBranchId = typeof filters.branchId === "string" ? filters.branchId : "";
      const selectedBranchId = branches.some((branch) => branch.id === requestedBranchId) ? requestedBranchId : "";
      const dateRange = getFinanceDateRange({
        period: typeof filters.period === "string" ? filters.period : undefined,
        dateFrom: typeof filters.dateFrom === "string" ? filters.dateFrom : undefined,
        dateTo: typeof filters.dateTo === "string" ? filters.dateTo : undefined,
      });
      const organization = await prisma.organization.findUnique({
        where: { id: user.organizationId },
        select: { baseCurrencyCode: true },
      });
      if (!organization) throw new Error("Finance organization was not found.");
      const dateFilter = dateRange.startAt && dateRange.endBefore ? { gte: dateRange.startAt, lt: dateRange.endBefore } : undefined;
      const branchFilter = selectedBranchId
        ? { branchId: selectedBranchId }
        : user.scopeAllBranches ? {} : { branchId: { in: user.branchIds } };
      const accessibleBankAccountWhere = {
        organizationId: user.organizationId,
        ...(selectedBranchId
          ? { OR: [{ branchId: null }, { branchId: selectedBranchId }] }
          : !user.scopeAllBranches ? { OR: [{ branchId: null }, { branchId: { in: user.branchIds } }] } : {}),
      };
      const openSaleWhere = {
        organizationId: user.organizationId,
        ...branchFilter,
        status: { notIn: ["VOID", "CANCELLED", "REFUNDED"] },
        balanceAmount: { gt: 0 },
      };
      const openSupplierInvoiceWhere = {
        organizationId: user.organizationId,
        ...branchFilter,
        status: { in: ["OPEN", "PARTIALLY_PAID"] as ["OPEN", "PARTIALLY_PAID"] },
      };
      const forecastThrough = new Date();
      forecastThrough.setUTCHours(23, 59, 59, 999);
      forecastThrough.setUTCDate(forecastThrough.getUTCDate() + 30);
      const forecastSupplierInvoiceWhere = { ...openSupplierInvoiceWhere, dueAt: { lte: forecastThrough } };
      const [entries, legacyExpenses, cashSessions, sales, salesCogs, resolvedCostSales, pendingCostSales, purchases, bankAccounts, bankBalanceRows,
        bankFlowRows, cashFlowRows, operatingExpenseEntries, legacyExpenseTotal, otherIncomeEntries,
        receivableSummary, receivableRows, payableSummary, supplierPaymentBaseTotal, payableRows,
        financeTransfers, statementLines, unmatchedBankTransactions, forecastReceivableSummary,
        forecastPayableSummary, forecastSupplierPaymentTotal, recurringExpenses, paidFinanceEntryCount,
        financeJournalCount, financeJournalDraftCount] = await Promise.all([
        prisma.financeEntry.findMany({ where: { organizationId: user.organizationId, ...branchFilter, ...(dateFilter ? { incurredAt: dateFilter } : {}) }, include: { branch: { select: { name: true } }, recordedBy: { select: { fullName: true } }, attachments: { select: { id: true, originalName: true } } }, orderBy: { incurredAt: "desc" }, take: 250 }),
        prisma.expense.findMany({ where: { organizationId: user.organizationId, ...branchFilter, status: { not: "VOID" }, ...(dateFilter ? { incurredAt: dateFilter } : {}) }, orderBy: { incurredAt: "desc" }, take: 250 }),
        prisma.cashSession.findMany({ where: { organizationId: user.organizationId, ...branchFilter, OR: [{ status: { in: ["OPEN", "PENDING_APPROVAL"] } }, ...(dateFilter ? [{ openedAt: dateFilter }] : [])] }, include: { branch: { select: { name: true } }, openedBy: { select: { fullName: true } }, movements: { orderBy: { createdAt: "asc" } } }, orderBy: { openedAt: "desc" }, take: 100 }),
        prisma.sale.aggregate({ where: { organizationId: user.organizationId, ...branchFilter, status: { notIn: ["VOID", "CANCELLED", "REFUNDED"] }, ...(dateFilter ? { createdAt: dateFilter } : {}) }, _sum: { total: true } }),
        prisma.sale.findMany({
          where: {
            organizationId: user.organizationId,
            ...branchFilter,
            status: { notIn: ["VOID", "CANCELLED", "REFUNDED"] },
            OR: [{ manualCostTotal: { not: null } }, { items: { none: { isCustomPending: true } } }],
            ...(dateFilter ? { createdAt: dateFilter } : {}),
          },
          select: { costAmount: true, manualCostTotal: true },
        }),
        prisma.sale.aggregate({
          where: {
            organizationId: user.organizationId,
            ...branchFilter,
            status: { notIn: ["VOID", "CANCELLED", "REFUNDED"] },
            OR: [{ manualCostTotal: { not: null } }, { items: { none: { isCustomPending: true } } }],
            ...(dateFilter ? { createdAt: dateFilter } : {}),
          },
          _sum: { total: true },
        }),
        prisma.sale.count({
          where: {
            organizationId: user.organizationId,
            ...branchFilter,
            status: { notIn: ["VOID", "CANCELLED", "REFUNDED"] },
            manualCostTotal: null,
            items: { some: { isCustomPending: true } },
            ...(dateFilter ? { createdAt: dateFilter } : {}),
          },
        }),
        prisma.supplierInvoice.aggregate({ where: { organizationId: user.organizationId, ...branchFilter, status: { not: "VOID" }, ...(dateFilter ? { issuedAt: dateFilter } : {}) }, _sum: { baseCurrencyTotal: true } }),
        prisma.bankAccount.findMany({ where: accessibleBankAccountWhere, include: { branch: { select: { name: true } } }, orderBy: [{ branchId: "asc" }, { name: "asc" }] }),
        prisma.bankTransaction.groupBy({ by: ["bankAccountId"], where: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}) }, _sum: { amount: true } }),
        prisma.bankTransaction.findMany({ where: { organizationId: user.organizationId, ...branchFilter, bankAccount: { currencyCode: organization.baseCurrencyCode }, type: { notIn: ["INTERNAL_TRANSFER_IN", "INTERNAL_TRANSFER_OUT"] }, ...(dateFilter ? { occurredAt: dateFilter } : {}) }, select: { amount: true } }),
        prisma.cashMovement.findMany({ where: { session: { organizationId: user.organizationId, ...branchFilter }, ...(dateFilter ? { createdAt: dateFilter } : {}) }, select: { type: true, amount: true } }),
        prisma.financeEntry.aggregate({ where: { organizationId: user.organizationId, ...branchFilter, type: "EXPENSE", status: { in: ["APPROVED", "PAID"] }, ...(dateFilter ? { incurredAt: dateFilter } : {}) }, _sum: { amount: true } }),
        prisma.expense.aggregate({ where: { organizationId: user.organizationId, ...branchFilter, status: { not: "VOID" }, ...(dateFilter ? { incurredAt: dateFilter } : {}) }, _sum: { amount: true } }),
        prisma.financeEntry.aggregate({ where: { organizationId: user.organizationId, ...branchFilter, type: "INCOME", status: { in: ["APPROVED", "PAID"] }, ...(dateFilter ? { incurredAt: dateFilter } : {}) }, _sum: { amount: true } }),
        prisma.sale.aggregate({ where: openSaleWhere, _sum: { balanceAmount: true } }),
        prisma.sale.findMany({ where: openSaleWhere, include: { customer: { select: { fullName: true } }, branch: { select: { name: true } } }, orderBy: [{ dueAt: "asc" }, { createdAt: "asc" }], take: 300 }),
        prisma.supplierInvoice.aggregate({ where: openSupplierInvoiceWhere, _sum: { baseCurrencyTotal: true } }),
        prisma.supplierPayment.aggregate({ where: { organizationId: user.organizationId, invoice: { organizationId: user.organizationId, ...branchFilter, status: { in: ["OPEN", "PARTIALLY_PAID"] } } }, _sum: { baseCurrencyAmount: true } }),
        prisma.supplierInvoice.findMany({ where: openSupplierInvoiceWhere, include: { supplier: { select: { name: true } }, branch: { select: { name: true } }, payments: { select: { amount: true } } }, orderBy: [{ dueAt: "asc" }, { issuedAt: "asc" }], take: 300 }),
        prisma.financeTransfer.findMany({
          where: {
            organizationId: user.organizationId,
            ...(user.scopeAllBranches ? {} : { sourceBranchId: { in: user.branchIds }, destinationBranchId: { in: user.branchIds } }),
            ...(selectedBranchId ? { OR: [{ sourceBranchId: selectedBranchId }, { destinationBranchId: selectedBranchId }] } : {}),
          },
          include: {
            sourceBranch: { select: { name: true } },
            destinationBranch: { select: { name: true } },
            sourceCashSession: { select: { registerName: true } },
            destinationCashSession: { select: { registerName: true } },
            sourceBankAccount: { select: { name: true } },
            destinationBankAccount: { select: { name: true } },
            requestedBy: { select: { fullName: true } },
          },
          orderBy: { createdAt: "desc" },
          take: 100,
        }),
        prisma.bankStatementLine.findMany({
          where: {
            organizationId: user.organizationId,
            bankAccount: selectedBranchId
              ? { ...accessibleBankAccountWhere, OR: [{ branchId: null }, { branchId: selectedBranchId }] }
              : accessibleBankAccountWhere,
          },
          include: { bankAccount: { select: { name: true, currencyCode: true } } },
          orderBy: { occurredAt: "desc" },
          take: 500,
        }),
        prisma.bankTransaction.findMany({
          where: {
            organizationId: user.organizationId,
            bankAccount: accessibleBankAccountWhere,
            statementLine: null,
            ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}),
          },
          select: { id: true, bankAccountId: true, amount: true, occurredAt: true, reference: true, description: true },
          orderBy: { occurredAt: "desc" },
          take: 1000,
        }),
        prisma.sale.aggregate({ where: { ...openSaleWhere, dueAt: { lte: forecastThrough } }, _sum: { balanceAmount: true } }),
        prisma.supplierInvoice.aggregate({ where: forecastSupplierInvoiceWhere, _sum: { baseCurrencyTotal: true } }),
        prisma.supplierPayment.aggregate({
          where: {
            organizationId: user.organizationId,
            invoice: { ...forecastSupplierInvoiceWhere },
          },
          _sum: { baseCurrencyAmount: true },
        }),
        prisma.recurringExpense.findMany({
          where: {
            organizationId: user.organizationId,
            ...branchFilter,
          },
          include: { branch: { select: { name: true } } },
          orderBy: [{ isActive: "desc" }, { nextDueAt: "asc" }],
          take: 250,
        }),
        prisma.financeEntry.count({ where: { organizationId: user.organizationId, ...branchFilter, status: "PAID" } }),
        prisma.journalEntry.count({ where: { organizationId: user.organizationId, ...branchFilter, sourceType: "FINANCE_ENTRY" } }),
        prisma.journalEntry.count({ where: { organizationId: user.organizationId, ...branchFilter, sourceType: "FINANCE_ENTRY", status: "DRAFT" } }),
      ]);
      const zero = new Prisma.Decimal(0);
      const revenue = sales._sum.total ?? zero;
      const costOfGoodsSold = salesCogs.reduce((sum, sale) => sum.plus(sale.manualCostTotal ?? sale.costAmount), zero);
      const resolvedSalesRevenue = resolvedCostSales._sum.total ?? zero;
      const expenseTotal = (operatingExpenseEntries._sum.amount ?? zero).plus(legacyExpenseTotal._sum.amount ?? zero);
      const incomeTotal = otherIncomeEntries._sum.amount ?? zero;
      const payableBase = calculateOutstandingBalance(payableSummary._sum.baseCurrencyTotal ?? zero, supplierPaymentBaseTotal._sum.baseCurrencyAmount ?? zero);
      const cashBalance = cashSessions.filter((session) => session.status === "OPEN").reduce((total, session) =>
        total.plus(calculateCashSessionBalance(session.movements)), zero);
      const bankTotalsByAccount = new Map(bankBalanceRows.map((row) => [row.bankAccountId, row._sum.amount ?? zero]));
      const bankBalances = bankAccounts.map((account) => ({
        id: account.id,
        name: account.name,
        bankName: account.bankName,
        branchId: account.branchId,
        branch: account.branch?.name ?? "Organization-wide",
        currencyCode: account.currencyCode,
        balance: account.openingBalance.plus(bankTotalsByAccount.get(account.id) ?? zero).toFixed(2),
        isActive: account.isActive,
      }));
      const cashFlows = calculateMovementTotals([
        ...cashFlowRows,
        ...bankFlowRows.map(({ amount }) => ({ type: amount.greaterThanOrEqualTo(0) ? "INCOME" : "EXPENSE", amount: amount.abs() })),
      ]);
      const forecastInflows = forecastReceivableSummary._sum.balanceAmount ?? zero;
      const forecastOutflows = calculateOutstandingBalance(
        forecastPayableSummary._sum.baseCurrencyTotal ?? zero,
        forecastSupplierPaymentTotal._sum.baseCurrencyAmount ?? zero,
      );
      const forecastRecurringExpenses = calculateRecurringExpenseForecast(
        recurringExpenses,
        new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate())),
        forecastThrough,
      );
      const forecastBankBalance = bankBalances
        .filter((account) => account.currencyCode === organization.baseCurrencyCode && (!selectedBranchId || account.branchId === selectedBranchId))
        .reduce((total, account) => total.plus(account.balance), zero);
      const branchNames = new Map(branches.map((branch) => [branch.id, branch.name]));
      const receivables = receivableRows.map((invoice) => ({
        id: invoice.id,
        number: invoice.number,
        customer: invoice.customer?.fullName ?? "Walk-in customer",
        branch: invoice.branch.name,
        total: invoice.total.toFixed(2),
        balance: invoice.balanceAmount.toFixed(2),
        dueAt: invoice.dueAt?.toISOString() ?? null,
      }));
      const payables = payableRows.map((invoice) => {
        const paid = invoice.payments.reduce((total, payment) => total.plus(payment.amount), zero);
        return {
          id: invoice.id,
          number: invoice.supplierInvoiceNumber,
          supplier: invoice.supplier.name,
          branch: invoice.branch.name,
          currencyCode: invoice.currencyCode,
          total: invoice.total.toFixed(2),
          paid: paid.toFixed(2),
          balance: calculateOutstandingBalance(invoice.total, paid).toFixed(2),
          dueAt: invoice.dueAt?.toISOString() ?? null,
        };
      });
      const reconciliationLines = statementLines.map((line) => ({
        id: line.id,
        account: line.bankAccount.name,
        currencyCode: line.bankAccount.currencyCode,
        status: line.status,
        occurredAt: line.occurredAt.toISOString(),
        amount: line.amount.toFixed(2),
        reference: line.reference,
        description: line.description,
        candidates: unmatchedBankTransactions.filter((transaction) =>
          transaction.bankAccountId === line.bankAccountId
          && transaction.amount.equals(line.amount)
          && transaction.occurredAt.toISOString().slice(0, 10) === line.occurredAt.toISOString().slice(0, 10),
        ).map((transaction) => ({
          id: transaction.id,
          label: `${transaction.occurredAt.toISOString().slice(0, 10)} · ${transaction.amount.toFixed(2)} · ${transaction.reference ?? transaction.description}`,
        })),
      }));
      financeContent = <FinanceWorkspace
        branches={branches}
        entries={[...entries.map((entry) => ({ id: entry.id, type: entry.type, category: entry.category, description: entry.description, amount: entry.amount.toString(), method: entry.method, reference: entry.reference, incurredAt: entry.incurredAt.toISOString(), branchId: entry.branchId, branch: entry.branch.name, recorder: entry.recordedBy.fullName, status: entry.status, attachments: entry.attachments })), ...legacyExpenses.map((entry) => ({ id: entry.id, type: "EXPENSE", category: entry.category, description: "Legacy expense record", amount: entry.amount.toString(), method: "LEGACY", reference: null, incurredAt: entry.incurredAt.toISOString(), branchId: entry.branchId, branch: branchNames.get(entry.branchId) ?? "Branch", recorder: "Legacy expense", status: entry.status, attachments: [] }))].sort((a, b) => b.incurredAt.localeCompare(a.incurredAt)).slice(0, 250)}
        receivables={receivables}
        payables={payables}
        bankBalances={bankBalances}
        transfers={financeTransfers.map((transfer) => ({
          id: transfer.id,
          sourceBranch: transfer.sourceBranch.name,
          destinationBranch: transfer.destinationBranch.name,
          source: transfer.sourceType === "CASH_REGISTER" ? transfer.sourceCashSession?.registerName ?? "Cash register" : transfer.sourceBankAccount?.name ?? "Bank account",
          destination: transfer.destinationType === "CASH_REGISTER" ? transfer.destinationCashSession?.registerName ?? "Cash register" : transfer.destinationBankAccount?.name ?? "Bank account",
          sourceType: transfer.sourceType,
          destinationType: transfer.destinationType,
          amount: transfer.amount.toFixed(2),
          currencyCode: transfer.currencyCode,
          status: transfer.status,
          reference: transfer.reference,
          description: transfer.description,
          requester: transfer.requestedBy.fullName,
          occurredAt: transfer.occurredAt.toISOString(),
        }))}
        statementLines={reconciliationLines}
        unmatchedTransactions={unmatchedBankTransactions.map((transaction) => ({
          id: transaction.id,
          accountId: transaction.bankAccountId,
          date: transaction.occurredAt.toISOString(),
          amount: transaction.amount.toFixed(2),
          reference: transaction.reference,
          description: transaction.description,
        }))}
        recurringExpenses={recurringExpenses.map((schedule) => ({
          id: schedule.id,
          title: schedule.title,
          category: schedule.category,
          description: schedule.description,
          amount: schedule.amount.toFixed(2),
          method: schedule.method,
          interval: schedule.interval,
          nextDueAt: schedule.nextDueAt.toISOString(),
          isActive: schedule.isActive,
          branch: schedule.branch.name,
        }))}
        selectedBranchId={selectedBranchId}
        currencyCode={organization.baseCurrencyCode}
        period={dateRange.period}
        dateFrom={dateRange.dateFrom}
        dateTo={dateRange.dateTo}
        filterNotice={dateRange.notice}
        sessions={cashSessions.map((session) => {
          const expected = session.status === "OPEN" ? calculateCashSessionBalance(session.movements) : session.expectedBalance ?? zero;
          return {
            id: session.id, branchId: session.branchId, registerName: session.registerName, branch: session.branch.name, status: session.status,
            openingBalance: session.openingBalance.toString(), expectedBalance: session.status === "OPEN" ? expected.toFixed(2) : session.expectedBalance?.toString() ?? null,
            countedBalance: session.countedBalance?.toString() ?? null, difference: session.difference?.toString() ?? null,
            openedAt: session.openedAt.toISOString(), openedBy: session.openedBy.fullName,
            movements: session.movements.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()).map((movement) => ({ id: movement.id, type: movement.type, amount: movement.amount.toString(), description: movement.description, reference: movement.reference, createdAt: movement.createdAt.toISOString() })),
          };
        })}
        metrics={{
          revenue: revenue.toFixed(2),
          costOfGoodsSold: costOfGoodsSold.toFixed(2),
          pendingCostSales,
          purchases: (purchases._sum.baseCurrencyTotal ?? zero).toFixed(2),
          expenses: expenseTotal.toFixed(2),
          simplifiedOperatingResult: calculateSimplifiedOperatingResult({ salesRevenue: resolvedSalesRevenue, costOfGoodsSold, otherIncome: incomeTotal, operatingExpenses: expenseTotal }).toFixed(2),
          receivables: (receivableSummary._sum.balanceAmount ?? zero).toFixed(2),
          payables: payableBase.toFixed(2),
          cashBalance: cashBalance.toFixed(2),
          otherIncome: incomeTotal.toFixed(2),
          cashInflows: cashFlows.inflows.toFixed(2),
          cashOutflows: cashFlows.outflows.toFixed(2),
          forecastInflows: forecastInflows.toFixed(2),
          forecastOutflows: forecastOutflows.toFixed(2),
          forecastRecurringExpenses: forecastRecurringExpenses.toFixed(2),
          projectedLiquidity: cashBalance.plus(forecastBankBalance).plus(forecastInflows).minus(forecastOutflows).minus(forecastRecurringExpenses).toFixed(2),
          accountingMissingJournals: Math.max(0, paidFinanceEntryCount - financeJournalCount),
          accountingDraftJournals: financeJournalDraftCount,
        }}
        canManage={user.permissions.has("manage_payments")}
        canManageBankAccounts={user.permissions.has("manage_bank_accounts")}
      />;
    } else {
      const journalScope = { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { OR: [{ branchId: null }, { branchId: { in: user.branchIds } }] } : {}) };
      const branchDataScope = !user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {};
      const relatedBranchScope = !user.scopeAllBranches ? { id: { in: user.branchIds } } : {};
      const bankAccountScope = !user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {};
      const [accounts, periods, journals, branches, accountTotals, controlAccountTotals, postedCount, financeRules, cashSessions, bankAccounts, bankBalanceRows, receivables, supplierInvoices, inventoryBalances, organization] = await Promise.all([
        prisma.account.findMany({ where: { organizationId: user.organizationId }, orderBy: { code: "asc" } }),
        prisma.fiscalPeriod.findMany({ where: { organizationId: user.organizationId }, orderBy: { startsAt: "desc" } }),
        prisma.journalEntry.findMany({ where: { ...journalScope }, include: { lines: { include: { account: { select: { id: true, code: true, name: true } } } } }, orderBy: { entryDate: "desc" }, take: 300 }),
        prisma.branch.findMany({ where: { organizationId: user.organizationId, status: "ACTIVE", ...(!user.scopeAllBranches ? { id: { in: user.branchIds } } : {}) }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
        prisma.journalLine.groupBy({ by: ["accountId"], where: { entry: { ...journalScope, status: "POSTED" } }, _sum: { debit: true, credit: true } }),
        prisma.journalLine.groupBy({
          by: ["accountId"],
          where: {
            entry: {
              organizationId: user.organizationId,
              status: "POSTED",
              ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}),
            },
          },
          _sum: { debit: true, credit: true },
        }),
        prisma.journalEntry.count({ where: { ...journalScope, status: "POSTED" } }),
        prisma.financeAccountingRule.findMany({
          where: {
            organizationId: user.organizationId,
            ...(!user.scopeAllBranches ? { OR: [{ branchId: null }, { branchId: { in: user.branchIds } }] } : {}),
          },
          include: {
            branch: { select: { name: true } },
            debitAccount: { select: { code: true, name: true } },
            creditAccount: { select: { code: true, name: true } },
          },
          orderBy: [{ entryType: "asc" }, { category: "asc" }],
        }),
        prisma.cashSession.findMany({
          where: { organizationId: user.organizationId, branch: { organizationId: user.organizationId, ...relatedBranchScope } },
          select: { id: true, branchId: true, registerName: true, status: true, openingBalance: true, expectedBalance: true, countedBalance: true, openedAt: true, movements: { select: { type: true, amount: true } } },
          orderBy: [{ openedAt: "desc" }, { id: "desc" }],
        }),
        prisma.bankAccount.findMany({
          where: { organizationId: user.organizationId, ...bankAccountScope },
          select: { id: true, branchId: true, currencyCode: true, openingBalance: true },
        }),
        prisma.bankTransaction.groupBy({
          by: ["bankAccountId"],
          where: { organizationId: user.organizationId, ...branchDataScope },
          _sum: { amount: true },
        }),
        prisma.sale.findMany({
          where: {
            organizationId: user.organizationId,
            ...branchDataScope,
            status: { notIn: ["VOID", "CANCELLED", "REFUNDED"] },
            balanceAmount: { gt: 0 },
          },
          select: { balanceAmount: true, exchangeRate: true },
        }),
        prisma.supplierInvoice.findMany({
          where: {
            organizationId: user.organizationId,
            ...branchDataScope,
            status: { in: ["OPEN", "PARTIALLY_PAID"] },
          },
          select: { baseCurrencyTotal: true, payments: { select: { baseCurrencyAmount: true } } },
        }),
        prisma.inventoryBalance.findMany({
          where: { branch: { organizationId: user.organizationId, ...relatedBranchScope } },
          select: { currentCost: true, onHand: true },
        }),
        prisma.organization.findUniqueOrThrow({ where: { id: user.organizationId }, select: { baseCurrencyCode: true } }),
      ]);
      const ledgerByCode = new Map<string, Prisma.Decimal>();
      const accountCodeById = new Map(accounts.map((account) => [account.id, account.code]));
      for (const total of controlAccountTotals) {
        const code = accountCodeById.get(total.accountId);
        if (!code) continue;
        ledgerByCode.set(code, (ledgerByCode.get(code) ?? new Prisma.Decimal(0))
          .plus(total._sum.debit ?? new Prisma.Decimal(0))
          .minus(total._sum.credit ?? new Prisma.Decimal(0)));
      }
      const latestCash = calculateLatestCashBalances(cashSessions);
      const bankMovementsByAccount = new Map(bankBalanceRows.map((row) => [row.bankAccountId, row._sum.amount ?? new Prisma.Decimal(0)]));
      const baseCurrencyBankAccounts = bankAccounts.filter((account) => account.currencyCode === organization.baseCurrencyCode);
      const bankActual = baseCurrencyBankAccounts.reduce((total, account) =>
        total.plus(account.openingBalance).plus(bankMovementsByAccount.get(account.id) ?? new Prisma.Decimal(0)),
      new Prisma.Decimal(0));
      const receivableActual = receivables.reduce((total, sale) =>
        total.plus(sale.balanceAmount.mul(sale.exchangeRate)),
      new Prisma.Decimal(0));
      const payableActual = supplierInvoices.reduce((total, invoice) => {
        const paid = invoice.payments.reduce((sum, payment) => sum.plus(payment.baseCurrencyAmount), new Prisma.Decimal(0));
        return total.plus(Prisma.Decimal.max(invoice.baseCurrencyTotal.minus(paid), new Prisma.Decimal(0)));
      }, new Prisma.Decimal(0));
      const inventoryActual = inventoryBalances.reduce((total, balance) =>
        total.plus(balance.currentCost.mul(balance.onHand)),
      new Prisma.Decimal(0));
      const controlReconciliations = [
        { label: "Cash registers", actual: latestCash.balance, ledger: ledgerByCode.get("1000") ?? new Prisma.Decimal(0), detail: `${latestCash.registers} latest register balances · excludes foreign currency` },
        { label: "Bank accounts", actual: bankActual, ledger: ledgerByCode.get("1010") ?? new Prisma.Decimal(0), detail: `${baseCurrencyBankAccounts.length} base-currency accounts · ${bankAccounts.length - baseCurrencyBankAccounts.length} foreign-currency accounts excluded` },
        { label: "Customer receivables", actual: receivableActual, ledger: ledgerByCode.get("1100") ?? new Prisma.Decimal(0), detail: "Open sale invoices converted at their recorded exchange rates" },
        { label: "Supplier payables", actual: payableActual, ledger: (ledgerByCode.get("2000") ?? new Prisma.Decimal(0)).negated(), detail: "Open supplier invoices less linked payments, in base currency" },
        { label: "Inventory valuation", actual: inventoryActual, ledger: ledgerByCode.get("1200") ?? new Prisma.Decimal(0), detail: "Operational inventory value versus posted inventory control account" },
      ].map((row) => ({ ...row, ...reconcileControlBalance(row.actual, row.ledger) }));
      const payrollRuns = await prisma.payrollRun.findMany({
        where: {
          organizationId: user.organizationId,
          ...(!user.scopeAllBranches ? { OR: [{ branchId: null }, { branchId: { in: user.branchIds } }] } : {}),
        },
        include: { entries: { orderBy: { employeeNameSnapshot: "asc" } } },
        orderBy: { periodStart: "desc" },
        take: 40,
      });
      const branchNameById = new Map(branches.map((branch) => [branch.id, branch.name]));
      const accountTotalById = new Map(accountTotals.map((total) => [total.accountId, Number(total._sum.debit ?? 0) - Number(total._sum.credit ?? 0)]));
      accountingContent = <AccountingWorkspace
        payrollRuns={payrollRuns.map((run) => ({
          id: run.id,
          label: run.label,
          branchId: run.branchId,
          branchName: run.branchId ? branchNameById.get(run.branchId) ?? "Branch" : "All branches",
          periodStart: run.periodStart.toISOString(),
          periodEnd: run.periodEnd.toISOString(),
          currencyCode: run.currencyCode,
          totalGross: run.totalGross.toFixed(2),
          totalNet: run.totalNet.toFixed(2),
          status: run.status,
          notes: run.notes ?? "",
          entries: run.entries.map((entry) => ({
            id: entry.id,
            employeeId: entry.employeeId,
            employeeName: entry.employeeNameSnapshot,
            baseSalary: entry.baseSalary.toFixed(2),
            bonusAmount: entry.bonusAmount.toFixed(2),
            commissionAmount: entry.commissionAmount.toFixed(2),
            deductionAmount: entry.deductionAmount.toFixed(2),
            netPay: entry.netPay.toFixed(2),
            notes: entry.notes ?? "",
          })),
        }))}
        accounts={accounts.map((account) => ({ id: account.id, code: account.code, name: account.name, type: account.type, isActive: account.isActive, balance: accountTotalById.get(account.id) ?? 0 }))}
        periods={periods.map((period) => ({ id: period.id, name: period.name, startsAt: period.startsAt.toISOString(), endsAt: period.endsAt.toISOString(), status: period.status }))}
        journals={journals.map((journal) => ({ id: journal.id, number: journal.number, description: journal.description, status: journal.status, entryDate: journal.entryDate.toISOString(), debitTotal: journal.lines.reduce((sum, line) => sum.plus(line.debit), new Prisma.Decimal(0)).toString(), creditTotal: journal.lines.reduce((sum, line) => sum.plus(line.credit), new Prisma.Decimal(0)).toString(), lines: journal.lines.map((line) => ({ accountId: line.accountId, code: line.account.code, account: line.account.name, debit: line.debit.toString(), credit: line.credit.toString(), description: line.description })) }))}
        branches={branches}
        financeRules={financeRules.map((rule) => ({
          id: rule.id,
          branchId: rule.branchId,
          branchName: rule.branch?.name ?? "Company wide",
          entryType: rule.entryType,
          category: rule.category,
          debitAccountId: rule.debitAccountId,
          debitAccount: `${rule.debitAccount.code} · ${rule.debitAccount.name}`,
          creditAccountId: rule.creditAccountId,
          creditAccount: `${rule.creditAccount.code} · ${rule.creditAccount.name}`,
          isActive: rule.isActive,
        }))}
        postedCount={postedCount}
        controlReconciliations={controlReconciliations.map((row) => ({
          label: row.label,
          actual: row.actual.toFixed(2),
          ledger: row.ledger.toFixed(2),
          variance: row.variance.toFixed(2),
          isReconciled: row.isReconciled,
          detail: row.detail,
        }))}
        baseCurrencyCode={organization.baseCurrencyCode}
        canManage={user.permissions.has("manage_accounting")}
      />;
    }
  } else if (module === "hr") {
    const attendanceSince = new Date();
    attendanceSince.setDate(attendanceSince.getDate() - 60);
    const approvedRequests = await prisma.accountRequest.findMany({
      where: {
        organizationId: user.organizationId,
        status: "APPROVED",
        ...(!user.scopeAllBranches ? { assignedBranchId: { in: user.branchIds } } : {}),
      },
      select: { email: true, assignedBranchId: true },
    });
    const approvedEmails = [...new Set(approvedRequests.map(({ email }) => email))];
    const approvedBranchByEmail = new Map(approvedRequests.map(({ email, assignedBranchId }) => [email, assignedBranchId]));
    const [data, branches, attendance, shifts, leaves, reviews, employeeHistory, accountUsers] = await Promise.all([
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
      approvedEmails.length ? prisma.user.findMany({
        where: { organizationId: user.organizationId, status: "ACTIVE", email: { in: approvedEmails }, ...(!user.scopeAllBranches ? { branches: { some: { branchId: { in: user.branchIds } } } } : {}) },
        select: { id: true, fullName: true, email: true },
        orderBy: { fullName: "asc" },
        take: 500,
      }) : Promise.resolve([]),
    ]);
    const employeeById = new Map(data.map((record) => [record.id, record]));
    const branchNameById = new Map(branches.map((branch) => [branch.id, branch.name]));
    hrContent = <HrWorkspace
      employees={data.map((record) => ({ id: record.id, number: record.employeeNumber, name: record.user?.fullName ?? record.fullName ?? "Pending account", userId: record.userId ?? "", email: record.user?.email ?? record.email ?? "", phone: record.phone ?? "", address: record.address ?? "", countryCode: record.countryCode ?? "", emergencyContactName: record.emergencyContactName ?? "", emergencyContactPhone: record.emergencyContactPhone ?? "", photoUrl: record.photoUrl ?? "", nationalIdNumber: record.nationalIdNumber ?? "", contractType: record.contractType ?? "", contractNumber: record.contractNumber ?? "", contractStartDate: record.contractStartDate?.toISOString().slice(0, 10) ?? "", contractEndDate: record.contractEndDate?.toISOString().slice(0, 10) ?? "", salary: record.salary?.toString() ?? "", salaryCurrencyCode: record.salaryCurrencyCode ?? "", payFrequency: record.payFrequency ?? "", position: record.position, department: record.department?.name ?? "", branchId: record.branch.id, branch: record.branch.name, managerId: record.managerId ?? "", status: record.status, joiningDate: record.joiningDate.toISOString() }))}
      accounts={accountUsers.flatMap((account) => {
        const branchId = approvedBranchByEmail.get(account.email);
        return branchId ? [{ id: account.id, name: account.fullName, email: account.email, branchId }] : [];
      })}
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
      const [rules, requests, slaPolicies] = await Promise.all([
        prisma.workflowRule.findMany({ where: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { OR: [{ branchId: null }, { branchId: { in: user.branchIds } }] } : {}) }, orderBy: [{ entityType: "asc" }, { thresholdAmount: "asc" }], take: 300 }),
        prisma.workflowRequest.findMany({ where: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { OR: [{ branchId: { in: user.branchIds } }, { branchId: null }] } : {}) }, orderBy: { requestedAt: "desc" }, take: 500 }),
        prisma.opticalSlaPolicy.findMany({ where: { organizationId: user.organizationId, isActive: true, ...(!user.scopeAllBranches ? { OR: [{ branchId: null }, { branchId: { in: user.branchIds } }] } : {}) }, orderBy: [{ taskType: "asc" }, { branchId: "asc" }] }),
      ]);
      slaPoliciesContent = <OpticalSlaPolicyManager policies={slaPolicies.map((policy) => ({
        id: policy.id, branchId: policy.branchId, taskType: policy.taskType, targetMinutes: policy.targetMinutes,
        pauseSessionTypes: Array.isArray(policy.pauseSessionTypes) ? policy.pauseSessionTypes.filter((value): value is string => typeof value === "string") : [],
        escalationMinutes: Array.isArray(policy.escalationMinutes) ? policy.escalationMinutes.filter((value): value is number => typeof value === "number") : [],
        escalationRoleNames: Array.isArray(policy.escalationRoleCodes) ? policy.escalationRoleCodes.filter((value): value is string => typeof value === "string") : [],
      }))} branches={branches.map((branch) => ({ id: branch.id, name: branch.name }))}/>;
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
        manageableApprovals={["approve_budgets", "approve_purchase_orders", "approve_stock_transfers", "approve_finance_entries"].filter((permission) => user.permissions.has(permission))}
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
    const [sales, balances, invoices, financeEntries, customers, labJobs, legacyExpenses, reportBranches, reportedIssues, opticalCosts, workSessions, labTimers, analyticsOrders, analyticsStages, analyticsTasks, lensRequirements, frameRequirements] = await Promise.all([
      prisma.sale.findMany({ where: { organizationId: user.organizationId, ...branchFilter, status: { not: "VOID" } }, include: { branch: { select: { name: true } }, customer: { select: { fullName: true } } }, orderBy: { createdAt: "desc" }, take: 2000 }),
      prisma.inventoryBalance.findMany({ where: { branch: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { id: { in: user.branchIds } } : {}) } }, include: { branch: { select: { name: true } }, product: { select: { name: true, sku: true, purchaseCost: true } }, variant: { select: { sku: true, purchaseCost: true } }, warehouse: { select: { name: true } } }, orderBy: { onHand: "asc" }, take: 2000 }),
      prisma.supplierInvoice.findMany({ where: { organizationId: user.organizationId, ...branchFilter }, include: { supplier: { select: { name: true } }, branch: { select: { name: true } }, purchaseOrder: { select: { number: true } } }, orderBy: { issuedAt: "desc" }, take: 2000 }),
      prisma.financeEntry.findMany({ where: { organizationId: user.organizationId, ...branchFilter }, include: { branch: { select: { name: true } } }, orderBy: { incurredAt: "desc" }, take: 2000 }),
      prisma.customer.findMany({ where: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { registeredBranchId: { in: user.branchIds } } : {}) }, include: { registeredBranch: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 2000 }),
      prisma.labJob.findMany({ where: { organizationId: user.organizationId, ...branchFilter }, include: { branch: { select: { name: true } }, customer: { select: { fullName: true } }, order: { select: { number: true } }, events: { select: { status: true, createdAt: true }, orderBy: { createdAt: "asc" } } }, orderBy: { createdAt: "desc" }, take: 2000 }),
      prisma.expense.findMany({ where: { organizationId: user.organizationId, ...branchFilter, status: { not: "VOID" } }, orderBy: { incurredAt: "desc" }, take: 2000 }),
      prisma.branch.findMany({ where: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { id: { in: user.branchIds } } : {}) }, select: { id: true, name: true } }),
      prisma.opticalOrderIssue.findMany({ where: { organizationId: user.organizationId, ...branchFilter }, include: { order: { select: { number: true } }, correctiveActions: { select: { id: true, status: true } }, history: { where: { action: { in: ["ISSUE_VERIFIED", "VERIFICATION_FAILED"] } }, orderBy: { createdAt: "desc" }, select: { action: true, createdAt: true } } }, orderBy: { createdAt: "desc" }, take: 2000 }),
      prisma.opticalOrderCostRecord.findMany({ where: { organizationId: user.organizationId, ...branchFilter }, include: { branch: { select: { name: true } }, order: { select: { number: true } }, task: { select: { title: true } }, supplier: { select: { name: true } } }, orderBy: { occurredAt: "desc" }, take: 2000 }),
      prisma.opticalTaskWorkSession.findMany({ where: { organizationId: user.organizationId, ...branchFilter }, include: { branch: { select: { name: true } }, employee: { select: { fullName: true, employeeNumber: true } }, task: { select: { title: true } }, order: { select: { number: true } } }, orderBy: { startedAt: "desc" }, take: 5000 }),
      prisma.labTimerEntry.findMany({ where: { organizationId: user.organizationId, ...branchFilter, status: "STOPPED" }, include: { branch: { select: { name: true } }, employee: { select: { fullName: true, employeeNumber: true } }, labJob: { select: { number: true, order: { select: { number: true } } } } }, orderBy: { startedAt: "desc" }, take: 5000 }),
      prisma.opticalOrder.findMany({ where: { organizationId: user.organizationId, ...branchFilter }, select: { id: true, number: true, branchId: true, assignedEmployeeId: true, assignedEmployee: { select: { fullName: true, employeeNumber: true } }, status: true, createdAt: true, expectedAt: true, deliveredAt: true, total: true, paidAmount: true, items: { select: { description: true, pendingCategory: true, product: { select: { productType: true, category: { select: { name: true } } } } } }, insuranceRequests: { select: { status: true } } }, orderBy: { createdAt: "desc" }, take: 5000 }),
      prisma.opticalOrderWorkflowStage.findMany({ where: { organizationId: user.organizationId, ...branchFilter }, select: { id: true, orderId: true, branchId: true, label: true, code: true, status: true, createdAt: true, startedAt: true, completedAt: true, dueAt: true, assignedEmployeeId: true, assignedEmployee: { select: { fullName: true, employeeNumber: true } }, order: { select: { number: true } } }, orderBy: { createdAt: "desc" }, take: 15000 }),
      prisma.opticalTask.findMany({ where: { organizationId: user.organizationId, ...branchFilter }, select: { id: true, title: true, branchId: true, assigneeId: true, createdAt: true, dueAt: true, completedAt: true, status: true, type: true, approvalRequired: true, approvedAt: true, assignee: { select: { fullName: true, employeeNumber: true } }, order: { select: { number: true } } }, orderBy: { createdAt: "desc" }, take: 15000 }),
      prisma.lensProcurementRequirement.findMany({ where: { organizationId: user.organizationId, opticalOrder: branchFilter }, select: { id: true, supplierId: true, supplier: { select: { name: true } }, opticalOrder: { select: { number: true, branchId: true, branch: { select: { name: true } } } }, createdAt: true, expectedAt: true, receivedAt: true, status: true, expectedCost: true, quotedCost: true }, orderBy: { createdAt: "desc" }, take: 10000 }),
      prisma.opticalFrameProcurementRequest.findMany({ where: { organizationId: user.organizationId, ...branchFilter }, select: { id: true, supplierId: true, supplier: { select: { name: true } }, opticalOrder: { select: { number: true } }, branchId: true, branch: { select: { name: true } }, createdAt: true, receivedAt: true, status: true, supplierUnitCost: true, quantity: true, purchaseOrderItem: { select: { quantityOrdered: true, quantityReceived: true, quantityRejected: true } } }, orderBy: { createdAt: "desc" }, take: 10000 }),
    ]);
    const reportBranchNames = new Map(reportBranches.map((branch) => [branch.id, branch.name]));
    const sessionHoursByTask = new Map<string, { active: number; waiting: number; rework: number }>();
    for (const session of workSessions) {
      if (!session.endedAt) continue;
      const value = sessionHoursByTask.get(session.taskId) ?? { active: 0, waiting: 0, rework: 0 };
      const amount = (session.durationSeconds ?? 0) / 3600;
      if (session.sessionType === "ACTIVE_WORK" || session.sessionType === "LAB_ACTIVE_WORK") value.active += amount;
      else if (session.sessionType === "REWORK") value.rework += amount;
      else value.waiting += amount;
      sessionHoursByTask.set(session.taskId, value);
    }
    const actualOrderCosts = new Map<string, number>();
    for (const cost of opticalCosts) if (cost.orderId && !cost.isEstimate && cost.direction === "COST") actualOrderCosts.set(cost.orderId, (actualOrderCosts.get(cost.orderId) ?? 0) + Number(cost.baseAmount));
    const analyticsSnapshot = {
      generatedAt: new Date().toISOString(),
      branches: reportBranches,
      orders: analyticsOrders.map((order) => ({ id: order.id, number: order.number, branchId: order.branchId, branch: reportBranchNames.get(order.branchId) ?? "Branch", employee: order.assignedEmployee?.fullName ?? order.assignedEmployee?.employeeNumber ?? "Unassigned", createdAt: order.createdAt.toISOString(), expectedAt: order.expectedAt?.toISOString() ?? null, deliveredAt: order.deliveredAt?.toISOString() ?? null, status: order.status, orderType: [...new Set(order.items.map((item) => item.product?.category?.name ?? item.pendingCategory ?? item.product?.productType ?? item.description).filter(Boolean))].join(" + ") || "Unclassified order", total: Number(order.total), paid: Number(order.paidAmount), cost: actualOrderCosts.get(order.id) ?? null, awaitingInsurance: order.insuranceRequests.some((request) => !["COMPLETED", "CANCELLED"].includes(request.status)) })),
      tasks: analyticsTasks.map((task) => { const time = sessionHoursByTask.get(task.id) ?? { active: 0, waiting: 0, rework: 0 }; return { id: task.id, title: task.title, branchId: task.branchId, branch: reportBranchNames.get(task.branchId) ?? "Branch", employeeId: task.assigneeId, employee: task.assignee?.fullName ?? task.assignee?.employeeNumber ?? "Unassigned", orderNumber: task.order?.number ?? "—", createdAt: task.createdAt.toISOString(), dueAt: task.dueAt?.toISOString() ?? null, completedAt: task.completedAt?.toISOString() ?? null, status: task.status, type: task.type, approvalRequired: task.approvalRequired, approvedAt: task.approvedAt?.toISOString() ?? null, activeHours: time.active, waitingHours: time.waiting, reworkHours: time.rework }; }),
      stages: analyticsStages.map((stage) => ({ id: stage.id, orderId: stage.orderId, orderNumber: stage.order.number, branchId: stage.branchId, branch: reportBranchNames.get(stage.branchId) ?? "Branch", employeeId: stage.assignedEmployeeId, employee: stage.assignedEmployee?.fullName ?? stage.assignedEmployee?.employeeNumber ?? "Unassigned", label: stage.label, code: stage.code, status: stage.status, createdAt: stage.createdAt.toISOString(), startedAt: stage.startedAt?.toISOString() ?? null, completedAt: stage.completedAt?.toISOString() ?? null, dueAt: stage.dueAt?.toISOString() ?? null })),
      issues: reportedIssues.map((issue) => ({ id: issue.id, number: issue.issueNumber, branchId: issue.branchId, branch: reportBranchNames.get(issue.branchId) ?? "Branch", orderNumber: issue.order.number, supplier: issue.supplierReference ?? "", createdAt: issue.createdAt.toISOString(), resolvedAt: issue.resolvedAt?.toISOString() ?? null, status: issue.status, severity: issue.severity, category: issue.category, rootCause: issue.rootCauseCategory ?? "Unclassified", recurrence: Boolean(issue.recurrenceOfId), verificationFailures: issue.history.filter((event) => event.action === "VERIFICATION_FAILED").length, financialImpact: Number(issue.financialImpact ?? 0) })),
      qualityChecks: labJobs.filter((job) => job.qualityCheckedAt).map((job) => { const passed = hasPassedLaboratoryQualityCheck(job.qualityCheck as LaboratoryQualityCheck | null); const hadRemake = job.events.some((event) => event.status === "REMAKE" && (!job.qualityCheckedAt || event.createdAt <= job.qualityCheckedAt)); return { id: job.id, orderNumber: job.order?.number ?? "", branchId: job.branchId ?? "", date: (job.qualityCheckedAt ?? job.createdAt).toISOString(), passed, firstPass: passed && !hadRemake }; }),
      procurement: [
        ...lensRequirements.map((item) => ({ id: item.id, supplierId: item.supplierId, supplier: item.supplier.name, branchId: item.opticalOrder.branchId, branch: item.opticalOrder.branch.name, orderNumber: item.opticalOrder.number, createdAt: item.createdAt.toISOString(), expectedAt: item.expectedAt?.toISOString() ?? null, receivedAt: item.receivedAt?.toISOString() ?? null, status: item.status, cost: Number(item.quotedCost ?? item.expectedCost), partial: false, rejected: false })),
        ...frameRequirements.map((item) => ({ id: item.id, supplierId: item.supplierId, supplier: item.supplier.name, branchId: item.branchId, branch: item.branch.name, orderNumber: item.opticalOrder.number, createdAt: item.createdAt.toISOString(), expectedAt: null, receivedAt: item.receivedAt?.toISOString() ?? null, status: item.status, cost: Number(item.supplierUnitCost) * item.quantity, partial: Boolean(item.purchaseOrderItem && item.purchaseOrderItem.quantityReceived < item.purchaseOrderItem.quantityOrdered), rejected: Boolean(item.purchaseOrderItem?.quantityRejected) })),
      ],
      costs: opticalCosts.map((record) => ({ id: record.id, orderId: record.orderId, orderNumber: record.order?.number ?? "", branchId: record.branchId, branch: record.branch.name, category: record.category, direction: record.direction, date: record.occurredAt.toISOString(), amount: Number(record.baseAmount), estimate: record.isEstimate })),
    };
    const reportBaseCurrency = await prisma.organization.findUnique({ where: { id: user.organizationId }, select: { baseCurrencyCode: true } });
    reportsContent = <><ManagementAnalyticsDashboard snapshot={analyticsSnapshot}/><ManagementReportsWorkspace reports={[
      { id: "sales", title: "Sales", description: "Invoices by branch; drill into individual sale records. Includes the 2,000 most recent matching invoices.", records: sales.map((record) => ({ id: record.id, group: record.branch.name, title: record.number, detail: record.customer?.fullName ?? "Walk-in customer", amount: Number(record.total), status: record.status, date: record.createdAt.toISOString() })) },
      { id: "inventory", title: "Inventory", description: "Current stock valuation using purchase cost. The item detail shows the 2,000 lowest-on-hand balances.", records: balances.map((record) => ({ id: record.id, group: record.branch.name, title: `${record.variant?.sku ?? record.product.sku} · ${record.product.name}`, detail: `${record.warehouse.name} · ${record.onHand} on hand · ${record.reserved} reserved`, amount: record.onHand * Number(record.variant?.purchaseCost ?? record.product.purchaseCost), status: record.onHand <= record.reorderAt ? "LOW STOCK" : "IN STOCK", date: "" })) },
      { id: "purchasing", title: "Purchasing", description: "Supplier invoice commitments grouped by supplier; recent 2,000 invoices.", records: invoices.map((record) => ({ id: record.id, group: record.supplier.name, title: record.supplierInvoiceNumber, detail: `${record.purchaseOrder.number} · ${record.branch.name} · Paid ${record.paidAmount.toString()} MAD`, amount: Number(record.total), status: record.status, date: record.issuedAt.toISOString() })) },
      { id: "finance", title: "Finance", description: "Recorded finance entries and legacy expense records. Review the source and status before reconciliation.", records: [...financeEntries.map((record) => ({ id: record.id, group: `${record.type === "INCOME" ? "Income" : "Expenses"} · ${record.branch.name}`, title: record.category, detail: record.description, amount: Number(record.amount), status: record.type, date: record.incurredAt.toISOString() })), ...legacyExpenses.map((record) => ({ id: record.id, group: `Legacy expenses · ${reportBranchNames.get(record.branchId) ?? "Branch"}`, title: record.category, detail: "Legacy expense record", amount: Number(record.amount), status: record.status, date: record.incurredAt.toISOString() }))] },
      { id: "customers", title: "Customers", description: "Customer registrations by branch. The record count is the primary measure.", records: customers.map((record) => ({ id: record.id, group: record.registeredBranch?.name ?? "Unassigned branch", title: record.fullName, detail: record.phone, amount: 1, status: "REGISTERED", date: record.createdAt.toISOString() })) },
      { id: "optical-issues", title: "Optical issues & corrective actions", description: "Category and root cause distribution, severity, recurrence, reported defect cost, resolution time, failed verification and rework actions.", records: reportedIssues.map((record) => ({ id: record.id, group: `${record.rootCauseCategory ?? record.category}${record.recurrenceOfId ? " · RECURRING" : ""}`, title: `${record.issueNumber} · ${record.order.number}`, detail: `Category ${record.category} · Severity ${record.severity} · Supplier ${record.supplierReference ?? "—"} · ${record.correctiveActions.length} corrective actions · ${record.history.filter((entry) => entry.action === "VERIFICATION_FAILED").length} verification failures · ${record.resolvedAt ? `Resolution ${Math.max(0, (record.resolvedAt.getTime() - record.createdAt.getTime()) / 3600000).toFixed(1)} h` : "Unresolved"}`, amount: Number(record.financialImpact ?? 0), status: record.status, date: record.createdAt.toISOString() })) },
      { id: "laboratory", title: "Laboratory", description: "Lab jobs grouped by workflow status; costs and due dates are shown for each job.", records: labJobs.map((record) => ({ id: record.id, group: record.status, title: record.number, detail: `${record.customer.fullName} · ${record.branch?.name ?? "Unassigned branch"}${record.dueDate ? ` · Due ${dateLabel(record.dueDate)}` : ""}`, amount: Number(record.cost), status: record.status, date: record.createdAt.toISOString() })) },
      { id: "optical-costs", title: "Optical order financial movements", description: "Immutable purchase receipts, customer payments, refunds, and task-linked actual or estimated costs. The total excludes estimates; revenue is shown as a negative movement.", currencyCode: reportBaseCurrency?.baseCurrencyCode ?? "MAD", records: opticalCosts.map((record) => ({ id: record.id, group: `${record.branch.name} · ${record.category} · ${record.isEstimate ? "ESTIMATE" : "ACTUAL"}`, title: record.order?.number ?? record.task?.title ?? record.sourceType, detail: `${record.description} · ${record.originalAmount.toString()} ${record.currencyCode} × ${record.exchangeRate.toString()} = ${record.baseAmount.toString()} ${record.baseCurrencyCode}${record.supplier ? ` · ${record.supplier.name}` : ""}`, amount: Number(record.baseAmount) * (record.direction === "REVENUE" ? -1 : 1), status: record.isEstimate ? "ESTIMATE" : record.direction, date: record.occurredAt.toISOString(), isEstimate: record.isEstimate })) },
      { id: "labor-time", title: "Operational labor time", description: "Completed employee sessions grouped by active work, internal and external waiting, and rework. Active duration comes from recorded sessions, never task age.", unit: "hours", records: [...workSessions.filter((record) => record.endedAt).map((record) => ({ id: record.id, group: `${record.branch.name} · ${record.sessionType}`, title: record.order?.number ?? record.task.title, detail: `${record.employee.fullName ?? record.employee.employeeNumber} · ${Math.floor((record.durationSeconds ?? 0) / 60)} min · ${record.note ?? ""}`, amount: (record.durationSeconds ?? 0) / 3600, status: "HOURS", date: record.startedAt.toISOString() })), ...labTimers.map((record) => ({ id: record.id, group: `${record.branch.name} · LAB_ACTIVE_WORK`, title: record.labJob.order?.number ?? record.labJob.number, detail: `${record.employee.fullName ?? record.employee.employeeNumber} · ${Math.floor(record.elapsedSeconds / 60)} min · ${record.notes ?? ""}`, amount: record.elapsedSeconds / 3600, status: "HOURS", date: record.startedAt.toISOString() }))] },
    ]}/></>;
  } else if (module === "account-requests") {
    const [requests, roles, branches] = await Promise.all([
      prisma.accountRequest.findMany({
        where: {
          organizationId: user.organizationId,
          ...(!user.scopeAllBranches ? {
            OR: [
              { status: { in: ["PENDING", "UNDER_REVIEW", "NEEDS_INFORMATION"] }, OR: [{ requestedBranchId: { in: user.branchIds } }, { requestedBranchId: null }] },
              { status: "APPROVED", assignedBranchId: { in: user.branchIds } },
              { status: { in: ["REJECTED", "EXPIRED"] }, OR: [{ requestedBranchId: { in: user.branchIds } }, { assignedBranchId: { in: user.branchIds } }, { requestedBranchId: null, assignedBranchId: null }] },
            ],
          } : {}),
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
    const approvedEmails = requests.filter((request) => request.status === "APPROVED").map((request) => request.email);
    const approvedUsers = approvedEmails.length ? await prisma.user.findMany({
      where: { organizationId: user.organizationId, email: { in: approvedEmails } },
      select: {
        email: true,
        status: true,
        onboardingStatus: true,
        emailVerifiedAt: true,
        activationTokenHash: true,
        activationExpiresAt: true,
        passwordResetTokenHash: true,
        passwordResetExpiresAt: true,
      },
    }) : [];
    const approvedUserByEmail = new Map(approvedUsers.map((approvedUser) => [approvedUser.email, approvedUser]));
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
          linkedUser: (() => {
            const linkedUser = approvedUserByEmail.get(record.email);
            return linkedUser ? {
              status: linkedUser.status,
              activationPending: linkedUser.status === "INACTIVE" && linkedUser.onboardingStatus === "PENDING_ACCEPTANCE",
              activationExpiresAt: linkedUser.activationExpiresAt?.toISOString() ?? null,
              passwordSetupPending: linkedUser.status === "ACTIVE" && !linkedUser.emailVerifiedAt && Boolean(linkedUser.passwordResetTokenHash),
              passwordSetupExpiresAt: linkedUser.passwordResetExpiresAt?.toISOString() ?? null,
            } : null;
          })(),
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
    usersContent = <UserAccessManager currentUserId={user.id} canEditOwnPermissions={user.roles.includes("Super Administrator")} assignablePermissionIds={permissions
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
      workspaceOnly: record.user.workspaceOnly,
    }] : [])} roles={roles.map((role) => ({
      id: role.id,
      name: role.name,
      description: role.description,
      permissionIds: role.permissions.map(({ permissionId }) => permissionId),
      userCount: role._count.users,
    }))} permissions={permissions} branches={branches} canManageOrganizationRoles={user.scopeAllBranches}/>;
  } else if (module === "settings") {
    const [organization, mainHubBranch, insuranceTaxAgg, insuredOrdersCount] = await Promise.all([
      prisma.organization.findUnique({
        where: { id: user.organizationId },
        select: {
          name: true,
          code: true,
          baseCurrencyCode: true,
          insuranceTaxEnabled: true,
          insuranceTaxAmount: true,
          insuranceTaxLabel: true,
        },
      }),
      prisma.branch.findFirst({
        where: { organizationId: user.organizationId, status: "ACTIVE", isMainHub: true },
        select: { id: true, name: true },
      }),
      prisma.financeEntry.aggregate({
        where: { organizationId: user.organizationId, sourceType: INSURANCE_TAX_SOURCE_TYPE, status: { not: "CANCELLED" } },
        _sum: { amount: true },
      }),
      prisma.opticalOrder.count({
        where: { organizationId: user.organizationId, insuranceTaxRecordedAt: { not: null } },
      }),
    ]);
    if (organization) {
      settingsContent = <SystemSettingsWorkspace
        organizationName={organization.name}
        organizationCode={organization.code}
        baseCurrencyCode={organization.baseCurrencyCode}
        mainHubBranchId={mainHubBranch?.id ?? null}
        mainHubBranchName={mainHubBranch?.name ?? null}
        insuranceTaxEnabled={organization.insuranceTaxEnabled}
        insuranceTaxAmount={organization.insuranceTaxAmount.toString()}
        insuranceTaxLabel={organization.insuranceTaxLabel}
        totalInsuranceTaxRecorded={insuranceTaxAgg._sum.amount?.toString() ?? "0"}
        insuredOrdersCount={insuredOrdersCount}
      />;
    }
  }

  const Icon = config.icon;
  const supported = ["branches", "customers", "suppliers"].includes(module);
  const showTable = !["branches", "products", "suppliers", "transfers", "purchasing", "customers", "prescriptions", "orders", "laboratory", "appointments", "returns", "finance", "accounting", "hr", "reports", "users", "warehouses", "audit-center", "budgets", "targets-commissions", "marketing-loyalty", "logistics", "workflow-center", "customer-support", "insurance", "settings"].includes(module);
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
        {slaPoliciesContent}
        {productPricingManager}
        {productCatalog}
        {supplierDirectory}
        {customerContent}
        {opticalSalesContent}
        {financeContent}
        {accountingContent}
        {hrContent}
        {reportsContent}
        {usersContent}
        {settingsContent}
        {insuranceRequestsContent}
        {notificationContent}
        {showTable && <ModuleTable columns={columns} rows={rows} emptyMessage={emptyMessage}/>}
        {!supported && !["branches", "products", "customers", "suppliers", "inventory", "warehouses", "pos", "prescriptions", "orders", "laboratory", "appointments", "returns", "finance", "accounting", "hr", "reports", "users", "settings", "audit-center", "budgets", "targets-commissions", "marketing-loyalty", "logistics", "workflow-center", "customer-support", "notifications"].includes(module) && (
          <div className="module-info"><CheckCircle2 size={16}/>{unconnectedModuleMessages[module] ?? "This area is permission-protected. Its records will populate when the corresponding business workflow is connected."}</div>
        )}
      </section>
    </div>
  );
}
