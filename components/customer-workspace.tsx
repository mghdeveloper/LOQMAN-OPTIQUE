"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Activity, FileText, Heart, Pencil, Plus, Printer, Search, ShieldCheck, UserRound, X } from "lucide-react";
import {
  addCustomerTimelineEventAction,
  createInsuranceClaimRequestAction,
  mergeCustomerRecordsAction,
  updateCustomerProfileAction,
  updateInsuranceClaimRequestAction,
} from "@/app/optical-sales-actions";
import { SearchableSelect } from "@/components/searchable-select";
import { useI18n } from "@/components/language-provider";
import { InsuranceStatusControl } from "@/components/insurance-status-control";

type TimelineEntry = { id: string; type: string; title: string; description: string | null; createdAt: string };
type SaleOption = { id: string; number: string; createdAt: string; total: string; branch: string };
type Claim = {
  id: string;
  number: string;
  insurerName: string;
  policyNumber: string | null;
  memberNumber: string | null;
  status: "REQUESTED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
  claimReference: string | null;
  notes: string | null;
  createdAt: string;
  sale: { number: string; total: string; createdAt: string; branch: string; items: { description: string; quantity: number; total: string }[] } | null;
  opticalOrder: { id: string; number: string; total: string; paidAmount: string; createdAt: string; branch: string; items: { description: string; quantity: number; total: string }[] } | null;
};
type Customer = {
  id: string;
  customerNumber: string;
  fullName: string;
  phone: string;
  email: string | null;
  address: string | null;
  countryCode: string;
  city: string | null;
  dateOfBirth: string | null;
  preferredLanguage: string;
  notes: string | null;
  createdAt: string;
  registeredBranch: string | null;
  assignedEmployee: string | null;
  saleCount: number;
  purchaseTotal: string;
  paidTotal: string;
  averageInvoice: string;
  outstanding: string;
  lastPurchase: string | null;
  returnCount: number;
  loyaltyPoints: number;
  timeline: TimelineEntry[];
  sales: SaleOption[];
  claims: Claim[];
};

const money = (value: string | number) => `${new Intl.NumberFormat("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value))} MAD`;
const dateLabel = (value: string | null) => value ? new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(new Date(value)) : "—";

