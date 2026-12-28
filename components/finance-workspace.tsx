"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowDownRight, ArrowUpRight, Banknote, CircleDollarSign, Clock3, Plus, Printer, Upload, Wallet } from "lucide-react";
import { cancelFinanceEntryAction, closeCashSessionAction, createFinanceEntryAction, createRecurringExpenseAction, generateRecurringExpenseDraftsAction, openCashSessionAction, payFinanceEntryAction, recordCashMovementAction, setRecurringExpenseActiveAction } from "@/app/management-actions";
import { completeFinanceTransferAction, createFinanceTransferAction } from "@/app/management-actions";
import { createBankStatementLineAction, reconcileBankStatementLineAction } from "@/app/bank-account-actions";
import { SearchableSelect } from "@/components/searchable-select";
import { useI18n } from "@/components/language-provider";

type Branch = { id: string; name: string };
type Entry = { id: string; type: string; category: string; description: string; amount: string; method: string; reference: string | null; incurredAt: string; branchId: string; branch: string; recorder: string; status: string; attachments: { id: string; originalName: string }[] };
type Session = { id: string; branchId: string; registerName: string; branch: string; status: string; openingBalance: string; expectedBalance: string | null; countedBalance: string | null; difference: string | null; openedAt: string; openedBy: string; movements: { id: string; type: string; amount: string; description: string | null; reference: string | null; createdAt: string }[] };
type Receivable = { id: string; number: string; customer: string; branch: string; total: string; balance: string; dueAt: string | null };
type Payable = { id: string; number: string; supplier: string; branch: string; currencyCode: string; total: string; paid: string; balance: string; dueAt: string | null };
type BankBalance = { id: string; name: string; bankName: string | null; branchId: string | null; branch: string; currencyCode: string; balance: string; isActive: boolean };
type FinanceTransfer = { id: string; sourceBranch: string; destinationBranch: string; source: string; destination: string; sourceType: string; destinationType: string; amount: string; currencyCode: string; status: string; reference: string | null; description: string; requester: string; occurredAt: string };
type StatementLine = { id: string; account: string; currencyCode: string; status: string; occurredAt: string; amount: string; reference: string | null; description: string; candidates: { id: string; label: string }[] };
type UnmatchedBankTransaction = { id: string; accountId: string; date: string; amount: string; reference: string | null; description: string };
type RecurringExpense = { id: string; title: string; category: string; description: string; amount: string; method: string; interval: string; nextDueAt: string; isActive: boolean; branch: string };
type Metrics = { revenue: string; costOfGoodsSold: string; pendingCostSales: number; purchases: string; expenses: string; simplifiedOperatingResult: string; receivables: string; payables: string; cashBalance: string; otherIncome: string; cashInflows: string; cashOutflows: string; forecastInflows: string; forecastOutflows: string; forecastRecurringExpenses: string; projectedLiquidity: string; accountingMissingJournals: number; accountingDraftJournals: number };

