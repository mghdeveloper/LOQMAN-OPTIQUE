"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowRight, BadgeCheck, Building2, CheckCircle2, Circle, ClipboardCheck, LockKeyhole, Plus, RefreshCw, ShieldCheck, Warehouse, X } from "lucide-react";
import {
  activateBranchAction,
  assignSetupStepAction,
  approveOpeningInventoryAction,
  completeBranchSetupStepAction,
  completeSetupStepAction,
  markBranchPricingApprovedAction,
  reviewBranchActivationAction,
  runBranchTestSaleSimulationAction,
  saveBranchOperationalConfigAction,
  saveOrganizationSetupAction,
  submitBranchForReviewAction,
  transitionBranchLifecycleAction,
  validateBranchAccountingAction,
  validateBranchIntegrationsAction,
} from "@/app/onboarding-actions";
import { openCashSessionAction } from "@/app/management-actions";
import { useI18n } from "@/components/language-provider";
import { SearchableSelect } from "@/components/searchable-select";

type Step = {
  id: string;
  key: string;
  title: string;
  status: string;
  requiredApproval: boolean;
  completedAt: string | null;
  blocker: string | null;
  assignedUser: { id: string; fullName: string } | null;
  completedBy: { fullName: string } | null;
  reviewedBy: { fullName: string } | null;
};

type Branch = {
  id: string;
  name: string;
  code: string;
  city: string;
  status: string;
  onboardingStatus: string;
  cashRegisterName: string;
  cashRegisterActive: boolean;
  paymentMethods: string[];
  invoicePrefix: string;
  taxRate: string;
  steps: Step[];
  blockers: string[];
  users: { id: string; fullName: string }[];
};

type OrganizationStep = {
  id: string;
  key: string;
  title: string;
  status: string;
  requiredApproval: boolean;
  completedAt: string | null;
  blocker: string | null;
  assignedUser: { id: string; fullName: string } | null;
};

type Props = {
  organization: { name: string; code: string; baseCurrencyCode: string; setupMode: boolean };
  organizationSteps: OrganizationStep[];
  organizationUsers: { id: string; fullName: string }[];
  branches: Branch[];
  canReview: boolean;
  canManagePrices: boolean;
  canManageInventory: boolean;
  canManageAccounting: boolean;
  canManageBranches: boolean;
  canManagePayments: boolean;
};

const subscribeHydration = () => () => undefined;

const statusClass: Record<string, string> = {
  COMPLETED: "active",
  ACTIVE: "active",
  APPROVED: "active",
  BLOCKED: "danger",
  PENDING_REVIEW: "pending",
  SETUP_IN_PROGRESS: "pending",
  DRAFT: "neutral",
};

const branchSetupPageByStep: Record<string, string> = {
  warehouse: "/warehouses",
  management_users: "/account-requests",
  suppliers: "/suppliers",
  catalog: "/products",
  pricing: "/products",
  opening_inventory: "/inventory",
  accounting: "/accounting",
  access_control: "/users",
};

