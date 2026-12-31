import Link from "next/link";
import { ArrowLeft, Landmark } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";
import { DatasetPaperTable } from "@/components/dataset-paper-table";
import { getDatasetToday } from "@/lib/dataset-date";

export const instant = false;
export default async function NetworkDatasetPage({ searchParams }: { searchParams: Promise<{ day?: string; branchId?: string; saved?: string; invoice?: string; updated?: string; removed?: string; duplicate?: string }> }) {
  const user = await requirePermission("dataset_network_entry");
  const query = await searchParams;
  const branches = await getPrisma().branch.findMany({ where: { organizationId: user.organizationId, id: { in: user.branchIds } }, select: { id: true, name: true, code: true }, orderBy: { name: "asc" } });
  const branchId = branches.some((branch) => branch.id === query.branchId) ? query.branchId! : branches[0]?.id ?? "";
  const day = getDatasetToday();
  const prisma = getPrisma();
  const records = branchId ? await prisma.datasetEntry.findMany({ where: { organizationId: user.organizationId, branchId, day: new Date(`${day}T00:00:00.000Z`), station: { in: ["network", "network_old_balance"] } }, orderBy: { createdAt: "asc" }, take: 250 }) : [];
  const savedRows = (station: string) => records.filter((row) => row.station === station).map((row) => ({
    id: row.id, invoiceNumber: row.invoiceNumber,
    values: { invoiceTotal: row.invoiceTotal?.toString() ?? null, itemSummary: row.itemSummary, paidAmount: row.paidAmount?.toString() ?? null, hasInsurance: row.hasInsurance === null ? null : row.hasInsurance ? "Yes" : "No", oldBalancePaid: row.oldBalancePaid?.toString() ?? null },
  }));
  return <main className="workspace"><div className="page-heading"><div><h1><Landmark size={21} style={{ verticalAlign: "-4px", marginRight: 8 }}/>Daily invoice and payment details</h1><p>Enter the invoice total, products sold, amount received and whether the invoice uses insurance.</p></div><Link className="secondary-button" href="/dataset"><ArrowLeft size={15}/> Dataset stations</Link></div>
    {query.saved === "1" && <div className="dataset-save-success" role="status"><strong>Saved successfully.</strong> Invoice {query.invoice} is now in the register below.</div>}
    {query.updated === "1" && <div className="dataset-save-success" role="status">Row updated successfully.</div>}
    {query.removed === "1" && <div className="dataset-save-success" role="status">Row removed successfully.</div>}
    {query.duplicate === "1" && <div className="dataset-save-error" role="alert">This invoice number already exists in this table for this branch. Use a different invoice number.</div>}
    {branchId ? <><section className="panel dataset-paper-panel"><div className="panel-head"><div><h2>Daily invoice and payment register</h2><p>Example item description: M monture + 2 verre. Insurance has no amount field here.</p></div></div><DatasetPaperTable station="network" branches={branches} branchId={branchId} defaultDay={day} branchSelectorHref="/dataset/network" savedRows={savedRows("network")} fields={[{ name: "invoiceTotal", label: "Invoice total (MAD)", kind: "number", required: true }, { name: "itemSummary", label: "Items sold (free text)", placeholder: "M monture + 2 verre", required: true }, { name: "paidAmount", label: "Paid amount (MAD)", kind: "number", required: true }, { name: "hasInsurance", label: "Insurance / mutuelle", kind: "select", required: true, options: [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }] }]}/></section>
    <section className="panel dataset-paper-panel"><div className="panel-head"><div><h2>Previous invoice payments</h2><p>Enter the same invoice number and amount received today for a payment on an earlier invoice.</p></div></div><DatasetPaperTable station="network_old_balance" branches={branches} branchId={branchId} defaultDay={day} branchSelectorHref="/dataset/network" savedRows={savedRows("network_old_balance")} fields={[{ name: "oldBalancePaid", label: "Previous invoice amount received (MAD)", kind: "number", required: true }]}/></section></> : <div className="empty-state">No branch is linked to your account. Ask an administrator to assign your branch access.</div>}
  </main>;
}
