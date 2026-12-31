import Link from "next/link";
import { ArrowLeft, CircleAlert, CircleCheck, ReceiptText } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";
import { saveDatasetCompanyStatement } from "@/app/dataset-actions";

export const instant = false;
const money = (value: number) => `${new Intl.NumberFormat("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)} MAD`;
const amount = (value: unknown) => Number(value ?? 0);

export default async function MonthlyDatasetPage({ searchParams }: { searchParams: Promise<{ month?: string; branchId?: string }> }) {
  const user = await requirePermission("dataset_view");
  const query = await searchParams;
  const monthText = query.month && /^\d{4}-\d{2}$/.test(query.month) ? query.month : new Date().toISOString().slice(0, 7);
  const start = new Date(`${monthText}-01T00:00:00.000Z`);
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
  const prisma = getPrisma();
  const branches = await prisma.branch.findMany({ where: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { id: { in: user.branchIds } } : {}) }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  const branchId = branches.some((branch) => branch.id === query.branchId) ? query.branchId! : "all";
  const [records, statements] = await Promise.all([
    prisma.datasetEntry.findMany({ where: { organizationId: user.organizationId, day: { gte: start, lt: end }, station: { in: ["lens", "reception"] }, ...(branchId === "all" ? { branchId: { in: branches.map(({ id }) => id) } } : { branchId }) }, orderBy: [{ branchId: "asc" }, { invoiceNumber: "asc" }] }),
    prisma.datasetCompanyStatement.findMany({ where: { organizationId: user.organizationId, month: start, ...(branchId === "all" ? { branchId: { in: branches.map(({ id }) => id) } } : { branchId }) }, orderBy: [{ companyName: "asc" }, { branchId: "asc" }] }),
  ]);
  const grouped = new Map<string, { branchId: string; invoice: string; lens: number; reception: number; lensRows: number; receptionRows: number; companies: Set<string> }>();
  for (const record of records) {
    const key = `${record.branchId}:${record.invoiceNumber}`;
    const row = grouped.get(key) ?? { branchId: record.branchId, invoice: record.invoiceNumber, lens: 0, reception: 0, lensRows: 0, receptionRows: 0, companies: new Set<string>() };
    if (record.station === "lens") { row.lens += amount(record.glassesCost); row.lensRows++; if (record.companyName) row.companies.add(record.companyName); }
    if (record.station === "reception") { row.reception += amount(record.glassesCost); row.receptionRows++; }
    grouped.set(key, row);
  }
  const lines = [...grouped.values()];
  const lensTotal = lines.reduce((total, row) => total + row.lens, 0);
  const receptionTotal = lines.reduce((total, row) => total + row.reception, 0);
  const delta = lensTotal - receptionTotal;
  const issues = lines.filter((row) => row.lensRows === 0 || row.receptionRows !== 1 || row.lens !== row.reception).length;
  const companyTotals = new Map<string, number>();
  for (const record of records) if (record.station === "lens" && record.companyName) companyTotals.set(`${record.branchId}:${record.companyName}`, (companyTotals.get(`${record.branchId}:${record.companyName}`) ?? 0) + amount(record.glassesCost));
  const companyChecks = statements.map((statement) => ({ statement, entered: companyTotals.get(`${statement.branchId}:${statement.companyName}`) ?? 0 }));
  const companyVariance = companyChecks.reduce((total, row) => total + row.entered - amount(row.statement.requestedTotal), 0);
  const branchNames = new Map(branches.map((branch) => [branch.id, branch.name]));
  return <main className="workspace"><div className="page-heading"><div><h1><ReceiptText size={21} style={{ verticalAlign: "-4px", marginRight: 8 }}/>Monthly glasses supplier comparison</h1><p>Compare glasses costs on invoices entered by the employee and reception with the supplier's monthly statement.</p></div><Link className="secondary-button" href="/dataset"><ArrowLeft size={15}/> Dataset stations</Link></div>
    <form className="dataset-filter panel" method="get"><label>Month<input type="month" name="month" defaultValue={monthText}/></label><label>Branch<select name="branchId" defaultValue={branchId}><option value="all">All accessible branches</option>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label><button className="primary-button">Show month</button></form>
    <section className="metric-grid dataset-month-metrics"><article className="panel"><span>Lens staff total</span><strong>{money(lensTotal)}</strong><small>Glasses costs entered per invoice</small></article><article className="panel"><span>Reception total</span><strong>{money(receptionTotal)}</strong><small>Glasses costs on reception invoices</small></article><article className="panel"><span>Employee register difference</span><strong className={delta === 0 ? "dataset-good-value" : "dataset-bad-value"}>{delta > 0 ? "+" : ""}{money(delta)}</strong><small>Lens staff total minus reception total</small></article><article className="panel"><span>Company statement difference</span><strong className={companyVariance === 0 && companyChecks.length ? "dataset-good-value" : "dataset-bad-value"}>{companyVariance > 0 ? "+" : ""}{money(companyVariance)}</strong><small>Staff entered total minus company request</small></article><article className="panel"><span>Invoices to check</span><strong>{issues}</strong><small>Of {lines.length} invoice numbers matched</small></article></section>
    <section className="panel dataset-company-statement"><div className="panel-head"><div><h2>Company monthly statement</h2><p>Enter the total requested by each glasses company. The system compares it with that company's lens staff invoice rows.</p></div></div><form action={saveDatasetCompanyStatement} className="dataset-statement-form"><label>Month<input type="month" name="month" defaultValue={monthText} required/></label><label>Branch<select name="branchId" required defaultValue={branchId === "all" ? branches[0]?.id : branchId}>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label><label>Glasses company<input name="companyName" required placeholder="Company name from statement"/></label><label>Statement reference<input name="statementRef" placeholder="Reference / statement number"/></label><label>Company requested total (MAD)<input name="requestedTotal" type="number" min="0" step="0.01" required/></label><label>Notes<input name="notes" placeholder="Optional note"/></label><button className="primary-button">Save company statement</button></form>
      {companyChecks.length > 0 && <div className="table-wrap"><table className="data-table dataset-results"><thead><tr><th>Company</th><th>Branch</th><th>Statement ref</th><th>System invoice total</th><th>Company requested</th><th>Difference</th><th>Result</th></tr></thead><tbody>{companyChecks.map(({ statement, entered }) => { const difference = entered - amount(statement.requestedTotal); return <tr key={statement.id}><td>{statement.companyName}</td><td>{branchNames.get(statement.branchId) ?? "—"}</td><td>{statement.statementRef ?? "—"}</td><td>{money(entered)}</td><td>{money(amount(statement.requestedTotal))}</td><td>{difference > 0 ? "+" : ""}{money(difference)}</td><td>{difference === 0 ? <span className="dataset-ok"><CircleCheck size={14}/>Matched</span> : <span className="dataset-alert"><CircleAlert size={14}/>Amount differs</span>}</td></tr>; })}</tbody></table></div>}
    </section>
    <section className="panel"><div className="panel-head"><div><h2>Invoice-level monthly comparison</h2><p>Missing entries, duplicate rows and amount differences need review before accepting the company statement.</p></div></div>{lines.length ? <div className="table-wrap"><table className="data-table dataset-results"><thead><tr><th>Invoice</th><th>Branch</th><th>Glasses company</th><th>Lens staff glasses cost</th><th>Reception glasses cost</th><th>Difference</th><th>Result</th></tr></thead><tbody>{lines.map((row) => { const difference = row.lens - row.reception; const ok = row.lensRows > 0 && row.receptionRows === 1 && difference === 0; return <tr key={`${row.branchId}-${row.invoice}`}><td><strong>{row.invoice}</strong></td><td>{branchNames.get(row.branchId) ?? "—"}</td><td>{[...row.companies].join(", ") || "—"}</td><td>{row.lensRows ? money(row.lens) : "—"}</td><td>{row.receptionRows ? money(row.reception) : "—"}</td><td>{difference > 0 ? "+" : ""}{money(difference)}</td><td>{ok ? <span className="dataset-ok"><CircleCheck size={14}/>Matched</span> : <span className="dataset-alert"><CircleAlert size={14}/>{row.lensRows === 0 ? "Missing lens staff entry" : row.receptionRows === 0 ? "Missing reception entry" : row.receptionRows > 1 ? "Duplicate entry" : "Amount differs"}</span>}</td></tr>; })}</tbody></table></div> : <div className="empty-state">No glasses cost entries were found for this month.</div>}</section>
  </main>;
}
