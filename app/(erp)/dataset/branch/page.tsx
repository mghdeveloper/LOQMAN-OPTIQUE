import Link from "next/link";
import { ArrowLeft, FileSpreadsheet } from "lucide-react";
import { requireAnyPermission } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";
import { DatasetPaperTable } from "@/components/dataset-paper-table";
import { DatasetExpenseTable } from "@/components/dataset-expense-table";
import { DatasetBranchFilter } from "@/components/dataset-branch-filter";
import { LocalizedText } from "@/components/language-provider";
import { getDatasetToday } from "@/lib/dataset-date";

export const instant = false;
export default async function BranchDatasetPage({ searchParams }: { searchParams: Promise<{ day?: string; branchId?: string; saved?: string; invoice?: string; expenseSaved?: string; updated?: string; removed?: string; duplicate?: string }> }) {
  const user = await requireAnyPermission(["dataset_branch_entry", "dataset_reception_entry"]);
  const query = await searchParams;
  const prisma = getPrisma();
  const [branches, linkedEmployee] = await Promise.all([
    prisma.branch.findMany({ where: { organizationId: user.organizationId, id: { in: user.branchIds } }, select: { id: true, name: true, code: true }, orderBy: { name: "asc" } }),
    prisma.employee.findFirst({ where: { userId: user.id, status: "ACTIVE", branch: { organizationId: user.organizationId } }, select: { branchId: true } }),
  ]);
  const defaultBranchId = branches.some((branch) => branch.id === linkedEmployee?.branchId) ? linkedEmployee!.branchId : branches[0]?.id ?? "";
  const branchId = branches.some((branch) => branch.id === query.branchId) ? query.branchId! : defaultBranchId;
  const branchAccess = branches.length > 0 && (user.roles.includes("Super Administrator") || user.permissions.has("dataset_branch_entry"));
  const receptionAccess = branches.length > 0 && (user.roles.includes("Super Administrator") || user.permissions.has("dataset_reception_entry"));
  const day = getDatasetToday();
  const [records, expenses] = branchId ? await Promise.all([
    prisma.datasetEntry.findMany({ where: { organizationId: user.organizationId, branchId, day: new Date(`${day}T00:00:00.000Z`), station: { in: ["branch", "branch_old_balance", "reception"] } }, orderBy: { createdAt: "asc" }, take: 250 }),
    prisma.datasetBranchExpense.findMany({ where: { organizationId: user.organizationId, branchId, day: new Date(`${day}T00:00:00.000Z`) }, orderBy: { createdAt: "asc" }, take: 250 }),
  ]) : [[], []] as const;
  const branchAnalytics = branchId ? await Promise.all([
    prisma.datasetEntry.aggregate({ where: { organizationId: user.organizationId, branchId, day: new Date(`${day}T00:00:00.000Z`), station: "branch" }, _count: { _all: true }, _sum: { paidAmount: true, oldBalancePaid: true } }),
    prisma.datasetEntry.aggregate({ where: { organizationId: user.organizationId, branchId, day: new Date(`${day}T00:00:00.000Z`), station: "branch_old_balance" }, _sum: { oldBalancePaid: true } }),
    prisma.datasetBranchExpense.aggregate({ where: { organizationId: user.organizationId, branchId, day: new Date(`${day}T00:00:00.000Z`) }, _count: { _all: true }, _sum: { amount: true } }),
    prisma.datasetEntry.aggregate({ where: { organizationId: user.organizationId, branchId, day: new Date(`${day}T00:00:00.000Z`), station: "reception" }, _sum: { frameCost: true, mountingCost: true, glassesCost: true, insuranceCost: true } }),
  ]) : null;
  const savedRows = (station: string) => records.filter((row) => row.station === station).map((row) => ({
    id: row.id,
    invoiceNumber: row.invoiceNumber,
    proofPhotoUrl: row.proofPhotoUrl,
    values: {
      customerName: row.customerName, paidAmount: row.paidAmount?.toString() ?? null,
      frame: row.frame, glasses: row.glasses, measurements: row.measurements,
      oldBalancePaid: row.oldBalancePaid?.toString() ?? null,
      frameCost: row.frameCost?.toString() ?? null, mountingCost: row.mountingCost?.toString() ?? null,
      glassesCost: row.glassesCost?.toString() ?? null, insuranceCost: row.insuranceCost?.toString() ?? null,
    },
  }));
  const branchInvoiceCount = branchAnalytics?.[0]._count._all ?? 0;
  const totalPayments = Number(branchAnalytics?.[0]._sum.paidAmount ?? 0) + Number(branchAnalytics?.[0]._sum.oldBalancePaid ?? 0)
    + Number(branchAnalytics?.[1]._sum.oldBalancePaid ?? 0);
  const totalExpenses = Number(branchAnalytics?.[2]._sum.amount ?? 0);
  const expenseCount = branchAnalytics?.[2]._count._all ?? 0;
  const receptionCosts = Number(branchAnalytics?.[3]._sum.frameCost ?? 0) + Number(branchAnalytics?.[3]._sum.mountingCost ?? 0)
    + Number(branchAnalytics?.[3]._sum.glassesCost ?? 0) + Number(branchAnalytics?.[3]._sum.insuranceCost ?? 0);
  return <main className="workspace"><div className="page-heading"><div><h1><FileSpreadsheet size={21} style={{ verticalAlign: "-4px", marginRight: 8 }}/>Branch daily sales and costs</h1><p>Enter customer invoice payments, previous invoice payments, branch expenses and invoice costs.</p></div><Link className="secondary-button" href="/dataset"><ArrowLeft size={15}/> Dataset stations</Link></div>
    {query.saved === "1" && <div className="dataset-save-success" role="status"><strong>Saved successfully.</strong> Invoice {query.invoice} is now in the register below.</div>}
    {query.expenseSaved === "1" && <div className="dataset-save-success" role="status"><strong>Saved successfully.</strong> The branch expense is now listed below.</div>}
    {query.updated === "1" && <div className="dataset-save-success" role="status">Row updated successfully.</div>}
    {query.removed === "1" && <div className="dataset-save-success" role="status">Row removed successfully.</div>}
    {query.duplicate === "1" && <div className="dataset-save-error" role="alert">This invoice number already exists in this table for this branch. Use a different invoice number.</div>}
    {!branches.length && <div className="empty-state">No branch is linked to your account. Ask an administrator to assign your branch access.</div>}
    {!!branches.length && (branchAccess || receptionAccess) && <DatasetBranchFilter branches={branches} branchId={branchId} day={day}/>}
    {branchId && (branchAccess || receptionAccess) && <section className="metric-grid dataset-metrics" aria-label="Branch dataset analytics">
      {branchAccess && <article className="panel"><span><LocalizedText>New invoices entered today</LocalizedText></span><strong>{branchInvoiceCount}</strong><small><LocalizedText>Customer invoice records</LocalizedText></small></article>}
      {branchAccess && <article className="panel"><span><LocalizedText>Payments received</LocalizedText></span><strong>{new Intl.NumberFormat("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(totalPayments)} MAD</strong><small><LocalizedText>New and previous invoice payments</LocalizedText></small></article>}
      {branchAccess && <article className="panel"><span><LocalizedText>Additional branch expenses</LocalizedText></span><strong>{new Intl.NumberFormat("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(totalExpenses)} MAD</strong><small>{expenseCount} <LocalizedText>expense records today</LocalizedText></small></article>}
      {receptionAccess && <article className="panel"><span><LocalizedText>Recorded invoice costs</LocalizedText></span><strong>{new Intl.NumberFormat("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(receptionCosts)} MAD</strong><small><LocalizedText>Costs entered by reception today</LocalizedText></small></article>}
    </section>}
    {branchAccess && <section className="panel dataset-paper-panel"><div className="panel-head"><div><h2>Customer invoices issued today</h2><p>Enter the invoice number, customer name, amount received, products sold and prescription measurements.</p></div></div><DatasetPaperTable station="branch" branches={branches} branchId={branchId} defaultDay={day} showMeta={false} savedRows={savedRows("branch")} fields={[{ name: "customerName", label: "Customer name" }, { name: "paidAmount", label: "Paid (MAD)", kind: "number" }, { name: "frame", label: "Frame" }, { name: "glasses", label: "Glasses / verre" }, { name: "measurements", label: "Measurements" }]}/></section>}
    {branchAccess && <section className="panel dataset-paper-panel"><div className="panel-head"><div><h2>Payments received for previous invoices</h2><p>When a customer pays the remaining balance of an earlier invoice, enter that invoice number and the amount received today.</p></div></div><DatasetPaperTable station="branch_old_balance" branches={branches} branchId={branchId} defaultDay={day} showMeta={false} savedRows={savedRows("branch_old_balance")} fields={[{ name: "oldBalancePaid", label: "Previous invoice amount received (MAD)", kind: "number", required: true }]}/></section>}
    {branchAccess && <section className="panel dataset-paper-panel"><div className="panel-head"><div><h2>Additional branch needs</h2><p>Record expenses outside customer invoices, such as rent or marketing.</p></div></div><DatasetExpenseTable branchId={branchId} day={day} showMeta={false} rows={expenses.map((row) => ({ id: row.id, expenseName: row.expenseName, amount: row.amount.toString() }))}/></section>}
    {receptionAccess && <section className="panel dataset-paper-panel"><div className="panel-head"><div><h2>Invoice costs</h2><p>Enter the costs for each invoice: frame, fitting, glasses and insurance when applicable.</p></div></div><DatasetPaperTable station="reception" branches={branches} branchId={branchId} defaultDay={day} showMeta={false} savedRows={savedRows("reception")} fields={[{ name: "frameCost", label: "Frame cost (MAD)", kind: "number" }, { name: "mountingCost", label: "Mounting cost (MAD)", kind: "number" }, { name: "glassesCost", label: "Glasses cost (MAD)", kind: "number" }, { name: "insuranceCost", label: "Insurance cost (MAD)", kind: "number" }]}/></section>}
  </main>;
}