export function CustomerWorkspace({
  customers,
  insuranceCompanies,
  canEdit,
  canViewInsuranceRequests,
  canCreateInsuranceRequests,
  canManageInsuranceRequests,
}: {
  customers: Customer[];
  insuranceCompanies: string[];
  canEdit: boolean;
  canViewInsuranceRequests: boolean;
  canCreateInsuranceRequests: boolean;
  canManageInsuranceRequests: boolean;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [insuranceFor, setInsuranceFor] = useState("");
  const [insurerChoice, setInsurerChoice] = useState("");
  const [newInsurerName, setNewInsurerName] = useState("");
  const [addingInsurer, setAddingInsurer] = useState(false);
  const [noteFor, setNoteFor] = useState("");
  const [mergeFor, setMergeFor] = useState("");
  const [printClaim, setPrintClaim] = useState("");
  const router = useRouter();
  const filtered = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    return customers.filter((customer) => !term || [customer.fullName, customer.customerNumber, customer.phone, customer.email ?? ""].some((value) => value.toLocaleLowerCase().includes(term)));
  }, [customers, query]);
  async function submit<T extends object>(action: (values: T) => Promise<{ error?: string; success?: string }>, values: T) {
    setBusy(true);
    setMessage("");
    try {
      const result = await action(values);
      setError(Boolean(result.error));
      setMessage(result.error ?? result.success ?? "Saved.");
      if (!result.error) {
        router.refresh();
        return true;
      }
      return false;
    } finally {
      setBusy(false);
    }
  }
  function toggleInsuranceRequest(customerId: string) {
    setInsuranceFor(insuranceFor === customerId ? "" : customerId);
    setInsurerChoice("");
    setNewInsurerName("");
    setAddingInsurer(false);
  }

  return (
    <div className="customer-workspace">
      <div className="customer-overview-bar">
        <div className="customer-search"><Search size={17}/><input aria-label="Search customers" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search name, phone, email or customer number"/></div>
        <span className="customer-result-count">{filtered.length} customers</span>
      </div>
      <div className="customer-card-grid">
        {filtered.map((customer) => (
          <article className={`customer-card ${selectedId === customer.id ? "is-selected" : ""}`} key={customer.id}>
            <div className="customer-card-head">
              <div className="customer-avatar"><UserRound size={20}/></div>
              <div className="customer-identity"><span className="eyebrow">{customer.customerNumber}</span><h2>{customer.fullName}</h2><p>{customer.phone}{customer.email ? ` · ${customer.email}` : ""}</p></div>
              <button className="icon-button" aria-label={`View ${customer.fullName}`} onClick={() => { setSelectedId(selectedId === customer.id ? "" : customer.id); setEditing(false); setMessage(""); }}><Activity size={17}/></button>
            </div>
            <div className="customer-kpis">
              <div><span>Purchases</span><strong>{customer.saleCount}</strong></div>
              <div><span>Lifetime value</span><strong>{money(customer.purchaseTotal)}</strong></div>
              <div><span>Paid</span><strong>{money(customer.paidTotal)}</strong></div>
              <div><span>Outstanding</span><strong className={Number(customer.outstanding) > 0 ? "text-warning" : ""}>{money(customer.outstanding)}</strong></div>
            </div>
            <div className="customer-card-foot"><span>Last visit · {dateLabel(customer.lastPurchase)}</span><button className="text-button" onClick={() => { setSelectedId(selectedId === customer.id ? "" : customer.id); setEditing(false); }}>Customer profile</button></div>
            {selectedId === customer.id && <section className="customer-profile">
              <div className="customer-profile-title"><div><span className="eyebrow">CUSTOMER PROFILE</span><h3>History & account</h3></div>{canEdit && <button className="secondary-button action-button" onClick={() => setEditing(!editing)}><Pencil size={14}/>{editing ? "Close editor" : "Edit profile"}</button>}</div>
              {editing && canEdit ? <form className="customer-profile-form" onSubmit={async (event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                const text = (name: string) => String(form.get(name) ?? "");
                const saved = await submit(updateCustomerProfileAction, {
                  customerId: text("customerId"),
                  fullName: text("fullName"),
                  phone: text("phone"),
                  email: text("email"),
                  address: text("address"),
                  countryCode: text("countryCode"),
                  city: text("city"),
                  dateOfBirth: text("dateOfBirth"),
                  preferredLanguage: text("preferredLanguage"),
                  notes: text("notes"),
                });
                if (saved) setEditing(false);
              }}>
                <input type="hidden" name="customerId" value={customer.id}/>
                <label>Full name<input name="fullName" required defaultValue={customer.fullName}/></label>
                <label>Phone<input name="phone" required defaultValue={customer.phone}/></label>
                <label>Email<input name="email" type="email" defaultValue={customer.email ?? ""}/></label>
                <label>Address<input name="address" defaultValue={customer.address ?? ""}/></label>
                <label>City<input name="city" defaultValue={customer.city ?? ""}/></label>
                <label>Country code<input name="countryCode" required maxLength={2} defaultValue={customer.countryCode}/></label>
                <label>Date of birth<input name="dateOfBirth" type="date" defaultValue={customer.dateOfBirth?.slice(0, 10) ?? ""}/></label>
                <label>Preferred language<input name="preferredLanguage" required defaultValue={customer.preferredLanguage}/></label>
                <label className="span-two">Internal notes<textarea name="notes" rows={2} defaultValue={customer.notes ?? ""}/></label>
                <div className="span-two form-actions"><button type="submit" className="primary-button action-button" disabled={busy}>{busy ? "Saving..." : "Save profile"}</button></div>
              </form> : <div className="customer-detail-grid">
                <div><span>Address</span><strong>{[customer.address, customer.city, customer.countryCode].filter(Boolean).join(", ") || "Not recorded"}</strong></div>
                <div><span>Registered at</span><strong>{customer.registeredBranch ?? "Not assigned"}</strong></div>
                <div><span>Account owner</span><strong>{customer.assignedEmployee ?? "Not assigned"}</strong></div>
                <div><span>Birth date</span><strong>{dateLabel(customer.dateOfBirth)}</strong></div>
                <div><span>Returns</span><strong>{customer.returnCount}</strong></div>
                <div><span>Average invoice</span><strong>{money(customer.averageInvoice)}</strong></div>
                <div><span>Loyalty</span><strong>{customer.loyaltyPoints} points</strong></div>
              </div>}
              <div className="customer-section-head"><h4><Activity size={15}/>Timeline</h4>{canEdit && <button className="text-button" onClick={() => setNoteFor(noteFor === customer.id ? "" : customer.id)}>Add note</button>}</div>
              {noteFor === customer.id && <form className="customer-note-form" onSubmit={async (event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                const saved = await submit(addCustomerTimelineEventAction, { customerId: customer.id, type: String(form.get("type") ?? "NOTE") as "NOTE" | "COMPLAINT" | "MAINTENANCE" | "REMINDER", title: String(form.get("title") ?? ""), description: String(form.get("description") ?? "") });
                if (saved) setNoteFor("");
              }}>
                <SearchableSelect ariaLabel="Timeline event type" name="type" defaultValue="NOTE" options={[{ value: "NOTE", label: "Internal note" }, { value: "COMPLAINT", label: "Complaint" }, { value: "MAINTENANCE", label: "Maintenance" }, { value: "REMINDER", label: "Reminder" }]}/>
                <input name="title" required placeholder="Short title"/>
                <textarea name="description" rows={2} placeholder="Details (optional)"/>
                <button className="primary-button action-button" disabled={busy}>{busy ? "Saving..." : "Save timeline event"}</button>
              </form>}
              <div className="customer-timeline">{customer.timeline.length ? customer.timeline.map((event) => <div className="timeline-entry" key={event.id}><span className="timeline-dot"/><div><div className="timeline-entry-head"><strong>{event.title}</strong><time>{new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(new Date(event.createdAt))}</time></div>{event.description && <p>{event.description}</p>}<span className="timeline-type">{event.type.replaceAll("_", " ")}</span></div></div>) : <p className="empty-inline">No events recorded yet.</p>}</div>
              {(canViewInsuranceRequests || canCreateInsuranceRequests) && <>
              <div className="customer-section-head"><h4><ShieldCheck size={15}/>Insurance paperwork</h4>{canCreateInsuranceRequests && <button className="text-button" onClick={() => toggleInsuranceRequest(customer.id)}>New request</button>}</div>
              {canCreateInsuranceRequests && insuranceFor === customer.id && <form className="customer-note-form" onSubmit={async (event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                const saved = await submit(createInsuranceClaimRequestAction, {
                  customerId: customer.id,
                  saleId: String(form.get("saleId") ?? ""),
                  insurerName: (addingInsurer ? newInsurerName : insurerChoice).trim(),
                  policyNumber: String(form.get("policyNumber") ?? ""),
                  memberNumber: String(form.get("memberNumber") ?? ""),
                  notes: String(form.get("notes") ?? ""),
                });
                if (saved) {
                  setInsuranceFor("");
                  setInsurerChoice("");
                  setNewInsurerName("");
                  setAddingInsurer(false);
                }
              }}>
                <label>Related invoice<SearchableSelect ariaLabel="Related invoice" searchPlaceholder="Search invoices" name="saleId" required placeholder="Select a customer sale" options={customer.sales.map((sale) => ({ value: sale.id, label: `${sale.number} · ${dateLabel(sale.createdAt)} · ${money(sale.total)}` }))}/></label>
                <div className="insurance-company-field">
                  <SearchableSelect
                    ariaLabel={t("Insurance company")}
                    placeholder="Select insurance company"
                    searchPlaceholder="Search insurance companies"
                    value={insurerChoice}
                    required={!addingInsurer}
                    options={insuranceCompanies.map((company) => ({ value: company, label: company }))}
                    onChange={setInsurerChoice}
                  />
                  <button type="button" className="text-button" onClick={() => {
                    setInsurerChoice("");
                    setNewInsurerName("");
                    setAddingInsurer(!addingInsurer);
                  }}>
                    {addingInsurer ? t("Use existing company") : <><Plus size={14}/>{t("Add new company")}</>}
                  </button>
                </div>
                {addingInsurer && <label>{t("New insurance company")}<input value={newInsurerName} onChange={(event) => setNewInsurerName(event.target.value)} required minLength={2} maxLength={160} placeholder={t("Enter insurance company name")}/></label>}
                <label>Policy number<input name="policyNumber" placeholder="Optional"/></label>
                <label>Member number<input name="memberNumber" placeholder="Optional"/></label>
                <label>Request notes<textarea name="notes" rows={2} placeholder="Customer provided their insurer&apos;s paper form"/></label>
                <p className="helper-text">This tracks the request and prints a claim summary; the customer attaches their own insurer form.</p>
                <button className="primary-button action-button" disabled={busy || customer.sales.length === 0}>{busy ? "Saving..." : "Record paperwork request"}</button>
              </form>}
              {canViewInsuranceRequests && customer.claims.map((claim) => <div className="insurance-request-card" key={claim.id}>
                <div><strong>{claim.number}</strong><span>{claim.insurerName} · {claim.status.replaceAll("_", " ")}</span></div>
                <div className="inline-actions"><button className="secondary-button action-button" onClick={() => setPrintClaim(claim.id)}><FileText size={14}/>Claim summary</button>{canManageInsuranceRequests && !["COMPLETED", "CANCELLED"].includes(claim.status) && <InsuranceStatusControl claim={claim} onSave={async (status, reference, notes) => {
                  const saved = await submit(updateInsuranceClaimRequestAction, { requestId: claim.id, status, claimReference: reference, notes });
                  return saved;
                }}/>}</div>
                {printClaim === claim.id && <div className="insurance-print-controls"><p>Print the claim summary and attach it to the customer&apos;s insurer form.</p><button className="primary-button action-button" onClick={() => window.print()}><Printer size={15}/>Print claim summary</button><button className="icon-button" onClick={() => setPrintClaim("")} aria-label="Close print summary"><X size={15}/></button></div>}
                {printClaim === claim.id && <section className="insurance-claim-print active">
                  <h1>LOQMAN OPTIQUE · INSURANCE CLAIM SUMMARY</h1><p>Customer-provided insurer form attachment</p><hr/>
                  <div><strong>Customer</strong><span>{customer.fullName} · {customer.customerNumber}</span></div><div><strong>Phone</strong><span>{customer.phone}</span></div>
                  <div><strong>Insurer</strong><span>{claim.insurerName}</span></div><div><strong>Policy / member</strong><span>{claim.policyNumber || "—"} / {claim.memberNumber || "—"}</span></div>
                  <div><strong>Request / reference</strong><span>{claim.number} / {claim.claimReference || "Pending"}</span></div>
                  {(claim.sale || claim.opticalOrder) && <>
                    <div><strong>{claim.sale ? "Invoice / date" : "Optical order / date"}</strong><span>{claim.sale?.number ?? claim.opticalOrder?.number} / {dateLabel(claim.sale?.createdAt ?? claim.opticalOrder?.createdAt ?? null)}</span></div>
                    <div><strong>Branch</strong><span>{claim.sale?.branch ?? claim.opticalOrder?.branch}</span></div>
                    <h2>{claim.sale ? "Invoice summary" : "Optical order summary"}</h2>
                    <table><thead><tr><th>Item</th><th>Qty</th><th>Amount</th></tr></thead><tbody>{(claim.sale?.items ?? claim.opticalOrder?.items ?? []).map((item, index) => <tr key={`${claim.id}-${index}`}><td>{item.description}</td><td>{item.quantity}</td><td>{money(item.total)}</td></tr>)}</tbody></table>
                    <div className="insurance-total"><strong>{claim.sale ? "Invoice total" : "Optical order total"}</strong><strong>{money(claim.sale?.total ?? claim.opticalOrder?.total ?? 0)}</strong></div>
                  </>}
                  <p className="insurance-disclaimer">This is a transaction summary only and does not certify medical necessity, diagnosis, or insurer reimbursement. Attach the original customer-provided claim form.</p>
                  <div className="insurance-signatures"><span>Customer signature: _______________________</span><span>LOQMAN OPTIQUE stamp: _______________________</span></div>
                </section>}
              </div>)}
              </>}
              {canEdit && <div className="customer-section-head customer-merge"><h4><Heart size={15}/>Duplicate record?</h4><SearchableSelect ariaLabel="Duplicate customer" searchPlaceholder="Search customers to merge" value={mergeFor} placeholder="Select duplicate customer" options={customers.filter((other) => other.id !== customer.id).map((other) => ({ value: other.id, label: `${other.customerNumber} · ${other.fullName}`, keywords: other.phone }))} onChange={setMergeFor}/><button className="secondary-button action-button" disabled={!mergeFor || busy} onClick={async () => {
                if (!mergeFor || !window.confirm("Merge this duplicate into the open customer? History will be reassigned and the duplicate deactivated.")) return;
                const saved = await submit(mergeCustomerRecordsAction, { targetCustomerId: customer.id, duplicateCustomerId: mergeFor });
                if (saved) setMergeFor("");
              }}>Merge duplicate</button></div>}
              {message && <p className={error ? "form-error" : "form-success"} role={error ? "alert" : "status"}>{message}</p>}
            </section>}
          </article>
        ))}
      </div>
      {filtered.length === 0 && <div className="empty-inline">No customers match your search.</div>}
    </div>
  );
}

