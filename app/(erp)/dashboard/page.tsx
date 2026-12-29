import { ArrowDownRight, ArrowUpRight, BadgeDollarSign, Bell, Boxes, Building2, CheckCircle2, CircleAlert, ClipboardList, Clock3, DollarSign, ShoppingBag, TrendingUp, UsersRound } from "lucide-react";
import Link from "next/link";
import { Prisma } from "@prisma/client";
import { BranchChart, RevenueChart } from "@/components/dashboard-charts";
import { DashboardDate } from "@/components/dashboard-date";
import { DashboardFilters } from "@/components/dashboard-filters";
import { getDashboardDateRanges, type DashboardDateRange } from "@/lib/dashboard-date-range";
import { requirePermission } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";
import { calculateCashSessionBalance } from "@/lib/finance-metrics";
import { LocalizedText } from "@/components/language-provider";

export const instant = false;

type SalesTotals = {
  count: number;
  total: Prisma.Decimal;
  net: Prisma.Decimal;
  cost: Prisma.Decimal;
  resolvedNet: Prisma.Decimal;
  resolvedCost: Prisma.Decimal;
  pendingCostSales: number;
};

const zero = () => new Prisma.Decimal(0);
const money = (amount: Prisma.Decimal | number, currency: string) =>
  `${new Intl.NumberFormat("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(typeof amount === "number" ? amount : amount.toNumber())} ${currency}`;

function percentChange(current: Prisma.Decimal, previous: Prisma.Decimal) {
  if (previous.isZero()) return null;
  return current.minus(previous).div(previous.abs()).mul(100).toDecimalPlaces(1).toNumber();
}

