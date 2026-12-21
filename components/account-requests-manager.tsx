"use client";

import { useState } from "react";
import { Check, Copy, SearchCheck, ShieldAlert, X } from "lucide-react";
import { reviewAccountRequestAction } from "@/app/actions";
import { SearchableSelect } from "@/components/searchable-select";

type RequestRow = {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  requestedPosition: string;
  reason: string;
  status: string;
  createdAt: string;
  reviewedAt: string | null;
  reviewedByName: string | null;
  reviewerNote: string | null;
  applicantResponse: string | null;
  requestedBranch: { id: string; name: string; city: string } | null;
  assignedBranch: { id: string; name: string; city: string } | null;
  assignedRole: { id: string; name: string } | null;
};
type RoleOption = { id: string; name: string };
type BranchOption = { id: string; name: string; city: string };
const openStatuses = ["PENDING", "UNDER_REVIEW", "NEEDS_INFORMATION"];
const statusNames: Record<string, string> = {
  PENDING: "Pending", UNDER_REVIEW: "Under review", NEEDS_INFORMATION: "More information required",
  APPROVED: "Approved", REJECTED: "Rejected", EXPIRED: "Expired",
};

export function AccountRequestsManager({
  requests, roles, branches,
}: {
  requests: RequestRow[];
  roles: RoleOption[];
  branches: BranchOption[];
}) {
  const [activationUrl, setActivationUrl] = useState("");
  const [responseUrl, setResponseUrl] = useState("");
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const [busyId, setBusyId] = useState("");
  const [roleIds, setRoleIds] = useState<Record<string, string>>({});
  const [branchIds, setBranchIds] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});

  async function review(request: RequestRow, action: "start_review" | "request_information" | "approve" | "reject" | "expire") {
    if (action === "expire" && !window.confirm(`Expire ${request.fullName}'s account request?`)) return;
    setBusyId(request.id);
    setMessage("");
    try {
      const result = await reviewAccountRequestAction({
        requestId: request.id,
        action,
        roleId: roleIds[request.id] ?? request.assignedRole?.id,
        branchId: branchIds[request.id] ?? request.requestedBranch?.id,
        note: notes[request.id] ?? "",
      });
      setFailed(Boolean(result.error));
      setMessage(result.error ?? result.success ?? "");
      if (result.activationUrl) setActivationUrl(result.activationUrl);
      if (result.responseUrl) setResponseUrl(result.responseUrl);
    } catch (error) {
      setFailed(true);
      setMessage(error instanceof Error ? error.message : "Could not update the account request.");
    } finally {
      setBusyId("");
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(activationUrl);
      setMessage("Activation link copied.");
      setFailed(false);
    } catch (error) {
      setFailed(true);
      setMessage(error instanceof Error ? error.message : "Could not copy the activation link.");
    }
  }

  return <div>
    {message && <div className={`notice ${failed ? "notice-error" : ""}`} role={failed ? "alert" : "status"}>{message}</div>}
    {activationUrl && <div className="activation-box"><div><strong>One-time activation link</strong><p>It expires in 48 hours. Copy it now and deliver it through your approved channel.</p><code>{activationUrl}</code></div><button className="secondary-button action-button" onClick={() => void copyLink()}><Copy size={14}/>Copy</button></div>}
    {responseUrl && <div className="activation-box"><div><strong>One-time information response link</strong><p>It expires in 48 hours. Share it securely with the applicant.</p><code>{responseUrl}</code></div><button className="secondary-button action-button" onClick={async () => {
      try { await navigator.clipboard.writeText(responseUrl); setMessage("Response link copied."); setFailed(false); }
      catch (error) { setFailed(true); setMessage(error instanceof Error ? error.message : "Could not copy the response link."); }
    }}><Copy size={14}/>Copy</button></div>}
    {!requests.length && <div className="empty-state">No account requests have been submitted.</div>}
    <div className="request-list">{requests.map((request) => {
      const isOpen = openStatuses.includes(request.status);
      const branchId = branchIds[request.id] ?? request.assignedBranch?.id ?? request.requestedBranch?.id ?? "";
      return <article className="request-card" key={request.id}>
        <div className="request-title"><div><h3>{request.fullName}</h3><span>{request.email} · {request.phone}</span><small>Request ID {request.id}</small></div><span className={`status ${request.status === "APPROVED" ? "active" : ["REJECTED", "EXPIRED"].includes(request.status) ? "neutral" : "pending"}`}>{statusNames[request.status] ?? request.status}</span></div>
        <div className="request-meta"><span><b>Requested position</b>{request.requestedPosition}</span><span><b>Requested branch</b>{request.requestedBranch ? `${request.requestedBranch.name}, ${request.requestedBranch.city}` : "Not selected"}</span><span><b>Submitted</b>{new Date(request.createdAt).toLocaleString()}</span></div>
        <p className="request-reason">{request.reason}</p>
        {(request.reviewerNote || request.reviewedAt) && <div className="request-review-meta">
          {request.reviewerNote && <p><strong>Review note:</strong> {request.reviewerNote}</p>}
          <small>{request.reviewedByName ? `Reviewed by ${request.reviewedByName}` : "Reviewed"}{request.reviewedAt ? ` · ${new Date(request.reviewedAt).toLocaleString()}` : ""}</small>
        </div>}
        {request.applicantResponse && <div className="request-review-meta"><p><strong>Applicant response:</strong> {request.applicantResponse}</p></div>}
        {request.status === "APPROVED" && <div className="request-review-meta"><small>Assigned role: {request.assignedRole?.name ?? "Unknown"} · Branch: {request.assignedBranch ? `${request.assignedBranch.name}, ${request.assignedBranch.city}` : "Unknown"}</small></div>}
        {isOpen && <div className="request-review-controls">
          <label className="role-select">Assign role<SearchableSelect ariaLabel={`Role for ${request.fullName}`} placeholder="Choose role before approving" searchPlaceholder="Search roles" value={roleIds[request.id] ?? request.assignedRole?.id ?? ""} options={roles.map((role) => ({ value: role.id, label: role.name }))} onChange={(roleId) => setRoleIds((current) => ({ ...current, [request.id]: roleId }))}/></label>
          <label className="role-select">Branch scope<SearchableSelect ariaLabel={`Branch for ${request.fullName}`} placeholder="Choose a branch" searchPlaceholder="Search branches" value={branchId} options={branches.map((branch) => ({ value: branch.id, label: `${branch.name} — ${branch.city}` }))} onChange={(value) => setBranchIds((current) => ({ ...current, [request.id]: value }))}/></label>
          <label className="request-review-note">Review note<textarea maxLength={2000} value={notes[request.id] ?? ""} onChange={(event) => setNotes((current) => ({ ...current, [request.id]: event.target.value }))} placeholder="Record decision context or required follow-up"/></label>
          <div className="request-actions">
            {request.status === "PENDING" && <button className="secondary-button action-button" disabled={busyId === request.id} onClick={() => void review(request, "start_review")}><SearchCheck size={14}/>Start review</button>}
            <button className="secondary-button action-button" disabled={busyId === request.id} onClick={() => void review(request, "request_information")}><ShieldAlert size={14}/>Request information</button>
            <button className="secondary-button action-button reject-button" disabled={busyId === request.id} onClick={() => void review(request, "reject")}><X size={14}/>Reject</button>
            <button className="secondary-button action-button" disabled={busyId === request.id} onClick={() => void review(request, "expire")}>Expire</button>
            <button className="primary-button action-button" disabled={busyId === request.id} onClick={() => void review(request, "approve")}><Check size={14}/>{busyId === request.id ? "Processing..." : "Approve & invite"}</button>
          </div>
        </div>}
      </article>;
    })}</div>
  </div>;
}