export function OnboardingWorkspace({
  organization,
  organizationSteps,
  organizationUsers,
  branches,
  canReview,
  canManagePrices,
  canManageInventory,
  canManageAccounting,
  canManageBranches,
  canManagePayments,
}: Props) {
  const router = useRouter();
  const { locale, t } = useI18n();
  const isHydrated = useSyncExternalStore(subscribeHydration, () => true, () => false);
  const [selectedBranchId, setSelectedBranchId] = useState(branches[0]?.id ?? "");
  const [ownerAssignments, setOwnerAssignments] = useState<Record<string, string>>(() => Object.fromEntries([
    ...organizationSteps.map((step) => [step.id, step.assignedUser?.id ?? ""]),
    ...branches.flatMap((item) => item.steps.map((step) => [step.id, step.assignedUser?.id ?? ""])),
  ]));
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState("");
  const branch = branches.find((candidate) => candidate.id === selectedBranchId);

  function formatValidatedStepSuccess(title: string) {
    const translatedTitle = t(title);
    if (locale === "ar") return `تم التحقق من «${translatedTitle}» بنجاح.`;
    if (locale === "fr") return `L’étape «${translatedTitle}» a été validée.`;
    return `${translatedTitle} validated.`;
  }

  useEffect(() => {
    if (!message) return;
    const timeout = window.setTimeout(() => setMessage(""), 6000);
    return () => window.clearTimeout(timeout);
  }, [message]);

  async function run(
    key: string,
    operation: () => Promise<{ error?: string; success?: string }>,
    validatedStepTitle?: string,
  ) {
    setBusy(key);
    setMessage("");
    try {
      const result = await operation();
      const error = result.error;
      setFailed(Boolean(error));
      const success = result.success
        ? validatedStepTitle ? formatValidatedStepSuccess(validatedStepTitle) : result.success
        : "Saved.";
      setMessage(error ?? success);
      if (!error) router.refresh();
    } finally {
      setBusy("");
    }
  }

  async function saveCompany(formData: FormData) {
    await run("company", () => saveOrganizationSetupAction({
      name: String(formData.get("name") ?? ""),
      code: String(formData.get("code") ?? ""),
      baseCurrencyCode: String(formData.get("currency") ?? ""),
    }));
  }

  async function saveCashConfig(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!branch) return;
    const formData = new FormData(event.currentTarget);
    const paymentMethods = ["CASH", "CARD", "BANK_TRANSFER", "DIGITAL"].filter((method) => formData.get(method) === "on");
    await run("cash", () => saveBranchOperationalConfigAction({
      branchId: branch.id,
      cashRegisterName: String(formData.get("register") ?? ""),
      paymentMethods,
      invoicePrefix: String(formData.get("prefix") ?? ""),
      taxRate: String(formData.get("taxRate") ?? ""),
    }));
  }

  async function openBranchRegister(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!branch?.cashRegisterName) return;
    const formData = new FormData(event.currentTarget);
    await run("open-register", () => openCashSessionAction({
      branchId: branch.id,
      registerName: branch.cashRegisterName,
      openingBalance: String(formData.get("openingBalance") ?? ""),
      notes: String(formData.get("notes") ?? ""),
    }));
  }

  return (
    <div className="workspace onboarding-workspace">
      <div className="page-heading">
        <div>
          <h1>Initial setup & branch activation</h1>
          <p>Resume setup at any time. Each step is persisted, checked against ERP records and audited.</p>
        </div>
        <span className={`status ${organization.setupMode ? "pending" : "active"}`}>
          {organization.setupMode ? "Setup Mode" : "Operational Mode"}
        </span>
      </div>

      {message && typeof document !== "undefined" && createPortal(
        <div className={`onboarding-toast${failed ? " onboarding-toast-error" : ""}`} role={failed ? "alert" : "status"} aria-live={failed ? "assertive" : "polite"}>
          {failed ? <AlertTriangle className="onboarding-toast-icon" size={18}/> : <CheckCircle2 className="onboarding-toast-icon" size={18}/>}
          <span>{t(message)}</span>
          <button type="button" className="onboarding-toast-dismiss" aria-label={t("Close")} onClick={() => setMessage("")}><X size={16}/></button>
        </div>,
        document.body,
      )}

      <section className="panel">
        <div className="panel-head"><div className="panel-title">Company and group</div><Building2 size={17}/></div>
        <form action={saveCompany} className="onboarding-company-form">
          <label>Organization name<input name="name" defaultValue={organization.name} required minLength={2} maxLength={120}/></label>
          <label>Organization code<input name="code" defaultValue={organization.code} required minLength={2} maxLength={32}/></label>
          <label>Base currency<input name="currency" defaultValue={organization.baseCurrencyCode} required minLength={3} maxLength={3}/></label>
          <button className="primary-button action-button" disabled={busy !== ""}><RefreshCw size={14}/>Save company setup</button>
        </form>
      </section>

      <div className="onboarding-layout">
        <section className="panel">
          <div className="panel-head"><div className="panel-title">Organization setup sequence</div><ClipboardCheck size={17}/></div>
          <div className="onboarding-step-list">
            {organizationSteps.map((step, index) => (
              <article className="onboarding-step" key={step.id}>
                <div className="onboarding-step-icon">
                  {step.status === "COMPLETED" ? <CheckCircle2 size={17}/> : step.status === "BLOCKED" ? <AlertTriangle size={17}/> : <Circle size={16}/>}
                </div>
                <div className="onboarding-step-copy">
                  <strong>{index + 1}. {t(step.title)}</strong>
                  <span>{step.blocker ? t(step.blocker) : step.assignedUser ? `${t("Responsible")}: ${step.assignedUser.fullName}` : step.completedAt ? `${t("Completed")} ${new Date(step.completedAt).toLocaleString(isHydrated ? locale : "en", isHydrated ? undefined : { timeZone: "UTC" })}` : step.requiredApproval ? t("Approval required") : t("Pending validation")}</span>
                </div>
                <span className={`status ${statusClass[step.status] ?? "neutral"}`}>{t(step.status.replaceAll("_", " "))}</span>
                <details className="onboarding-assignment">
                  <summary>{t(step.assignedUser ? "Change owner" : "Assign owner")}</summary>
                  <SearchableSelect ariaLabel={t("Setup step owner")} value={ownerAssignments[step.id] ?? step.assignedUser?.id ?? ""} options={[{ value: "", label: t("Unassigned") }, ...organizationUsers.map((candidate) => ({ value: candidate.id, label: candidate.fullName }))]} onChange={(value) => setOwnerAssignments((current) => ({ ...current, [step.id]: value }))}/>
                  <button type="button" className="text-button" disabled={busy !== ""} onClick={() => {
                    const assignedUserId = ownerAssignments[step.id] ?? step.assignedUser?.id ?? "";
                    void run(`owner-${step.id}`, () => assignSetupStepAction(step.id, assignedUserId));
                  }}>Save owner</button>
                </details>
                <button className="secondary-button action-button" disabled={busy !== ""} onClick={() => run(`org-${step.key}`, () => completeSetupStepAction(step.key), step.title)}>
                  Validate
                </button>
              </article>
            ))}
          </div>
        </section>

        <section className="panel onboarding-branch-panel">
          <div className="panel-head">
            <div><div className="panel-title">Independent branch onboarding</div><span className="panel-caption">New branches do not restart company setup.</span></div>
            <Link href="/branches" className="secondary-button action-button"><Plus size={14}/>Add branch</Link>
          </div>
          {!branches.length ? (
            <div className="empty-state"><Building2 size={20}/>Create a branch to start its separate readiness workflow.</div>
          ) : (
            <>
              <label className="onboarding-branch-select">Branch<SearchableSelect ariaLabel="Branch" value={selectedBranchId} options={branches.map((item) => ({ value: item.id, label: `${item.name} · ${item.code}` }))} onChange={setSelectedBranchId}/></label>
              {branch && (
                <>
                  <div className="onboarding-branch-summary">
                    <div><strong>{branch.name}</strong><span>{branch.city} · {branch.code}</span></div>
                    <span className={`status ${statusClass[branch.onboardingStatus] ?? "neutral"}`}>{branch.onboardingStatus.replaceAll("_", " ")}</span>
                    <Link href={`/branches/${branch.id}`} className="panel-action">Branch details <ArrowRight size={13}/></Link>
                    {canManageBranches && branch.onboardingStatus === "ACTIVE" && <button className="secondary-button action-button" disabled={busy !== ""} onClick={() => run("suspend", () => transitionBranchLifecycleAction(branch.id, "suspend"))}>Suspend</button>}
                    {canManageBranches && branch.onboardingStatus === "SUSPENDED" && <button className="secondary-button action-button" disabled={busy !== ""} onClick={() => run("resume", () => transitionBranchLifecycleAction(branch.id, "resume"))}>Resume setup</button>}
                    {canManageBranches && branch.onboardingStatus !== "CLOSED" && branch.onboardingStatus !== "ACTIVE" && <button className="secondary-button action-button" disabled={busy !== ""} onClick={() => run("close", () => transitionBranchLifecycleAction(branch.id, "close"))}>Close branch</button>}
                  </div>
                  {!!branch.blockers.length && (
                    <div className="onboarding-blockers"><strong><AlertTriangle size={15}/>{t("Activation blockers")}</strong><ul>{branch.blockers.map((blocker) => <li key={blocker}>{t(blocker)}</li>)}</ul></div>
                  )}

                  <div className="onboarding-action-grid">
                    <form onSubmit={saveCashConfig} className="onboarding-config-form">
                      <h3>Cash, payments and tax</h3>
                      {branch.onboardingStatus === "ACTIVE" && (
                        <p className="onboarding-test-note">
                          {t("This branch is already active. Edit tax, cash register, invoice prefix and payment methods from")}{" "}
                          <Link href={`/branches/${branch.id}#branch-operating-settings`} className="text-button">{t("Branch details")}</Link>.
                        </p>
                      )}
                      <label>Cash register<input name="register" defaultValue={branch.cashRegisterName} placeholder="Main register" required disabled={branch.onboardingStatus === "ACTIVE" || branch.onboardingStatus === "CLOSED"}/></label>
                      <label>Invoice prefix<input name="prefix" defaultValue={branch.invoicePrefix} placeholder="CASA" required disabled={branch.onboardingStatus === "ACTIVE" || branch.onboardingStatus === "CLOSED"}/></label>
                      <label>Tax rate (%)<input name="taxRate" defaultValue={branch.taxRate} inputMode="decimal" placeholder="20" required disabled={branch.onboardingStatus === "ACTIVE" || branch.onboardingStatus === "CLOSED"}/></label>
                      <div className="onboarding-payment-options">
                        {[
                          ["CASH", "Cash"], ["CARD", "Card"], ["BANK_TRANSFER", "Bank transfer"], ["DIGITAL", "Digital"],
                        ].map(([value, label]) => <label key={value}><input type="checkbox" name={value} defaultChecked={branch.paymentMethods.includes(value)} disabled={branch.onboardingStatus === "ACTIVE" || branch.onboardingStatus === "CLOSED"}/>{label}</label>)}
                      </div>
                      <button className="secondary-button action-button" disabled={busy !== "" || branch.onboardingStatus === "ACTIVE" || branch.onboardingStatus === "CLOSED"}><Warehouse size={14}/>Save operating setup</button>
                    </form>

                    {canManagePayments && <form onSubmit={openBranchRegister} className="onboarding-config-form onboarding-cash-opening-form">
                      <h3>{t("Open branch cash register")}</h3>
                      {branch.cashRegisterActive
                        ? <p className="status active"><CheckCircle2 size={14}/>{t("This register is already open or awaiting close approval.")}</p>
                        : branch.cashRegisterName
                          ? <>
                            <p>{branch.cashRegisterName}</p>
                            <label>{t("Opening cash balance")}<input name="openingBalance" type="number" min="0" step="0.01" defaultValue="0" required/></label>
                            <label>{t("Opening note")}<input name="notes" maxLength={300} placeholder={t("Optional opening note")}/></label>
                            <button className="secondary-button action-button" disabled={busy !== ""}><BadgeCheck size={14}/>{t("Open cash register")}</button>
                          </>
                          : <p>{t("Save the cash register name above before opening it.")}</p>}
                    </form>}

                    <div className="onboarding-validation-actions">
                      <h3>Approvals and operational checks</h3>
                      {canManagePrices && <button className="secondary-button action-button" disabled={busy !== ""} onClick={() => run("pricing", () => markBranchPricingApprovedAction(branch.id))}><BadgeCheck size={14}/>Approve selling prices</button>}
                      {canManageInventory && <button className="secondary-button action-button" disabled={busy !== ""} onClick={() => run("inventory", () => approveOpeningInventoryAction(branch.id))}><BoxesIcon/>Approve opening inventory</button>}
                      {canManageAccounting && <button className="secondary-button action-button" disabled={busy !== ""} onClick={() => run("accounting", () => validateBranchAccountingAction(branch.id))}><ClipboardCheck size={14}/>Validate accounting</button>}
                      {canReview && <button className="secondary-button action-button" disabled={busy !== ""} onClick={() => run("integrations", () => validateBranchIntegrationsAction(branch.id))}><RefreshCw size={14}/>Validate inventory/finance integrations</button>}
                      {canReview && ["DRAFT", "SETUP_IN_PROGRESS"].includes(branch.onboardingStatus) && <>
                        <p className="onboarding-test-note">{t("The isolated checkout test verifies price, tax, payment and available stock without posting a real sale.")}</p>
                        <button className="secondary-button action-button" disabled={busy !== ""} onClick={() => run("test-sale", () => runBranchTestSaleSimulationAction(branch.id))}><ShieldCheck size={14}/>{busy === "test-sale" ? t("Running test...") : t("Run isolated POS test")}</button>
                      </>}
                      {canReview && branch.onboardingStatus !== "ACTIVE" && branch.onboardingStatus !== "APPROVED" && <button className="primary-button action-button" disabled={busy !== ""} onClick={() => run("submit-review", () => submitBranchForReviewAction(branch.id))}>Submit for readiness review</button>}
                      {canReview && branch.onboardingStatus === "PENDING_REVIEW" && <>
                        <button className="secondary-button action-button" disabled={busy !== ""} onClick={() => run("approve", () => reviewBranchActivationAction(branch.id, "approve"))}><BadgeCheck size={14}/>Approve branch</button>
                        <button className="secondary-button action-button" disabled={busy !== ""} onClick={() => run("reject", () => reviewBranchActivationAction(branch.id, "reject"))}>Return to setup</button>
                      </>}
                      {canReview && branch.onboardingStatus === "APPROVED" && <button className="primary-button action-button" disabled={busy !== ""} onClick={() => run("activate", () => activateBranchAction(branch.id))}><ShieldCheck size={14}/>Activate branch</button>}
                      <Link className="secondary-button action-button" href="/account-requests"><LockKeyhole size={14}/>Review user invitations</Link>
                    </div>
                  </div>

                  <div className="onboarding-step-list branch-step-list">
                    {branch.steps.map((step) => {
                      const stepHref = step.key === "branch_created"
                        ? `/branches/${branch.id}`
                        : branchSetupPageByStep[step.key];
                      const stepDetail = step.key === "readiness_review" && step.status === "BLOCKED"
                        ? branch.blockers.length
                          ? branch.blockers.map((blocker) => t(blocker)).join(" ")
                          : t("All activation requirements are met. Submit the branch for readiness review.")
                        : step.blocker
                          ? t(step.blocker)
                          : step.assignedUser
                            ? `${t("Responsible")}: ${step.assignedUser.fullName}`
                            : step.completedBy
                              ? `${t("Validated by")}: ${step.completedBy.fullName}`
                              : t("Pending");
                      return (
                      <article className="onboarding-step" key={step.id}>
                        <div className="onboarding-step-icon">
                          {step.status === "COMPLETED" ? <CheckCircle2 size={17}/> : step.status === "BLOCKED" ? <AlertTriangle size={17}/> : <Circle size={16}/>}
                        </div>
                        <div className="onboarding-step-copy">
                          <strong>{stepHref ? <Link className="onboarding-step-link" href={stepHref}>{t(step.title)}</Link> : t(step.title)}{step.requiredApproval ? <small> {t("· Approval")}</small> : ""}</strong>
                          <span>{stepDetail}</span>
                        </div>
                        <span className={`status ${statusClass[step.status] ?? "neutral"}`}>{t(step.status.replaceAll("_", " "))}</span>
                        {canReview && <details className="onboarding-assignment">
                          <summary>{t(step.assignedUser ? "Change owner" : "Assign owner")}</summary>
                          <SearchableSelect ariaLabel={t("Setup step owner")} value={ownerAssignments[step.id] ?? step.assignedUser?.id ?? ""} options={[{ value: "", label: t("Unassigned") }, ...branch.users.map((candidate) => ({ value: candidate.id, label: candidate.fullName }))]} onChange={(value) => setOwnerAssignments((current) => ({ ...current, [step.id]: value }))}/>
                          <button className="text-button" disabled={busy !== ""} onClick={() => {
                            const assignedUserId = ownerAssignments[step.id] ?? step.assignedUser?.id ?? "";
                            void run(`owner-${step.id}`, () => assignSetupStepAction(step.id, assignedUserId));
                          }}>Save owner</button>
                        </details>}
                        {canReview && !["pricing", "opening_inventory", "accounting", "test_sale", "readiness_review", "branch_activation"].includes(step.key) &&
                          <button className="secondary-button action-button" disabled={busy !== ""} onClick={() => run(step.key, () => completeBranchSetupStepAction(branch.id, step.key), step.title)}>Validate</button>}
                      </article>
                      );
                    })}
                  </div>
                  <div className="onboarding-links">
                    <Link href="/products">Configure products &amp; prices</Link>
                    <Link href="/suppliers">Register suppliers</Link>
                    <Link href="/inventory">Record opening stock</Link>
                    <Link href="/accounting">Set up chart of accounts</Link>
                    <Link href="/users">Manage roles and permissions</Link>
                  </div>
                </>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}

function BoxesIcon() {
  return <Warehouse size={14}/>;
}
