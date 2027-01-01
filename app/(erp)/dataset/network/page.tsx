import Link from "next/link";
import { ArrowLeft, Landmark } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";
import { DatasetPaperTable } from "@/components/dataset-paper-table";
import { getDatasetToday } from "@/lib/dataset-date";
import { LocalizedText } from "@/components/language-provider";
import { DatasetBranchFilter } from "@/components/dataset-branch-filter";

export const instant = false;
export default async function NetworkDatasetPage({ searchParams }: { searchParams: Promise<{ day?: string; branchId?: string; saved?: string; invoice?: string; updated?: string; removed?: string; duplicate?: string }> }) {
  const user = await requirePermission("dataset_network_entry");
  const query = await searchParams;
  const prisma = getPrisma();
  const [branches, linkedEmployee] = await Promise.all([
    prisma.branch.findMany({ where: { organizationId: user.organizationId }, select: { id: true, name: true, code: true }, orderBy: { name: "asc" } }),
    prisma.employee.findFirst({ where: { userId: user.id, status: "ACTIVE", branch: { organizationId: user.organizationId } }, select: { branchId: true } }),
  ]);
  const defaultBranchId = branches.some((branch) => branch.id === linkedEmployee?.branchId) ? linkedEmployee!.branchId : branches[0]?.id ?? "";
  const branchId = branches.some((branch) => branch.id === query.branchId) ? query.branchId! : defaultBranchId;
  const day = getDatasetToday();
  const dayDate = new Date(`${day}T00:00:00.000Z`);
  const [records, invoiceAnalytics, previousPaymentAnalytics, insuredInvoiceCount] = branchId ? await Promise.all([
    prisma.datasetEntry.findMany({ where: { organizationId: user.organizationId, branchId, day: dayDate, station: { in: ["network", "network_old_balance"] } }, orderBy: { createdAt: "asc" }, take: 250 }),
    prisma.datasetEntry.aggregate({ where: { organizationId: user.organizationId, branchId, day: dayDate, station: "network" }, _count: { _all: true }, _sum: { invoiceTotal: true, paidAmount: true, oldBalancePaid: true } }),
    prisma.datasetEntry.aggregate({ where: { organizationId: user.organizationId, branchId, day: dayDate, station: "network_old_balance" }, _sum: { oldBalancePaid: true } }),
    prisma.datasetEntry.count({ where: { organizationId: user.organizationId, branchId, day: dayDate, station: "network", hasInsurance: true } }),
  ]) : [[], null, null, 0] as const;
  const savedRows = (station: string) => records.filter((row) => row.station === station).map((row) => ({
    id: row.id, invoiceNumber: row.invoiceNumber,
    values: { invoiceTotal: row.invoiceTotal?.toString() ?? null, itemSummary: row.itemSummary, paidAmount: row.paidAmount?.toString() ?? null, hasInsurance: row.hasInsurance === null ? null : row.hasInsurance ? "yes" : "no", oldBalancePaid: row.oldBalancePaid?.toString() ?? null },
  }));
  const invoiceCount = invoiceAnalytics?._count._all ?? 0;
  const invoiceTotal = Number(invoiceAnalytics?._sum.invoiceTotal ?? 0);
  const paidTotal = Number(invoiceAnalytics?._sum.paidAmount ?? 0);
  const oldBalanceTotal = Number(previousPaymentAnalytics?._sum.oldBalancePaid ?? 0);
  return <main className="workspace"><div className="page-heading"><div><h1><Landmark size={21} style={{ verticalAlign: "-4px", marginRight: 8 }}/><LocalizedText>Daily invoice and payment details</LocalizedText></h1><p><LocalizedText>Enter the invoice total, products sold, amount received and whether the invoice uses insurance.</LocalizedText></p></div><Link className="secondary-button" href="/dataset"><ArrowLeft size={15}/><LocalizedText>Dataset stations</LocalizedText></Link></div>
    {query.saved === "1" && <div className="dataset-save-success" role="status"><strong><LocalizedText>Saved successfully.</LocalizedText></strong> <LocalizedText>Invoice</LocalizedText> {query.invoice} <LocalizedText>is now in the register below.</LocalizedText></div>}
    {query.updated === "1" && <div className="dataset-save-success" role="status"><LocalizedText>Row updated successfully.</LocalizedText></div>}
    {query.removed === "1" && <div className="dataset-save-success" role="status"><LocalizedText>Row removed successfully.</LocalizedText></div>}
    {query.duplicate === "1" && <div className="dataset-save-error" role="alert"><LocalizedText>This invoice number already exists in this table for this branch. Use a different invoice number.</LocalizedText></div>}
    {branchId && <DatasetBranchFilter branches={branches} branchId={branchId} day={day}/>}
    {branchId && <section className="metric-grid dataset-metrics" aria-label="Network dataset analytics">
      <article className="panel"><span><LocalizedText>Invoices entered today</LocalizedText></span><strong>{invoiceCount}</strong><small><LocalizedText>Daily register entries</LocalizedText></small></article>
      <article className="panel"><span><LocalizedText>Invoice totals</LocalizedText></span><strong>{new Intl.NumberFormat("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(invoiceTotal)} MAD</strong><small><LocalizedText>Total value of invoices</LocalizedText></small></article>
      <article className="panel"><span><LocalizedText>Payments received</LocalizedText></span><strong>{new Intl.NumberFormat("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(paidTotal + Number(invoiceAnalytics?._sum.oldBalancePaid ?? 0) + oldBalanceTotal)} MAD</strong><small><LocalizedText>New and previous invoice payments</LocalizedText></small></article>
      <article className="panel"><span><LocalizedText>Invoices with insurance</LocalizedText></span><strong>{insuredInvoiceCount}</strong><small><LocalizedText>Entries marked as insured</LocalizedText></small></article>
    </section>}
    {branchId ? <><section className="panel dataset-paper-panel"><div className="panel-head"><div><h2><LocalizedText>Daily invoice and payment register</LocalizedText></h2><p><LocalizedText>Example item description: M monture + 2 verre. Insurance has no amount field here.</LocalizedText></p></div></div><DatasetPaperTable station="network" branches={branches} branchId={branchId} defaultDay={day} showMeta={false} savedRows={savedRows("network")} fields={[{ name: "invoiceTotal", label: "Invoice total (MAD)", kind: "number", required: true }, { name: "itemSummary", label: "Items sold (free text)", placeholder: "M monture + 2 verre", required: true }, { name: "paidAmount", label: "Paid amount (MAD)", kind: "number", required: true }, { name: "hasInsurance", label: "Insurance / mutuelle", kind: "select", required: true, options: [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }] }]}/></section>
    <section className="panel dataset-paper-panel"><div className="panel-head"><div><h2><LocalizedText>Previous invoice payments</LocalizedText></h2><p><LocalizedText>Enter the same invoice number and amount received today for a payment on an earlier invoice.</LocalizedText></p></div></div><DatasetPaperTable station="network_old_balance" branches={branches} branchId={branchId} defaultDay={day} showMeta={false} savedRows={savedRows("network_old_balance")} fields={[{ name: "oldBalancePaid", label: "Previous invoice amount received (MAD)", kind: "number", required: true }]}/></section></> : <div className="empty-state"><LocalizedText>No branch is linked to your account. Ask an administrator to assign your branch access.</LocalizedText></div>}
  </main>;
}
