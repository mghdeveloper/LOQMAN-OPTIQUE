"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight, FileText, Search, Truck, UserRound, WalletCards, X } from "lucide-react";
import { getSupplierStatementAction, recordSupplierPaymentAction } from "@/app/advanced-operations-actions";
import { SearchableSelect } from "@/components/searchable-select";

type SupplierCard = {
  id: string;
  name: string;
  legalName: string | null;
  countryCode: string;
  city: string | null;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  currencyCode: string;
  paymentTermsDays: number | null;
  leadTimeDays: number | null;
  balance: string;
  status: string;
  qualityRating: number | null;
  deliveryRating: number | null;
  priceRating: number | null;
  purchaseTotal: string;
  orderCount: number;
  openOrders: number;
  lastPurchase: string | null;
};
type InvoiceOption = { id: string; supplierId: string; branchId: string; number: string; total: string; paidAmount: string; status: string; dueAt: string | null };
type BranchOption = { id: string; name: string };
type BankAccountOption = { id: string; branchId: string | null; name: string; currencyCode: string };
type StatementEntry = { id: string; type: string; reference: string; description: string; amount: string; createdAt: string };

const money = (value: string, currency: string) => `${new Intl.NumberFormat("en", { maximumFractionDigits: 0 }).format(Number(value))} ${currency}`;