export function FinanceWorkspace({ branches, entries, sessions, metrics, receivables, payables, bankBalances, transfers, statementLines, unmatchedTransactions, recurringExpenses, selectedBranchId, period, dateFrom, dateTo, filterNotice, currencyCode, canManage, canManageBankAccounts }: {
  branches: Branch[]; entries: Entry[]; sessions: Session[]; metrics: Metrics; receivables: Receivable[];
  payables: Payable[]; bankBalances: BankBalance[]; selectedBranchId: string; period: string;
  transfers: FinanceTransfer[]; statementLines: StatementLine[]; unmatchedTransactions: UnmatchedBankTransaction[];
  recurringExpenses: RecurringExpense[];
  dateFrom: string; dateTo: string; filterNotice: string | null; currencyCode: string; canManage: boolean; canManageBankAccounts: boolean;
}) {
  const { t } = useI18n();
  const money = (value: string | number) => `${new Intl.NumberFormat("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value))} ${currencyCode}`;
  const [form, setForm] = useState<"income" | "expense" | "drawer" | "movement" | "">("");
  const [selectedBranch, setSelectedBranch] = useState(selectedBranchId || branches[0]?.id || "");
  const [selectedSession, setSelectedSession] = useState("");
  const [printSessionId, setPrintSessionId] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const activeSessions = sessions.filter((session) => session.status === "OPEN");
  const cards = [
    { title: t("Sales revenue"), value: metrics.revenue, icon: ArrowUpRight, tone: "green" },
    { title: t("Inventory purchases"), value: metrics.purchases, icon: ArrowDownRight, tone: "blue" },
    { title: t("Operating expenses"), value: metrics.expenses, icon: CircleDollarSign, tone: "amber" },
    { title: t("Simplified operating result · not net profit"), value: metrics.simplifiedOperatingResult, icon: Wallet, tone: "teal" },
    { title: t("Customer receivables"), value: metrics.receivables, icon: Clock3, tone: "amber" },
    { title: t("Supplier payables"), value: metrics.payables, icon: Banknote, tone: "red" },
    { title: t("Open cash register balances"), value: metrics.cashBalance, icon: Banknote, tone: "green" },
    { title: t("Other recorded income"), value: metrics.otherIncome, icon: Wallet, tone: "blue" },
  ];
  const periodLabel = period === "month" ? t("This month") : period === "quarter" ? t("This quarter") : period === "year" ? t("This year") : period === "custom" ? t("Custom range") : t("All dates");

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

  async function runSimple(action: () => Promise<{ error?: string; success?: string }>) {
    setBusy(true);
    setMessage("");
    try {
      const result = await action();
      setError(Boolean(result.error));
      setMessage(result.error ?? result.success ?? "Saved.");
      if (!result.error) router.refresh();
    } catch (failure) {
      setError(true);
      setMessage(failure instanceof Error ? failure.message : "The operation failed. Refresh and retry.");
    } finally { setBusy(false); }
  }

  function printCashReport(sessionId: string) {
    setPrintSessionId(sessionId);
    document.body.classList.add("cash-close-report-printing");
    window.addEventListener("afterprint", () => {
      document.body.classList.remove("cash-close-report-printing");
      setPrintSessionId("");
    }, { once: true });
    window.setTimeout(() => window.print(), 50);
  }

  async function uploadDocuments(entryId: string, documents: File[]) {
    const uploadData = new FormData();
    documents.forEach((file) => uploadData.append("files", file));
    try {
      const response = await fetch(`/api/finance/entries/${entryId}/attachments`, { method: "POST", body: uploadData });
      const uploadResult = await response.json() as { error?: string };
      return response.ok ? null : uploadResult.error ?? "Document upload failed.";
    } catch (failure) {
      return failure instanceof Error ? failure.message : "Document upload failed.";
    }
  }

  return <div className="finance-workspace">
    <form className="finance-filterbar" method="get" action="/finance">
      <label>{t("Branch")}<select name="branchId" defaultValue={selectedBranchId}><option value="">{t("All accessible branches")}</option>{branches.map((branch) => <option value={branch.id} key={branch.id}>{branch.name}</option>)}</select></label>
      <label>{t("Reporting period")}<select name="period" defaultValue={period}><option value="month">{t("This month")}</option><option value="quarter">{t("This quarter")}</option><option value="year">{t("This year")}</option><option value="custom">{t("Custom range")}</option><option value="all">{t("All dates")}</option></select></label>
      <label>{t("From")}<input name="dateFrom" type="date" defaultValue={dateFrom}/></label>
      <label>{t("To")}<input name="dateTo" type="date" defaultValue={dateTo}/></label>
      <button className="primary-button action-button" type="submit">{t("Apply filters")}</button>
    </form>
    {filterNotice && <p className="notice" role="status">{t(filterNotice)}</p>}
    <div className="finance-summary-grid">{cards.map(({ title, value, icon: Icon, tone }) => <article className={`finance-metric ${tone}`} key={title}><span className="finance-metric-icon"><Icon size={17}/></span><span className="finance-metric-title">{title}</span><strong>{money(value)}</strong><small>{["Customer receivables", "Supplier payables", "Open cash register balances"].map(t).includes(title) ? t("Current balances · selected branch scope") : periodLabel}</small></article>)}</div>
    {metrics.pendingCostSales > 0 && <p className="notice" role="status"><strong>{metrics.pendingCostSales} {t("sales with pending supplier costs")}</strong> {t("Their revenue and cost are excluded from the simplified operating result until the invoice costs are recorded.")}</p>}
    <section className="finance-flow-strip"><div><span>{t("Recorded cash inflows · selected period")}</span><strong>{money(metrics.cashInflows)}</strong></div><div><span>{t("Recorded cash outflows · selected period")}</span><strong>{money(metrics.cashOutflows)}</strong></div><p>{t("Cash flow uses recorded register movements and bank transactions. Opening floats are excluded. This is not a forecast.")}</p></section>
    <section className={`finance-flow-strip finance-forecast-strip ${Number(metrics.projectedLiquidity) < 0 ? "shortage-warning" : ""}`}><div><span>{t("Expected incoming · next 30 days, including overdue")}</span><strong>{money(metrics.forecastInflows)}</strong></div><div><span>{t("Expected supplier payments · next 30 days, including overdue")}</span><strong>{money(metrics.forecastOutflows)}</strong></div><div><span>{t("Expected recurring expenses · next 30 days")}</span><strong>{money(metrics.forecastRecurringExpenses)}</strong></div><div><span>{t("Projected liquidity · if scheduled amounts settle")}</span><strong>{money(metrics.projectedLiquidity)}</strong></div><p>{Number(metrics.projectedLiquidity) < 0 && <strong>{t("Potential cash shortage")}. </strong>}{t("Forecast only: based on due-date receivables and payables, recurring schedules, current open cash, and base-currency bank balances attributable to the selected scope. Organization-wide accounts are included only in the all-branches view. Overdue recurring schedules contribute one catch-up draft. This is not actual cash or a guarantee of collection.")}</p></section>
    <section className={`finance-accounting-status ${metrics.accountingMissingJournals ? "needs-attention" : ""}`}><strong>{t("Accounting integration")}</strong><span>{metrics.accountingMissingJournals} {t("paid finance entries without a journal")} · {metrics.accountingDraftJournals} {t("finance journal drafts awaiting review")}</span><p>{t("Payments with available account mappings and an open fiscal period create a balanced draft journal. Drafts are not posted automatically; review them in Accounting. Missing journals may indicate a closed period or unconfigured chart of accounts.")}</p></section>
    <p className="finance-result-note">{t("Simplified operating result formula")}: {t("sales revenue − cost of goods sold + other income − operating expenses")}. {t("Inventory purchases are shown separately and are not deducted again. This is not net profit; taxes and other accounting adjustments may be excluded.")}</p>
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
      setBusy(true);
      setMessage("");
      const documents = fields.getAll("files").filter((file): file is File => file instanceof File && file.size > 0);
      void createFinanceEntryAction({
        branchId: String(fields.get("branchId")), type: form === "income" ? "INCOME" : "EXPENSE",
        category: String(fields.get("category")), description: String(fields.get("description")),
        amount: String(fields.get("amount")), method: String(fields.get("method")),
        reference: String(fields.get("reference") ?? ""), incurredAt: String(fields.get("incurredAt")),
      }).then(async (result) => {
        setError(Boolean(result.error));
        if (result.error || !result.entryId) {
          setMessage(result.error ?? "Could not save the financial entry.");
          return;
        }
        if (documents.length) {
          const uploadError = await uploadDocuments(result.entryId, documents);
          if (uploadError) {
            setError(true);
            setMessage(`${result.success} The entry was saved, but document upload failed: ${uploadError}`);
          } else {
            setMessage(`${result.success} ${documents.length} supporting document${documents.length === 1 ? "" : "s"} attached.`);
          }
        } else {
          setMessage(result.success ?? "Financial entry saved.");
        }
        setForm("");
        router.refresh();
      }).catch((failure: unknown) => {
        setError(true);
        setMessage(failure instanceof Error ? failure.message : "The financial entry could not be saved.");
      }).finally(() => setBusy(false));
    }}><h3>{form === "income" ? "Record operational income" : "Record expense"}</h3>
      <label>Branch<SearchableSelect ariaLabel="Branch" name="branchId" required defaultValue={selectedBranch} options={branches.map((branch) => ({ value: branch.id, label: branch.name }))}/></label>
      <label>Category<SearchableSelect ariaLabel="Category" name="category" defaultValue="Other" options={[{ value: "Other", label: "Other" }, ...(form === "income" ? ["Service", "Other income", "Recovery"] : ["Rent", "Electricity", "Water", "Payroll", "Transport", "Marketing", "Maintenance", "Other"]).map((category) => ({ value: category, label: category }))]}/></label>
      <label>Amount ({currencyCode})<input name="amount" type="number" min="0.01" step="0.01" required/></label>
      <label>Payment method<SearchableSelect ariaLabel="Payment method" name="method" defaultValue="CASH" options={["CASH", "CARD", "BANK_TRANSFER", "DIGITAL", "OTHER"].map((method) => ({ value: method, label: method.replaceAll("_", " ") }))}/></label>
      <label className="wide-field">Description<input name="description" required minLength={3}/></label>
      <label>Document reference<input name="reference" placeholder="Receipt / invoice number"/></label>
      <label>Date<input name="incurredAt" type="date" defaultValue={new Date().toISOString().slice(0, 10)} required/></label>
      <label className="wide-field">Supporting documents<input name="files" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp" multiple/></label>
      <div className="wide-field finance-form-actions"><button type="button" className="secondary-button" onClick={() => setForm("")}>Cancel</button><button className="primary-button action-button" disabled={busy}>{busy ? "Saving..." : "Save financial record"}</button></div>
    </form> : null}
    {form === "drawer" && <form className="management-form finance-entry-form" onSubmit={(event) => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      void run(openCashSessionAction, { branchId: String(fields.get("branchId")), registerName: String(fields.get("registerName")), openingBalance: String(fields.get("openingBalance")), notes: String(fields.get("notes") ?? "") });
    }}><h3>Open branch cash drawer</h3><label>Branch<SearchableSelect ariaLabel="Branch" name="branchId" required value={selectedBranch} options={branches.map((branch) => ({ value: branch.id, label: branch.name }))} onChange={setSelectedBranch}/></label><label>Register name<input name="registerName" minLength={2} maxLength={80} defaultValue="Main" required/></label><label>Opening float ({currencyCode})<input name="openingBalance" type="number" min="0" step="0.01" required/></label><label className="wide-field">Notes<input name="notes" placeholder="Opening notes"/></label><div className="wide-field finance-form-actions"><button type="button" className="secondary-button" onClick={() => setForm("")}>Cancel</button><button className="primary-button action-button" disabled={busy}>Open drawer</button></div></form>}
    <section className="finance-cash-section">
      <div className="management-section-heading"><div><span className="eyebrow">CASH MANAGEMENT</span><h2>Cash drawers & reconciliation</h2></div><span>{activeSessions.length} open</span></div>
      <div className="cash-session-grid">{sessions.map((session) => <article className={`cash-session-card ${session.status.toLowerCase()}`} key={session.id}>
        <div className="cash-session-head"><div className="cash-icon"><Banknote size={17}/></div><div><strong>{session.branch} · {session.registerName}</strong><span>{session.status.replaceAll("_", " ")} · opened by {session.openedBy}</span></div><small>{new Date(session.openedAt).toLocaleString()}</small></div>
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
        {session.status === "CLOSED" && <button className="text-button cash-close-print-button" onClick={() => printCashReport(session.id)}>{t("Print closing report")}</button>}
      </article>)}</div>
      {!sessions.length && <div className="empty-inline">No cash drawers have been opened.</div>}
    </section>
    <div className={`cash-close-print ${printSessionId ? "active" : ""}`}>{sessions.filter((session) => session.id === printSessionId).map((session) => <article key={session.id}>
      <h1>LOQMAN OPTIQUE · Cash closing report</h1><p>{session.branch} · {session.registerName} · {new Date(session.openedAt).toLocaleString()}</p>
      <div className="cash-close-print-summary"><span>Opening balance<strong>{money(session.openingBalance)}</strong></span><span>Expected balance<strong>{money(session.expectedBalance ?? "0")}</strong></span><span>Counted balance<strong>{money(session.countedBalance ?? "0")}</strong></span><span>Variance<strong>{money(session.difference ?? "0")}</strong></span></div>
      <h2>Cash movements</h2><table><thead><tr><th>Date</th><th>Type</th><th>Description / reference</th><th>Amount</th></tr></thead><tbody>{session.movements.map((movement) => <tr key={movement.id}><td>{new Date(movement.createdAt).toLocaleString()}</td><td>{movement.type.replaceAll("_", " ")}</td><td>{movement.description || movement.reference || "—"}</td><td>{money(movement.amount)}</td></tr>)}</tbody></table>
      <p>Opened by: {session.openedBy} · Status: {session.status}</p>
    </article>)}</div>
    <section className="finance-record-section">
      <div className="management-section-heading"><div><span className="eyebrow">{t("INTERNAL TRANSFERS")}</span><h2>{t("Cash and bank transfers")}</h2></div><span>{transfers.length} {t("transfers")}</span></div>
      {canManage && <form className="management-form finance-entry-form" onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const sourceType = String(fields.get("sourceType"));
        const destinationType = String(fields.get("destinationType"));
        void run(createFinanceTransferAction, {
          sourceBranchId: String(fields.get("sourceBranchId")),
          destinationBranchId: String(fields.get("destinationBranchId")),
          sourceType,
          sourceId: String(fields.get(sourceType === "CASH_REGISTER" ? "sourceCashSessionId" : "sourceBankAccountId")),
          destinationType,
          destinationId: String(fields.get(destinationType === "CASH_REGISTER" ? "destinationCashSessionId" : "destinationBankAccountId")),
          amount: String(fields.get("amount")),
          currencyCode: String(fields.get("currencyCode")),
          reference: String(fields.get("reference") ?? ""),
          description: String(fields.get("description")),
          occurredAt: String(fields.get("occurredAt")),
        });
      }}>
        <h3>{t("Request internal transfer")}</h3>
        <label>{t("Source branch")}<SearchableSelect ariaLabel="Source branch" name="sourceBranchId" defaultValue={selectedBranch || branches[0]?.id || ""} options={branches.map((branch) => ({ value: branch.id, label: branch.name }))}/></label>
        <label>{t("Source type")}<SearchableSelect ariaLabel="Source type" name="sourceType" defaultValue="CASH_REGISTER" options={[{ value: "CASH_REGISTER", label: t("Cash register") }, { value: "BANK_ACCOUNT", label: t("Bank account") }]}/></label>
        <label>{t("Source cash register")}<SearchableSelect ariaLabel="Source cash register" name="sourceCashSessionId" options={[{ value: "", label: t("Choose a register") }, ...activeSessions.map((session) => ({ value: session.id, label: `${session.branch} · ${session.registerName}` }))]}/></label>
        <label>{t("Source bank account")}<SearchableSelect ariaLabel="Source bank account" name="sourceBankAccountId" options={[{ value: "", label: t("Choose an account") }, ...bankBalances.filter((account) => account.isActive).map((account) => ({ value: account.id, label: `${account.name} · ${account.branch} · ${account.currencyCode}` }))]}/></label>
        <label>{t("Destination branch")}<SearchableSelect ariaLabel="Destination branch" name="destinationBranchId" defaultValue={branches[1]?.id ?? branches[0]?.id ?? ""} options={branches.map((branch) => ({ value: branch.id, label: branch.name }))}/></label>
        <label>{t("Destination type")}<SearchableSelect ariaLabel="Destination type" name="destinationType" defaultValue="BANK_ACCOUNT" options={[{ value: "CASH_REGISTER", label: t("Cash register") }, { value: "BANK_ACCOUNT", label: t("Bank account") }]}/></label>
        <label>{t("Destination cash register")}<SearchableSelect ariaLabel="Destination cash register" name="destinationCashSessionId" options={[{ value: "", label: t("Choose a register") }, ...activeSessions.map((session) => ({ value: session.id, label: `${session.branch} · ${session.registerName}` }))]}/></label>
        <label>{t("Destination bank account")}<SearchableSelect ariaLabel="Destination bank account" name="destinationBankAccountId" options={[{ value: "", label: t("Choose an account") }, ...bankBalances.filter((account) => account.isActive).map((account) => ({ value: account.id, label: `${account.name} · ${account.branch} · ${account.currencyCode}` }))]}/></label>
        <label>{t("Amount")}<input name="amount" type="number" min="0.01" step="0.01" required/></label>
        <label>{t("Currency")}<SearchableSelect ariaLabel="Transfer currency" name="currencyCode" defaultValue={currencyCode} options={[...new Set([currencyCode, ...bankBalances.map((account) => account.currencyCode)])].map((value) => ({ value, label: value }))}/></label>
        <label>{t("Date")}<input name="occurredAt" type="date" defaultValue={new Date().toISOString().slice(0, 10)} required/></label>
        <label>{t("Reference")}<input name="reference" maxLength={100}/></label>
        <label className="wide-field">{t("Description")}<input name="description" minLength={3} maxLength={300} required/></label>
        <div className="wide-field"><button className="primary-button action-button" disabled={busy}>{t("Submit transfer for approval")}</button></div>
      </form>}
      {transfers.length ? <div className="table-wrap"><table className="data-table finance-table"><thead><tr><th>{t("Date")}</th><th>{t("Source")}</th><th>{t("Destination")}</th><th>{t("Amount")}</th><th>{t("Reference")}</th><th>{t("Requested by")}</th><th>{t("Status")}</th><th>{t("Actions")}</th></tr></thead><tbody>{transfers.map((transfer) => <tr key={transfer.id}><td>{new Date(transfer.occurredAt).toLocaleDateString()}</td><td>{transfer.source} · {transfer.sourceBranch}</td><td>{transfer.destination} · {transfer.destinationBranch}</td><td>{new Intl.NumberFormat("en", { minimumFractionDigits: 2 }).format(Number(transfer.amount))} {transfer.currencyCode}</td><td>{transfer.reference ?? transfer.description}</td><td>{transfer.requester}</td><td>{transfer.status.replaceAll("_", " ")}</td><td>{canManage && transfer.status === "APPROVED" && <button className="primary-button action-button" disabled={busy} onClick={() => void run(completeFinanceTransferAction, { transferId: transfer.id })}>{t("Complete transfer")}</button>}</td></tr>)}</tbody></table></div> : <div className="empty-inline">{t("No internal transfers are recorded.")}</div>}
      <p className="helper-text">{t("Transfers require approval. Completion records balanced source and destination movements; transfers are not revenue or expense.")}</p>
    </section>
    <section className="finance-record-section">
      <div className="management-section-heading"><div><span className="eyebrow">{t("RECURRING EXPENSES")}</span><h2>{t("Expense schedules and due drafts")}</h2></div><button className="secondary-button action-button" disabled={busy || !canManage} onClick={() => void runSimple(generateRecurringExpenseDraftsAction)}>{t("Generate due drafts")}</button></div>
      {canManage && <form className="management-form finance-entry-form" onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        void run(createRecurringExpenseAction, {
          branchId: String(fields.get("branchId")), title: String(fields.get("title")),
          category: String(fields.get("category")), description: String(fields.get("description")),
          amount: String(fields.get("amount")), method: String(fields.get("method")),
          interval: String(fields.get("interval")), nextDueAt: String(fields.get("nextDueAt")),
        });
      }}>
        <h3>{t("Create recurring expense schedule")}</h3>
        <label>{t("Branch")}<SearchableSelect ariaLabel="Recurring expense branch" name="branchId" options={branches.map((branch) => ({ value: branch.id, label: branch.name }))}/></label>
        <label>{t("Schedule name")}<input name="title" minLength={2} maxLength={120} required/></label>
        <label>{t("Category")}<input name="category" minLength={2} maxLength={80} required/></label>
        <label>{t("Amount")}<input name="amount" type="number" min="0.01" step="0.01" required/></label>
        <label>{t("Payment method")}<SearchableSelect ariaLabel="Recurring expense method" name="method" defaultValue="CASH" options={["CASH", "CARD", "BANK_TRANSFER", "DIGITAL", "OTHER"].map((method) => ({ value: method, label: method.replaceAll("_", " ") }))}/></label>
        <label>{t("Interval")}<SearchableSelect ariaLabel="Recurring interval" name="interval" defaultValue="MONTHLY" options={["WEEKLY", "MONTHLY", "QUARTERLY", "YEARLY"].map((interval) => ({ value: interval, label: t(interval) }))}/></label>
        <label>{t("Next due date")}<input name="nextDueAt" type="date" defaultValue={new Date().toISOString().slice(0, 10)} required/></label>
        <label className="wide-field">{t("Description")}<input name="description" minLength={3} maxLength={300} required/></label>
        <div className="wide-field"><button className="primary-button action-button" disabled={busy}>{t("Save schedule")}</button></div>
      </form>}
      {recurringExpenses.length ? <div className="table-wrap"><table className="data-table finance-table"><thead><tr><th>{t("Schedule")}</th><th>{t("Branch")}</th><th>{t("Amount")}</th><th>{t("Frequency")}</th><th>{t("Next due")}</th><th>{t("Status")}</th><th>{t("Actions")}</th></tr></thead><tbody>{recurringExpenses.map((schedule) => <tr key={schedule.id}><td><strong>{schedule.title}</strong><small>{schedule.category} · {schedule.description}</small></td><td>{schedule.branch}</td><td>{money(schedule.amount)}</td><td>{t(schedule.interval)}</td><td>{new Date(schedule.nextDueAt).toLocaleDateString()}</td><td>{schedule.isActive ? t("Active") : t("Paused")}</td><td>{canManage && <button className="secondary-button compact" disabled={busy} onClick={() => void run(setRecurringExpenseActiveAction, { scheduleId: schedule.id, isActive: !schedule.isActive })}>{schedule.isActive ? t("Pause") : t("Activate")}</button>}</td></tr>)}</tbody></table></div> : <div className="empty-inline">{t("No recurring expense schedules are configured.")}</div>}
      <p className="helper-text">{t("Generating due drafts never pays them automatically. Each draft follows the configured finance approval workflow.")}</p>
    </section>
    <section className="finance-record-section"><div className="management-section-heading"><div><span className="eyebrow">LEDGER</span><h2>Recent financial records</h2></div><span>{entries.length} records</span></div>
      <div className="table-wrap"><table className="data-table finance-table">
        <thead><tr><th>Date</th><th>Type</th><th>Category / description</th><th>Branch</th><th>Method</th><th>Reference</th><th>Amount</th><th>Status / documents</th><th>Actions</th></tr></thead>
        <tbody>{entries.map((entry) => <tr key={entry.id}>
          <td>{new Date(entry.incurredAt).toLocaleDateString()}</td>
          <td><span className={`finance-type ${entry.type.toLowerCase()}`}>{entry.type}</span></td>
          <td><strong>{entry.category}</strong><small>{entry.description}</small></td>
          <td>{entry.branch}</td><td>{entry.method}</td><td>{entry.reference ?? "—"}</td>
          <td className={entry.type === "INCOME" ? "payment-credit" : ""}>{money(entry.amount)}</td>
          <td><span className={`status ${entry.status === "PAID" ? "active" : entry.status === "PENDING_APPROVAL" ? "pending" : "neutral"}`}>{entry.status.replaceAll("_", " ")}</span>
            {entry.attachments.map((document) => <a className="finance-document-link" href={`/api/finance/attachments/${document.id}`} key={document.id}>{document.originalName}</a>)}
          </td>
          <td>
            {canManage && entry.method !== "LEGACY" && <details className="finance-row-actions"><summary>Attach documents</summary><form className="finance-row-action-form" onSubmit={(event) => {
              event.preventDefault();
              const files = new FormData(event.currentTarget).getAll("files").filter((file): file is File => file instanceof File && file.size > 0);
              if (!files.length) { setError(true); setMessage("Choose at least one supporting document."); return; }
              setBusy(true);
              void uploadDocuments(entry.id, files).then((uploadError) => {
                setError(Boolean(uploadError));
                setMessage(uploadError ?? `${files.length} supporting document${files.length === 1 ? "" : "s"} attached.`);
                if (!uploadError) router.refresh();
              }).finally(() => setBusy(false));
            }}><input name="files" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp" multiple required/><button className="secondary-button action-button" disabled={busy}>Upload documents</button></form></details>}
            {canManage && entry.status === "APPROVED" && <details className="finance-row-actions"><summary>Settle</summary><form className="finance-row-action-form" onSubmit={(event) => {
              event.preventDefault();
              const fields = new FormData(event.currentTarget);
              void run(payFinanceEntryAction, {
                entryId: entry.id, channel: String(fields.get("channel")), cashSessionId: String(fields.get("cashSessionId") ?? ""),
                bankAccountId: String(fields.get("bankAccountId") ?? ""), method: String(fields.get("method")),
                paidAt: String(fields.get("paidAt")),
              });
            }}>
              <SearchableSelect ariaLabel="Payment channel" name="channel" defaultValue="CASH" options={[{ value: "CASH", label: "Cash register" }, { value: "BANK", label: "Bank account" }]}/>
              <SearchableSelect ariaLabel="Payment method" name="method" defaultValue="CASH" options={["CASH", "CARD", "BANK_TRANSFER", "DIGITAL"].map((method) => ({ value: method, label: method.replaceAll("_", " ") }))}/>
              <SearchableSelect ariaLabel="Open cash register" name="cashSessionId" options={[{ value: "", label: "Choose an open register" }, ...activeSessions.filter((session) => session.branchId === entry.branchId).map((session) => ({ value: session.id, label: `${session.branch} · ${session.openedBy}` }))]}/>
              <SearchableSelect ariaLabel="Bank account" name="bankAccountId" options={[{ value: "", label: "Choose an active base-currency account" }, ...bankBalances.filter((account) => account.isActive && account.currencyCode === currencyCode && (account.branchId === null || account.branchId === entry.branchId)).map((account) => ({ value: account.id, label: `${account.name} · ${account.branch}` }))]}/>
              <input name="paidAt" type="date" defaultValue={new Date().toISOString().slice(0, 10)} required/>
              <button className="primary-button action-button" disabled={busy}>Record payment</button>
            </form></details>}
            {canManage && ["PENDING_APPROVAL", "APPROVED"].includes(entry.status) && <details className="finance-row-actions"><summary>Cancel</summary><form className="finance-row-action-form" onSubmit={(event) => {
              event.preventDefault();
              const fields = new FormData(event.currentTarget);
              void run(cancelFinanceEntryAction, { entryId: entry.id, reason: String(fields.get("reason")) });
            }}><input name="reason" minLength={5} maxLength={500} placeholder="Reason for cancellation" required/><button className="danger-button compact" disabled={busy}>Confirm cancellation</button></form></details>}
          </td>
        </tr>)}</tbody>
      </table></div>
    </section>
    <section className="finance-record-section"><div className="management-section-heading"><div><span className="eyebrow">{t("BANK ACCOUNTS")}</span><h2>{t("Recorded bank balances")}</h2></div><span>{bankBalances.length} {t("accounts")}</span></div>
      {bankBalances.length ? <div className="table-wrap"><table className="data-table finance-table"><thead><tr><th>{t("Account")}</th><th>{t("Branch")}</th><th>{t("Currency")}</th><th>{t("Recorded balance")}</th></tr></thead><tbody>{bankBalances.map((account) => <tr key={account.id}><td><strong>{account.name}</strong><small>{account.bankName ?? ""}</small></td><td>{account.branch}</td><td>{account.currencyCode}</td><td>{new Intl.NumberFormat("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(account.balance))} {account.currencyCode}</td></tr>)}</tbody></table></div> : <div className="empty-inline">{t("Configure bank accounts and opening balances to see recorded balances.")}</div>}
      <p className="helper-text">{t("These balances are opening balances plus recorded bank transactions. Reconcile them with your bank statements.")}</p>
    </section>
    <section className="finance-record-section">
      <div className="management-section-heading"><div><span className="eyebrow">{t("BANK RECONCILIATION")}</span><h2>{t("Statement lines and unmatched transactions")}</h2></div><span>{statementLines.filter((line) => line.status === "UNMATCHED").length} {t("unmatched")}</span></div>
      {canManageBankAccounts && <form className="management-form finance-entry-form" onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const file = fields.get("statementFile");
        if (!(file instanceof File) || file.size === 0) {
          setError(true);
          setMessage(t("Choose a CSV statement file."));
          return;
        }
        const upload = new FormData();
        upload.set("bankAccountId", String(fields.get("bankAccountId")));
        upload.set("file", file);
        setBusy(true);
        setError(false);
        setMessage("");
        void fetch("/api/finance/bank-statements/import", { method: "POST", body: upload }).then(async (response) => {
          const result = await response.json() as { error?: string; importedCount?: number };
          if (!response.ok) throw new Error(result.error ?? t("Statement import failed."));
          setMessage(`${result.importedCount ?? 0} ${t("statement rows imported. Duplicate files are blocked.")}`);
          router.refresh();
        }).catch((failure: unknown) => {
          setError(true);
          setMessage(failure instanceof Error ? failure.message : t("Statement import failed."));
        }).finally(() => setBusy(false));
      }}>
        <h3><Upload size={16}/> {t("Import bank statement CSV")}</h3>
        <label>{t("Bank account")}<SearchableSelect ariaLabel="CSV bank account" name="bankAccountId" options={bankBalances.filter((account) => account.isActive).map((account) => ({ value: account.id, label: `${account.name} · ${account.branch} · ${account.currencyCode}` }))}/></label>
        <label className="wide-field">{t("CSV file")}<input name="statementFile" type="file" accept=".csv,text/csv" required/></label>
        <p className="helper-text wide-field">{t("Required columns: date, amount, description. Reference is optional. Supports comma, semicolon, or tab separators; UTF-8 only; up to 5 MB and 5,000 rows. Re-importing the same file for an account is blocked.")}</p>
        <div className="wide-field"><button className="primary-button action-button" disabled={busy}>{t("Import and validate CSV")}</button></div>
      </form>}
      {canManageBankAccounts && <form className="management-form finance-entry-form" onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        void run(createBankStatementLineAction, {
          bankAccountId: String(fields.get("bankAccountId")), occurredAt: String(fields.get("occurredAt")),
          amount: String(fields.get("amount")), reference: String(fields.get("reference") ?? ""),
          description: String(fields.get("description")),
        });
      }}>
        <h3>{t("Add bank statement line")}</h3>
        <label>{t("Bank account")}<SearchableSelect ariaLabel="Statement bank account" name="bankAccountId" options={bankBalances.filter((account) => account.isActive).map((account) => ({ value: account.id, label: `${account.name} · ${account.branch} · ${account.currencyCode}` }))}/></label>
        <label>{t("Date")}<input name="occurredAt" type="date" defaultValue={new Date().toISOString().slice(0, 10)} required/></label>
        <label>{t("Signed amount")}<input name="amount" type="number" step="0.01" required/></label>
        <label>{t("Reference")}<input name="reference" maxLength={100}/></label>
        <label className="wide-field">{t("Description")}<input name="description" minLength={3} maxLength={300} required/></label>
        <div className="wide-field"><button className="primary-button action-button" disabled={busy}>{t("Add statement line")}</button></div>
      </form>}
      {statementLines.length ? <div className="table-wrap"><table className="data-table finance-table"><thead><tr><th>{t("Date")}</th><th>{t("Account")}</th><th>{t("Amount")}</th><th>{t("Reference / description")}</th><th>{t("Status")}</th><th>{t("Match")}</th></tr></thead><tbody>{statementLines.map((line) => <tr key={line.id}><td>{new Date(line.occurredAt).toLocaleDateString()}</td><td>{line.account} · {line.currencyCode}</td><td>{new Intl.NumberFormat("en", { minimumFractionDigits: 2 }).format(Number(line.amount))} {line.currencyCode}</td><td>{line.reference ?? line.description}</td><td>{line.status}</td><td>{canManageBankAccounts && line.status === "UNMATCHED" && line.candidates.length > 0 ? <form className="finance-inline-match" onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        void run(reconcileBankStatementLineAction, { lineId: line.id, bankTransactionId: String(fields.get("bankTransactionId")) });
      }}><SearchableSelect ariaLabel="Matching bank transaction" name="bankTransactionId" options={line.candidates.map((candidate) => ({ value: candidate.id, label: candidate.label }))}/><button className="secondary-button action-button" disabled={busy}>{t("Match")}</button></form> : line.status === "UNMATCHED" ? t("No exact matching transaction yet") : "—"}</td></tr>)}</tbody></table></div> : <div className="empty-inline">{t("No bank statement lines have been added.")}</div>}
      <p className="helper-text">{t("Import CSV statements or add individual lines manually. Matching requires the same bank account, calendar date, and signed amount; unmatched transactions remain visible for investigation.")}</p>
      <details className="cash-movement-history"><summary>{t("Recorded bank transactions without a statement match")} · {unmatchedTransactions.length}</summary>{unmatchedTransactions.map((transaction) => <div key={transaction.id}><span>{new Date(transaction.date).toLocaleDateString()} · {bankBalances.find((account) => account.id === transaction.accountId)?.name ?? t("Bank account")} · {transaction.reference ?? transaction.description}</span><strong>{new Intl.NumberFormat("en", { minimumFractionDigits: 2 }).format(Number(transaction.amount))} {bankBalances.find((account) => account.id === transaction.accountId)?.currencyCode ?? ""}</strong></div>)}</details>
    </section>
    <section className="finance-record-section"><div className="management-section-heading"><div><span className="eyebrow">{t("CUSTOMER RECEIVABLES")}</span><h2>{t("Outstanding customer invoices")}</h2></div><span>{receivables.length} {t("invoices")}</span></div>
      {receivables.length ? <div className="table-wrap"><table className="data-table finance-table"><thead><tr><th>{t("Invoice")}</th><th>{t("Customer")}</th><th>{t("Branch")}</th><th>{t("Due date")}</th><th>{t("Total")}</th><th>{t("Outstanding balance")}</th></tr></thead><tbody>{receivables.map((invoice) => <tr key={invoice.id}><td><Link className="invoice-number-link" href={`/invoices/${invoice.id}`}>{invoice.number}</Link></td><td>{invoice.customer}</td><td>{invoice.branch}</td><td>{invoice.dueAt ? new Date(invoice.dueAt).toLocaleDateString() : "—"}{invoice.dueAt && invoice.dueAt.slice(0, 10) < new Date().toISOString().slice(0, 10) && <small className="text-warning">{t("Overdue")}</small>}</td><td>{money(invoice.total)}</td><td>{money(invoice.balance)}</td></tr>)}</tbody></table></div> : <div className="empty-inline">{t("No outstanding customer invoices.")}</div>}
    </section>
    <section className="finance-record-section"><div className="management-section-heading"><div><span className="eyebrow">{t("SUPPLIER PAYABLES")}</span><h2>{t("Outstanding supplier invoices")}</h2></div><span>{payables.length} {t("invoices")}</span></div>
      {payables.length ? <div className="table-wrap"><table className="data-table finance-table"><thead><tr><th>{t("Supplier invoice")}</th><th>{t("Supplier")}</th><th>{t("Branch")}</th><th>{t("Due date")}</th><th>{t("Total")}</th><th>{t("Paid")}</th><th>{t("Outstanding balance")}</th></tr></thead><tbody>{payables.map((invoice) => <tr key={invoice.id}><td>{invoice.number}</td><td>{invoice.supplier}</td><td>{invoice.branch}</td><td>{invoice.dueAt ? new Date(invoice.dueAt).toLocaleDateString() : "—"}{invoice.dueAt && invoice.dueAt.slice(0, 10) < new Date().toISOString().slice(0, 10) && <small className="text-warning">{t("Overdue")}</small>}</td><td>{new Intl.NumberFormat("en", { minimumFractionDigits: 2 }).format(Number(invoice.total))} {invoice.currencyCode}</td><td>{new Intl.NumberFormat("en", { minimumFractionDigits: 2 }).format(Number(invoice.paid))} {invoice.currencyCode}</td><td>{new Intl.NumberFormat("en", { minimumFractionDigits: 2 }).format(Number(invoice.balance))} {invoice.currencyCode}</td></tr>)}</tbody></table></div> : <div className="empty-inline">{t("No outstanding supplier invoices.")}</div>}
    </section>
  </div>;
}
