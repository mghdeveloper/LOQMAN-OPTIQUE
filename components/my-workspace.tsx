"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, Bell, CheckCircle2, ChevronDown, CircleAlert, CircleCheck, Clock3, ExternalLink, Plus, Search, ShieldAlert, X } from "lucide-react";
import {
  createCustomerForPosAction,
  createCustomerPrescriptionAction,
  createOpticalOrderAction,
  createLabJobAction,
  recordOpticalCustodyEventAction,
  recordOpticalOrderPaymentAction,
  reportOpticalOrderIssueAction,
  updateLabJobAction,
  updateOpticalOrderWorkflowStageAction,
} from "@/app/optical-sales-actions";
import { OpticalWorkflowDocuments, type OpticalWorkflowDocumentItem } from "@/components/optical-workflow-documents";
import { OpticalBranchTransfer, type OpticalBranchTransferOption } from "@/components/optical-branch-transfer";
import {
  FrameProcurementAction,
  InsuranceWorkflowAction,
  LabJobCard,
  LabJobForm,
  OrderForm,
} from "@/components/optical-order-workspace";
import { LensProcurementWorkspace, type LensProcurementRequirementOption } from "@/components/lens-procurement-workspace";
import { LocalizedText, useI18n } from "@/components/language-provider";
import type { OpticalWorkflowTemplateOption } from "@/components/optical-workflow-template-manager";
import { getOpticalWorkspaceOrderPriority } from "@/lib/optical-workflow";
import { WORKSPACE_QUEUE_META, type WorkspaceQueueKey } from "@/lib/optical-workflow-permissions";

function formatPrescriptionSummary(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { od?: Record<string, unknown>; os?: Record<string, unknown>; pd?: unknown };
    const fmtEye = (label: string, eye?: Record<string, unknown>) => {
      if (!eye) return "";
      const parts = [
        eye.sph !== undefined && eye.sph !== "" ? `SPH ${eye.sph}` : "",
        eye.cyl !== undefined && eye.cyl !== "" ? `CYL ${eye.cyl}` : "",
        eye.axis !== undefined && eye.axis !== "" ? `AX ${eye.axis}` : "",
        eye.add !== undefined && eye.add !== "" ? `ADD ${eye.add}` : "",
      ].filter(Boolean);
      return parts.length ? `${label}: ${parts.join(" ")}` : "";
    };
    const bits = [
      fmtEye("OD (Right)", parsed.od),
      fmtEye("OS (Left)", parsed.os),
      parsed.pd !== null && parsed.pd !== undefined && parsed.pd !== "" ? `PD: ${parsed.pd}` : "",
    ].filter(Boolean);
    return bits.length ? bits.join(" · ") : null;
  } catch {
    return null;
  }
}

type WorkspaceBranch = { id: string; label: string; paymentMethods: string[] };
type WorkspaceAccount = { id: string; branchId: string | null; name: string; accountLastFour: string | null; currencyCode: string };
type WorkspaceEmployee = { id: string; label: string; branchId: string };
type WorkspaceProduct = { id: string; sku: string; name: string; price: string; purchaseCost: string; taxRate: string; productType: string; inventoryTracked: boolean; variants: { id: string; sku: string; color: string | null; size: string | null; price: string | null; purchaseCost: string | null }[] };
type WorkspacePrescription = { id: string; customerId: string; label: string };
type WorkspaceToast = { id: string; kind: "success" | "error" | "warning"; message: string; href?: string; orderNumber?: string; stageLabel?: string };
type WorkspaceTask = {
  id: string;
  orderId: string;
  code: string;
  label: string;
  status: string;
  assignedToCurrentEmployee: boolean;
  canActByPermission?: boolean;
  isClaimable: boolean;
  dueAt: string | null;
  startedAt: string | null;
  required: boolean;
  instructions: string;
  checklist: string[];
  checklistResults: Record<string, boolean>;
  assignedDepartment: string | null;
  dependsOnCodes: string[];
  order: {
    id: string;
    number: string;
    status: string;
    total: string;
    paidAmount: string;
    expectedAt: string | null;
    customer: string;
    branch: string;
    branchId: string;
    isHubOrder?: boolean;
    warrantyIncluded?: boolean;
    warrantyDetails?: string | null;
    warrantyExpiresAt?: string | null;
    labQueuedAt?: string | null;
    prescriptionSnapshot?: string | null;
    hasManualPrice?: boolean;
    items?: { id: string; description: string; quantity: number; unitPrice: string; catalogUnitPrice: string | null; isManualPrice: boolean }[];
    branchTransfer: OpticalBranchTransferOption | null;
    issues: { id: string; severity: string; status: string; description: string }[];
    workflowStages: {
      id: string; code: string; label: string; status: string; required: boolean; dueAt: string | null; startedAt: string | null;
      sequence: number; assigned: boolean;
      events: { id: string; action: string; actorName: string; notes: string; createdAt: string }[];
    }[];
    documents: OpticalWorkflowDocumentItem[];
    assignedStages: { id: string; label: string }[];
    insuranceRequest: { id: string; number: string; status: string; insurerName: string; claimReference: string | null; notes: string | null } | null;
    frameProcurement: {
      id: string; status: string; productId: string; variantId: string | null; quantity: number; productName: string; productSku: string;
      supplierName: string; purchaseOrderId: string | null; purchaseOrderItemId: string | null; purchaseOrderNumber: string | null;
      purchaseOrderStatus: string | null; remainingQuantity: number; stockReserved: boolean;
    } | null;
    labJob: {
      id: string; number: string; status: string; cost: string; dueDate: string | null; trackingNumber: string | null;
      lensSpecifications: string; qualityCheck: {
        prescriptionVerified: boolean; rightLeftVerified: boolean; markingsVerified: boolean; edgingAndFitVerified: boolean;
        opticalQualityPassed: boolean; physicalQualityPassed: boolean; notes: string;
      } | null; events: { id: string; status: string; note: string | null; createdAt: string }[];
    } | null;
  };
};
type WorkspaceCustomer = { id: string; label: string };

