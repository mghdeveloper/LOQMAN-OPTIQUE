"use client";

import { useState } from "react";
import { Check, Copy, SearchCheck, ShieldAlert, X } from "lucide-react";
import { reviewAccountRequestAction } from "@/app/actions";
import { SearchableSelect } from "@/components/searchable-select";
import { useI18n, LocalizedText } from "@/components/language-provider";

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
  linkedUser: {
    status: string;
    activationPending: boolean;
    activationExpiresAt: string | null;
    passwordSetupPending: boolean;
    passwordSetupExpiresAt: string | null;
  } | null;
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
  const { t } = useI18n();
  const [activationUrl, setActivationUrl] = useState("");
  const [passwordSetupUrl, setPasswordSetupUrl] = useState("");
  const [responseUrl, setResponseUrl] = useState("");
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const [busyId, setBusyId] = useState("");
  const [roleIds, setRoleIds] = useState<Record<string, string>>({});
  const [branchIds, setBranchIds] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});

  async function review(
    request: RequestRow,
    action: "start_review" | "request_information" | "approve" | "reject" | "expire" | "resend_activation" | "resend_password_setup",
    activationMode?: "invite" | "activate_directly",
  ) {
    if (action === "expire" && !window.confirm(t("Expire this account request?"))) return;
    if (action === "approve") {
      if (!(roleIds[request.id] ?? request.assignedRole?.id)) {
        setFailed(true);
        setMessage(t("Choose a role before approving the request."));
        return;
      }
      if (!(branchIds[request.id] ?? request.assignedBranch?.id ?? request.requestedBranch?.id)) {
        setFailed(true);
        setMessage(t("Choose a branch before approving the request."));
        return;
      }
    }
    if (action === "approve" && activationMode === "activate_directly" &&
        !window.confirm(t("This activates the account now and creates a one-time password setup link. Continue?"))) return;
    setBusyId(request.id);
    setMessage("");
    setActivationUrl("");
    setPasswordSetupUrl("");
    setResponseUrl("");
    try {
      const result = await reviewAccountRequestAction({
        requestId: request.id,
        action,
        roleId: roleIds[request.id] ?? request.assignedRole?.id,
        branchId: branchIds[request.id] ?? request.assignedBranch?.id ?? request.requestedBranch?.id,
        note: notes[request.id] ?? "",
        activationMode,
      });
      setFailed(Boolean(result.error));
      setMessage(result.error ?? result.success ?? "");
      if ("activationUrl" in result && result.activationUrl) setActivationUrl(result.activationUrl);
      if ("passwordSetupUrl" in result && result.passwordSetupUrl) setPasswordSetupUrl(result.passwordSetupUrl);
      if ("responseUrl" in result && result.responseUrl) setResponseUrl(result.responseUrl);
    } catch (error) {
      setFailed(true);
      setMessage(error instanceof Error ? error.message : "Could not update the account request.");
    } finally {
      setBusyId("");
    }
  }

  async function copyLink(url: string, successMessage: string) {
    try {
      await navigator.clipboard.writeText(url);
      setMessage(successMessage);
      setFailed(false);
    } catch (error) {
      setFailed(true);
      setMessage(error instanceof Error ? error.message : "Could not copy the activation link.");
    }
  }

  const openRequests = requests.filter((request) => openStatuses.includes(request.status));
  const awaitingAccessRequests = requests.filter((request) => request.status === "APPROVED" && (request.linkedUser?.activationPending || request.linkedUser?.passwordSetupPending));
  const otherRequests = requests.filter((request) => !openStatuses.includes(request.status) && !awaitingAccessRequests.includes(request));
  const renderRequestCard = (request: RequestRow, canReview: boolean) => {
    const branchId = branchIds[request.id] ?? request.assignedBranch?.id ?? request.requestedBranch?.id ?? "";
    const isAwaitingActivation = request.linkedUser?.activationPending ?? false;
    const isAwaitingPassword = request.linkedUser?.passwordSetupPending ?? false;
    const expiresAt = isAwaitingActivation
      ? request.linkedUser?.activationExpiresAt
      : request.linkedUser?.passwordSetupExpiresAt;
    return <article className="request-card" key={request.id}>
      <div className="request-title"><div><h3>{request.fullName}</h3><span>{request.email} · {request.phone}</span><small>{t("Request ID")} {request.id}</small></div><span className={`status ${request.status === "APPROVED" ? "active" : ["REJECTED", "EXPIRED"].includes(request.status) ? "neutral" : "pending"}`}>{t(statusNames[request.status] ?? request.status)}</span></div>
      <div className="request-meta"><span><b>{t("Requested position")}</b>{request.requestedPosition || t("Not provided")}</span><span><b>{t("Requested branch")}</b>{request.requestedBranch ? `${request.requestedBranch.name}, ${request.requestedBranch.city}` : t("Not specified")}</span><span><b>{t("Submitted")}</b>{new Date(request.createdAt).toLocaleString()}</span></div>
      {request.reason && <p className="request-reason">{request.reason}</p>}
      {(request.reviewerNote || request.reviewedAt) && <div className="request-review-meta">
        {request.reviewerNote && <p><strong>{t("Review note")}:</strong> {request.reviewerNote}</p>}
        <small>{request.reviewedByName ? `${t("Reviewed by")} ${request.reviewedByName}` : t("Reviewed")}{request.reviewedAt ? ` · ${new Date(request.reviewedAt).toLocaleString()}` : ""}</small>
      </div>}
      {request.applicantResponse && <div className="request-review-meta"><p><strong>{t("Applicant response")}:</strong> {request.applicantResponse}</p></div>}
      {request.status === "APPROVED" && <div className="request-review-meta"><small>{t("Assigned role")}: {request.assignedRole?.name ?? t("Unknown")} · {t("Branch")}: {request.assignedBranch ? `${request.assignedBranch.name}, ${request.assignedBranch.city}` : t("Unknown")}</small></div>}
      {isAwaitingActivation && <div className="request-review-meta">
        <strong>{t("Approved — waiting for employee activation")}</strong>
        <small>{t("Activation link expires")}: {expiresAt ? new Date(expiresAt).toLocaleString() : t("No activation link issued yet")}</small>
        <button className="secondary-button action-button" disabled={busyId === request.id} onClick={() => void review(request, "resend_activation")}><Copy size={14}/>{t("Create or resend activation link")}</button>
      </div>}
      {isAwaitingPassword && <div className="request-review-meta">
        <strong>{t("Approved and active — password setup is pending")}</strong>
        <small>{t("Password setup link expires")}: {expiresAt ? new Date(expiresAt).toLocaleString() : t("No password setup link issued yet")}</small>
        <button className="secondary-button action-button" disabled={busyId === request.id} onClick={() => void review(request, "resend_password_setup")}><Copy size={14}/>{t("Create or resend password setup link")}</button>
      </div>}
      {request.status === "APPROVED" && !request.linkedUser && <p className="request-review-meta">{t("No linked user account was found. Ask an administrator to review this request.")}</p>}
      {canReview && <div className="request-review-controls">
        <label className="role-select">{t("Assign role")}<SearchableSelect ariaLabel={`${t("Role for")} ${request.fullName}`} placeholder={t("Choose role before approving")} searchPlaceholder={t("Search roles")} value={roleIds[request.id] ?? request.assignedRole?.id ?? ""} options={roles.map((role) => ({ value: role.id, label: role.name }))} onChange={(roleId) => setRoleIds((current) => ({ ...current, [request.id]: roleId }))} required/></label>
        <label className="role-select">{t("Branch scope")}<SearchableSelect ariaLabel={`${t("Branch for")} ${request.fullName}`} placeholder={t("Choose a branch")} searchPlaceholder={t("Search branches")} value={branchId} options={branches.map((branch) => ({ value: branch.id, label: `${branch.name} — ${branch.city}` }))} onChange={(value) => setBranchIds((current) => ({ ...current, [request.id]: value }))} required/></label>
        <label className="request-review-note">{t("Review note (optional)")}<textarea maxLength={2000} value={notes[request.id] ?? ""} onChange={(event) => setNotes((current) => ({ ...current, [request.id]: event.target.value }))} placeholder={t("Record decision context or required follow-up")}/></label>
        <div className="request-actions">
          {request.status === "PENDING" && <button className="secondary-button action-button" disabled={busyId === request.id} onClick={() => void review(request, "start_review")}><SearchCheck size={14}/>{t("Start review")}</button>}
          <button className="secondary-button action-button" disabled={busyId === request.id} onClick={() => void review(request, "request_information")}><ShieldAlert size={14}/>{t("Request information")}</button>
          <button className="secondary-button action-button reject-button" disabled={busyId === request.id} onClick={() => void review(request, "reject")}><X size={14}/>{t("Reject")}</button>
          <button className="secondary-button action-button" disabled={busyId === request.id} onClick={() => void review(request, "expire")}>{t("Expire")}</button>
          <button className="primary-button action-button" disabled={busyId === request.id} onClick={() => void review(request, "approve", "invite")}><Check size={14}/>{t("Approve & send activation link")}</button>
          <button className="primary-button action-button" disabled={busyId === request.id} onClick={() => void review(request, "approve", "activate_directly")}><Check size={14}/>{t("Approve & activate directly")}</button>
        </div>
      </div>}
    </article>;
  };

  return <div>
    {message && <div className={`notice ${failed ? "notice-error" : ""}`} role={failed ? "alert" : "status"}>{t(message)}</div>}
    {activationUrl && <div className="activation-box"><div><strong>{t("One-time activation link")}</strong><p>{t("This link expires in 48 hours. Copy it and deliver it through your approved channel.")}</p><code>{activationUrl}</code></div><button className="secondary-button action-button" onClick={() => void copyLink(activationUrl, "Activation link copied.")}><Copy size={14}/>{t("Copy")}</button></div>}
    {passwordSetupUrl && <div className="activation-box"><div><strong>{t("One-time password setup link")}</strong><p>{t("The account is active. This link lets the employee set their password and expires in one hour.")}</p><code>{passwordSetupUrl}</code></div><button className="secondary-button action-button" onClick={() => void copyLink(passwordSetupUrl, "Password setup link copied.")}><Copy size={14}/>{t("Copy")}</button></div>}
    {responseUrl && <div className="activation-box"><div><strong>{t("One-time information response link")}</strong><p>{t("It expires in 48 hours. Share it securely with the applicant.")}</p><code>{responseUrl}</code></div><button className="secondary-button action-button" onClick={() => void copyLink(responseUrl, "Response link copied.")}><Copy size={14}/>{t("Copy")}</button></div>}
    <section className="account-request-group">
      <h2><LocalizedText>Requests requiring review</LocalizedText></h2>
      {openRequests.length ? <div className="request-list">{openRequests.map((request) => renderRequestCard(request, true))}</div> : <div className="empty-state">{t("No requests need review.")}</div>}
    </section>
    <section className="account-request-group">
      <h2><LocalizedText>Approved — waiting for activation or password setup</LocalizedText></h2>
      <p>{t("These requests stay here until the employee activates the account or sets the initial password. Reissue a secure link if it expires.")}</p>
      {awaitingAccessRequests.length ? <div className="request-list">{awaitingAccessRequests.map((request) => renderRequestCard(request, false))}</div> : <div className="empty-state">{t("No approved accounts are waiting for activation.")}</div>}
    </section>
    <section className="account-request-group">
      <h2><LocalizedText>Other requests</LocalizedText></h2>
      {otherRequests.length ? <div className="request-list">{otherRequests.map((request) => renderRequestCard(request, false))}</div> : <div className="empty-state">{t("No closed requests.")}</div>}
    </section>
  </div>;
}
