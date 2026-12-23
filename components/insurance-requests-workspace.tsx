"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, FileText, Search, ShieldCheck } from "lucide-react";
import { updateInsuranceClaimRequestAction } from "@/app/optical-sales-actions";
import { useRouter } from "next/navigation";
import { LocalizedText, useI18n } from "@/components/language-provider";
import { InsuranceStatusControl } from "@/components/insurance-status-control";

type InsuranceRequest = {
  id: string;
  number: string;
  insurerName: string;
  policyNumber: string | null;
  memberNumber: string | null;
  claimReference: string | null;
  status: "REQUESTED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
  notes: string | null;
  requestedAt: string;
  completedAt: string | null;
  branch: string;
  customer: { id: string; customerNumber: string; fullName: string; phone: string; email: string | null };
  sale: { id: string; number: string; total: string; balanceAmount: string; status: string; createdAt: string } | null;
  opticalOrder: { id: string; number: string; total: string; balanceAmount: string; createdAt: string; branch: string } | null;
  createdBy: string;
};

export function InsuranceRequestsWorkspace({ requests, canManage, canViewCustomers, canViewSales }: { requests: InsuranceRequest[]; canManage: boolean; canViewCustomers: boolean; canViewSales: boolean }) {
  const { t, locale } = useI18n();
  const intlLocale = locale === "ar" ? "ar-MA" : locale === "fr" ? "fr-FR" : "en";
  const dateLabel = (value: string) => new Intl.DateTimeFormat(intlLocale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
  const money = (value: string) => new Intl.NumberFormat(intlLocale, { style: "currency", currency: "MAD" }).format(Number(value));
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("PENDING");
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);

  const filtered = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    return requests.filter((request) => {
      const statusMatches = statusFilter === "ALL"
        || (statusFilter === "PENDING" && ["REQUESTED", "IN_PROGRESS"].includes(request.status))
        || request.status === statusFilter;
      const searchMatches = !term || [
        request.number,
        request.insurerName,
        request.policyNumber ?? "",
        request.memberNumber ?? "",
        request.claimReference ?? "",
        request.branch,
        request.customer.fullName,
        request.customer.customerNumber,
        request.customer.phone,
        request.sale?.number ?? request.opticalOrder?.number ?? "",
      ].some((value) => value.toLocaleLowerCase().includes(term));
      return statusMatches && searchMatches;
    });
  }, [query, requests, statusFilter]);

  async function saveStatus(request: InsuranceRequest, status: InsuranceRequest["status"], claimReference: string, notes: string) {
    setBusy(true);
    setMessage("");
    try {
      const result = await updateInsuranceClaimRequestAction({ requestId: request.id, status, claimReference, notes });
      setError(Boolean(result.error));
      setMessage(result.error ? t(result.error) : t("Insurance request updated."));
      if (!result.error) {
        router.refresh();
        return true;
      }
      return false;
    } finally {
      setBusy(false);
    }
  }

  return <div className="insurance-requests-workspace">
    <div className="insurance-requests-toolbar">
      <label className="insurance-requests-search"><Search size={16}/><input aria-label={t("Search insurance requests")} placeholder={t("Search by customer, insurer, policy, claim or invoice")} value={query} onChange={(event) => setQuery(event.target.value)}/></label>
      <label className="insurance-requests-filter"><span><LocalizedText>Request status</LocalizedText></span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
        <option value="PENDING">{t("Pending requests")}</option>
        <option value="REQUESTED">{t("Requested")}</option>
        <option value="IN_PROGRESS">{t("In progress")}</option>
        <option value="COMPLETED">{t("Completed")}</option>
        <option value="CANCELLED">{t("Cancelled")}</option>
        <option value="ALL">{t("All statuses")}</option>
      </select></label>
      <span className="insurance-requests-count">{filtered.length} / {requests.length} <LocalizedText>requests</LocalizedText></span>
    </div>
    {message && <p className={error ? "form-error" : "form-success"} role={error ? "alert" : "status"}>{message}</p>}
    <div className="insurance-request-list">
      {filtered.map((request) => <article className="insurance-request-work-card" key={request.id}>
        <div className="insurance-request-work-head">
          <div className="insurance-request-work-icon"><ShieldCheck size={17}/></div>
          <div className="insurance-request-work-title"><span className="eyebrow">{request.number} · {request.branch}</span><h2>{request.insurerName}</h2><p><LocalizedText>Submitted</LocalizedText> · {dateLabel(request.requestedAt)} · <LocalizedText>by</LocalizedText> {request.createdBy}</p></div>
          <span className={`status-pill status-${request.status.toLowerCase()}`}>{t(request.status === "IN_PROGRESS" ? "In progress" : request.status[0] + request.status.slice(1).toLowerCase())}</span>
        </div>
        <div className="insurance-request-work-details">
          <div><span><LocalizedText>Customer</LocalizedText></span><strong>{request.customer.fullName} · {request.customer.customerNumber}</strong><small>{request.customer.phone}{request.customer.email ? ` · ${request.customer.email}` : ""}</small></div>
          <div><span><LocalizedText>{request.sale ? "Invoice" : "Optical order"}</LocalizedText></span><strong>{request.sale?.number ?? request.opticalOrder?.number ?? "—"}</strong><small>{request.sale ? dateLabel(request.sale.createdAt) : request.opticalOrder ? dateLabel(request.opticalOrder.createdAt) : "—"}</small></div>
          <div><span><LocalizedText>Policy / member</LocalizedText></span><strong>{request.policyNumber || "—"} / {request.memberNumber || "—"}</strong></div>
          <div><span><LocalizedText>Claim reference</LocalizedText></span><strong>{request.claimReference || t("Pending")}</strong></div>
          <div><span><LocalizedText>{request.sale ? "Invoice total / balance" : "Optical order total / balance"}</LocalizedText></span><strong>{money(request.sale?.total ?? request.opticalOrder?.total ?? "0")} / {money(request.sale?.balanceAmount ?? request.opticalOrder?.balanceAmount ?? "0")}</strong></div>
        </div>
        {request.notes && <p className="insurance-request-work-notes">{request.notes}</p>}
        <div className="insurance-request-work-actions">
          {canViewSales && request.sale && <Link className="secondary-button action-button" href={`/invoices/${request.sale.id}`}><FileText size={14}/><LocalizedText>Open invoice</LocalizedText><ArrowUpRight size={13}/></Link>}
          {canViewSales && request.opticalOrder && <Link className="secondary-button action-button" href={`/orders#optical-order-${request.opticalOrder.id}`}><FileText size={14}/><LocalizedText>Open optical order</LocalizedText><ArrowUpRight size={13}/></Link>}
          {canViewCustomers && <Link className="text-button" href="/customers"><LocalizedText>Open customer records</LocalizedText></Link>}
          {canManage && !["COMPLETED", "CANCELLED"].includes(request.status) && <InsuranceStatusControl claim={request} onSave={(status, reference, notes) => saveStatus(request, status, reference, notes)}/>}
          {busy && <span className="helper-text"><LocalizedText>Saving...</LocalizedText></span>}
        </div>
      </article>)}
      {!filtered.length && <div className="empty-state"><LocalizedText>No insurance requests match these filters.</LocalizedText></div>}
    </div>
  </div>;
}
