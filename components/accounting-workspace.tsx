"use client";

import { Fragment, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { BookOpenCheck, Check, FilePlus2, Plus, Scale } from "lucide-react";
import { closeFiscalPeriodAction, createAccountAction, createFiscalPeriodAction, createJournalEntryAction, initializeAccountingAction, postJournalEntryAction } from "@/app/management-actions";
import { SearchableSelect } from "@/components/searchable-select";
import { useI18n } from "@/components/language-provider";

type Account = { id: string; code: string; name: string; type: string; isActive: boolean; balance: number };
type Period = { id: string; name: string; startsAt: string; endsAt: string; status: string };
type Journal = { id: string; number: string; description: string; status: string; entryDate: string; debitTotal: string; creditTotal: string; lines: { accountId: string; code: string; account: string; debit: string; credit: string; description: string | null }[] };
type Branch = { id: string; name: string };

export function AccountingWorkspace({ accounts, periods, journals, branches, postedCount, canManage }: { accounts: Account[]; periods: Period[]; journals: Journal[]; branches: Branch[]; postedCount: number; canManage: boolean }) {
  const { t } = useI18n();
  const [dialog, setDialog] = useState<"account" | "period" | "journal" | "">("");
  const [lines, setLines] = useState([{ accountId: "", debit: "", credit: "" }, { accountId: "", debit: "", credit: "" }]);
  const [notice, setNotice] = useState("");
  const [failure, setFailure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [selectedEntry, setSelectedEntry] = useState("");
  const [branchId, setBranchId] = useState(branches[0]?.id ?? "");
  const router = useRouter();
  const totals = useMemo(() => lines.reduce((result, line) => ({
    debit: result.debit + (Number(line.debit) || 0),
    credit: result.credit + (Number(line.credit) || 0),
  }), { debit: 0, credit: 0 }), [lines]);
  const trialDebit = accounts.reduce((sum, account) => sum + Math.max(account.balance, 0), 0);
  const trialCredit = accounts.reduce((sum, account) => sum + Math.max(-account.balance, 0), 0);
  const pnl = accounts.filter((account) => account.type === "INCOME" || account.type === "EXPENSE");
  const netResult = pnl.reduce((total, account) => total + (account.type === "INCOME" ? -account.balance : account.balance), 0);

  async function submit<T>(action: (input: T) => Promise<{ error?: string; success?: string }>, input: T) {
    setBusy(true); setNotice("");
    try { const result = await action(input); setFailure(Boolean(result.error)); setNotice(result.error ?? result.success ?? "Saved."); if (!result.error) { setDialog(""); router.refresh(); } }
    finally { setBusy(false); }
  }

  return <div className="accounting-workspace">
    {!canManage && <div className="notice accounting-access-note" role="status">{t("You can view accounting, but creating accounts or fiscal periods requires the Manage accounting permission. A direct Deny override can override all roles; ask another administrator to set this permission to Role or Allow for your user.")}</div>}
    <div className="accounting-summary-grid"><article><span><Scale size={17}/>Trial balance</span><strong>{new Intl.NumberFormat("en").format(trialDebit)} <i>/</i> {new Intl.NumberFormat("en").format(trialCredit)} MAD</strong><small>Posted entries · Debit / credit</small></article><article><span><BookOpenCheck size={17}/>Posted journals</span><strong>{postedCount}</strong><small>Immutable after posting</small></article><article className={netResult >= 0 ? "positive" : "negative"}><span><Scale size={17}/>Journal net result</span><strong>{new Intl.NumberFormat("en", { minimumFractionDigits: 2 }).format(netResult)} MAD</strong><small>Posted revenue less expenses</small></article><article><span><BookOpenCheck size={17}/>Fiscal periods</span><strong>{periods.filter((period) => period.status === "OPEN").length} open</strong><small>{periods.length} configured</small></article></div>
    {!accounts.length && canManage && <div className="accounting-empty-setup">    <div><BookOpenCheck size={25}/></div><h2>Start with a structured chart of accounts</h2><p>Create the standard asset, liability, equity, income and expense accounts, then configure a fiscal period before posting journals.</p><button className="primary-button action-button" disabled={busy} onClick={() => void submit(initializeAccountingAction, {})}>Initialize accounting</button></div>}
    {notice && <p className={failure ? "form-error" : "form-success"} role={failure ? "alert" : "status"}>{notice}</p>}
    {canManage && <div className="finance-actionbar accounting-actions">
      <button className="secondary-button action-button" onClick={() => setDialog(dialog === "account" ? "" : "account")}><Plus size={15}/>Add account</button>
      <button className="secondary-button action-button" onClick={() => setDialog(dialog === "period" ? "" : "period")}><Plus size={15}/>New fiscal period</button>
      <button className="primary-button action-button" disabled={!accounts.length || !periods.some((period) => period.status === "OPEN")} onClick={() => setDialog(dialog === "journal" ? "" : "journal")}><FilePlus2 size={15}/>Create journal entry</button>
    </div>}
    {dialog === "account" && <form className="management-form finance-entry-form" onSubmit={(event) => {
      event.preventDefault(); const f = new FormData(event.currentTarget);
      void submit(createAccountAction, { code: String(f.get("code")), name: String(f.get("name")), type: String(f.get("type")) });
    }}><h3>Create chart account</h3><label>Account code<input name="code" required/></label><label>Account name<input name="name" required/></label><label>Type<SearchableSelect ariaLabel="Account type" name="type" defaultValue="ASSET" options={["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"].map((type) => ({ value: type, label: type }))}/></label><div className="wide-field finance-form-actions"><button type="button" className="secondary-button" onClick={() => setDialog("")}>Cancel</button><button className="primary-button action-button" disabled={busy}>Save account</button></div></form>}
    {dialog === "period" && <form className="management-form finance-entry-form" onSubmit={(event) => {
      event.preventDefault(); const f = new FormData(event.currentTarget);
      void submit(createFiscalPeriodAction, { name: String(f.get("name")), startsAt: String(f.get("startDate")), endsAt: String(f.get("endDate")) });
    }}><h3>Configure fiscal period</h3><label>Period name<input name="name" placeholder="FY 2026" required/></label><label>Start date<input name="startDate" type="date" required/></label><label>End date<input name="endDate" type="date" required/></label><div className="wide-field finance-form-actions"><button type="button" className="secondary-button" onClick={() => setDialog("")}>Cancel</button><button className="primary-button action-button" disabled={busy}>Save period</button></div></form>}
    {dialog === "journal" && <form className="journal-composer" onSubmit={(event) => {
      event.preventDefault(); const f = new FormData(event.currentTarget);
      const payload = { description: String(f.get("description")), branchId: String(f.get("branchId") ?? ""), periodId: String(f.get("periodId")), entryDate: String(f.get("entryDate")), lines: lines.map((line) => ({ accountId: line.accountId, description: "", debit: line.debit || "0", credit: line.credit || "0" })) };
      void submit(createJournalEntryAction, payload);
    }}><h3>Create balanced journal <span>{totals.debit.toFixed(2)} / {totals.credit.toFixed(2)} MAD</span></h3><div className="journal-header-fields"><label>Date<input name="entryDate" type="date" defaultValue={new Date().toISOString().slice(0, 10)} required/></label><label>Fiscal period<SearchableSelect ariaLabel="Fiscal period" name="periodId" required defaultValue={periods.find((period) => period.status === "OPEN")?.id ?? ""} options={periods.filter((period) => period.status === "OPEN").map((period) => ({ value: period.id, label: period.name }))}/></label><label>Branch<SearchableSelect ariaLabel="Branch" name="branchId" value={branchId} options={[{ value: "", label: "Company wide" }, ...branches.map((branch) => ({ value: branch.id, label: branch.name }))]} onChange={setBranchId}/></label><label className="wide-field">Description<input name="description" required minLength={3}/></label></div>
      <div className="journal-lines"><div className="journal-line-head"><span>Account</span><span>Debit</span><span>Credit</span><span></span></div>{lines.map((line, index) => <div className="journal-line-row" key={index}><SearchableSelect ariaLabel={`Journal account line ${index + 1}`} required placeholder="Choose account" value={line.accountId} options={[{ value: "", label: "Choose account" }, ...accounts.filter((account) => account.isActive).map((account) => ({ value: account.id, label: `${account.code} · ${account.name}`, keywords: account.type }))]} onChange={(value) => setLines(lines.map((item, i) => i === index ? { ...item, accountId: value } : item))}/><input aria-label="Debit amount" type="number" min="0" step="0.01" value={line.debit} onChange={(event) => setLines(lines.map((item, i) => i === index ? { ...item, debit: event.target.value, credit: event.target.value ? "" : item.credit } : item))}/><input aria-label="Credit amount" type="number" min="0" step="0.01" value={line.credit} onChange={(event) => setLines(lines.map((item, i) => i === index ? { ...item, credit: event.target.value, debit: event.target.value ? "" : item.debit } : item))}/><button type="button" className="icon-button" aria-label="Remove journal line" disabled={lines.length <= 2} onClick={() => setLines(lines.filter((_, i) => i !== index))}>×</button></div>)}</div>
      <button type="button" className="text-button" onClick={() => setLines([...lines, { accountId: "", debit: "", credit: "" }])}><Plus size={14}/>Add journal line</button>
      <div className="journal-composer-actions"><span className={Math.abs(totals.debit - totals.credit) < 0.005 && totals.debit > 0 ? "balanced-status" : "unbalanced-status"}>{Math.abs(totals.debit - totals.credit) < 0.005 && totals.debit > 0 ? <><Check size={14}/> Balanced</> : "Debits must equal credits"}</span><button type="button" className="secondary-button" onClick={() => setDialog("")}>Cancel</button><button className="primary-button action-button" disabled={busy || Math.abs(totals.debit - totals.credit) > 0.005 || totals.debit <= 0}>Save draft</button></div>
    </form>}
    <div className="management-dual-panels">
      <section className="management-table-panel"><div className="management-section-heading"><div><span className="eyebrow">CHART OF ACCOUNTS</span><h2>Accounts & balances</h2></div><span>{accounts.length}</span></div><div className="table-wrap"><table className="data-table"><thead><tr><th>Code</th><th>Account</th><th>Type</th><th>Balance</th></tr></thead><tbody>{accounts.map((account) => <tr key={account.id}><td>{account.code}</td><td>{account.name}</td><td><span className="finance-type">{account.type}</span></td><td>{new Intl.NumberFormat("en", { minimumFractionDigits: 2 }).format(account.balance)} MAD</td></tr>)}</tbody></table></div></section>
      <section className="management-table-panel"><div className="management-section-heading"><div><span className="eyebrow">PERIOD CONTROL</span><h2>Fiscal periods</h2></div><span>{periods.length}</span></div><div className="period-list">{periods.map((period) => <article key={period.id}><div><strong>{period.name}</strong><span>{new Date(period.startsAt).toLocaleDateString()} — {new Date(period.endsAt).toLocaleDateString()}</span></div><div><span className={`period-status ${period.status.toLowerCase()}`}>{period.status}</span>{period.status === "OPEN" && canManage && <button className="text-button danger-text" onClick={() => void submit(closeFiscalPeriodAction, period.id)}>Close period</button>}</div></article>)}</div>{!periods.length && <div className="empty-inline">Create a fiscal period before journal posting.</div>}</section>
    </div>
    <section className="management-table-panel accounting-journal-section">
      <div className="management-section-heading"><div><span className="eyebrow">DOUBLE-ENTRY JOURNALS</span><h2>Journal entries</h2></div><span>Latest {journals.length} entries</span></div>
      <div className="table-wrap"><table className="data-table"><thead><tr><th>Reference / date</th><th>Description</th><th>Lines</th><th>Debits</th><th>Credits</th><th>Status</th><th>Action</th></tr></thead><tbody>{journals.map((journal) => <Fragment key={journal.id}>
        <tr><td><strong>{journal.number}</strong><small>{new Date(journal.entryDate).toLocaleDateString()}</small></td><td>{journal.description}</td><td><button className="text-button" onClick={() => setSelectedEntry(selectedEntry === journal.id ? "" : journal.id)}>{journal.lines.length} lines</button></td><td>{journal.debitTotal} MAD</td><td>{journal.creditTotal} MAD</td><td><span className={`period-status ${journal.status.toLowerCase()}`}>{journal.status}</span></td><td>{journal.status === "DRAFT" && canManage && <button className="text-button" onClick={() => void submit(postJournalEntryAction, journal.id)}>Post entry</button>}</td></tr>
        {selectedEntry === journal.id && <tr><td colSpan={7} className="journal-detail-cell">{journal.lines.map((line, index) => <span key={index}>{line.code} {line.account} · Dr {line.debit} / Cr {line.credit}</span>)}</td></tr>}
      </Fragment>)}</tbody></table></div>{!journals.length && <div className="empty-inline">No journal entries yet.</div>}
    </section>
  </div>;
}