export function SupplierDirectory({ suppliers, invoices, branches, bankAccounts, baseCurrencyCode }: { suppliers: SupplierCard[]; invoices: InvoiceOption[]; branches: BranchOption[]; bankAccounts: BankAccountOption[]; baseCurrencyCode: string }) {
  const [query, setQuery] = useState("");
  const [paymentSupplierId, setPaymentSupplierId] = useState("");
  const [invoiceId, setInvoiceId] = useState("");
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("BANK_TRANSFER");
  const [paymentBranchId, setPaymentBranchId] = useState(branches[0]?.id ?? "");
  const [bankAccountId, setBankAccountId] = useState("");
  const [exchangeRate, setExchangeRate] = useState("1");
  const [paymentReference, setPaymentReference] = useState("");
  const [paidAt, setPaidAt] = useState(new Date().toISOString().slice(0, 10));
  const [statementSupplierId, setStatementSupplierId] = useState("");
  const [statementRows, setStatementRows] = useState<StatementEntry[]>([]);
  const [statementOpening, setStatementOpening] = useState("0");
  const [statementCursor, setStatementCursor] = useState("");
  const [statementHasMore, setStatementHasMore] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return needle ? suppliers.filter((supplier) => [supplier.name, supplier.legalName ?? "", supplier.city ?? "", supplier.contactName ?? "", supplier.email ?? ""].some((value) => value.toLocaleLowerCase().includes(needle))) : suppliers;
  }, [query, suppliers]);
  const active = suppliers.filter((supplier) => supplier.status === "ACTIVE").length;
  const selectedSupplier = suppliers.find((supplier) => supplier.id === paymentSupplierId);
  const selectedInvoices = invoices.filter((invoice) => invoice.supplierId === paymentSupplierId && !["PAID", "VOID"].includes(invoice.status));
  const availableBankAccounts = bankAccounts.filter((account) =>
    account.currencyCode === selectedSupplier?.currencyCode && (account.branchId === null || account.branchId === paymentBranchId),
  );

  async function submitPayment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage("");
    try {
      const result = await recordSupplierPaymentAction({ supplierId: paymentSupplierId, invoiceId, amount: paymentAmount, method: paymentMethod, branchId: paymentBranchId, bankAccountId, exchangeRate, reference: paymentReference, paidAt });
      setFailed(Boolean(result.error)); setMessage(result.error ?? result.success ?? "");
      if (result.success) { setPaymentSupplierId(""); setPaymentAmount(""); setPaymentReference(""); router.refresh(); }
    } finally { setBusy(false); }
  }

  async function loadStatement(supplierId: string, beforeEntryId?: string, append = false) {
    setBusy(true); setMessage("");
    try {
      const result = await getSupplierStatementAction({ supplierId, ...(beforeEntryId ? { beforeEntryId } : {}) });
      if (result.error) { setFailed(true); setMessage(result.error); return; }
      const entries = result.entries;
      const openingBalance = result.openingBalance;
      if (!entries || openingBalance === undefined) return;
      setFailed(false);
      setStatementRows((current) => append ? [...entries, ...current] : entries);
      setStatementOpening(openingBalance);
      setStatementCursor(result.nextCursor ?? "");
      setStatementHasMore(result.hasMore ?? false);
    } finally { setBusy(false); }
  }
  return <div className="supplier-directory">
    <div className="branch-summary"><div><strong>{suppliers.length}</strong><span>supplier records in scope</span></div><div><strong>{active}</strong><span>active suppliers</span></div><div><strong>{suppliers.reduce((sum, supplier) => sum + supplier.openOrders, 0)}</strong><span>orders awaiting completion</span></div></div>
    <label className="table-search branch-search"><Search size={15}/><input aria-label="Search suppliers" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search supplier, city, contact or email"/></label>
    {!filtered.length ? <div className="empty-state">No suppliers match the current search.</div> : <div className="supplier-grid">{filtered.map((supplier) => {
      const ratings = [supplier.qualityRating, supplier.deliveryRating, supplier.priceRating].filter((rating): rating is number => rating !== null);
      const average = ratings.length ? (ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length).toFixed(1) : null;
      return <article className={`supplier-card ${supplier.status !== "ACTIVE" ? "archived" : ""}`} key={supplier.id}>
        <div className="supplier-card-head"><span className="supplier-mark"><Truck size={17}/></span><span className={`status ${supplier.status === "ACTIVE" ? "active" : "neutral"}`}>{supplier.status}</span></div>
        <h3>{supplier.name}</h3><div className="supplier-legal">{supplier.legalName ?? supplier.countryCode}{supplier.city ? ` · ${supplier.city}` : ""}</div>
        <div className="supplier-contact"><UserRound size={14}/><strong>{supplier.contactName ?? "Primary contact not set"}</strong><span>{supplier.phone ?? supplier.email ?? "No contact details"}</span></div>
        <div className="supplier-stats"><div><span>RECORDED BALANCE</span><strong>{money(supplier.balance, supplier.currencyCode)}</strong></div><div><span>ORDER VOLUME · MAD</span><strong>{money(supplier.purchaseTotal, "MAD")}</strong></div><div><span>OPEN ORDERS</span><strong>{supplier.openOrders}</strong></div></div>
        <div className="supplier-meta"><span>{supplier.paymentTermsDays === null ? "Payment terms not set" : `${supplier.paymentTermsDays}-day terms`}</span><span>{supplier.leadTimeDays === null ? "Lead time not set" : `${supplier.leadTimeDays}-day lead time`}</span><span>{supplier.orderCount} total orders</span></div>
        {!!invoices.filter((invoice) => invoice.supplierId === supplier.id).length && <div className="supplier-invoice-list"><strong>Recorded invoices</strong>{invoices.filter((invoice) => invoice.supplierId === supplier.id).slice(0, 4).map((invoice) => <div key={invoice.id}><span>{invoice.number}{invoice.dueAt ? ` · due ${new Date(invoice.dueAt).toLocaleDateString()}` : ""}</span><span>{money(invoice.paidAmount, supplier.currencyCode)} / {money(invoice.total, supplier.currencyCode)} paid</span><b>{invoice.status.replaceAll("_", " ")}</b></div>)}</div>}
        <div className="supplier-bottom">{supplier.email && <a href={`mailto:${supplier.email}`}>{supplier.email}</a>}{supplier.website && <a href={supplier.website} target="_blank" rel="noreferrer">Website <ArrowUpRight size={12}/></a>}{average && <span className="supplier-rating">Score {average}/5</span>}{supplier.lastPurchase && <small>Last order {new Date(supplier.lastPurchase).toLocaleDateString()}</small>}</div>
        <div className="purchase-actions">
          <button type="button" className="secondary-button action-button" onClick={() => { setStatementSupplierId(supplier.id); setStatementRows([]); setStatementCursor(""); void loadStatement(supplier.id); }}><FileText size={14}/>Account statement</button>
          <button type="button" className="secondary-button action-button" disabled={Number(supplier.balance) <= 0} onClick={() => { setPaymentSupplierId(supplier.id); setInvoiceId(""); setPaymentAmount(""); setPaymentMethod("BANK_TRANSFER"); setBankAccountId(""); setExchangeRate("1"); }}><WalletCards size={14}/>Record payment</button>
        </div>
      </article>;
    })}</div>}
    {message && <p className={failed ? "form-error" : "form-success"} role={failed ? "alert" : "status"}>{message}</p>}
    {!!paymentSupplierId && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setPaymentSupplierId(""); }}>
      <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="supplier-payment-title">
        <div className="modal-head"><div><h2 id="supplier-payment-title">Record supplier payment</h2><p>{selectedSupplier?.name} · outstanding balance {selectedSupplier ? money(selectedSupplier.balance, selectedSupplier.currencyCode) : ""}</p></div><button className="icon-button" aria-label="Close dialog" onClick={() => setPaymentSupplierId("")}><X size={17}/></button></div>
      {message && <p className={failed ? "form-error" : "form-success"} role={failed ? "alert" : "status"}>{message}</p>}
        <form onSubmit={submitPayment}><div className="modal-fields">
          <div className="field"><label htmlFor="payment-invoice">Apply to invoice</label><SearchableSelect ariaLabel="Apply to invoice" searchPlaceholder="Search invoices" value={invoiceId} options={[{ value: "", label: "Unallocated account payment" }, ...selectedInvoices.map((invoice) => ({ value: invoice.id, label: `${invoice.number} · due ${money(String(Number(invoice.total) - Number(invoice.paidAmount)), selectedSupplier?.currencyCode ?? baseCurrencyCode)}` }))]} onChange={(value) => { setInvoiceId(value); const invoice = invoices.find((item) => item.id === value); if (invoice) { setPaymentBranchId(invoice.branchId); setBankAccountId(""); } }}/></div>
          <div className="field"><label htmlFor="payment-branch">Branch</label><SearchableSelect ariaLabel="Payment branch" value={paymentBranchId} options={branches.map((branch) => ({ value: branch.id, label: branch.name }))} onChange={(value) => { setPaymentBranchId(value); setBankAccountId(""); }}/></div>
          <div className="field"><label htmlFor="payment-amount">Amount</label><input id="payment-amount" type="number" min="0.01" step="0.01" value={paymentAmount} onChange={(event) => setPaymentAmount(event.target.value)} required/></div>
          <div className="field"><label htmlFor="payment-method">Method</label><SearchableSelect ariaLabel="Payment method" value={paymentMethod} options={[{ value: "BANK_TRANSFER", label: "Bank transfer" }, { value: "CASH", label: "Cash" }, { value: "CARD", label: "Card" }, { value: "CHEQUE", label: "Cheque" }]} onChange={(value) => { setPaymentMethod(value); if (value === "CASH") setBankAccountId(""); }}/></div>
          {paymentMethod !== "CASH" && <div className="field"><label htmlFor="payment-bank-account">Bank account</label><SearchableSelect ariaLabel="Supplier payment bank account" value={bankAccountId} options={[{ value: "", label: "Choose account" }, ...availableBankAccounts.map((account) => ({ value: account.id, label: `${account.name} · ${account.currencyCode}` }))]} onChange={setBankAccountId}/></div>}
          {selectedSupplier?.currencyCode !== baseCurrencyCode && <div className="field"><label htmlFor="payment-exchange-rate">Base-currency exchange rate</label><input id="payment-exchange-rate" type="number" min="0.00000001" step="0.00000001" value={exchangeRate} onChange={(event) => setExchangeRate(event.target.value)} required/><small>Base currency amount = payment amount × rate.</small></div>}
          <div className="field"><label htmlFor="payment-reference">Reference</label><input id="payment-reference" value={paymentReference} onChange={(event) => setPaymentReference(event.target.value)} maxLength={100}/></div>
          <div className="field"><label htmlFor="payment-date">Payment date</label><input id="payment-date" type="date" value={paidAt} onChange={(event) => setPaidAt(event.target.value)} required/></div>
        </div><div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setPaymentSupplierId("")}>Cancel</button><button type="submit" className="primary-button" disabled={busy}>{busy ? "Saving..." : "Record payment"}</button></div></form>
      </section>
    </div>}
    {!!statementSupplierId && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setStatementSupplierId(""); }}>
      <section className="modal-card statement-modal" role="dialog" aria-modal="true" aria-labelledby="supplier-statement-title">
        <div className="modal-head"><div><h2 id="supplier-statement-title">{suppliers.find((supplier) => supplier.id === statementSupplierId)?.name} statement</h2><p>Opening balance for this page: {money(statementOpening, suppliers.find((supplier) => supplier.id === statementSupplierId)?.currencyCode ?? "MAD")}</p></div><button className="icon-button" aria-label="Close dialog" onClick={() => setStatementSupplierId("")}><X size={17}/></button></div>
        {message && <p className={failed ? "form-error" : "form-success"} role={failed ? "alert" : "status"}>{message}</p>}
        <div className="statement-table"><div className="statement-row statement-header"><b>Date</b><b>Reference / details</b><b>Debit / credit</b><b>Balance</b></div>
          {(() => { let running = Number(statementOpening); return statementRows.map((entry) => { running += Number(entry.amount); return <div className="statement-row" key={entry.id}><span>{new Date(entry.createdAt).toLocaleDateString()}</span><span><b>{entry.reference}</b><small>{entry.description}</small></span><strong className={Number(entry.amount) < 0 ? "payment-credit" : ""}>{money(entry.amount, suppliers.find((supplier) => supplier.id === statementSupplierId)?.currencyCode ?? "MAD")}</strong><strong>{money(String(running), suppliers.find((supplier) => supplier.id === statementSupplierId)?.currencyCode ?? "MAD")}</strong></div>; }); })()}
          {!statementRows.length && !busy && <div className="empty-state">No ledger activity is recorded for this supplier.</div>}
        </div>
        {statementHasMore && statementCursor && <div className="modal-actions"><button type="button" className="secondary-button" disabled={busy} onClick={() => void loadStatement(statementSupplierId, statementCursor, true)}>{busy ? "Loading..." : "Load older entries"}</button></div>}
      </section>
    </div>}
  </div>;
}
