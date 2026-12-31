import Link from "next/link";
import { ArrowLeft, Boxes } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { getDatasetToday } from "@/lib/dataset-date";
import { getPrisma } from "@/lib/prisma";

export const instant = false;

function validDate(value: string | undefined, fallback: string) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return fallback;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value ? fallback : value;
}

export default async function DatasetStockNeededPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const user = await requirePermission("dataset_view");
  const query = await searchParams;
  const today = getDatasetToday();
  const firstOfMonth = `${today.slice(0, 7)}-01`;
  let fromText = validDate(query.from, firstOfMonth);
  let toText = validDate(query.to, today);
  if (fromText > toText) {
    fromText = firstOfMonth;
    toText = today;
  }

  const from = new Date(`${fromText}T00:00:00.000Z`);
  const until = new Date(`${toText}T00:00:00.000Z`);
  until.setUTCDate(until.getUTCDate() + 1);
  const prisma = getPrisma();
  const branches = await prisma.branch.findMany({
    where: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { id: { in: user.branchIds } } : {}) },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  const sales = branches.length ? await prisma.datasetEntry.findMany({
    where: {
      organizationId: user.organizationId,
      branchId: { in: branches.map((branch) => branch.id) },
      day: { gte: from, lt: until },
      station: "branch",
      frame: { not: null },
    },
    select: { branchId: true, frame: true },
  }) : [];

  const grouped = new Map<string, { branchId: string; frameName: string; quantity: number }>();
  for (const sale of sales) {
    const frameName = sale.frame?.trim().replace(/\s+/g, " ");
    if (!frameName) continue;
    const key = `${sale.branchId}:${frameName.toLocaleLowerCase("en")}`;
    const existing = grouped.get(key);
    if (existing) existing.quantity += 1;
    else grouped.set(key, { branchId: sale.branchId, frameName, quantity: 1 });
  }

  const branchGroups = branches.map((branch) => {
    const frames = [...grouped.values()]
      .filter((frame) => frame.branchId === branch.id)
      .sort((a, b) => a.frameName.localeCompare(b.frameName, undefined, { sensitivity: "base" }));
    return { ...branch, frames, total: frames.reduce((sum, frame) => sum + frame.quantity, 0) };
  });
  const totalFrames = branchGroups.reduce((sum, branch) => sum + branch.total, 0);

  return <main className="workspace">
    <div className="page-heading"><div><h1><Boxes size={21} style={{ verticalAlign: "-4px", marginRight: 8 }}/>Stock needed by branch</h1><p>Frame sales grouped by branch and frame name. Use the quantities to plan refills.</p></div><Link className="secondary-button" href="/dataset"><ArrowLeft size={15}/>Dataset stations</Link></div>
    <form className="dataset-filter panel" method="get"><label>From date<input type="date" name="from" defaultValue={fromText}/></label><label>To date<input type="date" name="to" defaultValue={toText}/></label><button className="primary-button">Show period</button></form>
    <section className="metric-grid dataset-metrics"><article className="panel"><span>Frame sales to refill</span><strong>{totalFrames}</strong><small><span>Branches included:</span> {branchGroups.length} · {fromText} – {toText}</small></article><article className="panel"><span>Frame names</span><strong>{grouped.size}</strong><small>Distinct frame names sold in this period</small></article></section>
    {branchGroups.length ? branchGroups.map((branch) => <section className="panel" key={branch.id}><div className="panel-head"><div><h2>{branch.name}</h2><p>{branch.total} frame sales to refill</p></div></div>{branch.frames.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Frame name</th><th>Quantity to refill</th></tr></thead><tbody>{branch.frames.map((frame) => <tr key={`${branch.id}-${frame.frameName.toLocaleLowerCase("en")}`}><td>{frame.frameName}</td><td><strong>{frame.quantity}</strong></td></tr>)}</tbody></table></div> : <div className="empty-state">No frames sold at this branch during the selected period.</div>}</section>) : <div className="empty-state">No accessible branches were found.</div>}
  </main>;
}
