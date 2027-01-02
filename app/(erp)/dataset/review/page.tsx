import Link from "next/link";
import Image from "next/image";
import { ArrowLeft, CircleAlert, CircleCheck, ClipboardCheck } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";
import { calculateRecordedPayments } from "@/lib/dataset-reconciliation";

export const instant = false;
type Entry = { station: string; invoiceNumber: string; customerName: string | null; frame: string | null; glasses: string | null; itemSummary: string | null; invoiceTotal: unknown; hasInsurance: boolean | null; frameCost: unknown; mountingCost: unknown; glassesCost: unknown; insuranceCost: unknown; paidAmount: unknown; oldBalancePaid: unknown; proofPhotoUrl: string | null };
const n = (value: unknown) => Number(value ?? 0);
const money = (value: number) => `${new Intl.NumberFormat("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)} MAD`;

export default async function DatasetReviewPage({ searchParams }: { searchParams: Promise<{ day?: string; branchId?: string }> }) {
  const user = await requirePermission("dataset_view");
  const query = await searchParams;
  const dayText = query.day && /^\d{4}-\d{2}-\d{2}$/.test(query.day) ? query.day : new Date().toISOString().slice(0, 10);
  const day = new Date(`${dayText}T00:00:00.000Z`);
  const prisma = getPrisma();
  const branches = await prisma.branch.findMany({ where: { organizationId: user.organizationId, id: { in: user.branchIds } }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  const branchId = branches.some((branch) => branch.id === query.branchId) ? query.branchId! : "all";
  const [records, expenses] = await Promise.all([
    prisma.datasetEntry.findMany({ where: { organizationId: user.organizationId, day, ...(branchId === "all" ? { branchId: { in: branches.map(({ id }) => id) } } : { branchId }) }, orderBy: [{ branchId: "asc" }, { invoiceNumber: "asc" }, { createdAt: "asc" }] }),
    prisma.datasetBranchExpense.findMany({ where: { organizationId: user.organizationId, day, ...(branchId === "all" ? { branchId: { in: branches.map(({ id }) => id) } } : { branchId }) }, orderBy: [{ branchId: "asc" }, { createdAt: "asc" }] }),
  ]);
  const grouped = new Map<string, { branchId: string; invoice: string; rows: Entry[] }>();
  for (const record of records) {
    const key = `${record.branchId}:${record.invoiceNumber}`;
    const row = grouped.get(key) ?? { branchId: record.branchId, invoice: record.invoiceNumber, rows: [] };
    row.rows.push(record as unknown as Entry);
    grouped.set(key, row);
  }
  const branchNames = new Map(branches.map((branch) => [branch.id, branch.name]));
  const lines = [...grouped.values()].map((group) => {
    const first = (station: string) => group.rows.find((row) => row.station === station);
    const stationRows = (station: string) => group.rows.filter((row) => row.station === station);
    const branch = first("branch");
    const reception = first("reception");
    const lensRows = stationRows("lens");
    const lens = lensRows[0] ? { ...lensRows[0], glassesCost: lensRows.reduce((sum, row) => sum + n(row.glassesCost), 0) } : undefined;
    const network = first("network");
    const branchOldRows = stationRows("branch_old_balance");
    const networkOldRows = stationRows("network_old_balance");
    const branchOld = branchOldRows.reduce((sum, row) => sum + n(row.oldBalancePaid), 0) + n(branch?.oldBalancePaid);
    const networkOld = networkOldRows.reduce((sum, row) => sum + n(row.oldBalancePaid), 0) + n(network?.oldBalancePaid);
    const hasNew = ["branch", "reception", "lens", "network"].some((station) => stationRows(station).length > 0);
    const hasOld = branchOldRows.length > 0 || networkOldRows.length > 0 || branchOld > 0 || networkOld > 0;
    const flags: string[] = [];
    if (hasNew) {
      if (!branch) flags.push("Missing branch sales entry");
      if (!reception) flags.push("Missing reception costs");
      if (!lens) flags.push("Missing lens cost");
      if (!network) flags.push("Missing daily invoice and payment entry");
    }
    if (hasOld) {
      if (!branchOldRows.length && !n(branch?.oldBalancePaid)) flags.push("Missing branch payment for previous invoice");
      if (!networkOldRows.length && !n(network?.oldBalancePaid)) flags.push("Missing daily payment for previous invoice");
      if (branchOld !== networkOld) flags.push("Old payment differs");
    }
    if (["branch", "reception", "network", "branch_old_balance", "network_old_balance"].some((station) => stationRows(station).length > 1)) flags.push("Duplicate station entry");
    if (reception && lens && n(reception.glassesCost) !== n(lens.glassesCost)) flags.push("Glasses cost differs");
    if (branch && network && n(branch.paidAmount) !== n(network.paidAmount)) flags.push("New payment differs");
    if ((branch?.frame || branch?.glasses) && network && !network.itemSummary) flags.push("Network item description missing");
    const proofPhotos = group.rows
      .filter((row) => (row.station === "branch" || row.station === "branch_old_balance") && row.proofPhotoUrl)
      .map((row) => ({ url: row.proofPhotoUrl!, invoice: row.invoiceNumber }));
    const branchOldRecorded = branchOldRows.length > 0 || branch?.oldBalancePaid != null;
    const networkOldRecorded = networkOldRows.length > 0 || network?.oldBalancePaid != null;
    const received = calculateRecordedPayments({
      branchPaid: branch?.paidAmount == null ? null : n(branch.paidAmount),
      networkPaid: network?.paidAmount == null ? null : n(network.paidAmount),
      branchOldPaid: branchOldRecorded ? branchOld : null,
      networkOldPaid: networkOldRecorded ? networkOld : null,
    });
    return { ...group, branch, reception, lens, network, proofPhotos, flags, hasOld, branchOld, networkOld, earned: received };
  });
  const earned = lines.reduce((sum, line) => sum + line.earned, 0);
  const newVariance = lines.reduce((sum, line) => sum + (line.branch && line.network ? n(line.network.paidAmount) - n(line.branch.paidAmount) : 0), 0);
  const oldVariance = lines.reduce((sum, line) => sum + (line.hasOld ? line.networkOld - line.branchOld : 0), 0);
  const frameSales = lines.filter((line) => Boolean(line.branch?.frame)).length;
  const glassesSales = lines.filter((line) => Boolean(line.branch?.glasses)).length;
  const cost = lines.reduce((sum, line) => sum + n(line.reception?.frameCost) + n(line.reception?.mountingCost) + n(line.reception?.glassesCost) + n(line.reception?.insuranceCost), 0);
  const branchExpenseTotal = expenses.reduce((sum, expense) => sum + Number(expense.amount), 0);
  const dailyNet = earned - cost - branchExpenseTotal;
  const issueCount = lines.filter((line) => line.flags.length).length;
  return <main className="workspace">
    <div className="page-heading"><div><h1><ClipboardCheck size={21} style={{ verticalAlign: "-4px", marginRight: 8 }}/>Owner daily reconciliation</h1><p>Compare sales, invoice costs and payments entered by each employee. Review differences and items to restock.</p></div><Link className="secondary-button" href="/dataset"><ArrowLeft size={15}/> Dataset stations</Link></div>
    <form className="dataset-filter panel" method="get"><label>Work date<input type="date" name="day" defaultValue={dayText}/></label><label>Branch<select name="branchId" defaultValue={branchId}><option value="all">All accessible branches</option>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label><button className="primary-button">Show day</button></form>
    <section className={`panel dataset-net-result ${dailyNet < 0 ? "negative" : dailyNet > 0 ? "positive" : "balanced"}`} aria-live="polite"><div><span>Net result for the day</span><small>Payments received minus recorded invoice costs and additional branch expenses</small></div><strong>{dailyNet > 0 ? "+" : dailyNet < 0 ? "−" : ""}{money(Math.abs(dailyNet))}</strong></section>
    <section className="metric-grid dataset-metrics">
      <article className="panel"><span>Payments received today</span><strong>{money(earned)}</strong><small>Payments on new invoices and remaining balances from previous invoices</small></article>
      <article className="panel"><span>New invoice payment difference</span><strong className={newVariance === 0 ? "dataset-good-value" : "dataset-bad-value"}>{newVariance > 0 ? "+" : ""}{money(newVariance)}</strong><small>Daily payment details minus branch sales payments</small></article>
      <article className="panel"><span>Previous invoice payment difference</span><strong className={oldVariance === 0 ? "dataset-good-value" : "dataset-bad-value"}>{oldVariance > 0 ? "+" : ""}{money(oldVariance)}</strong><small>Previous invoice payments compared between both records</small></article>
      <article className="panel"><span>Recorded invoice costs</span><strong>{money(cost)}</strong><small>Invoice costs entered by reception</small></article>
      <article className="panel"><span>Additional branch expenses</span><strong>{money(branchExpenseTotal)}</strong><small>Named rent, marketing and other costs</small></article>
      <article className="panel"><span>Frames to refill</span><strong>{frameSales}</strong><small>Invoices with frame price recorded</small></article>
      <article className="panel"><span>Glasses sold</span><strong>{glassesSales}</strong><small>Invoices with glasses price recorded</small></article>
      <article className="panel"><span>Needs review</span><strong>{issueCount}</strong><small>{lines.length} <span>invoices compared</span></small></article>
    </section>
    <section className="panel"><div className="panel-head"><div><h2>Invoice comparison</h2><p>Invoices are compared by number, branch and date. Previous invoice payments are shown separately from new invoice payments.</p></div></div>
      {lines.length ? <div className="table-wrap"><table className="data-table dataset-results"><thead><tr><th>Invoice / branch</th><th>Customer / items</th><th>Branch new payment</th><th>Daily register new payment</th><th>Branch previous invoice payment</th><th>Daily register previous invoice payment</th><th>Cost records</th><th>Invoice total / items sold</th><th>Insurance</th><th>Proof photo</th><th>Check</th></tr></thead><tbody>{lines.map((line) => <tr key={`${line.branchId}-${line.invoice}`}>
        <td><strong>{line.invoice}</strong><small>{branchNames.get(line.branchId) ?? "Branch"}</small></td>
        <td>{line.branch?.customerName ?? (line.hasOld ? "Old invoice payment" : "—")}<small>{[line.branch?.frame, line.branch?.glasses].filter(Boolean).join(" · ") || "No item details"}</small></td>
        <td>{line.branch ? money(n(line.branch.paidAmount)) : "—"}</td><td>{line.network ? money(n(line.network.paidAmount)) : "—"}</td>
        <td>{line.hasOld ? money(line.branchOld) : "—"}</td><td>{line.hasOld ? money(line.networkOld) : "—"}</td>
        <td>{line.reception ? <>{money(n(line.reception.frameCost) + n(line.reception.mountingCost) + n(line.reception.glassesCost) + n(line.reception.insuranceCost))}<small>Glasses: {money(n(line.reception.glassesCost))} / {line.lens ? money(n(line.lens.glassesCost)) : "—"}</small></> : line.lens ? <>—<small>Lens: {money(n(line.lens.glassesCost))}</small></> : "—"}</td>
        <td>{line.network ? <>{line.network.invoiceTotal === null ? "—" : money(n(line.network.invoiceTotal))}<small>{line.network.itemSummary ?? "—"}</small></> : "—"}</td><td>{line.network?.hasInsurance === null || line.network?.hasInsurance === undefined ? "—" : line.network.hasInsurance ? "Yes" : "No"}</td>
        <td><div className="dataset-review-proof-photos">{line.proofPhotos.map((photo, index) => <a key={`${photo.url}-${index}`} href={photo.url} target="_blank" rel="noreferrer" aria-label={`Open proof photo for invoice ${photo.invoice}`}><Image src={photo.url} alt="Invoice proof photo" width={42} height={42} unoptimized/></a>)}</div></td>
        <td>{line.flags.length ? <span className="dataset-alert"><CircleAlert size={14}/><span>{line.flags.map((flag) => <span key={flag}>{flag}</span>)}</span></span> : <span className="dataset-ok"><CircleCheck size={14}/>Matched</span>}</td>
      </tr>)}</tbody></table></div> : <div className="empty-state">No dataset records found for this date and branch filter.</div>}
    </section>
    <section className="panel"><div className="panel-head"><div><h2>Additional branch needs</h2><p>Expenses recorded by branch staff outside customer invoices.</p></div></div>{expenses.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Branch</th><th>Expense name</th><th>Amount</th></tr></thead><tbody>{expenses.map((expense) => <tr key={expense.id}><td>{branchNames.get(expense.branchId) ?? "—"}</td><td>{expense.expenseName}</td><td>{money(Number(expense.amount))}</td></tr>)}</tbody></table></div> : <div className="empty-state">No additional branch expenses were entered for this day.</div>}</section>
  </main>;
}