export function MyWorkspace({
  employeeId,
  employeeBranchId,
  employeeName,
  employeePosition,
  asOf,
  tasks,
  incomingTransfers,
  branches,
  transferBranches,
  bankAccounts,
  customers,
  employees,
  products,
  prescriptions,
  workflowTemplates,
  suppliers,
  labWorkstations,
  lensRequirements,
  baseCurrencyCode,
  canCreateOrders,
  canCreateCustomers = false,
  canCreatePrescriptions = false,
  canOverridePrices = false,
  hasMainHub = false,
  mainHubBranchId,
  mainHubEmployees = [],
  canManageWorkflow,
  userPermissions = [],
  userRoles = [],
  workspaceOnly,
  canViewPrescriptions,
  canManageInsuranceRequests,
  canCreateInsuranceRequests,
  canProcureFrames,
  canReceiveFrames,
  canManageLabJobs,
  canQuoteLens,
  canApproveLens,
  canReceiveLens,
  currentUserId,
}: {
  employeeId: string;
  employeeBranchId: string;
  employeeName: string;
  employeePosition: string;
  asOf: string;
  tasks: WorkspaceTask[];
  incomingTransfers: { orderId: string; orderNumber: string; transfer: OpticalBranchTransferOption }[];
  branches: WorkspaceBranch[];
  transferBranches: { id: string; label: string }[];
  bankAccounts: WorkspaceAccount[];
  customers: WorkspaceCustomer[];
  employees: WorkspaceEmployee[];
  products: WorkspaceProduct[];
  prescriptions: WorkspacePrescription[];
  workflowTemplates: OpticalWorkflowTemplateOption[];
  suppliers: { id: string; label: string; currencyCode: string }[];
  labWorkstations: { id: string; branchId: string; name: string; code: string }[];
  lensRequirements: LensProcurementRequirementOption[];
  baseCurrencyCode: string;
  canCreateOrders: boolean;
  canCreateCustomers?: boolean;
  canCreatePrescriptions?: boolean;
  canOverridePrices?: boolean;
  hasMainHub?: boolean;
  mainHubBranchId?: string | null;
  mainHubEmployees?: WorkspaceEmployee[];
  canManageWorkflow: boolean;
  userPermissions?: string[];
  userRoles?: string[];
  workspaceOnly: boolean;
  canViewPrescriptions: boolean;
  canManageInsuranceRequests: boolean;
  canCreateInsuranceRequests: boolean;
  canProcureFrames: boolean;
  canReceiveFrames: boolean;
  canManageLabJobs: boolean;
  canQuoteLens: boolean;
  canApproveLens: boolean;
  canReceiveLens: boolean;
  currentUserId: string;
}) {
  const router = useRouter();
  const { t, locale } = useI18n();
  const [creating, setCreating] = useState(false);
  const [quickPanel, setQuickPanel] = useState<"NONE" | "CUSTOMER" | "PRESCRIPTION">("NONE");
  const [addedCustomers, setAddedCustomers] = useState<WorkspaceCustomer[]>([]);
  const [addedPrescriptions, setAddedPrescriptions] = useState<WorkspacePrescription[]>([]);
  const localCustomers = useMemo(() => {
    const existingIds = new Set(customers.map((c) => c.id));
    return [...addedCustomers.filter((c) => !existingIds.has(c.id)), ...customers];
  }, [addedCustomers, customers]);
  const localPrescriptions = useMemo(() => {
    const existingIds = new Set(prescriptions.map((p) => p.id));
    return [...addedPrescriptions.filter((p) => !existingIds.has(p.id)), ...prescriptions];
  }, [addedPrescriptions, prescriptions]);
  const [busy, setBusy] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<WorkspaceToast[]>([]);
  const toastSequence = useRef(0);
  const toastTimers = useRef(new Map<string, number>());
  const alertedStartedSteps = useRef(new Set<string>());
  const [now, setNow] = useState(() => new Date(asOf).getTime());
  const [search, setSearch] = useState("");
  const [taskFilter, setTaskFilter] = useState<"ALL" | "OVERDUE" | "ATTENTION">("ALL");
  const [activeQueue, setActiveQueue] = useState<WorkspaceQueueKey>("ALL");
  const permissionSet = useMemo(() => new Set(userPermissions), [userPermissions]);
  const isFullWorkflowManager = userRoles.includes("Super Administrator");
  const availableQueues = useMemo(() => WORKSPACE_QUEUE_META.filter((queue) => {
    if (queue.key === "ALL") return true;
    if (isFullWorkflowManager) return true;
    if (queue.permissions.some((code) => permissionSet.has(code))) return true;
    return tasks.some((task) => queue.stageCodes.includes(task.code));
  }), [isFullWorkflowManager, permissionSet, tasks]);
  const localeTag = locale === "ar" ? "ar-MA" : locale === "fr" ? "fr-FR" : "en-US";
  const dateFormatter = useMemo(() => new Intl.DateTimeFormat(localeTag, { dateStyle: "medium" }), [localeTag]);
  useEffect(() => {
    const updateTime = () => setNow(Date.now());
    updateTime();
    const intervalId = window.setInterval(updateTime, 60_000);
    return () => window.clearInterval(intervalId);
  }, []);
  useEffect(() => () => {
    for (const timer of toastTimers.current.values()) window.clearTimeout(timer);
    toastTimers.current.clear();
  }, []);
  const groupedTasks = useMemo(() => {
    const groups = new Map<string, WorkspaceTask[]>();
    for (const task of tasks) groups.set(task.orderId, [...(groups.get(task.orderId) ?? []), task]);
    return [...groups.values()].sort((first, second) => {
      if (activeQueue === "LAB") {
        const firstQueued = first[0].order.labQueuedAt ? new Date(first[0].order.labQueuedAt).getTime() : Number.MAX_SAFE_INTEGER;
        const secondQueued = second[0].order.labQueuedAt ? new Date(second[0].order.labQueuedAt).getTime() : Number.MAX_SAFE_INTEGER;
        if (firstQueued !== secondQueued) return firstQueued - secondQueued;
      }
      const priorityDifference = getOpticalWorkspaceOrderPriority(first, now) - getOpticalWorkspaceOrderPriority(second, now);
      if (priorityDifference) return priorityDifference;
      const firstDue = Math.min(...first.map((task) => task.dueAt ? new Date(task.dueAt).getTime() : Number.MAX_SAFE_INTEGER));
      const secondDue = Math.min(...second.map((task) => task.dueAt ? new Date(task.dueAt).getTime() : Number.MAX_SAFE_INTEGER));
      return firstDue - secondDue;
    });
  }, [tasks, now, activeQueue]);
  const focusedOrderId = selectedOrderId && groupedTasks.some((group) => group[0].orderId === selectedOrderId) ? selectedOrderId : null;
  useEffect(() => {
    if (!focusedOrderId) return;
    const orderPanel = document.getElementById(`optical-order-${focusedOrderId}`);
    orderPanel?.scrollIntoView({ behavior: "smooth", block: "start" });
    orderPanel?.focus({ preventScroll: true });
  }, [focusedOrderId]);
  const queueStageCodes = WORKSPACE_QUEUE_META.find((q) => q.key === activeQueue)?.stageCodes ?? [];
  const visibleGroups = groupedTasks.filter((group) => {
    const matchesQueue = activeQueue === "ALL" || group.some((task) => queueStageCodes.includes(task.code));
    const matchesSearch = !search.trim() || group.some((task) =>
      `${task.order.number} ${task.order.customer} ${task.order.branch} ${task.label} ${task.code}`
        .toLocaleLowerCase()
        .includes(search.trim().toLocaleLowerCase()),
    );
    const matchesFilter = taskFilter === "ALL"
      || (taskFilter === "OVERDUE" && group.some((task) => task.dueAt && new Date(task.dueAt).getTime() < now))
      || (taskFilter === "ATTENTION" && group.some((task) => ["BLOCKED", "REJECTED"].includes(task.status) || task.order.issues.length > 0));
    return matchesQueue && matchesSearch && matchesFilter;
  });
  const displayedGroups = focusedOrderId
    ? groupedTasks.filter((group) => group[0].orderId === focusedOrderId)
    : visibleGroups;
  const overdueCount = tasks.filter((task) => task.dueAt && new Date(task.dueAt).getTime() < now && !["COMPLETED", "SKIPPED"].includes(task.status)).length;
  const blockedCount = tasks.filter((task) => ["BLOCKED", "REJECTED"].includes(task.status)).length;
  const issueCount = [...new Set(tasks.flatMap(({ order }) => order.issues.filter((issue) => !["RESOLVED", "VERIFIED", "CLOSED"].includes(issue.status)).map((issue) => issue.id)))].length;

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimers.current.get(id);
    if (timer !== undefined) window.clearTimeout(timer);
    toastTimers.current.delete(id);
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const notify = useCallback((message: string, kind: WorkspaceToast["kind"], href?: string, details?: Pick<WorkspaceToast, "orderNumber" | "stageLabel">) => {
    toastSequence.current += 1;
    const id = `workspace-toast-${toastSequence.current}`;
    setToasts((current) => [...current, { id, kind, message, href, ...details }].slice(-4));
    toastTimers.current.set(id, window.setTimeout(() => dismissToast(id), 8000));
  }, [dismissToast]);

  useEffect(() => {
    const stalled = tasks.find((task) => {
      const started = Boolean(task.startedAt);
      const explicitlySuspended = task.status === "SUSPENDED" && started;
      const overdueAfterStart = task.status === "IN_PROGRESS" && started && task.dueAt !== null && new Date(task.dueAt).getTime() < now;
      return (explicitlySuspended || overdueAfterStart) && !alertedStartedSteps.current.has(task.id);
    });
    if (!stalled) return;
    const affected = tasks.filter((task) =>
      task.startedAt && (task.status === "SUSPENDED"
        || (task.status === "IN_PROGRESS" && task.dueAt !== null && new Date(task.dueAt).getTime() < now)),
    );
    for (const task of affected) alertedStartedSteps.current.add(task.id);
    notify("An order step is suspended or overdue after being started.", "warning", `#optical-order-${stalled.order.id}`, {
      orderNumber: stalled.order.number,
      stageLabel: stalled.label,
    });
  }, [tasks, now, notify]);

  async function run(action: () => Promise<{ error?: string; success?: string; purchaseOrderId?: string }>, href?: string) {
    setBusy(true);
    try {
      const result = await action();
      if (result.error) {
        notify(result.error, "error", href);
      } else {
        notify(result.success ?? "Action completed", "success", result.purchaseOrderId ? `/purchasing#purchase-order-${result.purchaseOrderId}` : href);
        router.refresh();
      }
      return result;
    } catch (error) {
      console.error("Workspace action failed.", error);
      notify("Unable to complete this action. Please try again.", "error", href);
      return { error: "Unable to complete this action. Please try again." };
    } finally {
      setBusy(false);
    }
  }

  return <main className="workspace my-workspace" dir="auto">
    <header className="page-heading">
      <div>
        <span className="eyebrow"><LocalizedText>Employee workspace</LocalizedText></span>
        <h1><LocalizedText>My Workspace</LocalizedText></h1>
        <p><LocalizedText>Welcome</LocalizedText>, {employeeName} · <LocalizedText>{employeePosition}</LocalizedText></p>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {canCreateCustomers && <button type="button" className="secondary-button action-button" onClick={() => setQuickPanel((current) => current === "CUSTOMER" ? "NONE" : "CUSTOMER")}><Plus size={16}/><LocalizedText>New customer</LocalizedText></button>}
        {canCreatePrescriptions && <button type="button" className="secondary-button action-button" onClick={() => setQuickPanel((current) => current === "PRESCRIPTION" ? "NONE" : "PRESCRIPTION")}><Plus size={16}/><LocalizedText>New prescription</LocalizedText></button>}
        {canCreateOrders && <button className="primary-button action-button" onClick={() => setCreating((value) => !value)}><Plus size={16}/><LocalizedText>New optical order</LocalizedText></button>}
      </div>
    </header>

    <section className="my-workspace-metrics" aria-label={t("My work summary")}>
      <article><span><Clock3 size={17}/><LocalizedText>My open steps</LocalizedText></span><strong>{tasks.filter((task) => ["READY", "IN_PROGRESS"].includes(task.status)).length}</strong><small><LocalizedText>Assigned to your employee profile</LocalizedText></small></article>
      <article className={overdueCount ? "is-danger" : ""}><span><AlertTriangle size={17}/><LocalizedText>Overdue steps</LocalizedText></span><strong>{overdueCount}</strong><small><LocalizedText>Due date has passed</LocalizedText></small></article>
      <article className={blockedCount ? "is-warning" : ""}><span><ShieldAlert size={17}/><LocalizedText>Blocked / needs correction</LocalizedText></span><strong>{blockedCount}</strong><small><LocalizedText>Check prerequisites or ask your manager</LocalizedText></small></article>
      <article className={issueCount ? "is-danger" : ""}><span><AlertTriangle size={17}/><LocalizedText>Open order issues</LocalizedText></span><strong>{issueCount}</strong><small><LocalizedText>Unresolved issues on your assigned orders</LocalizedText></small></article>
    </section>

    <div className="workspace-toast-stack">
      {toasts.map((toast) => <div className={`workspace-toast is-${toast.kind}`} key={toast.id} role={toast.kind === "error" || toast.kind === "warning" ? "alert" : "status"}>
        {toast.kind === "success" ? <CircleCheck size={18}/> : toast.kind === "warning" ? <Bell size={18}/> : <CircleAlert size={18}/>}
        <div className="workspace-toast-copy">
          <strong><LocalizedText>{toast.kind === "success" ? "Action completed" : toast.kind === "warning" ? "Workflow needs attention" : "Action failed"}</LocalizedText></strong>
          <span><LocalizedText>{toast.message}</LocalizedText>{toast.orderNumber && <> · {toast.orderNumber} · <LocalizedText>{toast.stageLabel ?? ""}</LocalizedText></>}</span>
          {toast.href && <Link href={toast.href} onClick={() => {
            if (toast.href?.startsWith("#optical-order-")) setSelectedOrderId(toast.href.slice("#optical-order-".length));
          }}><LocalizedText>{toast.href.startsWith("/purchasing#") ? "Open purchase order" : "Open order"}</LocalizedText></Link>}
        </div>
        <button type="button" className="workspace-toast-dismiss" aria-label={t("Dismiss notification")} onClick={() => dismissToast(toast.id)}><X size={15}/></button>
      </div>)}
    </div>
    {!!incomingTransfers.length && <section className="panel my-workspace-incoming-transfers">
      <h2><LocalizedText>Incoming branch transfers</LocalizedText> · {incomingTransfers.length}</h2>
      {incomingTransfers.map(({ orderId, orderNumber, transfer }) => <article key={transfer.id}>
        <h3>{orderNumber}</h3>
        <p><LocalizedText>From branch</LocalizedText>: {transfer.sourceBranchName} · <LocalizedText>To branch</LocalizedText>: {transfer.destinationBranchName}</p>
        <OpticalBranchTransfer
          orderId={orderId}
          currentBranchId={employeeBranchId}
          branches={transferBranches}
          transfer={transfer}
          canManage={canManageWorkflow || permissionSet.has("workflow_step_main_reception") || permissionSet.has("workflow_step_branch_reception") || permissionSet.has("workflow_step_outbound_delivery") || permissionSet.has("workflow_step_return_delivery")}
          busy={busy}
          runAction={(action) => void run(action)}
        />
      </article>)}
    </section>}
    {quickPanel === "CUSTOMER" && canCreateCustomers && <section className="panel my-workspace-create-order">
      <div className="panel-head"><h2 className="panel-title"><LocalizedText>Add new customer</LocalizedText></h2><button className="text-button" type="button" onClick={() => setQuickPanel("NONE")}><LocalizedText>Close</LocalizedText></button></div>
      <form className="prescription-form-grid" onSubmit={async (event) => {
        event.preventDefault();
        const formElement = event.currentTarget;
        const form = new FormData(formElement);
        setBusy(true);
        try {
          const result = await createCustomerForPosAction({
            branchId: employeeBranchId,
            fullName: String(form.get("fullName") ?? ""),
            phone: String(form.get("phone") ?? ""),
            email: String(form.get("email") ?? ""),
          });
          if (result.error) {
            notify(result.error, "error");
          } else if (result.customer) {
            const added = result.customer;
            setAddedCustomers((current) => current.some((c) => c.id === added.id) ? current : [{ id: added.id, label: added.fullName }, ...current]);
            notify(result.success ?? "Customer added.", "success");
            formElement.reset();
            setQuickPanel("NONE");
            router.refresh();
          }
        } finally {
          setBusy(false);
        }
      }}>
        <label><LocalizedText>Full name</LocalizedText><input name="fullName" required minLength={2} maxLength={120}/></label>
        <label><LocalizedText>Phone</LocalizedText><input name="phone" required minLength={5} maxLength={32}/></label>
        <label><LocalizedText>Email (optional)</LocalizedText><input name="email" type="email" maxLength={254}/></label>
        <div className="prescription-form-actions"><button type="button" className="secondary-button" onClick={() => setQuickPanel("NONE")}><LocalizedText>Cancel</LocalizedText></button><button type="submit" className="primary-button action-button" disabled={busy}><LocalizedText>Save customer</LocalizedText></button></div>
      </form>
    </section>}
    {quickPanel === "PRESCRIPTION" && canCreatePrescriptions && <section className="panel my-workspace-create-order">
      <div className="panel-head"><h2 className="panel-title"><LocalizedText>Add detailed prescription</LocalizedText></h2><button className="text-button" type="button" onClick={() => setQuickPanel("NONE")}><LocalizedText>Close</LocalizedText></button></div>
      <form className="prescription-form-grid" onSubmit={async (event) => {
        event.preventDefault();
        const formElement = event.currentTarget;
        const form = new FormData(formElement);
        const text = (name: string) => String(form.get(name) ?? "");
        const eye = (side: "od" | "os") => ({
          sph: text(`${side}.sph`),
          cyl: text(`${side}.cyl`),
          axis: text(`${side}.axis`),
          add: text(`${side}.add`),
          pd: text(`${side}.pd`),
          nearPd: text(`${side}.nearPd`),
          prism: text(`${side}.prism`),
          base: text(`${side}.base`),
        });
        setBusy(true);
        try {
          const rxDate = text("date");
          const result = await createCustomerPrescriptionAction({
            customerId: text("customerId"),
            branchId: employeeBranchId,
            date: rxDate,
            expiresAt: text("expiresAt"),
            nextExamAt: text("nextExamAt"),
            doctorName: text("doctorName"),
            pd: text("pd"),
            attachmentUrl: "",
            notes: text("notes"),
            od: eye("od"),
            os: eye("os"),
          });
          if (result.error) {
            notify(result.error, "error");
          } else if (result.prescriptionId) {
            const addedId = result.prescriptionId;
            const addedCustomerId = text("customerId");
            const addedLabel = dateFormatter.format(new Date(`${rxDate}T00:00:00.000Z`));
            setAddedPrescriptions((current) => [{ id: addedId, customerId: addedCustomerId, label: addedLabel }, ...current]);
            notify(result.success ?? "Prescription saved.", "success");
            formElement.reset();
            setQuickPanel("NONE");
            router.refresh();
          }
        } finally {
          setBusy(false);
        }
      }}>
        <label><LocalizedText>Customer</LocalizedText><select name="customerId" required defaultValue=""><option value="" disabled><LocalizedText>Select customer</LocalizedText></option>{localCustomers.map((customer) => <option key={customer.id} value={customer.id}>{customer.label}</option>)}</select></label>
        <label><LocalizedText>Prescription date</LocalizedText><input type="date" name="date" required defaultValue={new Date().toISOString().slice(0, 10)}/></label>
        <label><LocalizedText>Expiry date</LocalizedText><input type="date" name="expiresAt"/></label>
        <label><LocalizedText>Next exam</LocalizedText><input type="date" name="nextExamAt"/></label>
        <label><LocalizedText>Doctor / specialist</LocalizedText><input name="doctorName" maxLength={120}/></label>
        <label><LocalizedText>Binocular PD</LocalizedText><input name="pd" inputMode="decimal" maxLength={12}/></label>
        <fieldset className="eye-inputs"><legend><LocalizedText>Right eye · OD</LocalizedText></legend>
          {(["sph", "cyl", "axis", "add", "pd", "nearPd", "prism", "base"] as const).map((field) => <label key={`od-${field}`}>{field.toUpperCase()}<input name={`od.${field}`} required={field === "sph"}/></label>)}
        </fieldset>
        <fieldset className="eye-inputs"><legend><LocalizedText>Left eye · OS</LocalizedText></legend>
          {(["sph", "cyl", "axis", "add", "pd", "nearPd", "prism", "base"] as const).map((field) => <label key={`os-${field}`}>{field.toUpperCase()}<input name={`os.${field}`} required={field === "sph"}/></label>)}
        </fieldset>
        <label className="span-two"><LocalizedText>Clinical notes</LocalizedText><textarea name="notes" rows={2} maxLength={1000}/></label>
        <div className="prescription-form-actions"><button type="button" className="secondary-button" onClick={() => setQuickPanel("NONE")}><LocalizedText>Cancel</LocalizedText></button><button type="submit" className="primary-button action-button" disabled={busy}><LocalizedText>Save prescription</LocalizedText></button></div>
      </form>
    </section>}
    {creating && canCreateOrders && <section className="panel my-workspace-create-order">
      <div className="panel-head"><h2 className="panel-title"><LocalizedText>Create customer optical order</LocalizedText></h2><button className="text-button" type="button" onClick={() => setCreating(false)}><LocalizedText>Close</LocalizedText></button></div>
      <OrderForm
        branches={branches}
        mainHubBranchId={mainHubBranchId ?? null}
        mainHubEmployees={mainHubEmployees}
        bankAccounts={bankAccounts}
        baseCurrencyCode={baseCurrencyCode}
        customers={localCustomers}
        employees={employees}
        products={products}
        prescriptions={canViewPrescriptions || canCreatePrescriptions ? localPrescriptions : []}
        workflowTemplates={workflowTemplates}
        canOverridePrices={canOverridePrices}
        hasMainHub={hasMainHub}
        busy={busy}
        onCancel={() => setCreating(false)}
        currentEmployee={{ id: employeeId, label: employeeName, branchId: employeeBranchId }}
        onSave={(payload) => run(() => createOpticalOrderAction(payload))}
      />
    </section>}

    {!tasks.length && !incomingTransfers.length && <section className="panel my-workspace-empty">
      <CheckCircle2 size={26}/>
      <h2><LocalizedText>No assigned workflow steps</LocalizedText></h2>
      <p><LocalizedText>When a manager assigns an order step to your employee profile, it will appear here. If you expected a task, ask your branch manager to check the assignment and your employee-account link.</LocalizedText></p>
      {canCreateOrders && <button className="secondary-button" type="button" onClick={() => setCreating(true)}><Plus size={15}/><LocalizedText>Create optical order</LocalizedText></button>}
    </section>}

    {!!tasks.length && !focusedOrderId && <>
      <nav className="my-workspace-queue-tabs" aria-label={t("Workflow step queues")} style={{ display: "flex", flexWrap: "wrap", gap: 8, margin: "12px 0" }}>
        {availableQueues.map((queue) => {
          const count = queue.key === "ALL"
            ? groupedTasks.length
            : groupedTasks.filter((group) => group.some((task) => queue.stageCodes.includes(task.code))).length;
          const active = activeQueue === queue.key;
          return <button
            key={queue.key}
            type="button"
            className={active ? "primary-button action-button" : "secondary-button action-button"}
            onClick={() => setActiveQueue(queue.key)}
          >
            <LocalizedText>{queue.label}</LocalizedText> · {count}
          </button>;
        })}
      </nav>
      <section className="my-workspace-task-tools" aria-label={t("Filter assigned work")}>
        <label className="my-workspace-search"><Search size={16}/><span className="sr-only"><LocalizedText>Search work</LocalizedText></span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t("Search order, customer, step or branch")}/></label>
        <label><span className="sr-only"><LocalizedText>Filter work</LocalizedText></span><select value={taskFilter} onChange={(event) => setTaskFilter(event.target.value as typeof taskFilter)}>
          <option value="ALL"><LocalizedText>All assigned work</LocalizedText></option>
          <option value="OVERDUE"><LocalizedText>Overdue work</LocalizedText></option>
          <option value="ATTENTION"><LocalizedText>Needs attention</LocalizedText></option>
        </select></label>
        <span className="my-workspace-result-count">{visibleGroups.length} / {groupedTasks.length} <LocalizedText>orders</LocalizedText></span>
      </section>
    </>}

    <section className="my-workspace-task-list">
      {displayedGroups.map((orderTasks) => {
        const order = orderTasks[0].order;
        const activeAssignedStages = orderTasks.filter((task) => (task.assignedToCurrentEmployee || task.canActByPermission) && ["READY", "IN_PROGRESS"].includes(task.status)).map(({ id, label }) => ({ id, label }));
        const rxSummary = formatPrescriptionSummary(order.prescriptionSnapshot ?? null);
        const canManageDocuments = canManageWorkflow && !workspaceOnly;
        const openIssues = order.issues.filter((issue) => !["RESOLVED", "VERIFIED", "CLOSED"].includes(issue.status));
        const balance = Math.max(0, Number(order.total) - Number(order.paidAmount));
        const passedSteps = order.workflowStages.filter((stage) => ["COMPLETED", "SKIPPED"].includes(stage.status)).length;
        const overdueSteps = orderTasks.filter((task) => task.dueAt && new Date(task.dueAt).getTime() < now && !["COMPLETED", "SKIPPED"].includes(task.status)).length;
        const orderSummary = <div className="my-workspace-order-summary">
            <div className="my-workspace-order-heading">
              <div><span className="eyebrow"><LocalizedText>Customer order</LocalizedText></span><h2>{order.number}</h2><p>{order.customer} · {order.branch}</p></div>
              <div className="my-workspace-order-summary-side">
                <span className={`status-pill status-${order.status.toLowerCase()}`}><LocalizedText>{order.status.replaceAll("_", " ")}</LocalizedText></span>
              </div>
            </div>
            <div className="my-workspace-order-summary-meta">
              <span>{orderTasks.length} <LocalizedText>assigned steps</LocalizedText></span>
              {order.isHubOrder ? <span className="status-pill status-ready"><LocalizedText>Main branch order</LocalizedText></span> : <span className="status-pill status-in_progress"><LocalizedText>From</LocalizedText>: {order.branch}</span>}
              {order.warrantyIncluded && <span className="status-pill status-completed"><LocalizedText>Warranty</LocalizedText>{order.warrantyExpiresAt ? ` · ${dateFormatter.format(new Date(order.warrantyExpiresAt))}` : ""}</span>}
              {order.hasManualPrice && <span className="status-pill status-rejected"><LocalizedText>Manual price</LocalizedText></span>}
              {order.expectedAt && <span><LocalizedText>Expected</LocalizedText> {dateFormatter.format(new Date(order.expectedAt))}</span>}
              <span><LocalizedText>steps complete</LocalizedText>: {passedSteps}/{order.workflowStages.length}</span>
              {balance > 0 && <span><LocalizedText>Balance</LocalizedText>: {balance.toFixed(2)} {baseCurrencyCode}</span>}
              {overdueSteps > 0 && <span className="summary-alert"><AlertTriangle size={13}/>{overdueSteps} <LocalizedText>Overdue steps</LocalizedText></span>}
              {openIssues.length > 0 && <span className="summary-alert"><ShieldAlert size={13}/>{openIssues.length} <LocalizedText>Open order issues</LocalizedText></span>}
            </div>
          </div>;
        if (focusedOrderId && focusedOrderId !== order.id) return null;
        if (!focusedOrderId) return <article className="panel my-workspace-order my-workspace-order-preview" id={`optical-order-${order.id}`} key={order.id}>
          {orderSummary}
          <div className="my-workspace-order-preview-actions">
            <button type="button" className="secondary-button" onClick={() => setSelectedOrderId(order.id)}><ExternalLink size={15}/><LocalizedText>Open order</LocalizedText></button>
          </div>
        </article>;
        return <article className="panel my-workspace-order my-workspace-order-focused" id={`optical-order-${order.id}`} key={order.id} tabIndex={-1}>
          <header className="my-workspace-order-detail-header">
            <button type="button" className="text-button my-workspace-order-back" onClick={() => setSelectedOrderId(null)}><ArrowLeft size={15}/><LocalizedText>Back to orders</LocalizedText></button>
            {orderSummary}
          </header>
          <div className="my-workspace-order-details">
          {(order.expectedAt && new Date(order.expectedAt).getTime() < now && order.status !== "DELIVERED") && <p className="my-workspace-warning danger"><AlertTriangle size={16}/><LocalizedText>Customer delivery date has passed. Contact your manager and update the customer.</LocalizedText></p>}
          {openIssues.length > 0 && <div className="my-workspace-warning danger"><ShieldAlert size={16}/><div><strong><LocalizedText>Resolve these order issues before handover</LocalizedText></strong>{openIssues.map((issue) => <p key={issue.id}><LocalizedText>{issue.severity}</LocalizedText> · {issue.description}</p>)}</div></div>}
          {balance > 0 && <p className="my-workspace-warning"><AlertTriangle size={16}/><LocalizedText>Outstanding balance</LocalizedText>: {balance.toFixed(2)} {baseCurrencyCode} · <LocalizedText>full payment is required before customer handover</LocalizedText></p>}
          <OpticalBranchTransfer
            orderId={order.id}
            currentBranchId={order.branchId}
            branches={transferBranches}
            transfer={order.branchTransfer}
            canManage={canManageWorkflow}
            busy={busy}
            runAction={(action) => void run(action, `#optical-order-${order.id}`)}
          />

          <section className="my-workspace-workflow-progress" aria-label={t("Order workflow progress")}>
            <div className="my-workspace-workflow-progress-heading">
              <h3><LocalizedText>Workflow progress</LocalizedText></h3>
              <span>{passedSteps}/{order.workflowStages.length} <LocalizedText>steps complete</LocalizedText></span>
            </div>
            <ol>
              {order.workflowStages.map((stage) => {
                const passed = ["COMPLETED", "SKIPPED"].includes(stage.status);
                const current = orderTasks.some((task) => task.id === stage.id);
                const stageTitle = <><span className={`my-workspace-step-marker${passed ? " is-passed" : current ? " is-current" : ""}`}>{passed ? <CheckCircle2 size={15}/> : <span>{stage.sequence}</span>}</span><span className="my-workspace-step-label"><LocalizedText>{stage.label}</LocalizedText></span><span className={`status-pill status-${stage.status.toLowerCase()}`}><LocalizedText>{stage.status.replaceAll("_", " ")}</LocalizedText></span></>;
                return <li className={`my-workspace-workflow-step${passed ? " is-passed" : current ? " is-current" : ""}`} key={stage.id}>
                  {passed ? <details className="my-workspace-passed-step">
                    <summary>{stageTitle}<ChevronDown size={14} className="my-workspace-expand-icon"/></summary>
                    <div className="my-workspace-passed-step-details">
                      {stage.events.length ? stage.events.map((event) => <div key={event.id}>
                        <span><LocalizedText>{event.action.replaceAll("_", " ")}</LocalizedText> · {dateFormatter.format(new Date(event.createdAt))}</span>
                        {event.actorName && <small>{event.actorName}</small>}
                        {event.notes && <p>{event.notes}</p>}
                      </div>) : <p><LocalizedText>This step has been completed.</LocalizedText></p>}
                    </div>
                  </details> : <div className="my-workspace-workflow-step-label">{stageTitle}</div>}
                </li>;
              })}
            </ol>
          </section>

          <div className="my-workspace-stages">
            <header className="my-workspace-assigned-heading">
              <div><h3><LocalizedText>Assigned or claimable workflow steps</LocalizedText></h3><span><LocalizedText>Employee role</LocalizedText>: <LocalizedText>{employeePosition}</LocalizedText></span></div>
              <p><LocalizedText>Only the steps assigned to you can be actioned here.</LocalizedText></p>
            </header>
            {orderTasks.map((task) => {
              const isOverdue = task.dueAt && new Date(task.dueAt).getTime() < now && !["COMPLETED", "SKIPPED"].includes(task.status);
              const canAct = Boolean(task.canActByPermission) && ["READY", "IN_PROGRESS"].includes(task.status);
              const canClaim = task.isClaimable && Boolean(task.canActByPermission);
              const canReportIssue = canManageWorkflow || Boolean(task.canActByPermission);
              const isInProgress = task.status === "IN_PROGRESS";
              return <section className={`my-workspace-stage is-${task.status.toLowerCase().replaceAll("_", "-")}${isOverdue ? " is-overdue" : ""}`} key={task.id}>
                <div className="my-workspace-stage-heading">
                  <div><h3><LocalizedText>{task.label}</LocalizedText></h3></div>
                  <div className="my-workspace-stage-badges">
                    <span className={`status-pill status-${task.status.toLowerCase()}`}><LocalizedText>{task.status.replaceAll("_", " ")}</LocalizedText></span>
                    <span className="status-pill status-current-assignment"><LocalizedText>{task.isClaimable ? "Available to claim" : "Assigned to you"}</LocalizedText></span>
                  </div>
                </div>
                {canClaim && <button className="secondary-button" type="button" disabled={busy} onClick={() => void run(() => updateOpticalOrderWorkflowStageAction({ stageId: task.id, action: "CLAIM", notes: "" }), `#optical-order-${order.id}`)}><LocalizedText>Claim this step</LocalizedText></button>}
                <p className="my-workspace-stage-meta">
                  {task.dueAt ? <><LocalizedText>Due</LocalizedText> {dateFormatter.format(new Date(task.dueAt))}</> : <LocalizedText>No deadline set</LocalizedText>}
                  {!task.required && <> · <LocalizedText>Optional stage</LocalizedText></>}
                  {task.assignedDepartment && <> · <LocalizedText>{task.assignedDepartment}</LocalizedText></>}
                  {task.dependsOnCodes.length > 0 && <> · <LocalizedText>Requires</LocalizedText>: {task.dependsOnCodes.map((code) => <span key={code}><LocalizedText>{code.replaceAll("_", " ")}</LocalizedText> </span>)}</>}
                </p>
                {task.instructions && <p className="my-workspace-warning"><strong><LocalizedText>Stage instructions</LocalizedText>:</strong> {task.instructions}</p>}
                {task.status === "BLOCKED" && <p className="my-workspace-warning"><AlertTriangle size={15}/><LocalizedText>Waiting for earlier required stages to finish.</LocalizedText></p>}
                {task.status === "REJECTED" && <p className="my-workspace-warning danger"><AlertTriangle size={15}/><LocalizedText>This stage was rejected. Ask the workflow manager to reopen it after correction.</LocalizedText></p>}
                {task.code === "DOCUMENT_PREPARATION" && <p className="my-workspace-warning"><LocalizedText>Optional: attach frame/prescription card and optical prescription photos if available.</LocalizedText>{order.warrantyIncluded && <> · <strong><LocalizedText>Optional: attach warranty card document</LocalizedText></strong></>}</p>}
                {["LENS_SPECS_FORWARD", "LENS_SUPPLIER_ORDER", "LENS_VERIFICATION"].includes(task.code) && rxSummary && <p className="my-workspace-warning"><strong><LocalizedText>Prescription specs</LocalizedText>:</strong> {rxSummary}</p>}
                {task.code === "LAB_CUTTING_FITTING" && order.labQueuedAt && <p className="my-workspace-stage-meta"><LocalizedText>In lab queue since</LocalizedText>: {dateFormatter.format(new Date(order.labQueuedAt))}</p>}
                {task.code === "FINAL_ASSEMBLY" && <p className="my-workspace-warning"><LocalizedText>Mount lenses into the frame, clean eyewear, place in case, and add accessories before marking complete.</LocalizedText>{order.warrantyIncluded && <> · <LocalizedText>Include warranty card in case.</LocalizedText></>}</p>}
                {task.code === "FINAL_QC" && <p className="my-workspace-warning"><LocalizedText>Inspect lenses, frame fit, cleanliness, case, and accessories. Passing routes main-branch orders to sales or satellite orders to return delivery.</LocalizedText></p>}
                {task.code === "BRANCH_RECEPTION" && <p className="my-workspace-warning"><LocalizedText>Confirm the finished eyewear arrived at your branch in good condition. If damaged, report an issue below instead of confirming.</LocalizedText></p>}
                {task.code === "FRAME_REQUEST" && <p className="my-workspace-warning"><LocalizedText>Optional: upload frame work or inspection evidence if available.</LocalizedText></p>}
                {["DELIVERED", "CUSTOMER_DELIVERY"].includes(task.code) && balance > 0 && <p className="my-workspace-warning danger"><AlertTriangle size={15}/><LocalizedText>Do not hand over the order until the full balance is paid.</LocalizedText></p>}
                {isInProgress && task.code === "INSURANCE_PROCESSING" && <InsuranceWorkflowAction
                  orderId={order.id}
                  request={order.insuranceRequest}
                  canCreate={canCreateInsuranceRequests}
                  canManage={canManageInsuranceRequests}
                  busy={busy}
                  runAction={run}
                />}
                {isInProgress && task.code === "FRAME_REQUEST" && <FrameProcurementAction
                  orderId={order.id}
                  request={order.frameProcurement}
                  products={products}
                  suppliers={suppliers}
                  baseCurrencyCode={baseCurrencyCode}
                  canProcure={canProcureFrames}
                  canReceive={canReceiveFrames}
                  busy={busy}
                  runAction={run}
                />}
                {isInProgress && ["LENS_PROCUREMENT", "LENS_SUPPLIER_ORDER"].includes(task.code) && lensRequirements.some((requirement) => requirement.orderNumber === order.number) && <LensProcurementWorkspace
                  requirements={lensRequirements.filter((requirement) => requirement.orderNumber === order.number)}
                  canQuote={canQuoteLens}
                  canApprove={canApproveLens}
                  canReceive={canReceiveLens}
                  currentUserId={currentUserId}
                  onNotice={(message, kind, href) => notify(message, kind, kind === "error" ? `#optical-order-${order.id}` : href, {
                    orderNumber: order.number,
                    stageLabel: task.label,
                  })}
                />}
                {isInProgress && ["ASSEMBLY", "FINAL_QUALITY_CONTROL", "LAB_CUTTING_FITTING", "FINAL_QC"].includes(task.code) && order.labJob && <LabJobCard
                  job={order.labJob}
                  workstations={labWorkstations.filter((workstation) => workstation.branchId === order.branchId)}
                  busy={busy}
                  canEdit={canManageLabJobs}
                  onSave={(payload) => run(() => updateLabJobAction(payload))}
                />}
                {isInProgress && task.code === "ASSEMBLY" && !order.labJob && canManageLabJobs && <LabJobForm
                  orderId={order.id}
                  busy={busy}
                  onCancel={() => undefined}
                  onSave={(payload) => { void run(() => createLabJobAction(payload)); }}
                />}
                {canAct && task.code === "DELIVERED" && order.status === "CUSTOMER_NOTIFIED" && balance === 0 && openIssues.length === 0 && <form className="my-workspace-handover" onSubmit={(event) => {
                  event.preventDefault();
                  const form = new FormData(event.currentTarget);
                  void run(() => recordOpticalCustodyEventAction({
                    orderId: order.id,
                    eventType: "CUSTOMER_HANDOVER",
                    handedToName: String(form.get("handedToName") ?? ""),
                    receivedByName: String(form.get("receivedByName") ?? ""),
                    identityRef: String(form.get("identityRef") ?? ""),
                    signatureRef: String(form.get("signatureRef") ?? ""),
                    receiverId: "",
                    note: String(form.get("note") ?? ""),
                  }));
                }}>
                  <strong><LocalizedText>Record customer handover</LocalizedText></strong>
                  <label><LocalizedText>Released by</LocalizedText><input name="handedToName" required minLength={2}/></label>
                  <label><LocalizedText>Received by</LocalizedText><input name="receivedByName" required minLength={2}/></label>
                  <label><LocalizedText>Identity reference</LocalizedText><input name="identityRef" required minLength={2}/></label>
                  <label><LocalizedText>Signed receipt reference</LocalizedText><input name="signatureRef" required minLength={2}/></label>
                  <label className="span-two"><LocalizedText>Handover note (optional)</LocalizedText><input name="note" maxLength={500}/></label>
                  <button className="primary-button action-button" disabled={busy}><LocalizedText>Confirm customer received order</LocalizedText></button>
                </form>}
                {canAct && task.code === "CUSTOMER_DELIVERY" && task.status === "READY" && <div className="my-workspace-stage-actions">
                  <button className="secondary-button" type="button" disabled={busy} onClick={() => void run(() => updateOpticalOrderWorkflowStageAction({ stageId: task.id, action: "START", notes: "" }), `#optical-order-${order.id}`)}><LocalizedText>Start handover</LocalizedText></button>
                </div>}
                {canAct && task.code === "CUSTOMER_DELIVERY" && isInProgress && balance === 0 && openIssues.length === 0 && <form className="my-workspace-handover" onSubmit={(event) => {
                  event.preventDefault();
                  const form = new FormData(event.currentTarget);
                  void run(() => updateOpticalOrderWorkflowStageAction({
                    stageId: task.id,
                    action: "COMPLETE",
                    handedToName: String(form.get("handedToName") ?? ""),
                    receivedByName: String(form.get("receivedByName") ?? ""),
                    identityRef: String(form.get("identityRef") ?? ""),
                    signatureRef: String(form.get("signatureRef") ?? ""),
                    notes: String(form.get("note") ?? ""),
                  }), `#optical-order-${order.id}`);
                }}>
                  <strong><LocalizedText>Confirm customer handover</LocalizedText>{order.warrantyIncluded ? <> · <LocalizedText>Include warranty card</LocalizedText></> : ""}</strong>
                  <label><LocalizedText>Released by</LocalizedText><input name="handedToName" defaultValue={employeeName} required minLength={2}/></label>
                  <label><LocalizedText>Received by</LocalizedText><input name="receivedByName" defaultValue={order.customer} required minLength={2}/></label>
                  <label><LocalizedText>Identity reference</LocalizedText><input name="identityRef" maxLength={100}/></label>
                  <label><LocalizedText>Signed receipt reference</LocalizedText><input name="signatureRef" maxLength={200}/></label>
                  <label className="span-two"><LocalizedText>Handover & warranty note (optional)</LocalizedText><input name="note" maxLength={500}/></label>
                  <button className="primary-button action-button" disabled={busy}><LocalizedText>Confirm customer received order</LocalizedText></button>
                </form>}
                {canAct && task.code === "MAIN_BRANCH_RECEPTION" && task.status === "READY" && <form className="my-workspace-complete-step" onSubmit={(event) => {
                  event.preventDefault();
                  const form = new FormData(event.currentTarget);
                  const checklistResults = Object.fromEntries(task.checklist.map((item) => [item, form.get(`check-${item}`) === "on"]));
                  void run(() => updateOpticalOrderWorkflowStageAction({ stageId: task.id, action: "RECEIVE", checklistResults, notes: String(form.get("notes") ?? "") }), `#optical-order-${order.id}`);
                }}>
                  <p><LocalizedText>The assigned employee confirms this delivery once. No Start step is needed.</LocalizedText></p>
                  {task.checklist.map((item) => <label className="workflow-checklist-item" key={item}><input type="checkbox" name={`check-${item}`} required defaultChecked={task.checklistResults[item] === true}/><LocalizedText>{item}</LocalizedText></label>)}
                  <label><LocalizedText>Receipt notes or package condition</LocalizedText><textarea name="notes" rows={2} maxLength={1000}/></label>
                  <button className="primary-button action-button" disabled={busy}><LocalizedText>Confirm receipt</LocalizedText></button>
                </form>}
                {canAct && task.code !== "DELIVERED" && task.code !== "CUSTOMER_DELIVERY" && task.code !== "MAIN_BRANCH_RECEPTION" && <div className="my-workspace-stage-actions">
                  {task.status === "READY" && <button className="secondary-button" type="button" disabled={busy} onClick={() => void run(() => updateOpticalOrderWorkflowStageAction({ stageId: task.id, action: "START", notes: "" }), `#optical-order-${order.id}`)}><LocalizedText>Start step</LocalizedText></button>}
                  {isInProgress && <form className="my-workspace-complete-step" onSubmit={(event) => {
                    event.preventDefault();
                    const form = new FormData(event.currentTarget);
                    void run(() => updateOpticalOrderWorkflowStageAction({
                      stageId: task.id,
                      action: "COMPLETE",
                      checklistResults: Object.fromEntries(task.checklist.map((item) => [item, form.get(`check-${item}`) === "on"])),
                      notes: String(form.get("notes") ?? ""),
                      handedToName: String(form.get("handedToName") ?? "") || undefined,
                      receivedByName: String(form.get("receivedByName") ?? "") || undefined,
                      dispatchReference: String(form.get("dispatchReference") ?? "") || undefined,
                      supplierReference: String(form.get("supplierReference") ?? "") || undefined,
                    }), `#optical-order-${order.id}`);
                  }}>
                    {task.checklist.map((item) => <label className="workflow-checklist-item" key={item}><input type="checkbox" name={`check-${item}`} required defaultChecked={task.checklistResults[item] === true}/><LocalizedText>{item}</LocalizedText></label>)}
                    {["OUTBOUND_DELIVERY", "RETURN_DELIVERY"].includes(task.code) && <>
                      <label><LocalizedText>Courier / handed to</LocalizedText><input name="handedToName" defaultValue={employeeName} required minLength={2}/></label>
                      <label><LocalizedText>Package / dispatch reference</LocalizedText><input name="dispatchReference" placeholder={`DSP-${order.number}`}/></label>
                    </>}
                    {["MAIN_BRANCH_RECEPTION", "BRANCH_RECEPTION"].includes(task.code) && <label><LocalizedText>Received by</LocalizedText><input name="receivedByName" defaultValue={employeeName} required minLength={2}/></label>}
                    {task.code === "LENS_SUPPLIER_ORDER" && <label><LocalizedText>Supplier order reference / invoice</LocalizedText><input name="supplierReference" maxLength={120}/></label>}
                    {["FRAME_REQUEST", "CUSTOMER_NOTIFICATION", "LENS_VERIFICATION", "FINAL_ASSEMBLY", "FINAL_QC", "BRANCH_RECEPTION"].includes(task.code) && <label><LocalizedText>{task.code === "CUSTOMER_NOTIFICATION" ? "Record how and when the customer was contacted" : task.code === "LENS_VERIFICATION" ? "Lens verification notes (checked OD/OS, coating, diameter vs order)" : task.code === "FINAL_ASSEMBLY" ? "Assembly, cleaning, case & accessories note" : task.code === "FINAL_QC" ? "Final quality inspection notes" : task.code === "BRANCH_RECEPTION" ? "Arrival condition note" : "Frame work and inspection notes"}</LocalizedText><textarea name="notes" rows={2} minLength={task.code === "FRAME_REQUEST" ? 10 : 3} required={["FRAME_REQUEST", "CUSTOMER_NOTIFICATION"].includes(task.code)} placeholder={t("Add step notes")}/></label>}
                    <button className="primary-button action-button" disabled={busy}><LocalizedText>{task.code === "LENS_SPECS_FORWARD" ? "Forward specs to supplier coordinator" : task.code === "LENS_VERIFICATION" ? "Confirm lenses match order & queue for lab" : task.code === "FINAL_QC" ? (order.isHubOrder ? "Pass QC & send to sales" : "Pass QC & queue return delivery") : task.code === "BRANCH_RECEPTION" ? "Confirm received in good condition" : "Complete this step"}</LocalizedText></button>
                  </form>}
                  {isInProgress && task.code === "LENS_VERIFICATION" && <button className="text-button danger-text" type="button" disabled={busy} onClick={() => {
                    const reason = window.prompt(t("Describe lens mismatch or defect to return to supplier coordinator:"));
                    if (reason && reason.trim().length >= 3) {
                      void run(() => updateOpticalOrderWorkflowStageAction({ stageId: task.id, action: "REJECT", notes: reason.trim() }), `#optical-order-${order.id}`);
                    }
                  }}><LocalizedText>Reject lenses & alert coordinator</LocalizedText></button>}
                </div>}
                {canReportIssue && <details className="my-workspace-stage-issue">
                  <summary><ShieldAlert size={15}/><LocalizedText>Report an issue on this order</LocalizedText></summary>
                  <form onSubmit={(event) => {
                    event.preventDefault();
                    const formElement = event.currentTarget;
                    const form = new FormData(formElement);
                    void run(() => reportOpticalOrderIssueAction({
                      orderId: order.id,
                      stageId: task.id,
                      category: String(form.get("category") ?? "UNKNOWN"),
                      severity: String(form.get("severity") ?? "NORMAL"),
                      description: String(form.get("description") ?? ""),
                      linkedEventId: "",
                    }), `#optical-order-${order.id}`).then((result) => {
                      if (!result.error) formElement.reset();
                    });
                  }}>
                    <label><LocalizedText>Severity</LocalizedText><select name="severity" defaultValue="NORMAL">{["LOW", "NORMAL", "HIGH", "CRITICAL"].map((severity) => <option key={severity} value={severity}><LocalizedText>{severity}</LocalizedText></option>)}</select></label>
                    <label><LocalizedText>Category</LocalizedText><select name="category" defaultValue="UNKNOWN">{["DATA_ENTRY", "SUPPLIER_DEFECT", "MANUFACTURING_DEFECT", "CUSTOMER_INFORMATION", "PRESCRIPTION_MEASUREMENT", "TRANSPORT_DAMAGE", "PROCESS_SYSTEM", "UNKNOWN"].map((category) => <option key={category} value={category}><LocalizedText>{category.replaceAll("_", " ")}</LocalizedText></option>)}</select></label>
                    <label className="span-two"><LocalizedText>Describe the problem and evidence</LocalizedText><textarea name="description" rows={3} minLength={5} maxLength={2000} required/></label>
                    <button className="secondary-button action-button" disabled={busy}><LocalizedText>Send issue alert</LocalizedText></button>
                  </form>
                </details>}
              </section>;
            })}
          </div>

          {(canCreateOrders || Boolean(permissionSet.has("workflow_step_customer_delivery")) || Boolean(permissionSet.has("collect_invoice_payments"))) && balance > 0 && <details className="my-workspace-payment">
            <summary><LocalizedText>Record an order payment</LocalizedText> · {balance.toFixed(2)} {baseCurrencyCode} <LocalizedText>remaining</LocalizedText></summary>
            <form onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              void run(() => recordOpticalOrderPaymentAction({
                orderId: order.id,
                amount: String(form.get("amount") ?? ""),
                method: String(form.get("method") ?? "CASH"),
                reference: String(form.get("reference") ?? ""),
                bankAccountId: String(form.get("bankAccountId") ?? ""),
              }));
            }}>
              <label><LocalizedText>Amount</LocalizedText><input name="amount" type="number" min="0.01" max={balance.toFixed(2)} step="0.01" required/></label>
              <label><LocalizedText>Payment method</LocalizedText><select name="method">{["CASH", "CARD", "BANK_TRANSFER", "DIGITAL"].map((method) => <option value={method} key={method}><LocalizedText>{method.replaceAll("_", " ")}</LocalizedText></option>)}</select></label>
              <label><LocalizedText>Payment reference</LocalizedText><input name="reference" maxLength={100}/></label>
              <label><LocalizedText>Bank account (if applicable)</LocalizedText><select name="bankAccountId"><option value=""><LocalizedText>Not selected</LocalizedText></option>{bankAccounts.filter((account) => account.currencyCode === baseCurrencyCode && (!account.branchId || account.branchId === order.branchId)).map((account) => <option key={account.id} value={account.id}>{account.name}{account.accountLastFour ? ` ···· ${account.accountLastFour}` : ""}</option>)}</select></label>
              <button className="secondary-button action-button" disabled={busy}><LocalizedText>Record payment</LocalizedText></button>
            </form>
          </details>}

          {canManageWorkflow && <details className="my-workspace-issue-report">
            <summary><LocalizedText>Report an issue on this order</LocalizedText></summary>
            <form onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              void run(() => reportOpticalOrderIssueAction({
                orderId: order.id,
                stageId: String(form.get("stageId") ?? ""),
                category: String(form.get("category") ?? "UNKNOWN"),
                severity: String(form.get("severity") ?? "NORMAL"),
                description: String(form.get("description") ?? ""),
                linkedEventId: "",
              }));
            }}>
              <label><LocalizedText>Related step</LocalizedText><select name="stageId"><option value=""><LocalizedText>Whole order</LocalizedText></option>{order.assignedStages.map((stage) => <option value={stage.id} key={stage.id}><LocalizedText>{stage.label}</LocalizedText></option>)}</select></label>
              <label><LocalizedText>Severity</LocalizedText><select name="severity">{["LOW", "NORMAL", "HIGH", "CRITICAL"].map((severity) => <option key={severity} value={severity}><LocalizedText>{severity}</LocalizedText></option>)}</select></label>
              <label><LocalizedText>Category</LocalizedText><select name="category">{["DATA_ENTRY", "SUPPLIER_DEFECT", "MANUFACTURING_DEFECT", "CUSTOMER_INFORMATION", "PRESCRIPTION_MEASUREMENT", "TRANSPORT_DAMAGE", "PROCESS_SYSTEM", "UNKNOWN"].map((category) => <option key={category} value={category}><LocalizedText>{category.replaceAll("_", " ")}</LocalizedText></option>)}</select></label>
              <label><LocalizedText>Describe the problem and evidence</LocalizedText><textarea name="description" rows={3} minLength={5} required/></label>
              <button className="secondary-button action-button" disabled={busy}><LocalizedText>Send issue alert</LocalizedText></button>
            </form>
          </details>}

          {(canManageDocuments || activeAssignedStages.length > 0) && <OpticalWorkflowDocuments
            orderId={order.id}
            stages={canManageDocuments ? order.assignedStages : activeAssignedStages}
            documents={order.documents}
            canManage={canManageDocuments}
            canUpload={canManageDocuments || activeAssignedStages.length > 0}
          />}
          </div>
        </article>;
      })}
      {!!tasks.length && !focusedOrderId && !visibleGroups.length && <section className="panel my-workspace-empty"><Search size={22}/><h2><LocalizedText>No work matches these filters</LocalizedText></h2><p><LocalizedText>Change the search or filter to see other assigned orders.</LocalizedText></p></section>}
    </section>
  </main>;
}
