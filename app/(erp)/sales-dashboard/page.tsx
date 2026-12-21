import Link from "next/link";
import { ArrowUpRight, BadgeDollarSign, CircleAlert, CreditCard, ReceiptText, WalletCards } from "lucide-react";
import { LocalizedText } from "@/components/language-provider";
import { requirePermission } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";

export const instant = false;

export default async function SalesDashboardPage() {
  const user = await requirePermission("view_sales");
  const prisma = getPrisma();
  const branchFilter = user.scopeAllBranches ? {} : { branchId: { in: user.branchIds } };
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const [organization, monthlySales, outstandingSales, monthlyPayments, monthlyAdvances, monthlyAllocations, overdueSales] = await Promise.all([
    prisma.organization.findUnique({ where: { id: user.organizationId }, select: { baseCurrencyCode: true } }),
    prisma.sale.findMany({
      where: { organizationId: user.organizationId, ...branchFilter, createdAt: { gte: monthStart }, status: { notIn: ["CANCELLED", "VOID"] } },
      select: { id: true, number: true, total: true, currencyCode: true, creditNotes: { select: { total: true } } },
    }),
    prisma.sale.aggregate({
      where: { organizationId: user.organizationId, ...branchFilter, balanceAmount: { gt: 0 }, status: { notIn: ["CANCELLED", "VOID", "REFUNDED"] } },
      _sum: { balanceAmount: true },
      _count: { _all: true },
    }),
    prisma.salePayment.findMany({
      where: { sale: { organizationId: user.organizationId, ...branchFilter }, paidAt: { gte: monthStart } },
      include: { sale: { select: { currencyCode: true } } },
      orderBy: { paidAt: "desc" },
    }),
    prisma.customerCredit.aggregate({
      where: { organizationId: user.organizationId, ...branchFilter, receivedAt: { gte: monthStart }, method: { not: "CUSTOMER_CREDIT_REFUND" } },
      _sum: { amount: true },
    }),
    prisma.customerCreditAllocation.aggregate({
      where: { sale: { organizationId: user.organizationId, ...branchFilter }, allocatedAt: { gte: monthStart } },
      _sum: { amount: true },
    }),
    prisma.sale.findMany({
      where: { organizationId: user.organizationId, ...branchFilter, balanceAmount: { gt: 0 }, dueAt: { lt: today }, status: { notIn: ["CANCELLED", "VOID", "REFUNDED"] } },
      select: { id: true, number: true, dueAt: true, balanceAmount: true, currencyCode: true, customer: { select: { fullName: true } } },
      orderBy: { dueAt: "asc" },
      take: 8,
    }),
  ]);
  const currencyCode = organization?.baseCurrencyCode ?? "MAD";
  const money = (value: Prisma.Decimal | string | number) => new Intl.NumberFormat("en", { style: "currency", currency: currencyCode }).format(Number(value));
  const invoiced = monthlySales.reduce((sum, sale) => sum.plus(sale.total).plus(sale.creditNotes.reduce((credits, credit) => credits.plus(credit.total), new Prisma.Decimal(0))), new Prisma.Decimal(0));
  const collected = monthlyPayments.reduce((sum, payment) => payment.method !== "CUSTOMER_CREDIT" && payment.amount.greaterThan(0) ? sum.plus(payment.amount) : sum, new Prisma.Decimal(0));
  const refunds = monthlyPayments.reduce((sum, payment) => payment.amount.lessThan(0) && !payment.reversalOfId ? sum.plus(payment.amount.abs()) : sum, new Prisma.Decimal(0));
  const reversals = monthlyPayments.reduce((sum, payment) => payment.amount.lessThan(0) && payment.reversalOfId ? sum.plus(payment.amount.abs()) : sum, new Prisma.Decimal(0));
  const methods = new Map<string, Prisma.Decimal>();
  for (const payment of monthlyPayments) {
    if (payment.amount.lessThanOrEqualTo(0) || payment.method === "CUSTOMER_CREDIT") continue;
    methods.set(payment.method, (methods.get(payment.method) ?? new Prisma.Decimal(0)).plus(payment.amount));
  }
  const cards = [
    { title: "Invoiced this month", value: money(invoiced), icon: ReceiptText, detail: `${monthlySales.length} invoices` },
    { title: "Payments collected this month", value: money(collected), icon: CreditCard, detail: "Positive payment transactions" },
    { title: "Refunds and credits issued", value: money(refunds), icon: BadgeDollarSign, detail: "Negative invoice payment transactions" },
    { title: "Payment reversals", value: money(reversals), icon: CircleAlert, detail: "Payments cancelled by a reversal transaction" },
    { title: "Customer advances received", value: money(monthlyAdvances._sum.amount ?? 0), icon: WalletCards, detail: "Funds held for future invoices" },
    { title: "Customer credit applied", value: money(monthlyAllocations._sum.amount ?? 0), icon: CreditCard, detail: "Advance allocations, not new collections" },
    { title: "Open receivables", value: money(outstandingSales._sum.balanceAmount ?? 0), icon: WalletCards, detail: `${outstandingSales._count._all} outstanding invoices` },
  ];
  return <div className="workspace sales-dashboard">
    <div className="page-heading"><div className="heading-title"><div className="heading-icon"><BadgeDollarSign size={20}/></div><div><h1><LocalizedText>Sales dashboard</LocalizedText></h1><p><LocalizedText>Review invoiced sales, collected payments, refunds and customer receivables separately.</LocalizedText></p></div></div><Link className="secondary-button action-button" href="/invoices"><ReceiptText size={15}/><LocalizedText>Invoice management</LocalizedText><ArrowUpRight size={14}/></Link></div>
    <section className="sales-dashboard-cards">{cards.map(({ title, value, icon: Icon, detail }) => <article className="panel sales-dashboard-card" key={title}><div className="sales-dashboard-card-heading"><span>{title}</span><Icon size={18}/></div><strong>{value}</strong><small>{detail}</small></article>)}</section>
    <section className="panel"><div className="panel-head"><div><h2><LocalizedText>Collections by method</LocalizedText></h2><p><LocalizedText>Recorded positive payment transactions for the current month.</LocalizedText></p></div></div>
      {methods.size ? <div className="table-wrap"><table className="data-table"><thead><tr><th><LocalizedText>Payment method</LocalizedText></th><th><LocalizedText>Collected</LocalizedText></th></tr></thead><tbody>{[...methods.entries()].sort((a, b) => b[1].comparedTo(a[1])).map(([method, total]) => <tr key={method}><td>{method.replaceAll("_", " ")}</td><td><strong>{money(total)}</strong></td></tr>)}</tbody></table></div> : <div className="empty-state"><LocalizedText>No payments have been collected this month.</LocalizedText></div>}
    </section>
    <section className="panel"><div className="panel-head"><div><h2><CircleAlert size={17}/> <LocalizedText>Overdue invoices</LocalizedText></h2><p><LocalizedText>Invoices past their due date with an outstanding balance.</LocalizedText></p></div></div>
      {overdueSales.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th><LocalizedText>Invoice</LocalizedText></th><th><LocalizedText>Customer</LocalizedText></th><th><LocalizedText>Due date</LocalizedText></th><th><LocalizedText>Outstanding balance</LocalizedText></th><th></th></tr></thead><tbody>{overdueSales.map((sale) => <tr key={sale.id}><td><Link className="invoice-number-link" href={`/invoices/${sale.id}`}>{sale.number}<ArrowUpRight size={13}/></Link></td><td>{sale.customer?.fullName ?? "Walk-in customer"}</td><td>{sale.dueAt?.toISOString().slice(0, 10)}</td><td>{money(sale.balanceAmount)}</td><td><Link className="secondary-button invoice-open-link" href={`/invoices/${sale.id}`}><LocalizedText>Open</LocalizedText></Link></td></tr>)}</tbody></table></div> : <div className="empty-state"><LocalizedText>No overdue invoices.</LocalizedText></div>}
    </section>
  </div>;
}
