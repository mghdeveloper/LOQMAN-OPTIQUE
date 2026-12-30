import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowDownLeft, ArrowUpRight, Boxes, CalendarDays, CircleDollarSign, ClipboardList, Package, UsersRound, Warehouse } from "lucide-react";
import { BranchDetailTools } from "@/components/branch-detail-tools";
import { requirePermission } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";

export const instant = false;

const money = (value: unknown) => `${new Intl.NumberFormat("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value ?? 0))} MAD`;

export default async function BranchDetailsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requirePermission("view_branches");
  const prisma = getPrisma();
  const branch = await prisma.branch.findFirst({
    where: { id, organizationId: user.organizationId, ...(!user.scopeAllBranches ? { id: { in: user.branchIds } } : {}) },
    include: {
      manager: { include: { user: { select: { fullName: true } } } },
      deputyManager: { include: { user: { select: { fullName: true } } } },
      operationalConfig: { select: { cashRegisterName: true, paymentMethods: true, invoicePrefix: true } },
    },
  });
  if (!branch) notFound();

  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  const [employees, warehouses, sales, inventoryRows, movements, transferCount, purchaseCount, expenseAggregate, operationsCount] = await Promise.all([
    prisma.employee.findMany({
      where: { branchId: branch.id },
      include: { user: { select: { fullName: true, email: true } }, department: { select: { name: true } } },
      orderBy: { employeeNumber: "asc" }, take: 100,
    }),
    prisma.warehouse.findMany({
      where: { branchId: branch.id },
      include: { _count: { select: { inventory: true } } },
      orderBy: { code: "asc" },
    }),
    prisma.sale.findMany({
      where: { branchId: branch.id, organizationId: user.organizationId, createdAt: { gte: monthStart } },
      include: { customer: { select: { fullName: true } } },
      orderBy: { createdAt: "desc" }, take: 8,
    }),
    prisma.inventoryBalance.findMany({
      where: { branchId: branch.id },
      include: { product: { select: { name: true, sku: true, purchaseCost: true } }, variant: { select: { sku: true, color: true, size: true, purchaseCost: true } }, warehouse: { select: { name: true } } },
      orderBy: [{ onHand: "asc" }, { product: { name: "asc" } }], take: 300,
    }),
    prisma.inventoryMovement.findMany({
      where: { balance: { branchId: branch.id } },
      include: { balance: { include: { product: { select: { name: true, sku: true } }, warehouse: { select: { name: true } } } } },
      orderBy: { createdAt: "desc" }, take: 8,
    }),
    prisma.stockTransfer.count({ where: { organizationId: user.organizationId, OR: [{ sourceBranchId: branch.id }, { destinationBranchId: branch.id }], requestedAt: { gte: monthStart } } }),
    prisma.purchaseOrder.count({ where: { organizationId: user.organizationId, branchId: branch.id, createdAt: { gte: monthStart } } }),
    prisma.expense.aggregate({ where: { organizationId: user.organizationId, branchId: branch.id, incurredAt: { gte: monthStart } }, _sum: { amount: true } }),
    prisma.auditLog.count({ where: { organizationId: user.organizationId, branchId: branch.id, createdAt: { gte: monthStart } } }),
  ]);
  const salesTotal = sales.reduce((sum, sale) => sum + Number(sale.total), 0);
  const stockUnits = inventoryRows.reduce((sum, row) => sum + row.onHand, 0);
  const stockValue = inventoryRows.reduce((sum, row) => sum + Number(row.variant?.purchaseCost ?? row.product.purchaseCost) * row.onHand, 0);
  const lowStock = inventoryRows.filter((row) => row.onHand <= row.reorderAt);
  const canManage = user.roles.includes("Super Administrator") || user.permissions.has("manage_branches");
  const canBulkUpdateProductTax = user.roles.includes("Super Administrator") || user.permissions.has("manage_products") || user.permissions.has("manage_company_settings");
  const taxSettings = branch.taxSettings;
  const standardTaxRate =
    typeof taxSettings === "object" &&
    taxSettings !== null &&
    !Array.isArray(taxSettings) &&
    typeof (taxSettings as { standardRate?: unknown }).standardRate === "number"
      ? String((taxSettings as { standardRate: number }).standardRate)
      : "0";
  const configuredPaymentMethods = Array.isArray(branch.operationalConfig?.paymentMethods)
    ? branch.operationalConfig.paymentMethods.filter((method): method is string => typeof method === "string")
    : [];

  return (
    <div className="workspace">
      <div className="breadcrumb"><Link href="/branches">Operations</Link><span>/</span><Link href="/branches">Branches</Link><span>/</span><strong>{branch.code}</strong></div>
      <div className="branch-detail-heading"><div><div className="branch-title-line"><span className="heading-icon"><Warehouse size={20}/></span><div><h1>{branch.name}</h1><p>{branch.code} · {branch.city}, {branch.countryCode} · {branch.currencyCode}</p></div><span className={`status ${branch.status === "ACTIVE" ? "active" : "neutral"}`}>{branch.status}</span>{branch.isMainHub && <span className="status active">MAIN HUB</span>}{branch.singleStaffManagerCashier && <span className="status active">SINGLE STAFF</span>}</div><div className="branch-subline">{branch.address ?? "Address not set"} · {branch.phone ?? "Phone not set"} · {branch.email ?? "Email not set"}</div></div><Link className="secondary-button action-button" href="/branches"><ArrowDownLeft size={14}/>Back to branches</Link></div>
      <nav className="branch-section-nav">{[["Overview","#branch-overview"],["People","#branch-people"],["Inventory","#branch-inventory"],["Sales","#branch-sales"],["Operations","#branch-operations"]].map(([label,href])=><a href={href} key={href}>{label}</a>)}</nav>
      <section id="branch-overview" className="metric-grid branch-metric-grid">
        <div className="metric-card"><div className="metric-head">Sales this month<span className="metric-icon"><CircleDollarSign size={17}/></span></div><div className="metric-value">{money(salesTotal)}</div><div className="metric-foot">{sales.length} latest transactions shown below</div></div>
        <div className="metric-card"><div className="metric-head">Inventory at cost<span className="metric-icon"><Boxes size={17}/></span></div><div className="metric-value">{money(stockValue)}</div><div className="metric-foot">{stockUnits.toLocaleString()} units across {warehouses.length} warehouses</div></div>
        <div className="metric-card"><div className="metric-head">Active employees<span className="metric-icon"><UsersRound size={17}/></span></div><div className="metric-value">{employees.filter((employee) => employee.status === "ACTIVE").length}</div><div className="metric-foot">{branch.manager?.user?.fullName ?? "Branch manager not assigned"}</div></div>
        <div className="metric-card"><div className="metric-head">Low / out of stock<span className="metric-icon"><Package size={17}/></span></div><div className="metric-value">{lowStock.length}</div><div className="metric-foot">Inventory lines at or below reorder point</div></div>
      </section>
      <div className="branch-detail-grid">
        <div>
          <section id="branch-people" className="panel"><div className="panel-head"><div className="panel-title">People & leadership</div><span className="panel-caption">{employees.length} employees</span></div>
            <div className="manager-strip"><div><span>BRANCH MANAGER</span><strong>{branch.manager?.user?.fullName ?? "Not assigned"}</strong></div><div><span>DEPUTY MANAGER</span><strong>{branch.deputyManager?.user?.fullName ?? "Not assigned"}</strong></div></div>
            {employees.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Employee</th><th>Position</th><th>Department</th><th>Status</th></tr></thead><tbody>{employees.map((employee) => <tr key={employee.id}><td>{employee.user?.fullName ?? employee.employeeNumber}</td><td>{employee.position}</td><td>{employee.department?.name ?? "—"}</td><td><span className={`status ${employee.status === "ACTIVE" ? "active" : "neutral"}`}>{employee.status}</span></td></tr>)}</tbody></table></div> : <div className="empty-state">No employees are assigned to this branch yet.</div>}
          </section>
          <section id="branch-sales" className="panel"><div className="panel-head"><div className="panel-title">Recent sales</div><Link className="panel-action" href="/pos">Open POS <ArrowUpRight size={13}/></Link></div>
            {sales.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Invoice</th><th>Customer</th><th>Date</th><th>Total</th><th>Status</th></tr></thead><tbody>{sales.map((sale) => <tr key={sale.id}><td>{sale.number}</td><td>{sale.customer?.fullName ?? "Walk-in"}</td><td>{new Date(sale.createdAt).toLocaleDateString()}</td><td>{money(sale.total)}</td><td><span className="status active">{sale.status}</span></td></tr>)}</tbody></table></div> : <div className="empty-state">No sales recorded for this branch this month.</div>}
          </section>
          <section id="branch-inventory" className="panel"><div className="panel-head"><div className="panel-title">Inventory status</div><Link className="panel-action" href="/inventory">Stock overview <ArrowUpRight size={13}/></Link></div>
            {inventoryRows.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>SKU / Product</th><th>Warehouse</th><th>On hand</th><th>Available</th><th>Reorder point</th></tr></thead><tbody>{inventoryRows.slice(0,12).map((row) => <tr key={row.id}><td>{row.variant?.sku ?? row.product.sku} · {row.product.name}{row.variant ? ` · ${[row.variant.color,row.variant.size].filter(Boolean).join(" ")}` : ""}</td><td>{row.warehouse.name}</td><td>{row.onHand}</td><td>{row.onHand-row.reserved}</td><td>{row.reorderAt}</td></tr>)}</tbody></table></div> : <div className="empty-state">No inventory records at this branch.</div>}
          </section>
        </div>
        <div>
          <BranchDetailTools
            branch={{ id: branch.id, name: branch.name, city: branch.city, address: branch.address, phone: branch.phone, email: branch.email, status: branch.status === "ACTIVE" ? "ACTIVE" : "INACTIVE", isMainHub: branch.isMainHub, singleStaffManagerCashier: branch.singleStaffManagerCashier, managerId: branch.managerId, deputyManagerId: branch.deputyManagerId }}
            operatingConfig={{
              cashRegisterName: branch.operationalConfig?.cashRegisterName ?? "",
              invoicePrefix: branch.operationalConfig?.invoicePrefix ?? "",
              paymentMethods: configuredPaymentMethods,
              taxRate: standardTaxRate,
            }}
            warehouses={warehouses.map(({ id, code, name, address, status, _count }) => ({ id, code, name, address, status, productBalances: _count.inventory }))}
            employees={employees.filter((employee) => employee.status === "ACTIVE").map((employee) => ({ id: employee.id, name: employee.user?.fullName ?? employee.employeeNumber }))}
            canManage={canManage}
            canBulkUpdateProductTax={canBulkUpdateProductTax}
            isClosed={branch.onboardingStatus === "CLOSED"}
          />
          <section id="branch-operations" className="panel"><div className="panel-head"><div className="panel-title">Operations snapshot</div><CalendarDays size={16} color="#1d67b3"/></div>
            <div className="operations-snapshot"><div><ClipboardList size={15}/><span>Purchase orders this month</span><strong>{purchaseCount}</strong></div><div><ArrowUpRight size={15}/><span>Transfers this month</span><strong>{transferCount}</strong></div><div><CircleDollarSign size={15}/><span>Expenses this month</span><strong>{money(expenseAggregate._sum.amount)}</strong></div><div><ArrowUpRight size={15}/><span>Audited events this month</span><strong>{operationsCount}</strong></div></div>
          </section>
          <section className="panel"><div className="panel-head"><div className="panel-title">Latest stock movements</div><Link className="panel-action" href="/inventory">All stock <ArrowUpRight size={13}/></Link></div>
            {movements.length ? <div className="movement-list">{movements.map((movement) => <div className="movement-row" key={movement.id}><span className={`movement-sign ${movement.quantity > 0 ? "in" : "out"}`}>{movement.quantity > 0 ? "+" : ""}{movement.quantity}</span><div><strong>{movement.balance.product.name}</strong><span>{movement.type.replaceAll("_"," ")} · {movement.balance.warehouse.name}</span></div><time>{new Date(movement.createdAt).toLocaleDateString()}</time></div>)}</div> : <div className="empty-state">No movements recorded.</div>}
          </section>
        </div>
      </div>
    </div>
  );
}
