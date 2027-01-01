import Link from "next/link";
import { ArrowLeft, Glasses } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";
import { DatasetPaperTable } from "@/components/dataset-paper-table";
import { DatasetBranchTabs } from "@/components/dataset-branch-tabs";
import { LocalizedText } from "@/components/language-provider";
import { getDatasetToday } from "@/lib/dataset-date";

export const instant = false;
export default async function LensDatasetPage() {
  const user = await requirePermission("dataset_lens_entry");
  const prisma = getPrisma();
  const branches = await prisma.branch.findMany({ where: { organizationId: user.organizationId }, select: { id: true, name: true, code: true }, orderBy: { name: "asc" } });
  const day = getDatasetToday();
  const dayDate = new Date(`${day}T00:00:00.000Z`);
  const [recordsByBranch, lensAnalytics, distinctCompanies] = await Promise.all([
    Promise.all(branches.map((branch) => prisma.datasetEntry.findMany({
      where: { organizationId: user.organizationId, branchId: branch.id, day: dayDate, station: "lens" },
      orderBy: { createdAt: "asc" }, take: 250,
    }))),
    prisma.datasetEntry.aggregate({
      where: { organizationId: user.organizationId, day: dayDate, station: "lens" },
      _count: { _all: true }, _sum: { glassesCost: true },
    }),
    prisma.datasetEntry.findMany({
      where: { organizationId: user.organizationId, day: dayDate, station: "lens", companyName: { not: null } },
      select: { companyName: true }, distinct: ["companyName"],
    }),
  ]);
  const lensInvoiceCount = lensAnalytics._count._all;
  const lensCostTotal = Number(lensAnalytics._sum.glassesCost ?? 0);
  const companyCount = distinctCompanies.filter((row) => Boolean(row.companyName?.trim())).length;

  return <main className="workspace">
    <div className="page-heading"><div><h1><Glasses size={21} style={{ verticalAlign: "-4px", marginRight: 8 }}/>Glasses company invoice costs</h1><p>Enter each invoice number, glasses company and glasses cost so the owner can compare it with reception.</p></div><Link className="secondary-button" href="/dataset"><ArrowLeft size={15}/> Dataset stations</Link></div>
    <div className="panel dataset-paper-meta dataset-shared-filter"><label><LocalizedText>Work date</LocalizedText><span className="dataset-readonly-date">{day}</span></label></div>
    <section className="metric-grid dataset-metrics" aria-label="Lens dataset analytics">
      <article className="panel"><span><LocalizedText>Lens invoices entered today</LocalizedText></span><strong>{lensInvoiceCount}</strong><small><LocalizedText>Across all branches</LocalizedText></small></article>
      <article className="panel"><span><LocalizedText>Total glasses cost</LocalizedText></span><strong>{new Intl.NumberFormat("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(lensCostTotal)} MAD</strong><small><LocalizedText>Across all lens entries today</LocalizedText></small></article>
      <article className="panel"><span><LocalizedText>Glasses companies</LocalizedText></span><strong>{companyCount}</strong><small><LocalizedText>Distinct company names entered today</LocalizedText></small></article>
    </section>
    {!branches.length && <div className="empty-state">No branches are available in this organization.</div>}
    {!!branches.length && <DatasetBranchTabs storageKey={`loqman-dataset-lens-branch-order-${user.organizationId}`} branches={branches.map((branch, index) => {
      const savedRows = recordsByBranch[index].map((row) => ({
        id: row.id,
        invoiceNumber: row.invoiceNumber,
        values: { companyName: row.companyName, glassesCost: row.glassesCost?.toString() ?? null },
      }));
      return {
        ...branch,
        content: <section className="panel dataset-paper-panel">
          <div className="panel-head"><div><h2>{branch.name} · {branch.code}</h2><p><LocalizedText>Glasses cost register</LocalizedText>. <LocalizedText>One paper line per invoice. Keep the invoice reference and company name exactly as written.</LocalizedText></p></div></div>
          <DatasetPaperTable station="lens" branches={branches} branchId={branch.id} defaultDay={day} showMeta={false} savedRows={savedRows} fields={[{ name: "companyName", label: "Glasses company" }, { name: "glassesCost", label: "Glasses cost (MAD)", kind: "number" }]}/>
        </section>,
      };
    })}/>}
  </main>;
}
