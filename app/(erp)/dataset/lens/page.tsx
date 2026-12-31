import Link from "next/link";
import { ArrowLeft, Glasses } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";
import { DatasetPaperTable } from "@/components/dataset-paper-table";
import { DatasetBranchFilter } from "@/components/dataset-branch-filter";
import { getDatasetToday } from "@/lib/dataset-date";

export const instant = false;
export default async function LensDatasetPage({ searchParams }: { searchParams: Promise<{ day?: string; branchId?: string; saved?: string; invoice?: string; updated?: string; removed?: string; duplicate?: string }> }) {
  const user = await requirePermission("dataset_lens_entry");
  const query = await searchParams;
  const prisma = getPrisma();
  const [branches, linkedEmployee] = await Promise.all([
    prisma.branch.findMany({ where: { organizationId: user.organizationId }, select: { id: true, name: true, code: true }, orderBy: { name: "asc" } }),
    prisma.employee.findFirst({ where: { userId: user.id, status: "ACTIVE", branch: { organizationId: user.organizationId } }, select: { branchId: true } }),
  ]);
  const defaultBranchId = branches.some((branch) => branch.id === linkedEmployee?.branchId) ? linkedEmployee!.branchId : branches[0]?.id ?? "";
  const branchId = branches.some((branch) => branch.id === query.branchId) ? query.branchId! : defaultBranchId;
  const day = getDatasetToday();
  const records = branchId ? await prisma.datasetEntry.findMany({ where: { organizationId: user.organizationId, branchId, day: new Date(`${day}T00:00:00.000Z`), station: "lens" }, orderBy: { createdAt: "asc" }, take: 250 }) : [];
  const savedRows = records.map((row) => ({ id: row.id, invoiceNumber: row.invoiceNumber, values: { companyName: row.companyName, glassesCost: row.glassesCost?.toString() ?? null } }));
  return <main className="workspace"><div className="page-heading"><div><h1><Glasses size={21} style={{ verticalAlign: "-4px", marginRight: 8 }}/>Glasses company invoice costs</h1><p>Enter each invoice number, glasses company and glasses cost so the owner can compare it with reception.</p></div><Link className="secondary-button" href="/dataset"><ArrowLeft size={15}/> Dataset stations</Link></div>
    {query.saved === "1" && <div className="dataset-save-success" role="status"><strong>Saved successfully.</strong> Invoice {query.invoice} is now in the register below.</div>}
    {query.updated === "1" && <div className="dataset-save-success" role="status">Row updated successfully.</div>}
    {query.removed === "1" && <div className="dataset-save-success" role="status">Row removed successfully.</div>}
    {query.duplicate === "1" && <div className="dataset-save-error" role="alert">This invoice number already exists in this table for this branch. Use a different invoice number.</div>}
    {branchId && <DatasetBranchFilter branches={branches} branchId={branchId} day={day}/>}
    {branchId ? <section className="panel dataset-paper-panel"><div className="panel-head"><div><h2>Glasses cost register</h2><p>One paper line per invoice. Keep the invoice reference and company name exactly as written.</p></div></div><DatasetPaperTable station="lens" branches={branches} branchId={branchId} defaultDay={day} showMeta={false} savedRows={savedRows} fields={[{ name: "companyName", label: "Glasses company" }, { name: "glassesCost", label: "Glasses cost (MAD)", kind: "number" }]}/></section> : <div className="empty-state">No branch is linked to your account. Ask an administrator to assign your branch access.</div>}
  </main>;
}
