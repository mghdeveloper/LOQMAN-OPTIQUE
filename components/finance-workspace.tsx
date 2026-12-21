"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowDownRight, ArrowUpRight, Banknote, CircleDollarSign, Clock3, Plus, Printer, Wallet } from "lucide-react";
import { closeCashSessionAction, createFinanceEntryAction, openCashSessionAction, recordCashMovementAction } from "@/app/management-actions";
import { SearchableSelect } from "@/components/searchable-select";

type Branch = { id: string; name: string };
type Entry = { id: string; type: string; category: string; description: string; amount: string; method: string; reference: string | null; incurredAt: string; branch: string; recorder: string };
type Session = { id: string; branchId: string; branch: string; status: string; openingBalance: string; expectedBalance: string | null; countedBalance: string | null; difference: string | null; openedAt: string; openedBy: string; movements: { id: string; type: string; amount: string; description: string | null; reference: string | null; createdAt: string }[] };
type Metrics = { revenue: string; purchases: string; expenses: string; grossProfit: string; receivables: string; payables: string; cashBalance: string; otherIncome: string; cashFlow: string };
const money = (value: string | number) => `${new Intl.NumberFormat("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value))} MAD`;

export function FinanceWorkspace({ branches, entries, sessions, metrics, canManage }: {
  branches: Branch[]; entries: Entry[]; sessions: Session[]; metrics: Metrics; canManage: boolean;
}) {
  const [form, setForm] = useState<"income" | "expense" | "drawer" | "movement" | "">("");
  const [selectedBranch, setSelectedBranch] = useState(branches[0]?.id ?? "");
  const [selectedSession, setSelectedSession] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const activeSessions = sessions.filter((session) => session.status === "OPEN");
  const cards = [
    { title: "Sales revenue", value: metrics.revenue, icon: ArrowUpRight, tone: "green" },
    { title: "Purchases", value: metrics.purchases, icon: ArrowDownRight, tone: "blue" },
    { title: "Operating expenses", value: metrics.expenses, icon: CircleDollarSign, tone: "amber" },
    { title: "Operating result", value: metrics.grossProfit, icon: Wallet, tone: "teal" },
    { title: "Customer receivables", value: metrics.receivables, icon: Clock3, tone: "amber" },
    { title: "Supplier payables", value: metrics.payables, icon: Banknote, tone: "red" },
    { title: "Cash drawer floats", value: metrics.cashBalance, icon: Banknote, tone: "green" },
    { title: "Other recorded income", value: metrics.otherIncome, icon: Wallet, tone: "blue" },
  ];

  async function run<T extends object>(action: (input: T) => Promise<{ error?: string; success?: string }>, input: T) {
    setBusy(true);
    setMessage("");
    try {
      const result = await action(input);
      setError(Boolean(result.error));
      setMessage(result.error ?? result.success ?? "Saved.");
      if (!result.error) { router.refresh(); if (form !== "movement") setForm(""); }
    } finally { setBusy(false); }
  }

  return <div className="finance-workspace">
    <div className="finance-summary-grid">{cards.map(({ title, value, icon: Icon, tone }) => <article className={`finance-metric ${tone}`} key={title}><span className="finance-metric-icon"><Icon size={17}/></span><span className="finance-metric-title">{title}</span><strong>{money(value)}</strong><small>{title === "Operating result" ? "Current month · sales + other income - expenses" : title === "Sales revenue" || title === "Purchases" || title === "Operating expenses" || title === "Other recorded income" ? "Current month · current branch access" : "Outstanding balance · current branch access"}</small></article>)}</div>
    <section className="finance-flow-strip"><div><span>Other income less recorded expenses</span><strong>{money(metrics.cashFlow)}</strong></div><p>Operating result excludes cost of goods sold; bank balances and a formal cash-flow statement are not configured. Posted journals power formal accounting reports.</p></section>
    {canManage && <div className="finance-actionbar">
      <button className="primary-button action-button" onClick={() => setForm(form === "income" ? "" : "income")}><Plus size={15}/>Record income</button>
      <button className="secondary-button action-button" onClick={() => setForm(form === "expense" ? "" : "expense")}><Plus size={15}/>Record expense</button>
      <button className="secondary-button action-button" onClick={() => setForm(form === "drawer" ? "" : "drawer")}><Banknote size={15}/>Open cash drawer</button>
      <button className="secondary-button action-button" onClick={() => window.print()}><Printer size={15}/>Print summary</button>
    </div>}
    {message && <p className={error ? "form-error" : "form-success"} role={error ? "alert" : "status"}>{message}</p>}
    {form === "income" || form === "expense" ? <form className="management-form finance-entry-form" onSubmit={(event) => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      void run(createFinanceEntryAction, { branchId: String(fields.get("branchId")), type: form === "income" ? "INCOME" : "EXPENSE", category: String(fields.get("category")), description: String(fields.get("description")), amount: String(fields.get("amount")), method: String(fields.get("method")), reference: String(fields.get("reference") ?? ""), incurredAt: String(fields.get("incurredAt")) });
    }}><h3>{form === "income" ? "Record operational income" : "Record expense"}</h3>
      <label>Branch<SearchableSelect ariaLabel="Branch" name="branchId" required defaultValue={selectedBranch} options={branches.map((branch) => ({ value: branch.id, label: branch.name }))}/></label>
      <label>Category<SearchableSelect ariaLabel="Category" name="category" defaultValue="Other" options={[{ value: "Other", label: "Other" }, ...(form === "income" ? ["Service", "Other income", "Recovery"] : ["Rent", "Electricity", "Water", "Payroll", "Transport", "Marketing", "Maintenance", "Other"]).map((category) => ({ value: category, label: category }))]}/></label>
      <label>Amount (MAD)<input name="amount" type="number" min="0.01" step="0.01" required/></label>
      <label>Payment method<SearchableSelect ariaLabel="Payment method" name="method" defaultValue="CASH" options={["CASH", "CARD", "BANK_TRANSFER", "DIGITAL", "OTHER"].map((method) => ({ value: method, label: method.replaceAll("_", " ") }))}/></label>
      <label className="wide-field">Description<input name="description" required minLength={3}/></label>
      <label>Document reference<input name="reference" placeholder="Receipt / invoice number"/></label>
      <label>Date<input name="incurredAt" type="date" defaultValue={new Date().toISOString().slice(0, 10)} required/></label>
      <div className="wide-field finance-form-actions"><button type="button" className="secondary-button" onClick={() => setForm("")}>Cancel</button><button className="primary-button action-button" disabled={busy}>{busy ? "Saving..." : "Save financial record"}</button></div>
    </form> : null}
    {form === "drawer" && <form className="management-form finance-entry-form" onSubmit={(event) => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      void run(openCashSessionAction, { branchId: String(fields.get("branchId")), openingBalance: String(fields.get("openingBalance")), notes: String(fields.get("notes") ?? "") });
    }}><h3>Open branch cash drawer</h3><label>Branch<SearchableSelect ariaLabel="Branch" name="branchId" required value={selectedBranch} options={branches.map((branch) => ({ value: branch.id, label: branch.name }))} onChange={setSelectedBranch}/></label><label>Opening float (MAD)<input name="openingBalance" type="number" min="0" step="0.01" required/></label><label className="wide-field">Notes<input name="notes" placeholder="Drawer / till identifier"/></label><div className="wide-field finance-form-actions"><button type="button" className="secondary-button" onClick={() => setForm("")}>Cancel</button><button className="primary-button action-button" disabled={busy}>Open drawer</button></div></form>}
    <section className="finance-cash-section">
      <div className="management-section-heading"><div><span className="eyebrow">CASH MANAGEMENT</span><h2>Cash drawers & reconciliation</h2></div><span>{activeSessions.length} open</span></div>
      <div className="cash-session-grid">{sessions.map((session) => <article className={`cash-session-card ${session.status.toLowerCase()}`} key={session.id}>
        <div className="cash-session-head"><div className="cash-icon"><Banknote size={17}/></div><div><strong>{session.branch}</strong><span>{session.status} · opened by {session.openedBy}</span></div><small>{new Date(session.openedAt).toLocaleString()}</small></div>
        <div className="cash-session-stats"><div><span>Opening</span><strong>{money(session.openingBalance)}</strong></div><div><span>Expected</span><strong>{money(session.expectedBalance ?? session.openingBalance)}</strong></div>{session.difference !== null && <div><span>Variance</span><strong className={Number(session.difference) === 0 ? "" : "text-warning"}>{money(session.difference)}</strong></div>}</div>
        {session.status === "OPEN" && canManage && <div className="cash-session-actions">
          <button className="text-button" onClick={() => { setSelectedSession(session.id); setForm(form === "movement" && selectedSession === session.id ? "" : "movement"); }}>Record cash movement</button>
          <form onSubmit={(event) => {
            event.preventDefault();
            const fields = new FormData(event.currentTarget);
            void run(closeCashSessionAction, { sessionId: session.id, countedBalance: String(fields.get("countedBalance")), notes: String(fields.get("notes") ?? "") });
          }}><input name="countedBalance" type="number" min="0" step="0.01" placeholder="Counted cash" required/><input name="notes" placeholder="Closing notes"/><button className="secondary-button action-button" disabled={busy}>Close drawer</button></form>
        </div>}
        {form === "movement" && selectedSession === session.id && <form className="cash-movement-form" onSubmit={(event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          void run(recordCashMovementAction, { sessionId: session.id, type: String(fields.get("type")), amount: String(fields.get("amount")), description: String(fields.get("description")), reference: String(fields.get("reference") ?? "") });
        }}><SearchableSelect ariaLabel="Cash movement type" name="type" defaultValue="INCOME" options={["INCOME", "EXPENSE", "DEPOSIT", "WITHDRAWAL", "ADJUSTMENT"].map((type) => ({ value: type, label: type.replaceAll("_", " ") }))}/><input name="amount" type="number" step="0.01" required placeholder="Amount"/><input name="description" required minLength={3} placeholder="Reason / document"/><input name="reference" placeholder="Reference"/><button className="primary-button action-button" disabled={busy}>Save movement</button></form>}
        <details className="cash-movement-history"><summary>Movement history · {session.movements.length}</summary>{session.movements.map((movement) => <div key={movement.id}><span>{movement.type.replaceAll("_", " ")} · {movement.description || movement.reference || "No description"}</span><strong>{money(movement.amount)}</strong></div>)}</details>
      </article>)}</div>
      {!sessions.length && <div className="empty-inline">No cash drawers have been opened.</div>}
    </section>
    <section className="finance-record-section"><div className="management-section-heading"><div><span className="eyebrow">LEDGER</span><h2>Recent financial records</h2></div><span>{entries.length} records</span></div>
      <div className="table-wrap"><table className="data-table finance-table"><thead><tr><th>Date</th><th>Type</th><th>Category / description</th><th>Branch</th><th>Method</th><th>Reference</th><th>Amount</th></tr></thead><tbody>{entries.map((entry) => <tr key={entry.id}><td>{new Date(entry.incurredAt).toLocaleDateString()}</td><td><span className={`finance-type ${entry.type.toLowerCase()}`}>{entry.type}</span></td><td><strong>{entry.category}</strong><small>{entry.description}</small></td><td>{entry.branch}</td><td>{entry.method}</td><td>{entry.reference ?? "—"}</td><td className={entry.type === "INCOME" ? "payment-credit" : ""}>{money(entry.amount)}</td></tr>)}</tbody></table></div>
    </section>
  </div>;
}
