import { ArrowUpRight, DollarSign, Building2, UsersRound, Boxes, CircleAlert, TrendingUp, CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { Prisma } from "@prisma/client";
import { BranchChart, RevenueChart } from "@/components/dashboard-charts";
import { requirePermission } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";
import { LocalizedText } from "@/components/language-provider";

export const instant = false;

const money = (amount: Prisma.Decimal | null | undefined) =>
  `${new Intl.NumberFormat("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(amount ?? 0))} MAD`;

export default async function DashboardPage() {
  const user = await requirePermission("view_dashboard");
  const prisma = getPrisma();
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 5, 1);
  const [organization, operationalBranches, allBranchCount, pendingBranchReviews, pendingAccountRequests] = await Promise.all([
    prisma.organization.findUniqueOrThrow({ where: { id: user.organizationId }, select: { setupMode: true } }),
    prisma.branch.findMany({
      where: {
        organizationId: user.organizationId,
        status: "ACTIVE",
        onboardingStatus: "ACTIVE",
        ...(!user.scopeAllBranches ? { id: { in: user.branchIds } } : {}),
      },
      select: { id: true },
    }),
    prisma.branch.count({ where: { organizationId: user.organizationId, onboardingStatus: { not: "CLOSED" }, ...(!user.scopeAllBranches ? { id: { in: user.branchIds } } : {}) } }),
    prisma.branch.count({ where: { organizationId: user.organizationId, onboardingStatus: "PENDING_REVIEW", ...(!user.scopeAllBranches ? { id: { in: user.branchIds } } : {}) } }),
    user.permissions.has("approve_account_requests") || user.roles.includes("Super Administrator")
      ? prisma.accountRequest.count({ where: { organizationId: user.organizationId, status: "PENDING" } })
      : Promise.resolve(0),
  ]);
  const operationalBranchIds = operationalBranches.map(({ id }) => id);
  const branchScope = { branchId: { in: operationalBranchIds } };
  const inventoryBranchScope = operationalBranchIds.length
    ? Prisma.sql`AND b."id" IN (${Prisma.join(operationalBranchIds)})`
    : Prisma.sql`AND FALSE`;

  const [employeeCount, productCount, salesToday, salesMonth, recentSales, trendSales, branchSales, lowStockCount, supplierTotals] = await Promise.all([
    prisma.employee.count({ where: { status: "ACTIVE", branch: { organizationId: user.organizationId, onboardingStatus: "ACTIVE", id: { in: operationalBranchIds } } } }),
    prisma.product.count({ where: { organizationId: user.organizationId, status: "ACTIVE" } }),
    prisma.sale.aggregate({ where: { organizationId: user.organizationId, ...branchScope, createdAt: { gte: today } }, _sum: { total: true }, _count: true }),
    prisma.sale.aggregate({ where: { organizationId: user.organizationId, ...branchScope, createdAt: { gte: monthStart } }, _sum: { total: true }, _count: true }),
    prisma.sale.findMany({
      where: { organizationId: user.organizationId, ...branchScope },
      include: { customer: { select: { fullName: true } }, branch: { select: { name: true } } },
      orderBy: { createdAt: "desc" }, take: 5,
    }),
    prisma.sale.findMany({ where: { organizationId: user.organizationId, ...branchScope, createdAt: { gte: sixMonthsAgo } }, select: { createdAt: true, total: true } }),
    prisma.sale.groupBy({ by: ["branchId"], where: { organizationId: user.organizationId, ...branchScope, createdAt: { gte: monthStart } }, _sum: { total: true } }),
    prisma.inventoryBalance.count({
      where: { branch: { organizationId: user.organizationId, onboardingStatus: "ACTIVE", id: { in: operationalBranchIds } }, onHand: { lte: 0 } },
    }),
    prisma.supplier.aggregate({ where: { organizationId: user.organizationId }, _sum: { balance: true } }),
  ]);

  const inventoryValueRows = await prisma.$queryRaw<{ value: Prisma.Decimal }[]>(Prisma.sql`
    SELECT COALESCE(SUM(i."onHand" * p."purchaseCost"), 0)::numeric AS value
    FROM "InventoryBalance" i
    JOIN "Branch" b ON b."id" = i."branchId"
    JOIN "Product" p ON p."id" = i."productId"
    WHERE b."organizationId" = ${user.organizationId}
    ${inventoryBranchScope}
  `);
  const inventoryValue = inventoryValueRows[0]?.value ?? new Prisma.Decimal(0);

  const trend = Array.from({ length: 6 }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth() - 5 + index, 1);
    const key = `${date.getFullYear()}-${date.getMonth()}`;
    const amount = trendSales.reduce((sum, sale) => {
      const saleKey = `${sale.createdAt.getFullYear()}-${sale.createdAt.getMonth()}`;
      return saleKey === key ? sum.plus(sale.total) : sum;
    }, new Prisma.Decimal(0));
    return { name: new Intl.DateTimeFormat("en", { month: "short" }).format(date), value: Number(amount.toFixed(2)) };
  });

  const branchIds = branchSales.map((item) => item.branchId);
  const branchNames = branchIds.length ? await prisma.branch.findMany({ where: { id: { in: branchIds }, organizationId: user.organizationId }, select: { id: true, name: true } }) : [];
  const branchNameById = new Map(branchNames.map(({ id, name }) => [id, name]));
  const branchChartData = branchSales
    .map((item) => ({ name: branchNameById.get(item.branchId) ?? "Branch", value: Number(item._sum.total ?? 0) }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 5);

  const currency = new Intl.NumberFormat("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const metrics = [
    { label: "Sales this month", value: money(salesMonth._sum.total), foot: `${salesMonth._count} transactions recorded`, icon: DollarSign },
    { label: "Sales today", value: money(salesToday._sum.total), foot: `${salesToday._count} transactions recorded`, icon: TrendingUp },
    { label: "Active branches", value: String(operationalBranchIds.length), foot: `of ${allBranchCount} branches in your scope`, icon: Building2 },
    { label: "Inventory at cost", value: `${currency.format(Number(inventoryValue))} MAD`, foot: `${productCount} active catalog products`, icon: Boxes },
  ];

  return (
    <div className="workspace">
      <div className="page-heading">
        <div><h1><LocalizedText>Executive Dashboard</LocalizedText></h1><p>{new Intl.DateTimeFormat("en", { dateStyle: "full" }).format(now)} · <LocalizedText>{user.scopeAllBranches ? "Organization overview" : "Authorized branch overview"}</LocalizedText></p></div>
        <div className="heading-tag"><UsersRound size={15}/>{employeeCount} <LocalizedText>active employees</LocalizedText></div>
      </div>
      {!operationalBranchIds.length || organization.setupMode || operationalBranchIds.length < allBranchCount ? <section className="onboarding-dashboard-banner">
        <div className="onboarding-dashboard-icon"><Building2 size={19}/></div>
        <div><strong><LocalizedText>{operationalBranchIds.length === 0 ? "Setup Mode" : "Partially Active Branches"}</LocalizedText></strong>
          <span>{operationalBranchIds.length} of {allBranchCount} <LocalizedText>branches active</LocalizedText> · {pendingBranchReviews} <LocalizedText>readiness reviews</LocalizedText> · {pendingAccountRequests} <LocalizedText>user requests awaiting review</LocalizedText></span>
        </div>
        {(user.roles.includes("Super Administrator") || user.permissions.has("manage_company_settings")) && <Link href="/setup"><LocalizedText>Continue onboarding</LocalizedText> <ArrowUpRight size={14}/></Link>}
      </section> : <section className="onboarding-dashboard-banner operational"><div className="onboarding-dashboard-icon"><CheckCircle2 size={18}/></div><div><strong><LocalizedText>Operational Mode</LocalizedText></strong><span><LocalizedText>All branches in your scope are active.</LocalizedText></span></div></section>}
      {operationalBranchIds.length ? <div className="metric-grid">
        {metrics.map(({ label, value, foot, icon: Icon }) => (
          <div className="metric-card" key={label}>
            <div className="metric-head"><span><LocalizedText>{label}</LocalizedText></span><div className="metric-icon"><Icon size={17}/></div></div>
            <div className="metric-value">{value}</div><div className="metric-foot"><LocalizedText>{foot}</LocalizedText></div>
          </div>
        ))}
      </div> : <section className="panel setup-empty-state"><Building2 size={24}/><div><strong><LocalizedText>Operations are not active yet</LocalizedText></strong><span><LocalizedText>Complete required branch setup before sales and financial KPIs appear. Draft branches do not count as zero-revenue operations.</LocalizedText></span></div>{(user.roles.includes("Super Administrator") || user.permissions.has("manage_company_settings")) && <Link href="/setup" className="primary-button action-button"><LocalizedText>Open setup wizard</LocalizedText> <ArrowUpRight size={14}/></Link>}</section>}
      {operationalBranchIds.length > 0 && <div className="dashboard-grid">
        <div>
          <section className="panel"><div className="panel-head"><div className="panel-title"><LocalizedText>Revenue trend · last six months</LocalizedText></div><span className="panel-caption"><LocalizedText>Recorded sales</LocalizedText></span></div><div className="chart-wrap"><RevenueChart data={trend}/></div></section>
          <section className="panel"><div className="panel-head"><div className="panel-title"><LocalizedText>Recent sales</LocalizedText></div><Link className="panel-action" href="/pos"><LocalizedText>View sales</LocalizedText> <ArrowUpRight size={12}/></Link></div>
            {recentSales.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Invoice</th><th>Customer</th><th>Branch</th><th>Amount</th><th>Date</th></tr></thead><tbody>
              {recentSales.map((sale) => <tr key={sale.id}><td>{sale.number}</td><td>{sale.customer?.fullName ?? "Walk-in customer"}</td><td>{sale.branch.name}</td><td>{money(sale.total)}</td><td>{new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(sale.createdAt)}</td></tr>)}
            </tbody></table></div> : <div className="empty-state"><LocalizedText>Sales recorded in PostgreSQL will appear here.</LocalizedText></div>}
          </section>
        </div>
        <div>
          <section className="panel"><div className="panel-head"><div className="panel-title"><LocalizedText>Branch performance</LocalizedText></div><span className="panel-caption"><LocalizedText>Month to date</LocalizedText></span></div>{branchChartData.length ? <div style={{ height: 220 }}><BranchChart data={branchChartData}/></div> : <div className="empty-state"><LocalizedText>No branch sales recorded this month.</LocalizedText></div>}</section>
          <section className="panel"><div className="panel-head"><div className="panel-title"><LocalizedText>Inventory watch</LocalizedText></div><CircleAlert size={16} color="#c27a1b"/></div>
            <div className="alert-row"><span className="alert-symbol"><Boxes size={16}/></span><div><strong>{lowStockCount}</strong><span><LocalizedText>out-of-stock inventory records</LocalizedText></span></div><Link href="/inventory" aria-label="View inventory"><ArrowUpRight size={15}/></Link></div>
            <div className="alert-row"><span className="alert-symbol balance"><DollarSign size={16}/></span><div><strong>{money(supplierTotals._sum.balance)}</strong><span><LocalizedText>supplier balance total</LocalizedText></span></div><Link href="/finance" aria-label="View finance"><ArrowUpRight size={15}/></Link></div>
          </section>
        </div>
      </div>}
      <div className="data-provenance"><LocalizedText>All dashboard values are calculated from authorized PostgreSQL records. Financial aggregates retain decimal precision.</LocalizedText></div>
    </div>
  );
}