export default async function DashboardPage({ searchParams }: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const user = await requirePermission("view_dashboard");
  const params = await searchParams;
  const value = (key: string) => typeof params[key] === "string" ? params[key] as string : "";
  const ranges = getDashboardDateRanges(value("period") || "month", value("from"), value("to"));
  const prisma = getPrisma();
  const financeVisible = user.permissions.has("view_finances") || user.permissions.has("manage_payments") || user.roles.includes("Super Administrator");
  const workflowVisible = user.permissions.has("view_optical_workflow") || user.permissions.has("manage_optical_workflow") || user.roles.includes("Super Administrator");
  const canReviewAccountRequests = user.permissions.has("approve_account_requests") || user.roles.includes("Super Administrator");
  const now = new Date();

  const [organization, availableBranches, pendingAccountRequests, productCategories, employeeOptions] = await Promise.all([
    prisma.organization.findUniqueOrThrow({ where: { id: user.organizationId }, select: { setupMode: true, baseCurrencyCode: true } }),
    prisma.branch.findMany({
      where: {
        organizationId: user.organizationId,
        status: "ACTIVE",
        onboardingStatus: "ACTIVE",
        ...(!user.scopeAllBranches ? { id: { in: user.branchIds } } : {}),
      },
      select: {
        id: true, name: true, entityId: true, countryCode: true, regionId: true,
        entity: { select: { id: true, name: true } },
        region: { select: { id: true, name: true } },
      },
      orderBy: { name: "asc" },
    }),
    canReviewAccountRequests
      ? prisma.accountRequest.count({
          where: {
            organizationId: user.organizationId,
            status: "PENDING",
            ...(!user.scopeAllBranches ? { OR: [{ requestedBranchId: { in: user.branchIds } }, { assignedBranchId: { in: user.branchIds } }] } : {}),
          },
        })
      : Promise.resolve(0),
    prisma.productCategory.findMany({ where: { organizationId: user.organizationId, isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.employee.findMany({
      where: { status: "ACTIVE", branch: { organizationId: user.organizationId, status: "ACTIVE", onboardingStatus: "ACTIVE", ...(!user.scopeAllBranches ? { id: { in: user.branchIds } } : {}) } },
      select: { id: true, fullName: true, employeeNumber: true, branchId: true },
      orderBy: { fullName: "asc" },
    }),
  ]);
  const branchAllowed = (id: string) => availableBranches.some((branch) => branch.id === id);
  const entityFilter = availableBranches.some((branch) => branch.entityId === value("entity")) ? value("entity") : "";
  const countryFilter = availableBranches.some((branch) => branch.countryCode === value("country")) ? value("country") : "";
  const regionFilter = availableBranches.some((branch) => branch.regionId === value("region")) ? value("region") : "";
  const branchFilter = branchAllowed(value("branch")) ? value("branch") : "";
  const scopedBranches = availableBranches.filter((branch) =>
    (!entityFilter || branch.entityId === entityFilter) &&
    (!countryFilter || branch.countryCode === countryFilter) &&
    (!regionFilter || branch.regionId === regionFilter) &&
    (!branchFilter || branch.id === branchFilter));
  const scopedBranchIds = scopedBranches.map((branch) => branch.id);
  const employeeFilter = employeeOptions.some((employee) => employee.id === value("employee") && scopedBranchIds.includes(employee.branchId)) ? value("employee") : "";
  const categoryFilter = productCategories.some((category) => category.id === value("category")) ? value("category") : "";
  const hasScopeFilter = Boolean(entityFilter || countryFilter || regionFilter || branchFilter);
  const branchScope = scopedBranchIds.length ? Prisma.sql`AND s."branchId" IN (${Prisma.join(scopedBranchIds)})` : Prisma.sql`AND FALSE`;
  const saleDimensions = Prisma.sql`
    ${employeeFilter ? Prisma.sql`AND s."salesEmployeeId" = ${employeeFilter}` : Prisma.empty}
    ${categoryFilter ? Prisma.sql`AND EXISTS (
      SELECT 1 FROM "SaleItem" si
      JOIN "Product" p ON p."id" = si."productId"
      WHERE si."saleId" = s."id" AND p."categoryId" = ${categoryFilter}
    )` : Prisma.empty}
  `;
  const salesScope = Prisma.sql`
    s."organizationId" = ${user.organizationId}
    ${branchScope}
    AND s."status" NOT IN ('VOID', 'CANCELLED', 'REFUNDED')
    ${saleDimensions}
  `;
  const salesWhere = (range: DashboardDateRange) => Prisma.sql`
    ${salesScope}
    AND s."createdAt" >= ${range.start}
    AND s."createdAt" < ${range.end}
  `;
  const aggregateSales = async (range: DashboardDateRange): Promise<SalesTotals> => {
    if (!scopedBranchIds.length) return { count: 0, total: zero(), net: zero(), cost: zero(), resolvedNet: zero(), resolvedCost: zero(), pendingCostSales: 0 };
    const rows = await prisma.$queryRaw<{ count: number; total: Prisma.Decimal; net: Prisma.Decimal; cost: Prisma.Decimal; resolvedNet: Prisma.Decimal; resolvedCost: Prisma.Decimal; pendingCostSales: number }[]>(Prisma.sql`
      SELECT COUNT(*)::int AS count,
        COALESCE(SUM(s."total" * s."exchangeRate"), 0)::numeric AS total,
        COALESCE(SUM(s."subtotal" * s."exchangeRate"), 0)::numeric AS net,
        COALESCE(SUM(COALESCE(s."manualCostTotal", s."costAmount") * s."exchangeRate"), 0)::numeric AS cost,
        COALESCE(SUM(CASE WHEN NOT EXISTS (
          SELECT 1 FROM "SaleItem" pending
          WHERE pending."saleId" = s."id" AND pending."isCustomPending" = TRUE
        ) OR s."manualCostTotal" IS NOT NULL THEN s."subtotal" * s."exchangeRate" ELSE 0 END), 0)::numeric AS "resolvedNet",
        COALESCE(SUM(CASE WHEN NOT EXISTS (
          SELECT 1 FROM "SaleItem" pending
          WHERE pending."saleId" = s."id" AND pending."isCustomPending" = TRUE
        ) OR s."manualCostTotal" IS NOT NULL THEN COALESCE(s."manualCostTotal", s."costAmount") * s."exchangeRate" ELSE 0 END), 0)::numeric AS "resolvedCost",
        COUNT(*) FILTER (WHERE EXISTS (
          SELECT 1 FROM "SaleItem" pending
          WHERE pending."saleId" = s."id" AND pending."isCustomPending" = TRUE
        ) AND s."manualCostTotal" IS NULL)::int AS "pendingCostSales"
      FROM "Sale" s WHERE ${salesWhere(range)}
    `);
    return rows[0] ?? { count: 0, total: zero(), net: zero(), cost: zero(), resolvedNet: zero(), resolvedCost: zero(), pendingCostSales: 0 };
  };

  const [currentSales, previousSales, operationalBranches, allBranchCount, pendingBranchReviews, activeEmployees, productCount, recentSales, lowStockRows, receivableRows, payableRows, overduePayables, pendingPurchaseOrders, pendingTransfers, lateOpticalOrders, inventoryVariances, ledgerRows, customerCounts, openCashSessions, bankAccounts, openOpticalTasks, runningLabTimers, unresolvedCustodyEvents, openOpticalIssues, overdueWorkflowStages, unassignedWorkflowStages] = await Promise.all([
    aggregateSales(ranges.current),
    aggregateSales(ranges.previous),
    prisma.branch.findMany({
      where: {
        organizationId: user.organizationId,
        status: "ACTIVE",
        onboardingStatus: "ACTIVE",
        id: { in: scopedBranchIds },
      },
      select: { id: true },
    }),
    prisma.branch.count({ where: { organizationId: user.organizationId, onboardingStatus: { not: "CLOSED" }, ...(!user.scopeAllBranches ? { id: { in: user.branchIds } } : {}) } }),
    prisma.branch.count({ where: { organizationId: user.organizationId, onboardingStatus: "PENDING_REVIEW", ...(!user.scopeAllBranches ? { id: { in: user.branchIds } } : {}) } }),
    prisma.employee.count({ where: { status: "ACTIVE", branchId: { in: scopedBranchIds }, ...(employeeFilter ? { id: employeeFilter } : {}) } }),
    prisma.product.count({ where: { organizationId: user.organizationId, status: "ACTIVE", ...(categoryFilter ? { categoryId: categoryFilter } : {}) } }),
    prisma.sale.findMany({
      where: {
        organizationId: user.organizationId,
        branchId: { in: scopedBranchIds },
        createdAt: { gte: ranges.current.start, lt: ranges.current.end },
        status: { notIn: ["VOID", "CANCELLED", "REFUNDED"] },
        ...(employeeFilter ? { salesEmployeeId: employeeFilter } : {}),
        ...(categoryFilter ? { items: { some: { product: { categoryId: categoryFilter } } } } : {}),
      },
      include: { customer: { select: { fullName: true } }, branch: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
      take: 5,
    }),
    scopedBranchIds.length
      ? prisma.$queryRaw<{ count: number }[]>(Prisma.sql`
          SELECT COUNT(*)::int AS count
          FROM "InventoryBalance" i
          JOIN "Product" p ON p."id" = i."productId"
          WHERE i."branchId" IN (${Prisma.join(scopedBranchIds)})
            AND (i."onHand" <= 0 OR (i."reorderAt" > 0 AND i."onHand" <= i."reorderAt"))
            ${categoryFilter ? Prisma.sql`AND p."categoryId" = ${categoryFilter}` : Prisma.empty}
        `)
      : Promise.resolve([]),
    financeVisible && scopedBranchIds.length
      ? prisma.$queryRaw<{ total: Prisma.Decimal }[]>(Prisma.sql`
          SELECT COALESCE(SUM(s."balanceAmount" * s."exchangeRate"), 0)::numeric AS total
          FROM "Sale" s
          WHERE s."organizationId" = ${user.organizationId}
            AND s."branchId" IN (${Prisma.join(scopedBranchIds)})
            AND s."balanceAmount" > 0
            AND s."status" NOT IN ('VOID', 'CANCELLED', 'REFUNDED')
        `)
      : Promise.resolve([]),
    financeVisible && scopedBranchIds.length
      ? prisma.$queryRaw<{ total: Prisma.Decimal }[]>(Prisma.sql`
          SELECT COALESCE(SUM(GREATEST(i."baseCurrencyTotal" - COALESCE(paid."total", 0), 0)), 0)::numeric AS total
          FROM "SupplierInvoice" i
          LEFT JOIN (
            SELECT "invoiceId", SUM("baseCurrencyAmount") AS total
            FROM "SupplierPayment"
            WHERE "invoiceId" IS NOT NULL
            GROUP BY "invoiceId"
          ) paid ON paid."invoiceId" = i."id"
          WHERE i."organizationId" = ${user.organizationId}
            AND i."branchId" IN (${Prisma.join(scopedBranchIds)})
            AND i."status" <> 'VOID'
        `)
      : Promise.resolve([]),
    financeVisible && scopedBranchIds.length
      ? prisma.supplierInvoice.count({ where: { organizationId: user.organizationId, branchId: { in: scopedBranchIds }, status: { in: ["OPEN", "PARTIALLY_PAID"] }, dueAt: { lt: now } } })
      : Promise.resolve(0),
    user.permissions.has("view_purchasing") && scopedBranchIds.length
      ? prisma.purchaseOrder.count({ where: { organizationId: user.organizationId, branchId: { in: scopedBranchIds }, status: "PENDING_APPROVAL" } })
      : Promise.resolve(0),
    user.permissions.has("transfer_inventory") && scopedBranchIds.length
      ? prisma.stockTransfer.count({ where: { organizationId: user.organizationId, status: { in: ["PENDING_APPROVAL", "APPROVED", "PREPARING", "DISPATCHED", "PARTIALLY_RECEIVED"] }, OR: [{ sourceBranchId: { in: scopedBranchIds } }, { destinationBranchId: { in: scopedBranchIds } }] } })
      : Promise.resolve(0),
    user.permissions.has("view_orders") && scopedBranchIds.length
      ? prisma.opticalOrder.count({ where: { organizationId: user.organizationId, branchId: { in: scopedBranchIds }, expectedAt: { lt: now }, status: { notIn: ["DELIVERED", "CANCELLED"] } } })
      : Promise.resolve(0),
    user.permissions.has("view_inventory") && scopedBranchIds.length
      ? prisma.inventoryCount.count({ where: { organizationId: user.organizationId, branchId: { in: scopedBranchIds }, status: "COMPLETED", items: { some: { difference: { not: 0 } } } } })
      : Promise.resolve(0),
    financeVisible && scopedBranchIds.length
      ? prisma.$queryRaw<{ result: Prisma.Decimal }[]>(Prisma.sql`
          SELECT COALESCE(SUM(
            CASE
              WHEN a."type" = 'INCOME' THEN jl."credit" - jl."debit"
              WHEN a."type" = 'EXPENSE' THEN jl."debit" - jl."credit"
              ELSE 0
            END
          ), 0)::numeric AS result
          FROM "JournalLine" jl
          JOIN "Account" a ON a."id" = jl."accountId"
          JOIN "JournalEntry" je ON je."id" = jl."entryId"
          WHERE je."organizationId" = ${user.organizationId}
            AND je."branchId" IN (${Prisma.join(scopedBranchIds)})
            AND je."status" = 'POSTED'
            AND je."entryDate" >= ${ranges.current.start}
            AND je."entryDate" < ${ranges.current.end}
        `)
      : Promise.resolve([]),
    scopedBranchIds.length
      ? Promise.all([
          prisma.customer.count({
            where: {
              organizationId: user.organizationId,
              status: "ACTIVE",
              ...(employeeFilter ? { assignedEmployeeId: employeeFilter } : {}),
              OR: [{ registeredBranchId: { in: scopedBranchIds } }, { sales: { some: { branchId: { in: scopedBranchIds } } } }],
            },
          }),
          prisma.customer.count({
            where: {
              organizationId: user.organizationId,
              status: "ACTIVE",
              createdAt: { gte: ranges.current.start, lt: ranges.current.end },
              ...(employeeFilter ? { assignedEmployeeId: employeeFilter } : {}),
              OR: [{ registeredBranchId: { in: scopedBranchIds } }, { sales: { some: { branchId: { in: scopedBranchIds } } } }],
            },
          }),
          prisma.customer.count({
            where: {
              organizationId: user.organizationId,
              status: "ACTIVE",
              createdAt: { gte: ranges.previous.start, lt: ranges.previous.end },
              ...(employeeFilter ? { assignedEmployeeId: employeeFilter } : {}),
              OR: [{ registeredBranchId: { in: scopedBranchIds } }, { sales: { some: { branchId: { in: scopedBranchIds } } } }],
            },
          }),
        ])
      : Promise.resolve([0, 0, 0]),
    financeVisible && scopedBranchIds.length
      ? prisma.cashSession.findMany({
          where: { organizationId: user.organizationId, branchId: { in: scopedBranchIds }, status: "OPEN" },
          select: { id: true, registerName: true, branch: { select: { id: true, name: true, currencyCode: true } }, movements: { select: { type: true, amount: true } } },
          orderBy: { openedAt: "desc" },
        })
      : Promise.resolve([]),
    financeVisible && scopedBranchIds.length
      ? prisma.bankAccount.findMany({
          where: {
            organizationId: user.organizationId,
            ...(user.scopeAllBranches && !hasScopeFilter
              ? { OR: [{ branchId: null }, { branchId: { in: scopedBranchIds } }] }
              : { branchId: { in: scopedBranchIds } }),
          },
          select: {
            id: true, name: true, currencyCode: true, openingBalance: true,
            branch: { select: { name: true } },
            transactions: {
              where: { organizationId: user.organizationId, branchId: { in: scopedBranchIds } },
              select: { amount: true },
            },
          },
          orderBy: [{ branchId: "asc" }, { name: "asc" }],
        })
      : Promise.resolve([]),
    prisma.opticalTask.count({
      where: { organizationId: user.organizationId, branchId: { in: scopedBranchIds }, status: { in: ["OPEN", "IN_PROGRESS"] } },
    }),
    prisma.labTimerEntry.count({
      where: { organizationId: user.organizationId, branchId: { in: scopedBranchIds }, status: "RUNNING" },
    }),
    prisma.opticalCustodyEvent.count({
      where: { organizationId: user.organizationId, branchId: { in: scopedBranchIds }, eventType: "CUSTOMER_HANDOVER", status: { not: "CONFIRMED" } },
    }),
    workflowVisible && scopedBranchIds.length
      ? prisma.opticalOrderIssue.count({
          where: { organizationId: user.organizationId, branchId: { in: scopedBranchIds }, status: { notIn: ["RESOLVED", "VERIFIED", "CLOSED"] } },
        })
      : Promise.resolve(0),
    workflowVisible && scopedBranchIds.length
      ? prisma.opticalOrderWorkflowStage.count({
          where: {
            organizationId: user.organizationId,
            branchId: { in: scopedBranchIds },
            status: { in: ["READY", "IN_PROGRESS"] },
            dueAt: { lt: now },
            order: { status: { notIn: ["DELIVERED", "CANCELLED"] } },
          },
        })
      : Promise.resolve(0),
    workflowVisible && scopedBranchIds.length
      ? prisma.opticalOrderWorkflowStage.count({
          where: {
            organizationId: user.organizationId,
            branchId: { in: scopedBranchIds },
            status: { in: ["READY", "IN_PROGRESS"] },
            assignedEmployeeId: null,
            assignedDepartment: null,
            order: { status: { notIn: ["DELIVERED", "CANCELLED"] } },
          },
        })
      : Promise.resolve(0),
  ]);
  const operationalBranchIds = operationalBranches.map(({ id }) => id);
  const lowStockCount = lowStockRows[0]?.count ?? 0;
  const inventoryBranchScope = scopedBranchIds.length
    ? Prisma.sql`AND b."id" IN (${Prisma.join(scopedBranchIds)})`
    : Prisma.sql`AND FALSE`;
  const inventoryCategoryScope = categoryFilter ? Prisma.sql`AND p."categoryId" = ${categoryFilter}` : Prisma.empty;
  const [inventoryValueRows, trendRows, branchSalesRows, brandRows, productTypeRows, paymentMethodRows, supplierPurchaseRows, inventoryBranchRows, employeeSalesRows] = scopedBranchIds.length
    ? await Promise.all([
        prisma.$queryRaw<{ value: Prisma.Decimal }[]>(Prisma.sql`
          SELECT COALESCE(SUM(i."onHand" * p."purchaseCost"), 0)::numeric AS value
          FROM "InventoryBalance" i
          JOIN "Branch" b ON b."id" = i."branchId"
          JOIN "Product" p ON p."id" = i."productId"
          WHERE b."organizationId" = ${user.organizationId}
          ${inventoryBranchScope}
          ${inventoryCategoryScope}
        `),
        prisma.$queryRaw<{ month: Date; total: Prisma.Decimal }[]>(Prisma.sql`
          SELECT date_trunc('month', s."createdAt") AS month,
            COALESCE(SUM(s."total" * s."exchangeRate"), 0)::numeric AS total
          FROM "Sale" s
          WHERE ${salesWhere({ start: new Date(now.getFullYear(), now.getMonth() - 5, 1), end: new Date(now.getFullYear(), now.getMonth() + 1, 1) })}
          GROUP BY date_trunc('month', s."createdAt")
          ORDER BY month
        `),
        prisma.$queryRaw<{ branchId: string; total: Prisma.Decimal }[]>(Prisma.sql`
          SELECT s."branchId", COALESCE(SUM(s."total" * s."exchangeRate"), 0)::numeric AS total
          FROM "Sale" s
          WHERE ${salesWhere(ranges.current)}
          GROUP BY s."branchId"
        `),
        prisma.$queryRaw<{ name: string; units: number }[]>(Prisma.sql`
          SELECT COALESCE(br."name", 'Unbranded') AS name, SUM(si."quantity")::int AS units
          FROM "SaleItem" si
          JOIN "Sale" s ON s."id" = si."saleId"
          JOIN "Product" p ON p."id" = si."productId"
          LEFT JOIN "Brand" br ON br."id" = p."brandId"
          WHERE ${salesWhere(ranges.current)}
            ${categoryFilter ? Prisma.sql`AND p."categoryId" = ${categoryFilter}` : Prisma.empty}
          GROUP BY br."name"
          ORDER BY units DESC
          LIMIT 5
        `),
        prisma.$queryRaw<{ name: string; units: number }[]>(Prisma.sql`
          SELECT p."productType" AS name, SUM(si."quantity")::int AS units
          FROM "SaleItem" si
          JOIN "Sale" s ON s."id" = si."saleId"
          JOIN "Product" p ON p."id" = si."productId"
          WHERE ${salesWhere(ranges.current)}
            ${categoryFilter ? Prisma.sql`AND p."categoryId" = ${categoryFilter}` : Prisma.empty}
          GROUP BY p."productType"
          ORDER BY units DESC
          LIMIT 6
        `),
        financeVisible
          ? prisma.$queryRaw<{ name: string; total: Prisma.Decimal }[]>(Prisma.sql`
              SELECT sp."method" AS name, COALESCE(SUM(sp."amount" * s."exchangeRate"), 0)::numeric AS total
              FROM "SalePayment" sp
              JOIN "Sale" s ON s."id" = sp."saleId"
              WHERE ${salesScope}
                AND sp."paidAt" >= ${ranges.current.start}
                AND sp."paidAt" < ${ranges.current.end}
                AND sp."amount" > 0
              GROUP BY sp."method"
              ORDER BY total DESC
              LIMIT 8
            `)
          : Promise.resolve([]),
        user.permissions.has("view_purchasing") && financeVisible
          ? prisma.$queryRaw<{ total: Prisma.Decimal }[]>(Prisma.sql`
              SELECT COALESCE(SUM(i."baseCurrencyTotal"), 0)::numeric AS total
              FROM "SupplierInvoice" i
              WHERE i."organizationId" = ${user.organizationId}
                AND i."branchId" IN (${Prisma.join(scopedBranchIds)})
                AND i."issuedAt" >= ${ranges.current.start}
                AND i."issuedAt" < ${ranges.current.end}
                AND i."status" <> 'VOID'
                ${categoryFilter ? Prisma.sql`AND EXISTS (
                  SELECT 1 FROM "SupplierInvoiceItem" sii
                  JOIN "PurchaseOrderItem" poi ON poi."id" = sii."purchaseOrderItemId"
                  JOIN "Product" p ON p."id" = poi."productId"
                  WHERE sii."invoiceId" = i."id" AND p."categoryId" = ${categoryFilter}
                )` : Prisma.empty}
            `)
          : Promise.resolve([]),
        prisma.$queryRaw<{ branchId: string; value: Prisma.Decimal }[]>(Prisma.sql`
          SELECT i."branchId", COALESCE(SUM(i."onHand" * p."purchaseCost"), 0)::numeric AS value
          FROM "InventoryBalance" i
          JOIN "Product" p ON p."id" = i."productId"
          WHERE i."branchId" IN (${Prisma.join(scopedBranchIds)})
            ${inventoryCategoryScope}
          GROUP BY i."branchId"
          ORDER BY value DESC
          LIMIT 8
        `),
        prisma.$queryRaw<{ name: string; total: Prisma.Decimal }[]>(Prisma.sql`
          SELECT COALESCE(e."fullName", e."employeeNumber") AS name,
            COALESCE(SUM(s."total" * s."exchangeRate"), 0)::numeric AS total
          FROM "Sale" s
          JOIN "Employee" e ON e."id" = s."salesEmployeeId"
          WHERE ${salesWhere(ranges.current)}
          GROUP BY e."id", e."fullName", e."employeeNumber"
          ORDER BY total DESC
          LIMIT 8
        `),
      ])
    : [[], [], [], [], [], [], [], [], []];

  const inventoryValue = inventoryValueRows[0]?.value ?? zero();
  const branchNameById = new Map(scopedBranches.map(({ id, name }) => [id, name]));
  const branchChartData = branchSalesRows
    .map(({ branchId, total }) => ({ name: branchNameById.get(branchId) ?? "Branch", value: total.toNumber() }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 8);
  const brandChartData = brandRows.map(({ name, units }) => ({ name, value: units }));
  const productTypeChartData = productTypeRows.map(({ name, units }) => ({ name: name.replaceAll("_", " ").toLocaleLowerCase(), value: units }));
  const paymentMethodChartData = paymentMethodRows.map(({ name, total }) => ({ name: name.replaceAll("_", " "), value: total.toNumber() }));
  const purchaseTotal = supplierPurchaseRows[0]?.total ?? zero();
  const purchaseSalesChartData = [
    { name: "Sales incl. tax", value: currentSales.total.toNumber() },
    ...(user.permissions.has("view_purchasing") && financeVisible ? [{ name: "Supplier invoices", value: purchaseTotal.toNumber() }] : []),
  ];
  const inventoryBranchChartData = inventoryBranchRows
    .map(({ branchId, value }) => ({ name: branchNameById.get(branchId) ?? "Branch", value: value.toNumber() }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 8);
  const employeeChartData = employeeSalesRows.map(({ name, total }) => ({ name, value: total.toNumber() }));
  const trend = Array.from({ length: 6 }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth() - 5 + index, 1);
    const row = trendRows.find((item) => item.month.getFullYear() === date.getFullYear() && item.month.getMonth() === date.getMonth());
    return { name: new Intl.DateTimeFormat("en", { month: "long" }).format(date), value: row?.total.toNumber() ?? 0 };
  });
  const netSalesChange = percentChange(currentSales.net, previousSales.net);
  const grossProfit = currentSales.resolvedNet.minus(currentSales.resolvedCost);
  const previousGrossProfit = previousSales.resolvedNet.minus(previousSales.resolvedCost);
  const grossProfitChange = percentChange(grossProfit, previousGrossProfit);
  const averageOrder = currentSales.count ? currentSales.total.div(currentSales.count) : zero();
  const previousAverageOrder = previousSales.count ? previousSales.total.div(previousSales.count) : zero();
  const receivables = receivableRows[0]?.total ?? zero();
  const payables = payableRows[0]?.total ?? zero();
  const [totalCustomers, newCustomers, previousNewCustomers] = customerCounts;
  const cashByBranch = new Map<string, { name: string; currency: string; balance: Prisma.Decimal }>();
  for (const session of openCashSessions) {
    const key = session.branch.id;
    const current = cashByBranch.get(key);
    const amount = calculateCashSessionBalance(session.movements);
    cashByBranch.set(key, {
      name: session.branch.name,
      currency: session.branch.currencyCode,
      balance: (current?.balance ?? zero()).plus(amount),
    });
  }
  const bankBalances = bankAccounts.map((account) => ({
    id: account.id,
    name: account.name,
    scope: account.branch?.name ?? "Company-wide",
    currency: account.currencyCode,
    balance: account.transactions.reduce((sum, transaction) => sum.plus(transaction.amount), account.openingBalance),
  }));

  const metrics: { label: string; value: string; comparison: number | null; foot: string; icon: typeof DollarSign; href: string; sparkline?: [number, number] }[] = [
    { label: "Sales total (incl. tax)", value: money(currentSales.total, organization.baseCurrencyCode), comparison: percentChange(currentSales.total, previousSales.total), foot: categoryFilter ? `${currentSales.count} full invoices containing the selected category` : `${currentSales.count} sales in selected period`, icon: DollarSign, href: "/pos", sparkline: [previousSales.total.toNumber(), currentSales.total.toNumber()] },
    { label: "Net revenue", value: money(currentSales.net, organization.baseCurrencyCode), comparison: netSalesChange, foot: categoryFilter ? "Net sales for invoices containing the selected category" : "After discounts and recorded returns; before tax", icon: TrendingUp, href: "/reports", sparkline: [previousSales.net.toNumber(), currentSales.net.toNumber()] },
    { label: "Gross profit estimate", value: money(grossProfit, organization.baseCurrencyCode), comparison: grossProfitChange, foot: currentSales.pendingCostSales ? "Excludes sales with unresolved supplier costs" : categoryFilter ? "Full-invoice estimate for matching sales; not net profit" : "Less recorded product cost; return cost adjustments may differ", icon: BadgeDollarSign, href: "/reports", sparkline: [previousGrossProfit.toNumber(), grossProfit.toNumber()] },
    ...(currentSales.pendingCostSales ? [{ label: "Sales with pending supplier costs", value: String(currentSales.pendingCostSales), comparison: null, foot: "Record supplier costs before these sales contribute to profit", icon: CircleAlert, href: "/invoices" }] : []),
    { label: "Total sales", value: String(currentSales.count), comparison: percentChange(new Prisma.Decimal(currentSales.count), new Prisma.Decimal(previousSales.count)), foot: "Non-cancelled, non-refunded invoices in selected period", icon: ShoppingBag, href: "/pos", sparkline: [previousSales.count, currentSales.count] },
    { label: "Average order value", value: money(averageOrder, organization.baseCurrencyCode), comparison: percentChange(averageOrder, previousAverageOrder), foot: categoryFilter ? "Average full-invoice value for matching sales" : "Revenue divided by recorded sales", icon: ShoppingBag, href: "/pos", sparkline: [previousAverageOrder.toNumber(), averageOrder.toNumber()] },
    { label: "Total customers", value: String(totalCustomers), comparison: null, foot: "Active customers registered or served in scope", icon: UsersRound, href: "/customers" },
    { label: "New customers", value: String(newCustomers), comparison: percentChange(new Prisma.Decimal(newCustomers), new Prisma.Decimal(previousNewCustomers)), foot: "Active customer records created in selected period", icon: UsersRound, href: "/customers", sparkline: [previousNewCustomers, newCustomers] },
    { label: "Active products", value: String(productCount), comparison: null, foot: "Catalog products in the selected category", icon: Boxes, href: "/products" },
    { label: "Active employees", value: String(activeEmployees), comparison: null, foot: "Employees in the selected branch scope", icon: UsersRound, href: "/hr" },
    { label: "Active branches", value: String(operationalBranchIds.length), comparison: null, foot: "In your authorized selection", icon: Building2, href: "/branches" },
    { label: "Open optical tasks", value: String(openOpticalTasks), comparison: null, foot: "Tasks assigned across authorized optical operations", icon: ClipboardList, href: "/laboratory" },
    { label: "Running lab timers", value: String(runningLabTimers), comparison: null, foot: "Persisted active workstation sessions", icon: Clock3, href: "/laboratory" },
    ...(workflowVisible ? [
      { label: "Unresolved optical issues", value: String(openOpticalIssues), comparison: null, foot: "Issues requiring investigation, correction or independent review", icon: CircleAlert, href: "/orders" },
      { label: "Overdue workflow stages", value: String(overdueWorkflowStages), comparison: null, foot: "Ready or active stages past their deadline", icon: Clock3, href: "/orders" },
      { label: "Unassigned workflow stages", value: String(unassignedWorkflowStages), comparison: null, foot: "Ready or active stages without an employee or department owner", icon: ClipboardList, href: "/orders" },
    ] : []),
    ...(financeVisible ? [
      { label: "Customer receivables", value: money(receivables, organization.baseCurrencyCode), comparison: null, foot: "Outstanding sale balances, converted to base currency", icon: UsersRound, href: "/finance" },
      { label: "Supplier payables", value: money(payables, organization.baseCurrencyCode), comparison: null, foot: `${overduePayables} overdue supplier invoices`, icon: CircleAlert, href: "/finance" },
      { label: "Posted-ledger result", value: money(ledgerRows[0]?.result ?? zero(), organization.baseCurrencyCode), comparison: null, foot: "Posted income less expense accounts; not audited net profit", icon: BadgeDollarSign, href: "/accounting" },
    ] : []),
    { label: "Inventory at cost", value: money(inventoryValue, organization.baseCurrencyCode), comparison: null, foot: `${productCount} active catalog products`, icon: Boxes, href: "/inventory" },
  ];

  const alerts = [
    ...(lowStockCount ? [{ label: `${lowStockCount} low or out-of-stock inventory records`, href: "/inventory", icon: Boxes }] : []),
    ...(overduePayables ? [{ label: `${overduePayables} overdue supplier invoices`, href: "/finance", icon: BadgeDollarSign }] : []),
    ...(pendingPurchaseOrders ? [{ label: `${pendingPurchaseOrders} purchase orders awaiting approval`, href: "/purchasing", icon: ShoppingBag }] : []),
    ...(pendingTransfers ? [{ label: `${pendingTransfers} stock transfers awaiting action`, href: "/transfers", icon: TrendingUp }] : []),
    ...(lateOpticalOrders ? [{ label: `${lateOpticalOrders} optical orders past their due date`, href: "/orders", icon: CircleAlert }] : []),
    ...(openOpticalTasks ? [{ label: `${openOpticalTasks} open optical operations tasks`, href: "/laboratory", icon: ClipboardList }] : []),
    ...(runningLabTimers ? [{ label: `${runningLabTimers} laboratory timers currently running`, href: "/laboratory", icon: Clock3 }] : []),
    ...(workflowVisible && openOpticalIssues ? [{ label: `${openOpticalIssues} unresolved optical workflow issues`, href: "/orders", icon: CircleAlert }] : []),
    ...(workflowVisible && overdueWorkflowStages ? [{ label: `${overdueWorkflowStages} overdue optical workflow stages`, href: "/orders", icon: Clock3 }] : []),
    ...(workflowVisible && unassignedWorkflowStages ? [{ label: `${unassignedWorkflowStages} active optical stages without an owner`, href: "/orders", icon: ClipboardList }] : []),
    ...(unresolvedCustodyEvents ? [{ label: `${unresolvedCustodyEvents} handovers require custody confirmation`, href: "/orders", icon: CircleAlert }] : []),
    ...(pendingAccountRequests ? [{ label: `${pendingAccountRequests} employee access requests awaiting review`, href: "/account-requests", icon: UsersRound }] : []),
    ...(inventoryVariances ? [{ label: `${inventoryVariances} completed stock counts contain variances`, href: "/inventory", icon: Boxes }] : []),
  ];
  const unique = <T extends { id: string }>(items: T[], key: (item: T) => string) =>
    Array.from(new Map(items.map((item) => [key(item), item])).values());
  const entities = unique(availableBranches.map(({ entity }) => entity), (item) => item.id);
  const regions = unique(availableBranches.flatMap(({ region }) => region ? [region] : []), (item) => item.id);
  const countryNames = new Intl.DisplayNames(["en"], { type: "region" });
  const countries = unique(availableBranches.map(({ countryCode }) => ({ id: countryCode, name: countryNames.of(countryCode) ?? countryCode })), (item) => item.id);
  const employees = employeeOptions
    .filter((employee) => scopedBranchIds.includes(employee.branchId))
    .map((employee) => ({ id: employee.id, name: employee.fullName || employee.employeeNumber }));

  return (
    <div className="workspace">
      <div className="page-heading">
        <div><h1><LocalizedText>Executive Dashboard</LocalizedText></h1><p><DashboardDate value={now.toISOString()}/> · <LocalizedText>{user.scopeAllBranches ? "Organization overview" : "Authorized branch overview"}</LocalizedText> · {organization.baseCurrencyCode}</p></div>
        <div className="heading-tag"><UsersRound size={15}/>{activeEmployees} <LocalizedText>active employees</LocalizedText></div>
      </div>
      <DashboardFilters
        period={ranges.period}
        entityId={entityFilter}
        countryCode={countryFilter}
        regionId={regionFilter}
        branchId={branchFilter}
        employeeId={employeeFilter}
        categoryId={categoryFilter}
        entities={entities}
        countries={countries}
        regions={regions}
        branches={availableBranches.map(({ id, name }) => ({ id, name }))}
        employees={employees}
        categories={productCategories}
        from={ranges.from}
        to={ranges.to}
      />
      {ranges.notice && <p className="notice" role="status"><LocalizedText>{ranges.notice}</LocalizedText></p>}
      {!operationalBranchIds.length || organization.setupMode || (!hasScopeFilter && operationalBranchIds.length < allBranchCount) ? <section className="onboarding-dashboard-banner">
        <div className="onboarding-dashboard-icon"><Building2 size={19}/></div>
        <div><strong><LocalizedText>{operationalBranchIds.length === 0 ? "Setup Mode" : "Partially Active Branches"}</LocalizedText></strong>
          <span>{operationalBranchIds.length} of {allBranchCount} <LocalizedText>branches active in the selected scope</LocalizedText> · {pendingBranchReviews} <LocalizedText>readiness reviews</LocalizedText> · {pendingAccountRequests} <LocalizedText>user requests awaiting review</LocalizedText></span>
        </div>
        {(user.roles.includes("Super Administrator") || user.permissions.has("manage_company_settings")) && <Link href="/setup"><LocalizedText>Continue onboarding</LocalizedText> <ArrowUpRight size={14}/></Link>}
      </section> : <section className="onboarding-dashboard-banner operational"><div className="onboarding-dashboard-icon"><CheckCircle2 size={18}/></div><div><strong><LocalizedText>Operational Mode</LocalizedText></strong><span><LocalizedText>{branchFilter ? "Branch overview" : "All branches in your selected scope are active."}</LocalizedText></span></div></section>}
      {operationalBranchIds.length ? <>
        <div className="metric-grid dashboard-metric-grid">
          {metrics.map(({ label, value, comparison, foot, icon: Icon, href, sparkline }) => (
            <Link className="metric-card dashboard-metric-card" href={href} key={label}>
              <div className="metric-head"><span><LocalizedText>{label}</LocalizedText></span><div className="metric-icon"><Icon size={17}/></div></div>
              <div className="metric-value">{value}</div>
              <div className="dashboard-metric-comparison">
                {comparison === null ? <span className="muted"><LocalizedText>Comparison unavailable</LocalizedText></span> : <span className={comparison >= 0 ? "positive" : "negative"}>{comparison >= 0 ? <ArrowUpRight size={13}/> : <ArrowDownRight size={13}/>}<LocalizedText>{`${Math.abs(comparison)}% vs previous period`}</LocalizedText></span>}
                {sparkline && <span className="dashboard-mini-sparkline" aria-hidden="true">{sparkline.map((point, index) => <i key={index} style={{ height: `${Math.max(3, Math.abs(point) / Math.max(Math.abs(sparkline[0]), Math.abs(sparkline[1]), 1) * 16)}px` }}/>)}</span>}
              </div>
              <div className="metric-foot"><LocalizedText>{foot}</LocalizedText></div>
            </Link>
          ))}
        </div>
        <div className="dashboard-grid">
          <div>
            <section className="panel"><div className="panel-head"><div className="panel-title"><LocalizedText>Sales total trend · last six months</LocalizedText></div><span className="panel-caption"><LocalizedText>Includes tax · base currency</LocalizedText></span></div><div className="chart-wrap"><RevenueChart data={trend} currency={organization.baseCurrencyCode}/></div></section>
            <section className="panel"><div className="panel-head"><div className="panel-title"><LocalizedText>Recent sales in selected period</LocalizedText></div><Link className="panel-action" href="/pos"><LocalizedText>View sales</LocalizedText> <ArrowUpRight size={12}/></Link></div>
              {recentSales.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Invoice</th><th>Customer</th><th>Branch</th><th>Amount</th><th>Date</th></tr></thead><tbody>
                {recentSales.map((sale) => <tr key={sale.id}><td>{sale.number}</td><td>{sale.customer?.fullName ?? "Walk-in customer"}</td><td>{sale.branch.name}</td><td>{money(sale.total.mul(sale.exchangeRate), organization.baseCurrencyCode)}</td><td>{new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(sale.createdAt)}</td></tr>)}
              </tbody></table></div> : <div className="empty-state"><LocalizedText>Sales recorded in PostgreSQL will appear here.</LocalizedText></div>}
            </section>
          </div>
          <div>
            <section className="panel"><div className="panel-head"><div className="panel-title"><LocalizedText>Branch sales performance</LocalizedText></div><span className="panel-caption"><LocalizedText>Includes tax · selected period</LocalizedText></span></div>{branchChartData.length ? <div className="dashboard-branch-chart"><BranchChart data={branchChartData} currency={organization.baseCurrencyCode} valueKind="money"/></div> : <div className="empty-state"><LocalizedText>No branch sales recorded in this period.</LocalizedText></div>}</section>
            {financeVisible && <section className="panel"><div className="panel-head"><div className="panel-title"><LocalizedText>Cash and bank balances</LocalizedText></div><Link className="panel-action" href="/finance"><LocalizedText>Open finance</LocalizedText> <ArrowUpRight size={12}/></Link></div>
              <div className="liquidity-balance-list">
                <strong><LocalizedText>Open cash registers</LocalizedText></strong>
                {cashByBranch.size ? [...cashByBranch.values()].map((item) => <div className="liquidity-balance-row" key={`cash-${item.name}`}><span>{item.name}</span><b>{money(item.balance, item.currency)}</b></div>) : <span className="muted">No open cash registers.</span>}
                <strong><LocalizedText>Bank accounts</LocalizedText></strong>
                {bankBalances.length ? bankBalances.map((account) => <div className="liquidity-balance-row" key={account.id}><span><LocalizedText>{account.scope}</LocalizedText> · {account.name}</span><b>{money(account.balance, account.currency)}</b></div>) : <span className="muted">No bank accounts in this scope.</span>}
                <small><LocalizedText>Cash and bank balances are listed separately in each account&apos;s currency.</LocalizedText></small>
              </div>
            </section>}
            <section className="panel"><div className="panel-head"><div className="panel-title"><LocalizedText>Management attention</LocalizedText></div><Bell size={16} color="#c27a1b"/></div>
              {alerts.length ? <div className="dashboard-alert-list">{alerts.map(({ label, href, icon: Icon }) => <Link className="dashboard-alert-row" href={href} key={label}><span className="alert-symbol"><Icon size={16}/></span><span>{label}</span><ArrowUpRight size={15}/></Link>)}</div> : <div className="empty-state"><LocalizedText>No actionable alerts in your authorized scope.</LocalizedText></div>}
            </section>
          </div>
        </div>
        <div className="dashboard-insights-grid">
          <section className="panel"><div className="panel-head"><div className="panel-title"><LocalizedText>Top brands</LocalizedText></div><span className="panel-caption"><LocalizedText>Units invoiced · selected period</LocalizedText></span></div>{brandChartData.length ? <div className="dashboard-insight-chart"><BranchChart data={brandChartData}/></div> : <div className="empty-state"><LocalizedText>No brand sales recorded in this period.</LocalizedText></div>}</section>
          <section className="panel"><div className="panel-head"><div className="panel-title"><LocalizedText>Sales by product type</LocalizedText></div><span className="panel-caption"><LocalizedText>Units invoiced · selected period</LocalizedText></span></div>{productTypeChartData.length ? <div className="dashboard-insight-chart"><BranchChart data={productTypeChartData}/></div> : <div className="empty-state"><LocalizedText>No product sales recorded in this period.</LocalizedText></div>}</section>
          {financeVisible && <section className="panel"><div className="panel-head"><div className="panel-title"><LocalizedText>Received payments by method</LocalizedText></div><span className="panel-caption"><LocalizedText>Positive recorded payments · base currency</LocalizedText></span></div>{paymentMethodChartData.length ? <div className="dashboard-insight-chart"><BranchChart data={paymentMethodChartData} currency={organization.baseCurrencyCode} valueKind="money"/></div> : <div className="empty-state"><LocalizedText>No positive customer payments recorded in this period.</LocalizedText></div>}</section>}
          {financeVisible && user.permissions.has("view_purchasing") && <section className="panel"><div className="panel-head"><div className="panel-title"><LocalizedText>Sales and supplier invoices</LocalizedText></div><span className="panel-caption"><LocalizedText>Selected period · base currency</LocalizedText></span></div><div className="dashboard-insight-chart"><BranchChart data={purchaseSalesChartData} currency={organization.baseCurrencyCode} valueKind="money"/></div><small className="dashboard-insight-note"><LocalizedText>Supplier invoice amounts are purchases, not operating expenses. This chart is not affected by the employee filter; category filtering matches invoices but does not apportion their full totals.</LocalizedText></small></section>}
          {user.permissions.has("view_inventory") && <section className="panel"><div className="panel-head"><div className="panel-title"><LocalizedText>Inventory value by branch</LocalizedText></div><span className="panel-caption"><LocalizedText>Current recorded cost</LocalizedText></span></div>{inventoryBranchChartData.length ? <div className="dashboard-insight-chart"><BranchChart data={inventoryBranchChartData} currency={organization.baseCurrencyCode} valueKind="money"/></div> : <div className="empty-state"><LocalizedText>No inventory values recorded in this scope.</LocalizedText></div>}</section>}
          <section className="panel"><div className="panel-head"><div className="panel-title"><LocalizedText>Sales by employee</LocalizedText></div><span className="panel-caption"><LocalizedText>Recorded sales · selected period</LocalizedText></span></div>{employeeChartData.length ? <div className="dashboard-insight-chart"><BranchChart data={employeeChartData} currency={organization.baseCurrencyCode} valueKind="money"/></div> : <div className="empty-state"><LocalizedText>No employee-attributed sales in this period.</LocalizedText></div>}</section>
        </div>
      </> : <section className="panel setup-empty-state"><Building2 size={24}/><div><strong><LocalizedText>Operations are not active yet</LocalizedText></strong><span><LocalizedText>Complete required branch setup before sales and financial KPIs appear. Draft branches do not count as zero-revenue operations.</LocalizedText></span></div>{(user.roles.includes("Super Administrator") || user.permissions.has("manage_company_settings")) && <Link href="/setup" className="primary-button action-button"><LocalizedText>Open setup wizard</LocalizedText> <ArrowUpRight size={14}/></Link>}</section>}
      <div className="data-provenance"><LocalizedText>Dashboard figures use authorized PostgreSQL records and convert sales using their recorded exchange rates. Sales totals include tax; net revenue excludes tax and reflects recorded returns. Posted-ledger result includes posted income and expense accounts only; it is not a verified net-profit or full accounting-reconciliation figure.</LocalizedText></div>
    </div>
  );
}
