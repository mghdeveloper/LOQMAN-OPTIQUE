"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ClipboardList, FlaskConical, Plus, Save } from "lucide-react";
import { SearchableMultiSelect, SearchableSelect } from "@/components/searchable-select";
import { LocalizedText, useI18n } from "@/components/language-provider";
import { OpticalWorkflowTemplateManager, type OpticalWorkflowTemplateOption } from "@/components/optical-workflow-template-manager";
import { OpticalWorkflowDocuments, type OpticalWorkflowDocumentItem } from "@/components/optical-workflow-documents";
import { OpticalBranchTransfer, type OpticalBranchTransferOption } from "@/components/optical-branch-transfer";
import { OpticalWorkflowTaskQueue, type OpticalWorkflowTask } from "@/components/optical-workflow-task-queue";
import {
  createLabJobAction,
  createOpticalOrderAction,
  createPrescriptionLensOrderAction,
  createOpticalOrderInsuranceRequestAction,
  createOpticalOrderFramePurchaseOrderAction,
  reserveReceivedOpticalOrderFrameAction,
  recordOpticalOrderPaymentAction,
  transitionOpticalOrderAction,
  updateInsuranceClaimRequestAction,
  updateLabJobAction,
  updateOpticalOrderWorkflowStageAction,
  migrateActiveOpticalOrderWorkflowAction,
  reportOpticalOrderIssueAction,
  updateOpticalOrderIssueAction,
  linkOpticalIssueEvidenceAction,
  verifyOpticalOrderIssueAction,
  closeVerifiedOpticalOrderIssueAction,
  createOpticalIssueCorrectiveActionAction,
  submitOpticalIssueCorrectiveActionAction,
  createLabWorkstationAction,
  startLabTimerAction,
  stopLabTimerAction,
  recordOpticalCustodyEventAction,
  createOpticalTaskAction,
  completeOpticalTaskAction,
} from "@/app/optical-sales-actions";
import { receivePurchaseOrderAction } from "@/app/actions";
import { getWorkflowStageCompletionLabel } from "@/lib/optical-workflow";
import {
  DEFAULT_STORE_WARRANTY_DETAILS,
  EXTERNAL_INSURANCE_PROVIDERS,
  getDefaultStoreWarrantyExpiry,
} from "@/lib/insurance-request-workflow";
import {
  createInitialInlineOnDemandLens,
  InlineOnDemandLensPanel,
  isInlineOnDemandLensReady,
  type InlineLensFamilyOption,
  type InlineLensPricingRuleOption,
  type InlineOnDemandLensState,
} from "@/components/inline-on-demand-lens-panel";

type Branch = { id: string; label: string; isMainHub?: boolean; defaultTaxRate?: number; paymentMethods: string[] };
type BankAccountOption = { id: string; branchId: string | null; name: string; accountLastFour: string | null; currencyCode: string };
type LabWorkstationOption = { id: string; branchId: string; name: string; code: string };
type OpticalTaskOption = { id: string; branchId: string; assigneeId: string | null; assignee: string | null; orderNumber: string | null; labJobNumber: string | null; title: string; description: string | null; type: string; status: string; priority: string; dueAt: string | null };
type CustodyEventOption = { id: string; orderId: string; eventType: string; status: string; handedToName: string | null; receivedByName: string | null; identityRef: string | null; occurredAt: string };
type Customer = { id: string; label: string };
type Employee = { id: string; label: string; branchId: string };
type CatalogItem = { id: string; sku: string; name: string; price: string; purchaseCost: string; taxRate: string; productType: string; lensSourcingType: string | null; inventoryTracked: boolean; inventory: { branchId: string; variantId: string | null; availableQuantity: number }[]; variants: { id: string; sku: string; color: string | null; size: string | null; price: string | null; purchaseCost: string | null; inventory: { branchId: string; availableQuantity: number }[] }[] };
type SupplierOption = { id: string; label: string; currencyCode: string };
type FrameProcurement = { id: string; status: string; productId: string; variantId: string | null; quantity: number; productName: string; productSku: string; supplierName: string; purchaseOrderId: string | null; purchaseOrderItemId: string | null; purchaseOrderNumber: string | null; purchaseOrderStatus: string | null; remainingQuantity: number; stockReserved: boolean };
type PrescriptionOption = { id: string; customerId: string; label: string; isExpired?: boolean; expiresAt?: string | null };
type LabQualityCheck = { prescriptionVerified: boolean; rightLeftVerified: boolean; markingsVerified: boolean; edgingAndFitVerified: boolean; opticalQualityPassed: boolean; physicalQualityPassed: boolean; notes: string };
type LabJob = { id: string; number: string; status: string; cost: string; dueDate: string | null; trackingNumber: string | null; lensSpecifications: string; qualityCheck: LabQualityCheck | null; events: { id: string; status: string; note: string | null; createdAt: string }[] };
type Order = {
  id: string;
  branchId: string;
  number: string;
  status: string;
  total: string;
  deposit: string;
  paidAmount: string;
  expectedAt: string | null;
  createdAt: string;
  branch: string;
  customer: string;
  customerId: string;
  insuranceRequest: InsuranceRequest | null;
  frameProcurement: FrameProcurement | null;
  prescriptionId: string | null;
  lensOrderDetails: unknown;
  notes: string | null;
  items: { id: string; description: string; quantity: number; unitPrice: string }[];
  events: { id: string; status: string; description: string | null; createdAt: string }[];
  payments: { id: string; amount: string; method: string; createdAt: string }[];
  invoiceId: string | null;
  invoiceNumber: string | null;
  paperworkInvoiceReference: string | null;
  labJob: LabJob | null;
  workflowStages: WorkflowStage[];
  issues: WorkflowIssue[];
  workflowDocuments: OpticalWorkflowDocumentItem[];
  branchTransfer: OpticalBranchTransferOption | null;
};
type WorkflowEvent = { id: string; action: string; actorName: string; role: string | null; previousStatus: string | null; newStatus: string | null; notes: string | null; createdAt: string; relatedEventId: string | null; previousDueAt: string | null; newDueAt: string | null; previousAssignee: string | null; newAssignee: string | null };
type InsuranceRequest = { id: string; number: string; status: string; insurerName: string; policyNumber?: string | null; memberNumber?: string | null; claimReference: string | null; notes: string | null };
type WorkflowStage = { id: string; code: string; label: string; status: string; effectiveState?: string; readinessReasons?: string[]; dependencyRules?: { id: string; explanation: string; state?: string; mandatory: boolean; overridePermissions: string[] }[]; required: boolean; assignedEmployeeId: string | null; assignedEmployeeName: string | null; assignedDepartment: string | null; assignedDepartmentId: string | null; assignedRoleId: string | null; assignedRoleName: string | null; dueAt: string | null; instructions: string; checklist: string[]; checklistResults: Record<string, boolean>; events: WorkflowEvent[] };
type WorkflowIssue = { id: string; issueNumber: string; category: string; subcategory: string | null; severity: string; status: string; blockScope: string; affectedResources: unknown; affectedTaskCodes: unknown; supplierReference: string | null; customerReference: string | null; shipmentReference: string | null; recurrenceOfId: string | null; description: string; stageId: string | null; linkedEventId: string | null; reporterName: string; assignedEmployeeId: string | null; assignedEmployeeName: string | null; rootCause: string | null; rootCauseCategory: string | null; investigationFindings: string | null; correctionPerformed: string | null; correctiveAction: string | null; preventiveAction: string | null; resolutionNotes: string | null; verificationMethod: string | null; verificationResult: string | null; evidence: { id: string; documentId: string; documentName: string; evidenceType: string; description: string | null; uploadedBy: string; createdAt: string }[]; correctiveActions: { id: string; type: string; title: string; description: string; status: string; assigneeName: string | null; dueAt: string | null; completionNotes: string | null }[] };
type ManualOrderProductType =
  | "UNCLASSIFIED"
  | "OPTICAL_FRAME"
  | "SUNGLASSES"
  | "COMPLETE_PRESCRIPTION_GLASSES"
  | "CONTACT_LENSES"
  | "OPTICAL_ACCESSORY"
  | "OPTICAL_SERVICE";
type Line = {
  key: number;
  productId: string;
  variantId: string;
  description: string;
  quantity: number;
  unitPrice: string;
  manualPriceOverride?: boolean;
  isUnregistered?: boolean;
  customProductType?: ManualOrderProductType;
};

function getDefaultWorkflowTemplate(templates: OpticalWorkflowTemplateOption[], branchId: string) {
  return templates.find((template) => template.isDefault && template.branchId === branchId)
    ?? templates.find((template) => template.isDefault && template.branchId === null)
    ?? null;
}

const money = (value: string | number) => `${new Intl.NumberFormat("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value))} MAD`;
const orderNext: Record<string, string[]> = {
  NEW: ["CONFIRMED", "CANCELLED"], CONFIRMED: ["WAITING_FOR_LENSES", "IN_LABORATORY", "CANCELLED"],
  WAITING_FOR_LENSES: ["IN_LABORATORY", "CANCELLED"], IN_LABORATORY: ["QUALITY_CONTROL", "CANCELLED"],
  QUALITY_CONTROL: ["READY", "IN_LABORATORY", "CANCELLED"], READY: ["CUSTOMER_NOTIFIED"],
  CUSTOMER_NOTIFIED: [], DELIVERED: [], CANCELLED: [],
};
const labNext: Record<string, string[]> = {
  NEW: ["PREPARING", "SENT", "CANCELLED"],
  PREPARING: ["SENT", "CANCELLED"],
  SENT: ["ACCEPTED", "IN_PRODUCTION", "CANCELLED"],
  ACCEPTED: ["IN_PRODUCTION", "CANCELLED"],
  IN_PRODUCTION: ["SHIPPED", "REMAKE", "CANCELLED"],
  SHIPPED: ["RECEIVED", "REMAKE"],
  RECEIVED: ["QUALITY_CONTROL", "REMAKE"],
  QUALITY_CONTROL: ["READY", "REMAKE"],
  REMAKE: ["SENT", "IN_PRODUCTION", "CANCELLED"],
  READY: [],
  CANCELLED: [],
};

export function OpticalOrderWorkspace({
  orders,
  branches,
  transferBranches,
  mainHubBranchId,
  mainHubEmployees,
  bankAccounts,
  customers,
  employees,
  products,
  prescriptions,
  canCreate,
  canViewWorkflow,
  canManageWorkflow,
  permittedStageCodes,
  currentEmployeeIds,
  canCreateInsuranceRequests,
  canManageInsuranceRequests,
  canProcureFrames,
  canReceiveFrames,
  suppliers,
  baseCurrencyCode,
  workflowTemplates,
  editableWorkflowTemplates,
  canManageGlobalTemplates,
  workflowDepartments,
  workflowRoles,
  workflowTasks,
  workflowTasksAsOf,
  labWorkstations,
  opticalTasks,
  custodyEvents,
  view,
}: {
  orders: Order[];
  branches: Branch[];
  transferBranches: { id: string; label: string }[];
  mainHubBranchId: string | null;
  mainHubEmployees: Employee[];
  bankAccounts: BankAccountOption[];
  customers: Customer[];
  employees: Employee[];
  products: CatalogItem[];
  prescriptions: PrescriptionOption[];
  canCreate: boolean;
  canViewWorkflow: boolean;
  canManageWorkflow: boolean;
  permittedStageCodes: string[] | "ALL";
  currentEmployeeIds: string[];
  canCreateInsuranceRequests: boolean;
  canManageInsuranceRequests: boolean;
  canProcureFrames: boolean;
  canReceiveFrames: boolean;
  suppliers: SupplierOption[];
  baseCurrencyCode: string;
  workflowTemplates: OpticalWorkflowTemplateOption[];
  editableWorkflowTemplates: OpticalWorkflowTemplateOption[];
  canManageGlobalTemplates: boolean;
  workflowDepartments: { id: string; label: string }[];
  workflowRoles: { id: string; label: string }[];
  workflowTasks: OpticalWorkflowTask[];
  workflowTasksAsOf: string;
  labWorkstations: LabWorkstationOption[];
  opticalTasks: OpticalTaskOption[];
  custodyEvents: CustodyEventOption[];
  view: "orders" | "laboratory";
}) {
  const [creating, setCreating] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [paymentOrder, setPaymentOrder] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("CASH");
  const [labOrder, setLabOrder] = useState("");
  const router = useRouter();
  const { t } = useI18n();

  async function run<T extends object>(action: (input: T) => Promise<{ error?: string; success?: string }>, input: T): Promise<{ error?: string; success?: string }> {
    setBusy(true);
    setMessage("");
    try {
      const result = await action(input);
      setError(Boolean(result.error));
      setMessage(result.error ?? result.success ?? "Saved.");
      if (!result.error) router.refresh();
      return result;
    } finally { setBusy(false); }
  }
  async function runWorkflow(action: () => Promise<{ error?: string; success?: string }>) {
    setBusy(true);
    setMessage("");
    try {
      const result = await action();
      setError(Boolean(result.error));
      setMessage(result.error ?? result.success ?? "Saved.");
      if (!result.error) router.refresh();
    } finally { setBusy(false); }
  }

  return <div className="optical-orders-workspace">
    {view === "orders" && <div className="workspace-toolbar"><p>Prescription values are snapshotted when an order is created, so later clinical edits do not change the order.</p>{canCreate && <button className="primary-button action-button" onClick={() => setCreating(!creating)}><Plus size={16}/>New optical order</button>}</div>}
    {message && <p className={error ? "form-error" : "form-success"} role={error ? "alert" : "status"}><LocalizedText>{message}</LocalizedText></p>}
    {(view === "laboratory" || view === "orders") && canManageWorkflow && <details className="optical-operations-panel">
      <summary>Laboratory operations · {labWorkstations.length} workstations · {opticalTasks.length} open tasks · {custodyEvents.length} custody events</summary>
      <div className="management-form">
        <form onSubmit={(event) => {
          event.preventDefault();
          const f = new FormData(event.currentTarget);
          void run(createLabWorkstationAction, { branchId: String(f.get("branchId")), name: String(f.get("name")), code: String(f.get("code")) });
        }}>
          <h3>Create laboratory workstation</h3>
          <label>Branch<SearchableSelect ariaLabel="Workstation branch" name="branchId" required defaultValue={branches[0]?.id ?? ""} options={branches.map((branch) => ({ value: branch.id, label: branch.label }))}/></label>
          <label>Name<input name="name" required maxLength={80}/></label>
          <label>Code<input name="code" required maxLength={30}/></label>
          <button className="primary-button action-button" disabled={busy}>Create workstation</button>
        </form>
        <form onSubmit={(event) => {
          event.preventDefault();
          const f = new FormData(event.currentTarget);
          void run(createOpticalTaskAction, {
            branchId: String(f.get("branchId")),
            assigneeId: String(f.get("assigneeId") ?? ""),
            orderId: String(f.get("orderId") ?? ""),
            labJobId: "",
            title: String(f.get("title")),
            description: String(f.get("description") ?? ""),
            type: String(f.get("type") ?? "WORK"),
            priority: String(f.get("priority") ?? "NORMAL") as "LOW" | "NORMAL" | "HIGH" | "URGENT",
            dueAt: String(f.get("dueAt") ?? ""),
          });
        }}>
          <h3>Create optical task</h3>
          <label>Branch<SearchableSelect ariaLabel="Task branch" name="branchId" required defaultValue={branches[0]?.id ?? ""} options={branches.map((branch) => ({ value: branch.id, label: branch.label }))}/></label>
          <label>Assignee<SearchableSelect ariaLabel="Task assignee" name="assigneeId" placeholder="Unassigned" options={[{ value: "", label: "Unassigned" }, ...employees.map((employee) => ({ value: employee.id, label: `${employee.label} · ${employee.branchId}` }))]}/></label>
          <label>Linked order<SearchableSelect ariaLabel="Task order" name="orderId" placeholder="Not linked" options={[{ value: "", label: "Not linked" }, ...orders.map((order) => ({ value: order.id, label: order.number }))]}/></label>
          <label>Title<input name="title" required maxLength={120}/></label>
          <label>Description<input name="description" maxLength={1000}/></label>
          <label>Type<SearchableSelect ariaLabel="Task type" name="type" defaultValue="WORK" options={["WORK", "LAB", "CUSTODY", "SUPPLIER", "CUSTOMER"].map((type) => ({ value: type, label: type }))}/></label>
          <label>Priority<SearchableSelect ariaLabel="Task priority" name="priority" defaultValue="NORMAL" options={["LOW", "NORMAL", "HIGH", "URGENT"].map((priority) => ({ value: priority, label: priority }))}/></label>
          <label>Due time<input name="dueAt" type="datetime-local"/></label>
          <button className="primary-button action-button" disabled={busy}>Create task</button>
        </form>
      </div>
      <div className="order-payment-list">
        <strong>Open operational tasks</strong>
        {opticalTasks.map((task) => <span key={task.id}>{task.priority} · {task.title} · {task.assignee ?? "Unassigned"} · {task.dueAt ? new Date(task.dueAt).toLocaleString() : "No due time"} <button className="text-button" type="button" disabled={busy} onClick={() => void runWorkflow(() => completeOpticalTaskAction(task.id))}>Complete</button></span>)}
      </div>
      <details className="order-history"><summary>Custody timeline · {custodyEvents.length}</summary>{custodyEvents.map((event) => <p key={event.id}><strong>{event.eventType.replaceAll("_", " ")}</strong> · {new Date(event.occurredAt).toLocaleString()} · {event.receivedByName ?? event.handedToName ?? "Recorded"}{event.identityRef ? ` · ID ${event.identityRef}` : ""}</p>)}</details>
    </details>}
    {canManageWorkflow && view === "orders" && <OpticalWorkflowTemplateManager templates={editableWorkflowTemplates} branches={branches} canManageGlobal={canManageGlobalTemplates} departments={workflowDepartments} roles={workflowRoles}/>}
    {canViewWorkflow && view === "orders" && <OpticalWorkflowTaskQueue tasks={workflowTasks} now={workflowTasksAsOf}/>}
    {creating && <OrderForm branches={branches} mainHubBranchId={mainHubBranchId} mainHubEmployees={mainHubEmployees} bankAccounts={bankAccounts} baseCurrencyCode={baseCurrencyCode} customers={customers} employees={employees} products={products} prescriptions={prescriptions} workflowTemplates={workflowTemplates} busy={busy} onCancel={() => setCreating(false)} onSave={(payload) => run(createOpticalOrderAction, payload)} />}
    <div className="optical-order-list">
      {orders.filter((order) => view === "orders" || Boolean(order.labJob)).map((order) => <article className="optical-order-card" id={`optical-order-${order.id}`} key={order.id}>
        <div className="optical-order-head"><div className="order-number-icon"><ClipboardList size={18}/></div><div className="order-title"><span className="eyebrow">{order.number} · {order.branch}</span><h2>{order.customer}</h2><p>{new Date(order.createdAt).toLocaleDateString()} · expected {order.expectedAt ? new Date(order.expectedAt).toLocaleDateString() : "not set"}</p></div><span className={`status-pill status-${order.status.toLowerCase()}`}>{order.status.replaceAll("_", " ")}</span></div>
        <div className="order-item-list">{order.items.map((item) => <div key={item.id}><span>{item.description} × {item.quantity}</span><strong>{money(Number(item.unitPrice) * item.quantity)}</strong></div>)}</div>
        <LensOrderSummary details={order.lensOrderDetails} currencyCode={baseCurrencyCode} />
        <div className="order-total-row"><span>Total · paid · balance</span><strong>{money(order.total)} · {money(order.paidAmount)} · {money(Math.max(0, Number(order.total) - Number(order.paidAmount)))}</strong></div>
        {(order.invoiceId || order.paperworkInvoiceReference) && <div className="order-reference-strip">{order.invoiceId && <Link href={`/invoices/${order.invoiceId}`}>Finance invoice {order.invoiceNumber}</Link>}{order.paperworkInvoiceReference && <span><LocalizedText>Paperwork invoice ID</LocalizedText>: <strong>{order.paperworkInvoiceReference}</strong></span>}</div>}
        {canManageWorkflow && <CustodyEventForm orderId={order.id} busy={busy} onSave={(payload) => void run(recordOpticalCustodyEventAction, payload)}/>}
        {["READY", "CUSTOMER_NOTIFIED"].includes(order.status) && Number(order.paidAmount) < Number(order.total) && <p className="order-note"><LocalizedText>Full payment is required before customer handover.</LocalizedText></p>}
        {order.notes && <p className="order-note">{order.notes}</p>}
        <OpticalBranchTransfer
          orderId={order.id}
          currentBranchId={order.branchId}
          branches={transferBranches}
          transfer={order.branchTransfer}
          canManage={canManageWorkflow}
          busy={busy}
          runAction={(action) => void runWorkflow(action)}
        />
        {canViewWorkflow && <WorkflowPanel
          orderId={order.id}
          orderNumber={order.number}
          branchId={order.branchId}
          isFullyPaid={Number(order.paidAmount) >= Number(order.total)}
          stages={order.workflowStages}
          issues={order.issues}
          documents={order.workflowDocuments}
          employees={employees}
          departments={workflowDepartments}
          roles={workflowRoles}
          canManage={canManageWorkflow}
          permittedStageCodes={permittedStageCodes}
          currentEmployeeIds={currentEmployeeIds}
          workflowTemplates={editableWorkflowTemplates.filter((template) => template.isActive && (!template.branchId || template.branchId === order.branchId))}
          canCreateInsurance={canCreateInsuranceRequests}
          canManageInsurance={canManageInsuranceRequests}
          insuranceRequest={order.insuranceRequest}
          frameProcurement={order.frameProcurement}
          canProcureFrame={canProcureFrames}
          canReceiveFrames={canReceiveFrames}
          products={products}
          suppliers={suppliers}
          baseCurrencyCode={baseCurrencyCode}
          busy={busy}
          runAction={runWorkflow}
        />}
        <div className="order-actions">
          {canCreate && orderNext[order.status]?.filter((status) => status !== "DELIVERED" || Number(order.paidAmount) >= Number(order.total)).length > 0 && <form onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            void run(transitionOpticalOrderAction, { orderId: order.id, status: String(form.get("status")) as Parameters<typeof transitionOpticalOrderAction>[0]["status"], note: String(form.get("note") ?? "") });
          }}><SearchableSelect ariaLabel="Order status" name="status" defaultValue={orderNext[order.status].filter((status) => status !== "DELIVERED" || Number(order.paidAmount) >= Number(order.total))[0]} options={orderNext[order.status].filter((status) => status !== "DELIVERED" || Number(order.paidAmount) >= Number(order.total)).map((status) => ({ value: status, label: t(status.replaceAll("_", " ")) }))}/><input name="note" placeholder={t("Update note (optional)")}/><button className="secondary-button action-button" disabled={busy}>Update status</button></form>}
          {canCreate && !["DELIVERED", "CANCELLED"].includes(order.status) && Number(order.total) > Number(order.paidAmount) && <button className="text-button" onClick={() => setPaymentOrder(paymentOrder === order.id ? "" : order.id)}>Record payment</button>}
          {canCreate && ["CONFIRMED", "WAITING_FOR_LENSES", "IN_LABORATORY"].includes(order.status) && !order.labJob && <button className="text-button" onClick={() => setLabOrder(labOrder === order.id ? "" : order.id)}><FlaskConical size={14}/>Send to laboratory</button>}
        </div>
        {paymentOrder === order.id && <form className="inline-edit-form" onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          void run(recordOpticalOrderPaymentAction, { orderId: order.id, amount: String(form.get("amount")), method: paymentMethod, reference: String(form.get("reference") ?? ""), bankAccountId: String(form.get("bankAccountId") ?? "") });
          setPaymentOrder("");
        }}><input name="amount" required type="number" min="0.01" step="0.01" max={(Number(order.total) - Number(order.paidAmount)).toFixed(2)} placeholder="Amount"/><SearchableSelect ariaLabel="Payment method" name="method" value={paymentMethod} options={(branches.find((branch) => branch.id === order.branchId)?.paymentMethods.length ? branches.find((branch) => branch.id === order.branchId)!.paymentMethods : ["CASH", "CARD", "BANK_TRANSFER", "DIGITAL"]).map((method) => ({ value: method, label: method.replaceAll("_", " ") }))} onChange={setPaymentMethod}/>{paymentMethod !== "CASH" && <SearchableSelect ariaLabel="Payment bank account" name="bankAccountId" required={paymentMethod === "BANK_TRANSFER"} placeholder="Optional bank account" options={[{ value: "", label: paymentMethod === "BANK_TRANSFER" ? "Select bank account" : "No bank ledger" }, ...bankAccounts.filter((account) => account.currencyCode === baseCurrencyCode && (account.branchId === null || account.branchId === order.branchId)).map((account) => ({ value: account.id, label: `${account.name}${account.accountLastFour ? ` ···· ${account.accountLastFour}` : ""}` }))]}/>}<input name="reference" placeholder="Reference"/><button className="primary-button action-button" disabled={busy}>Save payment</button></form>}
        {labOrder === order.id && <LabJobForm orderId={order.id} busy={busy} onCancel={() => setLabOrder("")} onSave={(payload) => run(createLabJobAction, payload)}/>}
        {order.labJob && <LabJobCard job={order.labJob} workstations={labWorkstations.filter((workstation) => workstation.branchId === order.branchId)} busy={busy} canEdit={canCreate} onSave={(payload) => run(updateLabJobAction, payload)}/>}
        <details className="order-history"><summary>Order timeline · {order.events.length}</summary>{order.events.map((event) => <p key={event.id}><strong>{event.status.replaceAll("_", " ")}</strong> · {new Date(event.createdAt).toLocaleString()}{event.description ? ` · ${event.description}` : ""}</p>)}</details>
        {order.payments.length > 0 && <div className="order-payment-list"><strong>Payments</strong>{order.payments.map((payment) => <span key={payment.id}>{money(payment.amount)} · {payment.method} · {new Date(payment.createdAt).toLocaleDateString()}</span>)}</div>}
      </article>)}
    </div>
    {!orders.some((order) => view === "orders" || Boolean(order.labJob)) && <div className="empty-inline">{view === "laboratory" ? "No laboratory jobs are linked to active optical orders." : "No optical orders have been created yet."}</div>}
  </div>;
}

function LensOrderSummary({ details, currencyCode }: { details: unknown; currencyCode: string }) {
  if (!details || typeof details !== "object" || Array.isArray(details)) return null;
  const data = details as Record<string, unknown>;
  if (data.source !== "CUSTOM_MADE") return null;
  const family = data.family && typeof data.family === "object" ? data.family as Record<string, unknown> : {};
  const right = data.right && typeof data.right === "object" ? data.right as Record<string, unknown> : {};
  const left = data.left && typeof data.left === "object" ? data.left as Record<string, unknown> : {};
  const pricing = data.pricing && typeof data.pricing === "object" ? data.pricing as Record<string, unknown> : null;
  const choices = data.characteristics && typeof data.characteristics === "object" ? data.characteristics as Record<string, unknown> : {};
  const rxLabel = (eye: Record<string, unknown>) => `SPH ${String(eye.sph ?? "—")} · CYL ${String(eye.cyl ?? "—")} · AXIS ${String(eye.axis ?? "—")} · ADD ${String(eye.add ?? "—")}`;
  return <details className="order-history lens-order-summary"><summary>Made on demand lens · prescription, characteristics & price</summary>
    <p><strong>{String(family.name ?? "Custom lens")}</strong>{family.manufacturer ? ` · ${String(family.manufacturer)}` : ""}</p>
    <p>OD: {rxLabel(right)}<br/>OS: {rxLabel(left)}</p>
    {data.minimumDiameter !== undefined && <p>Minimum diameter: {String(data.minimumDiameter)} mm</p>}
    {typeof data.frameMeasurements === "string" && data.frameMeasurements && <p>Frame measurements: {data.frameMeasurements}</p>}
    {typeof data.fittingMeasurements === "string" && data.fittingMeasurements && <p>Fitting measurements: {data.fittingMeasurements}</p>}
    {Object.entries(choices).filter(([, value]) => value !== null && value !== "" && (!Array.isArray(value) || value.length > 0)).length > 0 && <p>{Object.entries(choices).filter(([, value]) => value !== null && value !== "" && (!Array.isArray(value) || value.length > 0)).map(([key, value]) => `${key}: ${Array.isArray(value) ? value.join(", ") : String(value)}`).join(" · ")}</p>}
    {pricing && <p><strong>Calculated lens price: {new Intl.NumberFormat("en", { style: "currency", currency: currencyCode }).format(Number(pricing.totalInclTax ?? pricing.netSellingExclTax ?? 0))}</strong></p>}
  </details>;
}

type CustodyPayload = Parameters<typeof recordOpticalCustodyEventAction>[0];

function CustodyEventForm({ orderId, busy, onSave }: {
  orderId: string;
  busy: boolean;
  onSave: (payload: CustodyPayload) => void;
}) {
  const [eventType, setEventType] = useState<CustodyPayload["eventType"]>("BRANCH_RECEIVED");
  const { t } = useI18n();
  const isCustomerHandover = eventType === "CUSTOMER_HANDOVER";
  return <form className="inline-edit-form" onSubmit={(event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    onSave({
      orderId,
      eventType,
      handedToName: String(form.get("handedToName") ?? ""),
      receivedByName: String(form.get("receivedByName") ?? ""),
      identityRef: String(form.get("identityRef") ?? ""),
      signatureRef: String(form.get("signatureRef") ?? ""),
      receiverId: String(form.get("receiverId") ?? ""),
      note: String(form.get("note") ?? ""),
    });
  }}>
    <SearchableSelect ariaLabel={t("Custody event")} name="eventType" value={eventType} onChange={(value) => setEventType(value as CustodyPayload["eventType"])} options={["BRANCH_RECEIVED", "LAB_SENT", "LAB_RECEIVED", "CUSTOMER_HANDOVER"].map((type) => ({ value: type, label: t(type.replaceAll("_", " ")) }))}/>
    {isCustomerHandover && <p className="order-note"><LocalizedText>Handover requires customer notification, full payment, recipient name, identity reference, and signature reference.</LocalizedText></p>}
    <label><LocalizedText>Handed to</LocalizedText><input name="handedToName" required={isCustomerHandover} placeholder={t("Person releasing the order")}/></label>
    <label><LocalizedText>Received by</LocalizedText><input name="receivedByName" required={isCustomerHandover} placeholder={t("Customer or authorized recipient")}/></label>
    <label><LocalizedText>Identity reference</LocalizedText><input name="identityRef" required={isCustomerHandover} placeholder={t("ID reference")}/></label>
    <label><LocalizedText>Signature reference</LocalizedText><input name="signatureRef" required={isCustomerHandover} placeholder={t("Record signed receipt reference")}/></label>
    <label><LocalizedText>Custody note</LocalizedText><input name="note" placeholder={t("Optional handover notes")}/></label>
    <button className="secondary-button action-button" disabled={busy}><LocalizedText>Record custody</LocalizedText></button>
  </form>;
}

function WorkflowPanel({
  orderId,
  orderNumber,
  branchId,
  isFullyPaid,
  stages,
  issues,
  documents,
  employees,
  departments,
  roles,
  canManage,
  permittedStageCodes,
  currentEmployeeIds,
  workflowTemplates,
  canCreateInsurance,
  canManageInsurance,
  insuranceRequest,
  frameProcurement,
  canProcureFrame,
  canReceiveFrames,
  products,
  suppliers,
  baseCurrencyCode,
  busy,
  runAction,
}: {
  orderId: string;
  orderNumber: string;
  branchId: string;
  isFullyPaid: boolean;
  stages: WorkflowStage[];
  issues: WorkflowIssue[];
  documents: OpticalWorkflowDocumentItem[];
  employees: Employee[];
  departments: { id: string; label: string }[];
  roles: { id: string; label: string }[];
  canManage: boolean;
  permittedStageCodes: string[] | "ALL";
  currentEmployeeIds: string[];
  workflowTemplates: OpticalWorkflowTemplateOption[];
  canCreateInsurance: boolean;
  canManageInsurance: boolean;
  insuranceRequest: InsuranceRequest | null;
  frameProcurement: FrameProcurement | null;
  canProcureFrame: boolean;
  canReceiveFrames: boolean;
  products: CatalogItem[];
  suppliers: SupplierOption[];
  baseCurrencyCode: string;
  busy: boolean;
  runAction: (action: () => Promise<{ error?: string; success?: string }>) => void;
}) {
  const { t, locale } = useI18n();
  const [issueStage, setIssueStage] = useState("");
  const [migrationTemplateId, setMigrationTemplateId] = useState(workflowTemplates[0]?.id ?? "");
  const branchEmployees = employees.filter((employee) => employee.branchId === branchId);
  const canExecuteStage = (stageCode: string) => permittedStageCodes === "ALL" || permittedStageCodes.includes(stageCode);
  const confirmations = stages.flatMap((stage) => stage.events
    .filter((event) => event.action === "STAGE_COMPLETED" || event.action === "STAGE_RECEIVED")
    .map((event) => ({ stage, event })));
  if (!stages.length) return <p className="workflow-not-initialized"><LocalizedText>Workflow tracking was not initialized for this legacy order.</LocalizedText></p>;

  return <details className="optical-workflow-panel">
    <summary><LocalizedText>Operational workflow</LocalizedText> · {stages.filter((stage) => ["COMPLETED", "SKIPPED"].includes(stage.status)).length}/{stages.length} <LocalizedText>stages complete</LocalizedText> · {issues.filter((issue) => !["RESOLVED", "VERIFIED", "CLOSED"].includes(issue.status)).length} <LocalizedText>open issues</LocalizedText></summary>
    <div className="optical-workflow-stages">
      {stages.map((stage, stageIndex) => <article className={`optical-workflow-stage is-${stage.status.toLowerCase().replaceAll("_", "-")}`} key={stage.id}>
        <div className="workflow-stage-heading">
          <div className="workflow-stage-title"><span className="workflow-stage-index">{String(stageIndex + 1).padStart(2, "0")}</span><div><strong><LocalizedText>{stage.label}</LocalizedText></strong><span className="workflow-order-identifier">{orderNumber}</span></div></div>
          <span className={`status-pill status-${(stage.effectiveState ?? stage.status).toLowerCase()}`}><LocalizedText>{(stage.effectiveState ?? stage.status).replaceAll("_", " ")}</LocalizedText></span>
        </div>
        <p className="workflow-stage-meta">
          {stage.assignedEmployeeName ? <><LocalizedText>Assigned</LocalizedText>: {stage.assignedEmployeeName}</> : stage.assignedDepartment ? <><LocalizedText>Assigned department</LocalizedText>: {stage.assignedDepartment}</> : stage.assignedRoleName ? <><LocalizedText>Assigned role</LocalizedText>: {stage.assignedRoleName}</> : <LocalizedText>Unassigned</LocalizedText>}
          {stage.dueAt ? <> · <LocalizedText>Due</LocalizedText> {new Date(stage.dueAt).toLocaleDateString(locale === "ar" ? "ar-MA" : locale === "fr" ? "fr-FR" : "en-US")}</> : ""}
          {stage.required ? <> · <LocalizedText>Required</LocalizedText></> : <> · <LocalizedText>Optional</LocalizedText></>}
        </p>
        {stage.instructions && <p className="order-note"><strong><LocalizedText>Stage instructions</LocalizedText>:</strong> {stage.instructions}</p>}
        {(stage.readinessReasons?.length ?? 0) > 0 && <ul className="order-note workflow-readiness-reasons">{stage.readinessReasons?.map((reason, index) => <li key={`${stage.id}:reason:${index}`}>{reason}</li>)}</ul>}
        {canManage && stage.dependencyRules?.filter((dependency) => dependency.mandatory && dependency.state === "MISSING" && dependency.overridePermissions.length).map((dependency) => <form className="inline-edit-form" key={`${stage.id}:override:${dependency.id}`} onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          runAction(() => updateOpticalOrderWorkflowStageAction({ stageId: stage.id, action: "OVERRIDE_DEPENDENCY", dependencyId: dependency.id, notes: String(form.get("reason") ?? "") }));
        }}>
          <p>{dependency.explanation}</p>
          <input name="reason" required minLength={5} maxLength={1000} placeholder={t("Record the authorized override reason")}/>
          <button type="submit" className="secondary-button" disabled={busy}><LocalizedText>Authorize and override dependency</LocalizedText></button>
        </form>)}
        {canManage && !["COMPLETED", "SKIPPED", "CANCELLED"].includes(stage.status) && <form className="inline-edit-form" onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          runAction(() => updateOpticalOrderWorkflowStageAction({ stageId: stage.id, action: "MARK_NOT_APPLICABLE", notes: String(form.get("reason") ?? "") }));
        }}>
          <label><LocalizedText>Reason this stage does not apply</LocalizedText><input name="reason" required minLength={3} maxLength={1000}/></label>
          <button type="submit" className="text-button" disabled={busy}><LocalizedText>Mark not applicable</LocalizedText></button>
        </form>}
        {canManage && stageIndex === 0 && workflowTemplates.length > 0 && <details className="inline-edit-form">
          <summary><LocalizedText>Migrate active order workflow</LocalizedText></summary>
          <p><LocalizedText>Completed stages are preserved. This controlled change is recorded in the order audit history.</LocalizedText></p>
          <SearchableSelect ariaLabel="Workflow migration template" value={migrationTemplateId} onChange={setMigrationTemplateId} options={workflowTemplates.map((template) => ({ value: template.id, label: `${template.name} · r${template.revision}` }))}/>
          <form onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const template = workflowTemplates.find((candidate) => candidate.id === migrationTemplateId);
            if (!template) return;
            runAction(() => migrateActiveOpticalOrderWorkflowAction({ orderId, templateId: template.id, templateRevision: template.revision, reason: String(form.get("reason") ?? "") }));
          }}>
            <label><LocalizedText>Migration reason</LocalizedText><textarea name="reason" required minLength={10} maxLength={1000} placeholder={t("Explain why the active order needs a new workflow")}/></label>
            <button type="submit" className="secondary-button" disabled={busy}><LocalizedText>Review and migrate workflow</LocalizedText></button>
          </form>
        </details>}
        {stage.code === "INSURANCE_PROCESSING" && !["COMPLETED", "SKIPPED"].includes(stage.status) && <InsuranceWorkflowAction
          orderId={orderId}
          request={insuranceRequest}
          canCreate={canCreateInsurance}
          canManage={canManageInsurance}
          busy={busy}
          runAction={runAction}
        />}
        {stage.code === "DELIVERED" && !isFullyPaid && <p className="order-note"><LocalizedText>Full payment is required before customer handover.</LocalizedText></p>}
        {stage.code === "DELIVERED" && <p className="order-note"><LocalizedText>Record a notified, fully paid customer handover in the custody section to complete delivery.</LocalizedText></p>}
        {stage.code === "MAIN_BRANCH_RECEPTION" && stage.status === "READY" && !currentEmployeeIds.includes(stage.assignedEmployeeId ?? "") && <p className="order-note"><LocalizedText>Only the employee assigned to receive this order can confirm arrival.</LocalizedText> <Link href={`/my-workspace#optical-order-${orderId}`}><LocalizedText>Open My Workspace</LocalizedText></Link></p>}
        {stage.code === "FRAME_REQUEST" && !["COMPLETED", "SKIPPED"].includes(stage.status) && <FrameProcurementAction
          orderId={orderId}
          request={frameProcurement}
          products={products}
          suppliers={suppliers}
          baseCurrencyCode={baseCurrencyCode}
          canProcure={canProcureFrame}
          canReceive={canReceiveFrames}
          busy={busy}
          runAction={runAction}
        />}
        <div className="workflow-stage-actions">
          {canExecuteStage(stage.code) && stage.code === "MAIN_BRANCH_RECEPTION" && stage.status === "READY" && Boolean(stage.assignedEmployeeId && currentEmployeeIds.includes(stage.assignedEmployeeId)) && <form onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const checklistResults = Object.fromEntries(stage.checklist.map((item) => [item, form.get(`check-${item}`) === "on"]));
            const packageCondition = String(form.get("packageCondition") ?? "GOOD") as "GOOD" | "PARTIAL" | "DAMAGED";
            runAction(() => updateOpticalOrderWorkflowStageAction({
              stageId: stage.id,
              action: packageCondition === "GOOD" ? "RECEIVE" : "REJECT",
              checklistResults,
              packageCondition,
              receivedByName: String(form.get("receivedByName") ?? ""),
              notes: String(form.get("notes") ?? ""),
            }));
          }}>
            <p><LocalizedText>The assigned employee confirms this delivery once. No Start step is needed.</LocalizedText></p>
            {stage.checklist.map((item) => <label className="workflow-checklist-item" key={item}><input type="checkbox" name={`check-${item}`} defaultChecked={stage.checklistResults[item] === true}/><LocalizedText>{item}</LocalizedText></label>)}
            <label><LocalizedText>Receiving employee</LocalizedText><input name="receivedByName" required minLength={2} maxLength={120}/></label>
            <label><LocalizedText>Package condition</LocalizedText><SearchableSelect ariaLabel="Package condition" name="packageCondition" defaultValue="GOOD" options={["GOOD", "PARTIAL", "DAMAGED"].map((value) => ({ value, label: t(({ GOOD: "Complete and undamaged", PARTIAL: "Shortage or partial arrival", DAMAGED: "Damaged package" } as const)[value as "GOOD" | "PARTIAL" | "DAMAGED"]) }))}/></label>
            <label><LocalizedText>Receipt notes or exception details</LocalizedText><textarea name="notes" rows={2} minLength={3} maxLength={1000} required/></label>
            <button type="submit" className="primary-button action-button" disabled={busy}><LocalizedText>Confirm receipt or report exception</LocalizedText></button>
          </form>}
          {canManage && <>
          <form onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            runAction(() => updateOpticalOrderWorkflowStageAction({ stageId: stage.id, action: "ASSIGN", assignedEmployeeId: String(form.get("assignedEmployeeId") ?? ""), notes: "" }));
          }}>
            <SearchableSelect
              ariaLabel={`${t("Assign")} ${t(stage.label)}`}
              name="assignedEmployeeId"
              defaultValue={stage.assignedEmployeeId ?? ""}
              required
              placeholder="Select employee"
              options={branchEmployees.map((employee) => ({ value: employee.id, label: employee.label }))}
            />
            <button type="submit" className="text-button" disabled={busy}><LocalizedText>Assign</LocalizedText></button>
          </form>
          <form onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            runAction(() => updateOpticalOrderWorkflowStageAction({
              stageId: stage.id,
              action: "ROUTE_TO_GROUP",
              assignedDepartmentId: String(form.get("assignedDepartmentId") ?? ""),
              assignedRoleId: String(form.get("assignedRoleId") ?? ""),
              notes: "",
            }));
          }}>
            <SearchableSelect
              ariaLabel={`${t("Claimable department/team")} ${t(stage.label)}`}
              name="assignedDepartmentId"
              defaultValue={stage.assignedDepartmentId ?? ""}
              placeholder="Any department"
              options={[{ value: "", label: t("Any department") }, ...departments.map((department) => ({ value: department.id, label: department.label }))]}
            />
            <SearchableSelect
              ariaLabel={`${t("Claimable role")} ${t(stage.label)}`}
              name="assignedRoleId"
              defaultValue={stage.assignedRoleId ?? ""}
              placeholder="Any role"
              options={[{ value: "", label: t("Any role") }, ...roles.map((role) => ({ value: role.id, label: role.label }))]}
            />
            <button type="submit" className="text-button" disabled={busy}><LocalizedText>Route to claimable team</LocalizedText></button>
          </form>
          <form onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            runAction(() => updateOpticalOrderWorkflowStageAction({ stageId: stage.id, action: "SET_DEADLINE", dueAt: String(form.get("dueAt") ?? ""), notes: "" }));
          }}>
            <input aria-label={`${t("Deadline for")} ${t(stage.label)}`} name="dueAt" type="date" required defaultValue={stage.dueAt?.slice(0, 10) ?? ""}/>
            <button type="submit" className="text-button" disabled={busy}><LocalizedText>Set deadline</LocalizedText></button>
          </form>
          {canExecuteStage(stage.code) && ["READY", "IN_PROGRESS"].includes(stage.status) && !["DELIVERED", "MAIN_BRANCH_RECEPTION"].includes(stage.code) && (stage.code !== "CUSTOMER_DELIVERY" || isFullyPaid) && <form onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const communicationOutcome = String(form.get("communicationOutcome") ?? "");
            const communicationMethod = String(form.get("communicationMethod") ?? "");
            const checklistResults = Object.fromEntries(stage.checklist.map((item) => [item, form.get(`check-${item}`) === "on"]));
            runAction(() => updateOpticalOrderWorkflowStageAction({
              stageId: stage.id,
              action: stage.code === "CUSTOMER_NOTIFICATION" && communicationOutcome !== "SUCCESSFUL_CONTACT" ? "RECORD_CONTACT_ATTEMPT" : stage.code === "BRANCH_RECEPTION" && form.get("packageCondition") !== "GOOD" ? "REJECT" : "COMPLETE",
              checklistResults,
              notes: String(form.get("notes") ?? ""),
              handedToName: String(form.get("handedToName") ?? "") || undefined,
              receivedByName: String(form.get("receivedByName") ?? "") || undefined,
              identityRef: String(form.get("identityRef") ?? "") || undefined,
              signatureRef: String(form.get("signatureRef") ?? "") || undefined,
              dispatchReference: String(form.get("dispatchReference") ?? "") || undefined,
              supplierReference: String(form.get("supplierReference") ?? "") || undefined,
              communicationOutcome: communicationOutcome ? communicationOutcome as "SUCCESSFUL_CONTACT" | "NO_ANSWER" | "FAILED_CONTACT" | "RESCHEDULED" : undefined,
              communicationMethod: communicationMethod ? communicationMethod as "PHONE" | "SMS" | "WHATSAPP" | "EMAIL" | "IN_PERSON" | "OTHER" : undefined,
              messageReference: String(form.get("messageReference") ?? "") || undefined,
              packageCondition: form.get("packageCondition") ? String(form.get("packageCondition")) as "GOOD" | "PARTIAL" | "DAMAGED" : undefined,
            }));
          }}>
            {stage.checklist.map((item) => <label className="workflow-checklist-item" key={item}><input type="checkbox" name={`check-${item}`} required={!["BRANCH_RECEPTION", "CUSTOMER_NOTIFICATION"].includes(stage.code)} defaultChecked={stage.checklistResults[item] === true}/><LocalizedText>{item}</LocalizedText></label>)}
            {["OUTBOUND_DELIVERY", "RETURN_DELIVERY"].includes(stage.code) && <>
              <label><LocalizedText>Courier / handed to</LocalizedText><input name="handedToName" required minLength={2} maxLength={120}/></label>
              <label><LocalizedText>Carrier receiving contact</LocalizedText><input name="receivedByName" required minLength={2} maxLength={120}/></label>
              <label><LocalizedText>Package / dispatch reference</LocalizedText><input name="dispatchReference" required minLength={2} maxLength={120}/></label>
            </>}
            {stage.code === "BRANCH_RECEPTION" && <>
              <label><LocalizedText>Received by</LocalizedText><input name="receivedByName" required minLength={2} maxLength={120}/></label>
              <label><LocalizedText>Package condition</LocalizedText><SearchableSelect ariaLabel="Package condition" name="packageCondition" defaultValue="GOOD" options={["GOOD", "PARTIAL", "DAMAGED"].map((value) => ({ value, label: t(({ GOOD: "Complete and undamaged", PARTIAL: "Shortage or partial arrival", DAMAGED: "Damaged package" } as const)[value as "GOOD" | "PARTIAL" | "DAMAGED"]) }))}/></label>
            </>}
            {stage.code === "LENS_SUPPLIER_ORDER" && <label><LocalizedText>Supplier order reference / invoice</LocalizedText><input name="supplierReference" required minLength={2} maxLength={120}/></label>}
            {stage.code === "CUSTOMER_NOTIFICATION" && <>
              <label><LocalizedText>Communication outcome</LocalizedText><SearchableSelect ariaLabel="Communication outcome" name="communicationOutcome" defaultValue="SUCCESSFUL_CONTACT" options={["SUCCESSFUL_CONTACT", "NO_ANSWER", "FAILED_CONTACT", "RESCHEDULED"].map((value) => ({ value, label: t(({ SUCCESSFUL_CONTACT: "Successful contact", NO_ANSWER: "No answer", FAILED_CONTACT: "Failed contact", RESCHEDULED: "Rescheduled" } as const)[value as "SUCCESSFUL_CONTACT" | "NO_ANSWER" | "FAILED_CONTACT" | "RESCHEDULED"]) }))}/></label>
              <label><LocalizedText>Communication method</LocalizedText><SearchableSelect ariaLabel="Communication method" name="communicationMethod" required placeholder="Select method" options={["PHONE", "SMS", "WHATSAPP", "EMAIL", "IN_PERSON", "OTHER"].map((method) => ({ value: method, label: t(method) }))}/></label>
              <label><LocalizedText>Message reference (optional)</LocalizedText><input name="messageReference" maxLength={160}/></label>
            </>}
            {stage.code === "CUSTOMER_DELIVERY" && <>
              <label><LocalizedText>Released by</LocalizedText><input name="handedToName" required minLength={2} maxLength={120}/></label>
              <label><LocalizedText>Received by</LocalizedText><input name="receivedByName" required minLength={2} maxLength={120}/></label>
              <label><LocalizedText>Identity reference</LocalizedText><input name="identityRef" required minLength={2} maxLength={100}/></label>
              <label><LocalizedText>Signed receipt reference</LocalizedText><input name="signatureRef" required minLength={2} maxLength={500}/></label>
            </>}
            {["FRAME_REQUEST", "LENS_SPECS_FORWARD", "CUSTOMER_NOTIFICATION", "LENS_VERIFICATION", "LAB_CUTTING_FITTING", "ASSEMBLY", "FINAL_ASSEMBLY", "FINAL_QC", "FINAL_QUALITY_CONTROL", "BRANCH_RECEPTION", "OUTBOUND_DELIVERY", "RETURN_DELIVERY", "CUSTOMER_DELIVERY"].includes(stage.code) && <label><LocalizedText>{stage.code === "CUSTOMER_DELIVERY" ? "Handover note" : stage.code === "CUSTOMER_NOTIFICATION" ? "Record how and when the customer was contacted" : stage.code === "LENS_VERIFICATION" ? "Lens verification notes (checked OD/OS, coating, diameter vs order)" : stage.code === "FINAL_ASSEMBLY" ? "Assembly, cleaning, case & accessories note" : ["FINAL_QC", "FINAL_QUALITY_CONTROL"].includes(stage.code) ? "Final quality inspection notes" : stage.code === "BRANCH_RECEPTION" ? "Arrival condition note" : ["OUTBOUND_DELIVERY", "RETURN_DELIVERY"].includes(stage.code) ? "Package contents and carrier handover note" : stage.code === "FRAME_REQUEST" ? "Frame work and inspection notes" : "Technical work and inspection result"}</LocalizedText><textarea name="notes" rows={2} minLength={stage.code === "FRAME_REQUEST" ? 10 : ["FINAL_QC", "FINAL_QUALITY_CONTROL"].includes(stage.code) ? 5 : 3} required maxLength={1000} placeholder={t("Add step notes")}/></label>}
            <button type="submit" className="primary-button action-button" disabled={busy}><LocalizedText>{getWorkflowStageCompletionLabel(stage.code)}</LocalizedText></button>
          </form>}
          {canExecuteStage(stage.code) && ["READY", "IN_PROGRESS"].includes(stage.status) && <form onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            runAction(() => updateOpticalOrderWorkflowStageAction({ stageId: stage.id, action: "REJECT", notes: String(form.get("notes") ?? "") }));
          }}><input name="notes" required minLength={3} maxLength={1000} placeholder={t("Required rejection reason")}/><button type="submit" className="text-button danger-text" disabled={busy}><LocalizedText>Reject / report issue</LocalizedText></button></form>}
          {["COMPLETED", "REJECTED"].includes(stage.status) && <form onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            runAction(() => updateOpticalOrderWorkflowStageAction({ stageId: stage.id, action: "REOPEN", notes: String(form.get("notes") ?? "") }));
          }}><input name="notes" required minLength={3} maxLength={1000} placeholder={t("Correction reason")}/><button type="submit" className="text-button" disabled={busy}><LocalizedText>Return for correction</LocalizedText></button></form>}
          {canExecuteStage(stage.code) && !stage.required && stage.status === "READY" && <form onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            runAction(() => updateOpticalOrderWorkflowStageAction({ stageId: stage.id, action: "SKIP", notes: String(form.get("notes") ?? "") }));
          }}><input name="notes" required minLength={3} maxLength={1000} placeholder={t("Why this optional step was not required")}/><button type="submit" className="text-button" disabled={busy}><LocalizedText>Record not required</LocalizedText></button></form>}
          </>}
        </div>
        {!!stage.events.length && <details className="workflow-stage-history">
          <summary><LocalizedText>Confirmation history</LocalizedText> · {stage.events.length}</summary>
          {stage.events.map((event) => <p key={event.id}>
            <strong><LocalizedText>{event.action.replaceAll("_", " ")}</LocalizedText></strong> · {event.actorName} {event.role ? `(${event.role})` : ""}
            {event.previousStatus || event.newStatus ? ` · ${event.previousStatus ?? "—"} → ${event.newStatus ?? "—"}` : ""}
            {event.action === "ASSIGNED" ? <> · {event.previousAssignee ?? t("Unassigned")} → {event.newAssignee ?? t("Unassigned")}</> : ""}
            {event.previousDueAt || event.newDueAt ? <> · <LocalizedText>Due</LocalizedText> {event.previousDueAt ? new Date(event.previousDueAt).toLocaleDateString(locale === "ar" ? "ar-MA" : locale === "fr" ? "fr-FR" : "en-US") : "—"} → {event.newDueAt ? new Date(event.newDueAt).toLocaleDateString(locale === "ar" ? "ar-MA" : locale === "fr" ? "fr-FR" : "en-US") : "—"}</> : ""}
            {` · ${new Date(event.createdAt).toLocaleString(locale === "ar" ? "ar-MA" : locale === "fr" ? "fr-FR" : "en-US")}`}
            {event.notes ? ` · ${event.notes}` : ""}
          </p>)}
        </details>}
      </article>)}
    </div>
    <OpticalWorkflowDocuments
      orderId={orderId}
      stages={stages.map(({ id, label }) => ({ id, label }))}
      documents={documents}
      canManage={canManage}
    />
    <section className="optical-issue-list">
      <h3><LocalizedText>Operational issues</LocalizedText></h3>
      {issues.map((issue) => <article className="optical-issue-card" key={issue.id}>
        <div><strong>{issue.issueNumber} · <LocalizedText>{issue.category.replaceAll("_", " ")}</LocalizedText></strong><span className={`status-pill status-${issue.status.toLowerCase()}`}><LocalizedText>{issue.status.replaceAll("_", " ")}</LocalizedText></span></div>
        <p>{issue.description}</p>
        <small><LocalizedText>Blocking scope</LocalizedText>: <LocalizedText>{issue.blockScope}</LocalizedText>{issue.recurrenceOfId ? <> · <LocalizedText>Recurring issue</LocalizedText></> : ""}{issue.supplierReference ? <> · <LocalizedText>Supplier reference</LocalizedText>: {issue.supplierReference}</> : ""}</small>
        {!!issue.evidence.length && <div className="workflow-issue-evidence"><strong><LocalizedText>Evidence</LocalizedText></strong>{issue.evidence.map((evidence) => <small key={evidence.id}>{evidence.documentName} · <LocalizedText>{evidence.evidenceType.replaceAll("_", " ")}</LocalizedText> · {evidence.uploadedBy}</small>)}</div>}
        <small><LocalizedText>{issue.severity}</LocalizedText> · <LocalizedText>Reported by</LocalizedText> {issue.reporterName}{issue.assignedEmployeeName ? <> · <LocalizedText>Assigned to</LocalizedText> {issue.assignedEmployeeName}</> : ""}</small>
        {!!issue.correctiveActions.length && <div className="workflow-issue-evidence"><strong><LocalizedText>Corrective actions</LocalizedText></strong>{issue.correctiveActions.map((action) => <div key={action.id}><small>{action.title} · <LocalizedText>{action.status.replaceAll("_", " ")}</LocalizedText>{action.assigneeName ? ` · ${action.assigneeName}` : ""}</small>{action.status !== "SUBMITTED" && <form onSubmit={(event) => { event.preventDefault(); const form = new FormData(event.currentTarget); runAction(() => submitOpticalIssueCorrectiveActionAction({ actionId: action.id, completionNotes: String(form.get("completionNotes") ?? "") })); }}><input required minLength={5} name="completionNotes" placeholder={t("Record the physical correction performed")}/><button className="secondary-button action-button" disabled={busy}><LocalizedText>Record correction</LocalizedText></button></form>}</div>)}</div>}
        {issue.linkedEventId && <small><LocalizedText>Linked to a previous workflow confirmation; that confirmation remains in the history above.</LocalizedText></small>}
        <form className="workflow-issue-evidence" onSubmit={(event) => { event.preventDefault(); const form = new FormData(event.currentTarget); runAction(() => linkOpticalIssueEvidenceAction({ issueId: issue.id, documentId: String(form.get("documentId") ?? ""), evidenceType: String(form.get("evidenceType")), description: String(form.get("description") ?? "") })); }}>
          <strong><LocalizedText>Link evidence from this order</LocalizedText></strong>
          <SearchableSelect name="documentId" required placeholder="Select an uploaded order document" options={[
            { value: "", label: t("Select an uploaded order document") },
            ...documents.map((document) => ({ value: document.id, label: document.originalName })),
          ]}/>
          <SearchableSelect name="evidenceType" defaultValue="DOCUMENT" options={["DOCUMENT", "PHOTO", "MEASUREMENT", "PURCHASE_ORDER", "SUPPLIER_CONFIRMATION", "RECEIVING", "LAB_INSPECTION", "CUSTOMER_CONFIRMATION", "OTHER"].map((type) => ({ value: type, label: t(type.replaceAll("_", " ")) }))}/>
          <input name="description" maxLength={1000} placeholder={t("Evidence note (optional)")}/><button className="secondary-button action-button" disabled={busy || !documents.length}><LocalizedText>Link evidence</LocalizedText></button>
        </form>
        {canManage && issue.status === "VERIFIED" && <form className="workflow-issue-evidence" onSubmit={(event) => { event.preventDefault(); const form = new FormData(event.currentTarget); runAction(() => closeVerifiedOpticalOrderIssueAction({ issueId: issue.id, notes: String(form.get("notes") ?? "") })); }}><input required minLength={5} name="notes" placeholder={t("Closure note")}/><button className="secondary-button action-button" disabled={busy}><LocalizedText>Close verified issue</LocalizedText></button></form>}
        {canManage && <form className="workflow-issue-update" onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          runAction(() => updateOpticalOrderIssueAction({
            issueId: issue.id,
            status: String(form.get("status")),
            assignedEmployeeId: String(form.get("assignedEmployeeId") ?? ""),
            rootCause: String(form.get("rootCause") ?? ""),
            correctiveAction: String(form.get("correctiveAction") ?? ""),
            resolutionNotes: String(form.get("resolutionNotes") ?? ""),
            investigationFindings: String(form.get("investigationFindings") ?? ""),
            correctionPerformed: String(form.get("correctionPerformed") ?? ""),
            preventiveAction: String(form.get("preventiveAction") ?? ""),
          }));
        }}>
          <SearchableSelect ariaLabel={t("Issue status")} name="status" defaultValue={issue.status} options={["OPEN", "TRIAGED", "UNDER_INVESTIGATION", "WAITING_FOR_SUPPLIER", "WAITING_FOR_EMPLOYEE", "WAITING_FOR_CUSTOMER", "CORRECTIVE_ACTION_REQUIRED", "CORRECTION_REQUIRED", "RESOLUTION_SUBMITTED", "VERIFICATION_PENDING", "REOPENED", "CANCELLED", "REJECTED_AS_INVALID"].map((status) => ({ value: status, label: t(status.replaceAll("_", " ")) }))}/>
          <SearchableSelect ariaLabel={t("Issue assignee")} name="assignedEmployeeId" defaultValue={issue.assignedEmployeeId ?? ""} options={[
            { value: "", label: t("Unassigned") },
            ...branchEmployees.map((employee) => ({ value: employee.id, label: employee.label })),
          ]}/>
          <input name="rootCause" maxLength={2000} defaultValue={issue.rootCause ?? ""} placeholder={`${t("Root cause")} (${t("investigation only")})`}/>
          <textarea name="investigationFindings" maxLength={4000} defaultValue={issue.investigationFindings ?? ""} placeholder={t("Investigation findings")}/>
          <textarea name="correctionPerformed" maxLength={4000} defaultValue={issue.correctionPerformed ?? ""} placeholder={t("Physical correction performed")}/>
          <textarea name="preventiveAction" maxLength={4000} defaultValue={issue.preventiveAction ?? ""} placeholder={t("Preventive action")}/>
          <input name="correctiveAction" maxLength={2000} defaultValue={issue.correctiveAction ?? ""} placeholder={t("Corrective action")}/>
          <input name="resolutionNotes" maxLength={2000} defaultValue={issue.resolutionNotes ?? ""} placeholder={t("Resolution / review notes")}/>
          <button className="secondary-button action-button" disabled={busy}><LocalizedText>Save investigation</LocalizedText></button>
        </form>}
        {canManage && ["RESOLUTION_SUBMITTED", "RESOLVED", "VERIFICATION_PENDING"].includes(issue.status) && <form className="workflow-issue-evidence" onSubmit={(event) => { event.preventDefault(); const form = new FormData(event.currentTarget); runAction(() => verifyOpticalOrderIssueAction({ issueId: issue.id, result: String(form.get("result")) as "PASS" | "FAIL", method: String(form.get("method") ?? ""), notes: String(form.get("notes") ?? "") })); }}><strong><LocalizedText>Independent verification</LocalizedText></strong><input required minLength={3} name="method" placeholder={t("Verification method")}/><textarea required minLength={5} name="notes" placeholder={t("Verification findings")}/><SearchableSelect ariaLabel={t("Verification result")} name="result" defaultValue="PASS" options={[{ value: "PASS", label: t("Pass and verify") }, { value: "FAIL", label: t("Fail and return to investigation") }]}/><button className="primary-button action-button" disabled={busy}><LocalizedText>Record verification</LocalizedText></button></form>}
        {canManage && issue.status === "VERIFIED" && <form className="workflow-issue-evidence" onSubmit={(event) => { event.preventDefault(); const form = new FormData(event.currentTarget); runAction(() => closeVerifiedOpticalOrderIssueAction({ issueId: issue.id, notes: String(form.get("notes") ?? "") })); }}><input required minLength={5} name="notes" placeholder={t("Closure note")}/><button className="secondary-button action-button" disabled={busy}><LocalizedText>Close verified issue</LocalizedText></button></form>}
        {canManage && <form className="workflow-issue-evidence" onSubmit={(event) => { event.preventDefault(); const form = new FormData(event.currentTarget); runAction(() => createOpticalIssueCorrectiveActionAction({ issueId: issue.id, type: String(form.get("type")) as "CORRECTION" | "PREVENTION", title: String(form.get("title") ?? ""), description: String(form.get("description") ?? ""), assigneeId: String(form.get("assigneeId") ?? ""), dueAt: String(form.get("dueAt") ?? "") })); }}><strong><LocalizedText>Assign corrective action</LocalizedText></strong><SearchableSelect ariaLabel={t("Corrective action type")} name="type" defaultValue="CORRECTION" options={[{ value: "CORRECTION", label: t("Correction") }, { value: "PREVENTION", label: t("Prevention") }]}/><input required minLength={3} name="title" placeholder={t("Action title")}/><input required minLength={5} name="description" placeholder={t("Action details")}/><SearchableSelect ariaLabel={t("Issue assignee")} name="assigneeId" options={[{ value: "", label: t("Unassigned") }, ...branchEmployees.map((employee) => ({ value: employee.id, label: employee.label }))]}/><input type="date" name="dueAt"/><button className="secondary-button action-button" disabled={busy}><LocalizedText>Add action</LocalizedText></button></form>}
      </article>)}
      {canManage && <form className="workflow-issue-create" onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        runAction(() => reportOpticalOrderIssueAction({
          orderId,
          stageId: String(form.get("stageId") ?? ""),
          category: String(form.get("category")),
          severity: String(form.get("severity")),
          description: String(form.get("description") ?? ""),
          linkedEventId: String(form.get("linkedEventId") ?? ""),
          blockScope: String(form.get("blockScope")),
          affectedResources: form.getAll("affectedResources").map(String),
          supplierReference: String(form.get("supplierReference") ?? ""),
          subcategory: String(form.get("subcategory") ?? ""),
          rootCauseCategory: String(form.get("rootCauseCategory") ?? ""),
          customerReference: String(form.get("customerReference") ?? ""),
          shipmentReference: String(form.get("shipmentReference") ?? ""),
          recurrenceOfId: String(form.get("recurrenceOfId") ?? ""),
          financialImpact: String(form.get("financialImpact") ?? ""),
          deliveryImpactHours: String(form.get("deliveryImpactHours") ?? "") ? Number(form.get("deliveryImpactHours")) : null,
          qualityImpact: String(form.get("qualityImpact") ?? ""),
        }));
        event.currentTarget.reset();
      }}>
        <h4><LocalizedText>Report an operational issue</LocalizedText></h4>
        <SearchableSelect name="stageId" value={issueStage} onChange={setIssueStage} placeholder="Order-level issue" options={[
          { value: "", label: t("Order-level issue") },
          ...stages.map((stage) => ({ value: stage.id, label: t(stage.label) })),
        ]}/>
        <SearchableSelect name="category" defaultValue="UNKNOWN" options={["DATA_ENTRY", "SUPPLIER_DEFECT", "MANUFACTURING_DEFECT", "CUSTOMER_INFORMATION", "PRESCRIPTION_MEASUREMENT", "TRANSPORT_DAMAGE", "PROCESS_SYSTEM", "UNKNOWN"].map((category) => ({ value: category, label: t(category.replaceAll("_", " ")) }))}/>
        <SearchableSelect name="severity" defaultValue="NORMAL" options={["LOW", "NORMAL", "HIGH", "CRITICAL"].map((severity) => ({ value: severity, label: t(severity) }))}/>
        <SearchableSelect name="blockScope" defaultValue="TASK" options={["TASK", "RESOURCE", "QUALITY", "DELIVERY", "FINANCIAL", "ORDER"].map((scope) => ({ value: scope, label: t(`${scope} impact`) }))}/>
        <SearchableMultiSelect name="affectedResources" ariaLabel={t("Affected resources")} placeholder="Select affected resources" options={["FRAME", "LENS", "PRESCRIPTION", "INSURANCE", "SHIPMENT", "CUSTOMER"].map((resource) => ({ value: resource, label: t(resource) }))}/>
        <input name="supplierReference" maxLength={120} placeholder={t("Supplier or purchase order reference")}/>
        <input name="subcategory" maxLength={100} placeholder={t("Issue subcategory")}/>
        <SearchableSelect name="rootCauseCategory" placeholder="Root cause category (investigation)" options={[
          { value: "", label: t("Root cause category (investigation)") },
          ...["PEOPLE", "PROCESS", "SUPPLIER", "MATERIAL", "EQUIPMENT", "MEASUREMENT", "SYSTEM", "CUSTOMER", "UNKNOWN"].map((category) => ({ value: category, label: t(category) })),
        ]}/>
        <input name="customerReference" maxLength={120} placeholder={t("Customer reference")}/>
        <input name="shipmentReference" maxLength={120} placeholder={t("Shipment reference")}/>
        <input name="financialImpact" inputMode="decimal" maxLength={15} placeholder={t("Estimated financial impact")}/>
        <input name="deliveryImpactHours" type="number" min={0} max={8760} placeholder={t("Delivery delay in hours")}/>
        <input name="qualityImpact" maxLength={1000} placeholder={t("Quality impact")}/>
        <SearchableSelect name="recurrenceOfId" placeholder="Link recurring issue (optional)" options={[
          { value: "", label: t("Link recurring issue (optional)") },
          ...issues.map((prior) => ({ value: prior.id, label: `${prior.issueNumber} · ${t(prior.category)}` })),
        ]}/>
        <SearchableSelect name="linkedEventId" placeholder="Link to prior confirmation (optional)" options={[
          { value: "", label: t("Link to prior confirmation (optional)") },
          ...confirmations.filter(({ stage }) => !issueStage || stage.id === issueStage).map(({ stage, event }) => ({ value: event.id, label: `${t(stage.label)} · ${event.actorName} · ${new Date(event.createdAt).toLocaleString()}` })),
        ]}/>
        <textarea name="description" required minLength={5} maxLength={2000} placeholder={t("Describe the issue and observed evidence")}/>
        <button className="primary-button action-button" disabled={busy}><LocalizedText>Report issue</LocalizedText></button>
      </form>}
    </section>
  </details>;
}

export function InsuranceWorkflowAction({
  orderId,
  request,
  canCreate,
  canManage,
  busy,
  runAction,
}: {
  orderId: string;
  request: InsuranceRequest | null;
  canCreate: boolean;
  canManage: boolean;
  busy: boolean;
  runAction: (action: () => Promise<{ error?: string; success?: string }>) => void;
}) {
  const { t } = useI18n();
  const knownProvider = (name: string | null | undefined) =>
    Boolean(name && (EXTERNAL_INSURANCE_PROVIDERS as readonly string[]).includes(name));
  const [selectedProvider, setSelectedProvider] = useState(
    request?.insurerName
      ? knownProvider(request.insurerName) ? request.insurerName : "OTHER"
      : "",
  );
  const [customInsurerName, setCustomInsurerName] = useState(
    request?.insurerName && !knownProvider(request.insurerName) ? request.insurerName : "",
  );
  const nextStatuses = request?.status === "REQUESTED"
    ? ["IN_PROGRESS", "CANCELLED"]
    : request?.status === "IN_PROGRESS"
      ? ["COMPLETED", "CANCELLED"]
      : [];
  const [selectedStatus, setSelectedStatus] = useState(nextStatuses[0] ?? "IN_PROGRESS");
  const effectiveStatus = nextStatuses.includes(selectedStatus) ? selectedStatus : (nextStatuses[0] ?? "IN_PROGRESS");
  const resolvedInsurerName = selectedProvider === "OTHER" ? customInsurerName.trim() : selectedProvider;
  const requiresClaimReference = effectiveStatus === "IN_PROGRESS" || effectiveStatus === "COMPLETED";
  const requiresDecisionNotes = effectiveStatus === "COMPLETED";

  return <section className="workflow-insurance-action">
    <h4><LocalizedText>External company insurance paperwork</LocalizedText></h4>
    <p className="helper-text"><LocalizedText>For external insurers/mutuelles that refund the customer (e.g., MaCNSS, CNOPS, Wafa Assurance). Triggers the configured state insurance tax in Finance. Internal store warranty is auto-linked separately.</LocalizedText></p>
    {request ? <>
      <p><strong>{request.number}</strong> · <LocalizedText>{request.status.replaceAll("_", " ")}</LocalizedText> · <strong>{request.insurerName}</strong></p>
      <p className="helper-text">
        <LocalizedText>Policy number</LocalizedText>: {request.policyNumber || "—"} ·{" "}
        <LocalizedText>Member number</LocalizedText>: {request.memberNumber || "—"} ·{" "}
        <LocalizedText>Claim reference</LocalizedText>: {request.claimReference || t("Pending")}
      </p>
      {canManage && nextStatuses.length > 0 && <form onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        runAction(() => updateInsuranceClaimRequestAction({
          requestId: request.id,
          status: effectiveStatus as "IN_PROGRESS" | "COMPLETED" | "CANCELLED",
          insurerName: resolvedInsurerName || request.insurerName,
          policyNumber: String(form.get("policyNumber") ?? ""),
          memberNumber: String(form.get("memberNumber") ?? ""),
          claimReference: String(form.get("claimReference") ?? ""),
          notes: String(form.get("notes") ?? ""),
        }));
      }}>
        <SearchableSelect
          ariaLabel={t("Status")}
          name="status"
          value={effectiveStatus}
          options={nextStatuses.map((status) => ({ value: status, label: t(status.replaceAll("_", " ")) }))}
          onChange={setSelectedStatus}
        />
        <SearchableSelect
          ariaLabel={t("Insurance company")}
          value={selectedProvider}
          placeholder={t("Select insurance company")}
          options={[
            ...EXTERNAL_INSURANCE_PROVIDERS.map((provider) => ({ value: provider, label: provider })),
            { value: "OTHER", label: t("Other insurer") },
          ]}
          onChange={setSelectedProvider}
        />
        {selectedProvider === "OTHER" && <input value={customInsurerName} onChange={(event) => setCustomInsurerName(event.target.value)} required minLength={2} maxLength={160} placeholder={t("Enter insurance company name")}/>}
        <input name="policyNumber" maxLength={100} defaultValue={request.policyNumber ?? ""} placeholder={t("Policy number")}/>
        <input name="memberNumber" maxLength={100} defaultValue={request.memberNumber ?? ""} placeholder={t("Member / immatriculation number")}/>
        <input name="claimReference" required={requiresClaimReference} minLength={requiresClaimReference ? 2 : undefined} maxLength={100} defaultValue={request.claimReference ?? ""} placeholder={t(requiresClaimReference ? "Claim / dossier reference (required)" : "Claim / dossier reference")}/>
        <input name="notes" required={requiresDecisionNotes} minLength={requiresDecisionNotes ? 3 : undefined} maxLength={500} defaultValue={request.notes ?? ""} placeholder={t(requiresDecisionNotes ? "Insurer decision / outcome (required)" : "Paperwork details / notes")}/>
        <button type="submit" className="secondary-button" disabled={busy || !resolvedInsurerName}><LocalizedText>Update insurance request</LocalizedText></button>
      </form>}
    </> : canCreate ? <form onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      if (!resolvedInsurerName) return;
      runAction(() => createOpticalOrderInsuranceRequestAction({
        orderId,
        insurerName: resolvedInsurerName,
        policyNumber: String(form.get("policyNumber") ?? ""),
        memberNumber: String(form.get("memberNumber") ?? ""),
        claimReference: String(form.get("claimReference") ?? ""),
        notes: String(form.get("notes") ?? ""),
      }));
      event.currentTarget.reset();
      setSelectedProvider("");
      setCustomInsurerName("");
    }}>
      <SearchableSelect
        ariaLabel={t("Insurance company")}
        value={selectedProvider}
        required
        placeholder={t("Select insurance company (MaCNSS, Wafa Assurance...)")}
        options={[
          ...EXTERNAL_INSURANCE_PROVIDERS.map((provider) => ({ value: provider, label: provider })),
          { value: "OTHER", label: t("Other insurer") },
        ]}
        onChange={setSelectedProvider}
      />
      {selectedProvider === "OTHER" && <input value={customInsurerName} onChange={(event) => setCustomInsurerName(event.target.value)} required minLength={2} maxLength={160} placeholder={t("Enter insurance company name")}/>}
      <input name="policyNumber" maxLength={100} placeholder={t("Policy number")}/>
      <input name="memberNumber" maxLength={100} placeholder={t("Member / immatriculation number")}/>
      <input name="claimReference" maxLength={100} placeholder={t("Claim / dossier reference (optional now)")}/>
      <input name="notes" maxLength={500} placeholder={t("Paperwork details / notes")}/>
      <button type="submit" className="secondary-button" disabled={busy || !resolvedInsurerName}><LocalizedText>Create insurance request</LocalizedText></button>
    </form> : <p><LocalizedText>No linked insurance request. Ask an authorized insurance user to create one.</LocalizedText></p>}
  </section>;
}

export function FrameProcurementAction({
  orderId,
  request,
  products,
  suppliers,
  baseCurrencyCode,
  canProcure,
  canReceive,
  busy,
  runAction,
}: {
  orderId: string;
  request: FrameProcurement | null;
  products: CatalogItem[];
  suppliers: SupplierOption[];
  baseCurrencyCode: string;
  canProcure: boolean;
  canReceive: boolean;
  busy: boolean;
  runAction: (action: () => Promise<{ error?: string; success?: string }>) => void;
}) {
  const frames = products.filter((product) => product.productType === "OPTICAL_FRAME" && product.inventoryTracked);
  const [productId, setProductId] = useState(frames[0]?.id ?? "");
  const selectedProduct = frames.find((product) => product.id === productId);
  const [variantId, setVariantId] = useState(selectedProduct?.variants[0]?.id ?? "");
  const [supplierId, setSupplierId] = useState(suppliers[0]?.id ?? "");
  const [supplierUnitCost, setSupplierUnitCost] = useState(selectedProduct?.variants[0]?.purchaseCost ?? selectedProduct?.purchaseCost ?? "");
  const [exchangeRate, setExchangeRate] = useState(suppliers[0]?.currencyCode === baseCurrencyCode ? "1" : "");
  const { t } = useI18n();
  const activeRequest = request && ["PENDING_APPROVAL", "ORDERED", "RECEIVED"].includes(request.status);

  if (activeRequest) return <section className="workflow-frame-procurement">
    <p><strong>{request.productSku} · {request.productName}</strong> · {request.supplierName} · <LocalizedText>{request.status.replaceAll("_", " ")}</LocalizedText> · {request.purchaseOrderNumber ?? "—"}</p>
    {request.status === "ORDERED" && canReceive && request.purchaseOrderId && request.purchaseOrderItemId && request.remainingQuantity > 0 && <form onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      runAction(() => receivePurchaseOrderAction({
        orderId: request.purchaseOrderId!,
        items: [{ itemId: request.purchaseOrderItemId!, quantity: Number(form.get("quantity") ?? 0) }],
      }));
    }}>
      <label><LocalizedText>Quantity received</LocalizedText><input name="quantity" type="number" min={1} max={request.remainingQuantity} step={1} defaultValue={request.remainingQuantity} required/></label>
      <button type="submit" className="secondary-button" disabled={busy}><LocalizedText>Receive frame into branch stock</LocalizedText></button>
    </form>}
    {request.status === "RECEIVED" && !request.stockReserved && <button type="button" className="secondary-button" disabled={busy} onClick={() => runAction(() => reserveReceivedOpticalOrderFrameAction(request.id))}><LocalizedText>Reserve received frame</LocalizedText></button>}
    {request.status === "RECEIVED" && request.stockReserved && <p><LocalizedText>Received frame is reserved for this order.</LocalizedText></p>}
  </section>;

  if (!canProcure) return <p><LocalizedText>Frame procurement requires workflow and purchasing permissions.</LocalizedText></p>;
  if (!frames.length || !suppliers.length) return <p><LocalizedText>Add an active stock-tracked frame and supplier before requesting procurement.</LocalizedText></p>;

  return <form className="workflow-frame-procurement" onSubmit={(event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    runAction(() => createOpticalOrderFramePurchaseOrderAction({
      orderId,
      productId,
      variantId,
      supplierId,
      quantity: Number(form.get("quantity") ?? 1),
      supplierUnitCost,
      exchangeRate,
      expectedAt: String(form.get("expectedAt") ?? ""),
      supplierReference: String(form.get("supplierReference") ?? ""),
    }));
  }}>
    <h4><LocalizedText>Source a non-stock frame</LocalizedText></h4>
    <label><LocalizedText>Frame product</LocalizedText>
      <SearchableSelect
        ariaLabel={t("Frame product")}
        value={productId}
        options={frames.map((product) => ({ value: product.id, label: `${product.sku} · ${product.name}` }))}
        onChange={(value) => {
          const nextProduct = frames.find((product) => product.id === value);
          setProductId(value);
          setVariantId(nextProduct?.variants[0]?.id ?? "");
          setSupplierUnitCost(nextProduct?.variants[0]?.purchaseCost ?? nextProduct?.purchaseCost ?? "");
        }}
      />
    </label>
    {selectedProduct?.variants.length ? <label><LocalizedText>Variant</LocalizedText>
      <SearchableSelect
        ariaLabel={t("Variant")}
        value={variantId}
        options={selectedProduct.variants.map((variant) => ({ value: variant.id, label: `${variant.sku} · ${[variant.color, variant.size].filter(Boolean).join(" ")}` }))}
        onChange={(value) => {
          setVariantId(value);
          const variant = selectedProduct.variants.find((candidate) => candidate.id === value);
          setSupplierUnitCost(variant?.purchaseCost ?? selectedProduct.purchaseCost);
        }}
      />
    </label> : null}
    <label><LocalizedText>Supplier</LocalizedText>
      <SearchableSelect
        ariaLabel={t("Supplier")}
        value={supplierId}
        options={suppliers.map((supplier) => ({ value: supplier.id, label: `${supplier.label} · ${supplier.currencyCode}` }))}
        onChange={(value) => {
          setSupplierId(value);
          setExchangeRate(suppliers.find((supplier) => supplier.id === value)?.currencyCode === baseCurrencyCode ? "1" : "");
        }}
      />
    </label>
    <label><LocalizedText>Supplier unit cost</LocalizedText><input name="supplierUnitCost" type="number" min="0.01" step="0.01" required value={supplierUnitCost} onChange={(event) => setSupplierUnitCost(event.target.value)}/></label>
    <label><LocalizedText>Exchange rate to base currency</LocalizedText><input name="exchangeRate" type="number" min="0.00000001" step="0.00000001" required value={exchangeRate} onChange={(event) => setExchangeRate(event.target.value)}/></label>
    <label><LocalizedText>Quantity</LocalizedText><input name="quantity" type="number" min={1} max={100} step={1} required defaultValue={1}/></label>
    <label><LocalizedText>Expected delivery</LocalizedText><input name="expectedAt" type="date"/></label>
    <label><LocalizedText>Supplier reference</LocalizedText><input name="supplierReference" maxLength={100}/></label>
    <button type="submit" className="secondary-button" disabled={busy}><LocalizedText>Submit frame purchase order</LocalizedText></button>
  </form>;
}

export function OrderForm({
  branches, mainHubBranchId, mainHubEmployees, bankAccounts, baseCurrencyCode, customers, employees, products, prescriptions, workflowTemplates, busy, onCancel, onSave, currentEmployee, canOverridePrices = false, canReassignAttribution = false, hasMainHub = false, onCreatePrescriptionLensOrder, lensFamilies = [], pricingRules = [], canUseUnregisteredLens = false,
}: {
  branches: Branch[]; bankAccounts: BankAccountOption[]; baseCurrencyCode: string; customers: Customer[]; employees: Employee[]; products: CatalogItem[]; prescriptions: PrescriptionOption[];
  mainHubBranchId?: string | null; mainHubEmployees?: Employee[];
  workflowTemplates: OpticalWorkflowTemplateOption[];
  currentEmployee?: { id: string; label: string; branchId: string };
  canOverridePrices?: boolean;
  canReassignAttribution?: boolean;
  hasMainHub?: boolean;
  onCreatePrescriptionLensOrder?: (prefill: { branchId: string; customerId: string }) => void;
  lensFamilies?: InlineLensFamilyOption[];
  pricingRules?: InlineLensPricingRuleOption[];
  canUseUnregisteredLens?: boolean;
  busy: boolean; onCancel: () => void;
  onSave: (payload: Parameters<typeof createOpticalOrderAction>[0]) => Promise<{ error?: string; success?: string }>;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const [branchId, setBranchId] = useState(currentEmployee?.branchId ?? branches[0]?.id ?? "");
  const [workflowTemplateId, setWorkflowTemplateId] = useState(() => getDefaultWorkflowTemplate(workflowTemplates, currentEmployee?.branchId ?? branches[0]?.id ?? "")?.id ?? "");
  const [customerId, setCustomerId] = useState("");
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const [submitError, setSubmitError] = useState("");
  const [stockErrorItemId, setStockErrorItemId] = useState("");
  const [depositMethod, setDepositMethod] = useState(
    branches.find((branch) => branch.id === currentEmployee?.branchId)?.paymentMethods[0] ?? branches[0]?.paymentMethods[0] ?? "CASH",
  );
  const [depositBankAccountId, setDepositBankAccountId] = useState("");
  const [employeeId, setEmployeeId] = useState(currentEmployee?.id ?? "");
  const [mainHubReceiverEmployeeId, setMainHubReceiverEmployeeId] = useState("");
  const [prescriptionId, setPrescriptionId] = useState("");
  const [expiredRxConfirmed, setExpiredRxConfirmed] = useState(false);
  const [pendingExpiredRx, setPendingExpiredRx] = useState<PrescriptionOption | null>(null);
  const [warrantyIncluded, setWarrantyIncluded] = useState(true);
  const [warrantyDetails, setWarrantyDetails] = useState(DEFAULT_STORE_WARRANTY_DETAILS);
  const [warrantyExpiresAt, setWarrantyExpiresAt] = useState(() => getDefaultStoreWarrantyExpiry());
  const [externalInsurance, setExternalInsurance] = useState(false);
  const [externalInsurerChoice, setExternalInsurerChoice] = useState("");
  const [externalInsurerCustom, setExternalInsurerCustom] = useState("");
  const [externalPolicyNumber, setExternalPolicyNumber] = useState("");
  const [externalMemberNumber, setExternalMemberNumber] = useState("");
  const resolvedExternalInsurerName = externalInsurerChoice === "OTHER" ? externalInsurerCustom.trim() : externalInsurerChoice;
  const [workflowMode, setWorkflowMode] = useState<"STANDARD" | "HUB_SPOKE">(hasMainHub ? "HUB_SPOKE" : "STANDARD");
  const needsMainHubReceiver = workflowMode === "HUB_SPOKE" && Boolean(mainHubBranchId) && branchId !== mainHubBranchId;
  const [lines, setLines] = useState<Line[]>([{ key: 1, productId: "", variantId: "", description: "", quantity: 1, unitPrice: "", manualPriceOverride: false, isUnregistered: false }]);
  const [inlineLens, setInlineLens] = useState<InlineOnDemandLensState | null>(null);
  const inlineFamily = inlineLens?.mode === "REGISTERED" ? lensFamilies.find((family) => family.id === inlineLens.lensFamilyId) ?? null : null;
  const inlineLensEnabled = Boolean(lensFamilies.length > 0 || canUseUnregisteredLens);
  const selectedBranch = branches.find((branch) => branch.id === branchId);
  const branchDefaultTaxRate =
    typeof selectedBranch?.defaultTaxRate === "number" && Number.isFinite(selectedBranch.defaultTaxRate) && selectedBranch.defaultTaxRate >= 0
      ? selectedBranch.defaultTaxRate
      : 0;
  const resolveProductTaxRate = (taxRate: string | null | undefined) => {
    if (taxRate !== null && taxRate !== undefined && String(taxRate).trim() !== "") {
      const parsedRate = Number(taxRate);
      if (Number.isFinite(parsedRate) && parsedRate >= 0) return parsedRate;
    }
    return branchDefaultTaxRate;
  };
  const inlineLensAmounts = (() => {
    if (!inlineLens) return { subtotalCents: 0, taxCents: 0 };
    if (inlineLens.mode === "UNREGISTERED") {
      const base = Number(inlineLens.pairSellingPrice) || 0;
      return {
        subtotalCents: Math.round(base * 100),
        taxCents: Math.round(base * branchDefaultTaxRate),
      };
    }
    if (!inlineFamily) return { subtotalCents: 0, taxCents: 0 };
    if (inlineFamily.lensSourcingType === "CUSTOM_MADE") {
      if (inlineLens.manualPriceMode || (inlineLens.pricingFailure && canOverridePrices)) {
        const base = Number(inlineLens.pairSellingPrice) || 0;
        const taxRate = resolveProductTaxRate(inlineFamily.taxRate);
        return {
          subtotalCents: Math.round(base * 100),
          taxCents: Math.round(base * taxRate),
        };
      }
      const totalCents = Math.round((Number(inlineLens.pricedTotalInclTax) || 0) * 100);
      const grossCents = inlineLens.pricedGrossSelling !== null
        ? Math.round((Number(inlineLens.pricedGrossSelling) || 0) * 100)
        : totalCents;
      const taxCents = inlineLens.pricedTaxAmount !== null
        ? Math.round((Number(inlineLens.pricedTaxAmount) || 0) * 100)
        : Math.max(0, totalCents - grossCents);
      return { subtotalCents: grossCents, taxCents };
    }
    const base = Number(inlineFamily.retailPrice) || 0;
    const fee = Number(inlineFamily.processingFee) || 0;
    const combined = base + fee;
    const taxRate = resolveProductTaxRate(inlineFamily.taxRate);
    return {
      subtotalCents: Math.round(combined * 100),
      taxCents: Math.round(combined * taxRate),
    };
  })();
  const isEmptyPlaceholderLine = (line: Line) => !line.isUnregistered && !line.productId && !line.description.trim();
  const effectiveLines = inlineLens ? lines.filter((line) => !isEmptyPlaceholderLine(line)) : lines;
  const lineTotals = effectiveLines.reduce((acc, line) => {
    const product = products.find((entry) => entry.id === line.productId);
    const variant = product?.variants.find((entry) => entry.id === line.variantId);
    const catalogPrice = variant?.price ?? product?.price;
    const unitPrice = Number(line.productId && line.manualPriceOverride && line.unitPrice ? line.unitPrice : (catalogPrice ?? line.unitPrice)) || 0;
    const lineBase = unitPrice * line.quantity;
    const taxRate = product ? resolveProductTaxRate(product.taxRate) : branchDefaultTaxRate;
    return {
      subtotalCents: acc.subtotalCents + Math.round(lineBase * 100),
      taxCents: acc.taxCents + Math.round(lineBase * taxRate),
    };
  }, { subtotalCents: 0, taxCents: 0 });
  const subtotal = (lineTotals.subtotalCents + inlineLensAmounts.subtotalCents) / 100;
  const totalTax = (lineTotals.taxCents + inlineLensAmounts.taxCents) / 100;
  const total = (lineTotals.subtotalCents + lineTotals.taxCents + inlineLensAmounts.subtotalCents + inlineLensAmounts.taxCents) / 100;
  const linesReady = effectiveLines.every((line) => {
    if (line.isUnregistered) {
      const price = Number(line.unitPrice);
      const needsPrescription = ["COMPLETE_PRESCRIPTION_GLASSES", "CONTACT_LENSES"].includes(line.customProductType ?? "");
      return line.description.trim().length >= 2
        && Number.isInteger(line.quantity) && line.quantity >= 1 && line.quantity <= 100
        && Number.isFinite(price) && price > 0 && price <= 999999999
        && (!needsPrescription || Boolean(prescriptionId));
    }
    const product = products.find((entry) => entry.id === line.productId);
    if (!product || (product.variants.length > 0 && !product.variants.some((variant) => variant.id === line.variantId))) return false;
    const variant = product.variants.find((entry) => entry.id === line.variantId);
    const available = variant
      ? variant.inventory.filter((balance) => balance.branchId === branchId).reduce((sum, balance) => sum + balance.availableQuantity, 0)
      : product.inventory.filter((balance) => balance.branchId === branchId && balance.variantId === null).reduce((sum, balance) => sum + balance.availableQuantity, 0);
    const stockRequired = product.inventoryTracked || ["OPTICAL_FRAME", "SUNGLASSES"].includes(product.productType);
    return !stockRequired || line.quantity <= available;
  }) && (!inlineLens || isInlineOnDemandLensReady(inlineLens, {
    prescriptionId,
    canOverridePrices,
    canUseUnregisteredLens,
    hasRegisteredFamily: Boolean(inlineFamily),
    isCustomMade: inlineFamily?.lensSourcingType === "CUSTOM_MADE",
  })) && (effectiveLines.length > 0 || Boolean(inlineLens));
  const orderableProducts = products.filter((entry) =>
    !(entry.productType === "OPHTHALMIC_LENS" && entry.lensSourcingType === "CUSTOM_MADE") &&
    !(["OPTICAL_FRAME", "SUNGLASSES"].includes(entry.productType) && !entry.inventoryTracked),
  );
  const availableStock = (product: CatalogItem, variantId: string) => {
    const variant = product.variants.find((entry) => entry.id === variantId);
    const balances = variant
      ? variant.inventory.filter((balance) => balance.branchId === branchId)
      : product.inventory.filter((balance) => balance.branchId === branchId && balance.variantId === null);
    return balances.reduce((sum, balance) => sum + balance.availableQuantity, 0);
  };
  function updateLine(key: number, patch: Partial<Line>) { setLines((current) => current.map((line) => line.key === key ? { ...line, ...patch } : line)); }
  function addLine(isUnregistered: boolean) {
    setLines((current) => {
      const emptyCatalogLine = current.length === 1 && !current[0].isUnregistered && !current[0].productId && !current[0].description.trim();
      const key = Math.max(0, ...current.map((line) => line.key)) + 1;
      const newLine: Line = {
        key,
        productId: "",
        variantId: "",
        description: "",
        quantity: 1,
        unitPrice: "",
        manualPriceOverride: false,
        isUnregistered,
        ...(isUnregistered ? { customProductType: "OPTICAL_ACCESSORY" as const } : {}),
      };
      return isUnregistered && emptyCatalogLine
        ? [{ ...newLine, key: current[0].key }]
        : [...current, newLine];
    });
  }
  return <form className="optical-order-form" onSubmit={async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (inlineLens?.mode === "REGISTERED") {
      if (effectiveLines.some((line) => line.isUnregistered)) {
        setSubmitError("Registered lens family orders support catalog frames only. Switch the lens to 'Not in catalog' to combine with unregistered items.");
        return;
      }
      const frameLine = effectiveLines.find((line) => {
        const prod = products.find((entry) => entry.id === line.productId);
        return prod && ["OPTICAL_FRAME", "SUNGLASSES"].includes(prod.productType);
      });
      const result = await createPrescriptionLensOrderAction({
        idempotencyKey,
        branchId,
        customerId,
        assignedEmployeeId: canReassignAttribution ? employeeId : undefined,
        prescriptionId,
        allowExpiredPrescription: expiredRxConfirmed,
        lensFamilyId: inlineLens.lensFamilyId,
        pricingCharacteristics: inlineLens.pricingChoices,
        manualPricingException: inlineLens.manualPriceMode || (inlineLens.pricingFailure && !inlineLens.pricedTotalInclTax) ? {
          pairSellingPrice: inlineLens.pairSellingPrice,
          supplierOfferDetails: inlineLens.supplierOfferDetails,
        } : undefined,
        frameProductId: frameLine?.productId ?? "",
        frameVariantId: frameLine?.variantId ?? "",
        frameMeasurements: inlineLens.frameMeasurements,
        fittingMeasurements: inlineLens.fittingMeasurements,
        minimumDiameter: inlineLens.minimumDiameter,
        professionalReviewConfirmed: inlineLens.professionalReviewConfirmed,
        deposit: String(form.get("deposit") ?? "0"),
        depositMethod,
        depositBankAccountId,
        warrantyIncluded,
        warrantyDetails,
        warrantyExpiresAt,
        externalInsurance,
        externalInsurerName: externalInsurance ? resolvedExternalInsurerName : undefined,
        externalPolicyNumber: externalInsurance ? externalPolicyNumber : undefined,
        externalMemberNumber: externalInsurance ? externalMemberNumber : undefined,
        notes: String(form.get("notes") ?? ""),
      });
      setSubmitError(result.error ?? "");
      if (!result.error) {
        setIdempotencyKey(crypto.randomUUID());
        setInlineLens(null);
        router.refresh();
        onCancel();
      }
      return;
    }
    const result = await onSave({
      idempotencyKey,
      customerId, branchId, assignedEmployeeId: canReassignAttribution ? employeeId : (currentEmployee?.id ?? String(form.get("employeeId") ?? "")), assignToCurrentEmployee: Boolean(currentEmployee && !canReassignAttribution), prescriptionId, allowExpiredPrescription: expiredRxConfirmed,
      workflowTemplateId, workflowMode,
      mainHubReceiverEmployeeId: needsMainHubReceiver ? mainHubReceiverEmployeeId : "",
      paperworkInvoiceReference: String(form.get("paperworkInvoiceReference") ?? "").trim(),
      warrantyIncluded, warrantyDetails, warrantyExpiresAt,
      externalInsurance,
      externalInsurerName: externalInsurance ? resolvedExternalInsurerName : undefined,
      externalPolicyNumber: externalInsurance ? externalPolicyNumber : undefined,
      externalMemberNumber: externalInsurance ? externalMemberNumber : undefined,
      expectedAt: String(form.get("expectedAt") ?? ""), notes: String(form.get("notes") ?? ""),
      deposit: String(form.get("deposit") ?? "0"), depositMethod, depositBankAccountId,
      ...(inlineLens?.mode === "UNREGISTERED" ? {
        unregisteredLens: {
          lensName: inlineLens.unregisteredLensName,
          manufacturer: inlineLens.unregisteredManufacturer,
          specifications: inlineLens.unregisteredSpecifications
            .map((spec) => ({ key: spec.key.trim(), value: spec.value.trim() }))
            .filter((spec) => spec.key && spec.value),
          minimumDiameter: inlineLens.minimumDiameter,
          frameMeasurements: inlineLens.frameMeasurements,
          fittingMeasurements: inlineLens.fittingMeasurements,
          professionalReviewConfirmed: inlineLens.professionalReviewConfirmed,
        },
      } : {}),
      items: [
        ...effectiveLines.map((line) => ({
          productId: line.isUnregistered ? undefined : line.productId,
          variantId: line.variantId || undefined,
          customProductType: line.isUnregistered ? line.customProductType : undefined,
          description: line.isUnregistered ? line.description.trim() : products.find((product) => product.id === line.productId)?.name ?? "Optical item",
          quantity: line.quantity,
          unitPrice: (line.isUnregistered || line.manualPriceOverride) ? (line.unitPrice || undefined) : undefined,
          manualPriceOverride: Boolean(!line.isUnregistered && line.productId && line.manualPriceOverride),
        })),
        ...(inlineLens?.mode === "UNREGISTERED" ? [{
          customProductType: "OPHTHALMIC_LENS" as const,
          description: `Made-to-order lens pair: ${inlineLens.unregisteredLensName.trim()}`,
          quantity: 1,
          unitPrice: inlineLens.pairSellingPrice,
        }] : []),
      ],
    });
    const stockItemId = result.error?.match(/Not enough unreserved, unexpired stock for ([0-9a-f-]+)/i)?.[1] ?? "";
    setStockErrorItemId(stockItemId);
    setSubmitError(stockItemId ? "Stock changed while placing the order. Check the available branch quantity." : result.error ?? "");
    if (!result.error) {
      setIdempotencyKey(crypto.randomUUID());
      setInlineLens(null);
    }
  }}>
    <div className="prescription-form-head"><div><span className="eyebrow"><LocalizedText>CUSTOMER OPTICAL ORDER</LocalizedText></span><h3><LocalizedText>Configure the order</LocalizedText></h3></div><button type="button" className="text-button" onClick={onCancel}><LocalizedText>Close</LocalizedText></button></div>
    <div className="prescription-form-grid">
      <label><LocalizedText>Branch</LocalizedText>{currentEmployee && !canReassignAttribution
        ? <div className="input-field" aria-readonly="true">{branches.find((branch) => branch.id === branchId)?.label ?? currentEmployee.branchId}</div>
        : <SearchableSelect ariaLabel="Branch" required value={branchId} options={branches.map((branch) => ({ value: branch.id, label: branch.label }))} onChange={(value) => {
          setBranchId(value);
          setEmployeeId("");
          setMainHubReceiverEmployeeId("");
          setDepositMethod(branches.find((branch) => branch.id === value)?.paymentMethods[0] ?? "CASH");
          setDepositBankAccountId("");
          setWorkflowTemplateId(getDefaultWorkflowTemplate(workflowTemplates, value)?.id ?? "");
        }}/>}</label>
      <label><LocalizedText>Workflow template</LocalizedText>
        <SearchableSelect ariaLabel="Workflow template" placeholder="Use the default workflow" value={workflowTemplateId} options={[{ value: "", label: t("Use the default workflow") }, ...workflowTemplates.filter((template) => !template.branchId || template.branchId === branchId).map((template) =>
          ({ value: template.id, label: `${template.name}${template.isDefault ? ` · ${t("Default")}` : ""}` }))]} onChange={setWorkflowTemplateId}/>
      </label>
      <label><LocalizedText>Customer</LocalizedText><SearchableSelect ariaLabel="Customer" searchPlaceholder="Search customers" required value={customerId} options={customers.map((customer) => ({ value: customer.id, label: customer.label }))} onChange={(value) => { setCustomerId(value); setPrescriptionId(""); }}/></label>
      {currentEmployee && !canReassignAttribution
        ? <label><LocalizedText>Assigned employee</LocalizedText><div className="input-field" aria-readonly="true">{currentEmployee.label} · <LocalizedText>Current employee</LocalizedText></div></label>
        : <label><LocalizedText>Assigned employee</LocalizedText>
            <SearchableSelect ariaLabel="Assigned employee" name="employeeId" placeholder="Unassigned" value={employeeId} options={[{ value: "", label: t("Unassigned") }, ...employees.filter((employee) => employee.branchId === branchId).map((employee) => ({ value: employee.id, label: employee.label }))]} onChange={setEmployeeId}/>
            {canReassignAttribution && currentEmployee && employeeId && employeeId !== currentEmployee.id && (
              <small><LocalizedText>Attributed to selected employee; Audit Center will record your account as the user who entered it.</LocalizedText></small>
            )}
          </label>}
      {needsMainHubReceiver && <label className="span-two"><LocalizedText>Main-branch receiving employee</LocalizedText><SearchableSelect ariaLabel="Main-branch receiving employee" required value={mainHubReceiverEmployeeId} placeholder="Select the employee who will receive this order" options={(mainHubEmployees ?? []).map((employee) => ({ value: employee.id, label: employee.label }))} onChange={setMainHubReceiverEmployeeId}/><small><LocalizedText>The assigned employee will confirm arrival at the main branch. No separate Start step is needed.</LocalizedText></small></label>}
      <label><LocalizedText>Prescription snapshot</LocalizedText><SearchableSelect ariaLabel="Prescription snapshot" placeholder="None selected" value={prescriptionId} options={[{ value: "", label: t("None selected") }, ...prescriptions.filter((prescription) => prescription.customerId === customerId).map((prescription) => ({ value: prescription.id, label: prescription.label }))]} onChange={(value) => {
        const chosen = prescriptions.find((entry) => entry.id === value);
        if (chosen?.isExpired) {
          setPendingExpiredRx(chosen);
          return;
        }
        setPrescriptionId(value);
        setExpiredRxConfirmed(false);
      }}/></label>
      {pendingExpiredRx && (
        <div className="modal-backdrop" role="presentation">
          <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="expired-rx-warning-title" style={{ maxWidth: 460 }}>
            <div className="modal-head">
              <div>
                <span className="eyebrow"><LocalizedText>Warning</LocalizedText></span>
                <h2 id="expired-rx-warning-title"><LocalizedText>Expired prescription</LocalizedText></h2>
                <p>
                  <LocalizedText>This prescription expired on</LocalizedText> {pendingExpiredRx.expiresAt ?? "—"}. <LocalizedText>Do you want to continue and use this expired prescription for this order?</LocalizedText>
                </p>
              </div>
            </div>
            <div className="modal-actions">
              <button type="button" className="secondary-button" onClick={() => setPendingExpiredRx(null)}>
                <LocalizedText>Cancel</LocalizedText>
              </button>
              <button type="button" className="primary-button action-button" onClick={() => {
                setPrescriptionId(pendingExpiredRx.id);
                setExpiredRxConfirmed(true);
                setPendingExpiredRx(null);
              }}>
                <LocalizedText>Use expired prescription</LocalizedText>
              </button>
            </div>
          </section>
        </div>
      )}
      <label><LocalizedText>Expected delivery</LocalizedText><input type="date" name="expectedAt"/></label>
      <label><LocalizedText>Paperwork invoice ID</LocalizedText><input name="paperworkInvoiceReference" maxLength={100} placeholder="Invoice reference on the customer paperwork"/></label>
      <label><LocalizedText>Deposit amount</LocalizedText><input name="deposit" type="number" min="0" max={total.toFixed(2)} step="0.01" defaultValue="0"/></label>
      <label><LocalizedText>Deposit method</LocalizedText><SearchableSelect ariaLabel="Deposit method" name="depositMethod" value={depositMethod} options={(branches.find((branch) => branch.id === branchId)?.paymentMethods.length ? branches.find((branch) => branch.id === branchId)!.paymentMethods : ["CASH", "CARD", "BANK_TRANSFER", "DIGITAL"]).map((method) => ({ value: method, label: t(method.replaceAll("_", " ")) }))} onChange={setDepositMethod}/></label>
      {depositMethod !== "CASH" && <label><LocalizedText>Deposit bank account</LocalizedText><SearchableSelect ariaLabel="Deposit bank account" value={depositBankAccountId} required={depositMethod === "BANK_TRANSFER"} placeholder="Optional bank account" options={[{ value: "", label: t(depositMethod === "BANK_TRANSFER" ? "Select bank account" : "No bank ledger") }, ...bankAccounts.filter((account) => account.currencyCode === baseCurrencyCode && (account.branchId === null || account.branchId === branchId)).map((account) => ({ value: account.id, label: `${account.name}${account.accountLastFour ? ` ···· ${account.accountLastFour}` : ""}` }))]} onChange={setDepositBankAccountId}/></label>}
      <label className="span-two"><LocalizedText>Order notes</LocalizedText><textarea name="notes" rows={2}/></label>
    </div>
    <fieldset className="optical-workflow-requirements">
      <legend><LocalizedText>Workflow, store warranty & external insurance</LocalizedText></legend>
      <label><LocalizedText>Workflow mode</LocalizedText>
        <SearchableSelect ariaLabel="Workflow mode" value={workflowMode} options={[
          { value: "HUB_SPOKE", label: t("Multi-branch hub workflow (delivery, main lab, assembly & QC)") },
          { value: "STANDARD", label: t("Standard branch workflow") },
        ]} onChange={(value) => setWorkflowMode(value as "STANDARD" | "HUB_SPOKE")}/>
      </label>
      <p className="workflow-template-summary"><LocalizedText>Workflow steps are selected automatically from the branch template. Frames must be available in this branch; on-demand prescription lenses use the prescription lens workflow.</LocalizedText></p>
      <label><input type="checkbox" checked={warrantyIncluded} onChange={(event) => setWarrantyIncluded(event.target.checked)}/><LocalizedText>Store warranty included (auto-linked — replace or refund on defect, no state tax)</LocalizedText></label>
      {warrantyIncluded && <>
        <label><LocalizedText>Store warranty details / terms</LocalizedText><input value={warrantyDetails} onChange={(event) => setWarrantyDetails(event.target.value)} maxLength={500} placeholder={t(DEFAULT_STORE_WARRANTY_DETAILS)}/></label>
        <label><LocalizedText>Store warranty expiry date</LocalizedText><input type="date" value={warrantyExpiresAt} onChange={(event) => setWarrantyExpiresAt(event.target.value)}/></label>
      </>}
      <label><input type="checkbox" checked={externalInsurance} onChange={(event) => setExternalInsurance(event.target.checked)}/><LocalizedText>External company insurance / mutuelle (MaCNSS, Wafa Assurance... — applies state tax)</LocalizedText></label>
      {externalInsurance && <>
        <p className="helper-text"><LocalizedText>This adds an external insurance paperwork step to the workflow and automatically records the configured state insurance tax (e.g., 50 DH) as a Finance expense deducted from earnings.</LocalizedText></p>
        <label><LocalizedText>Insurance company</LocalizedText>
          <SearchableSelect ariaLabel={t("Insurance company")} value={externalInsurerChoice} placeholder={t("Select later in insurance step or choose now")} options={[
            { value: "", label: t("Choose later in insurance step") },
            ...EXTERNAL_INSURANCE_PROVIDERS.map((provider) => ({ value: provider, label: provider })),
            { value: "OTHER", label: t("Other insurer") },
          ]} onChange={setExternalInsurerChoice}/>
        </label>
        {externalInsurerChoice === "OTHER" && <label><LocalizedText>Other insurance company</LocalizedText><input value={externalInsurerCustom} onChange={(event) => setExternalInsurerCustom(event.target.value)} maxLength={160} placeholder={t("Enter insurance company name")}/></label>}
        <label><LocalizedText>Policy number (optional now)</LocalizedText><input value={externalPolicyNumber} onChange={(event) => setExternalPolicyNumber(event.target.value)} maxLength={100}/></label>
        <label><LocalizedText>Member / immatriculation number (optional now)</LocalizedText><input value={externalMemberNumber} onChange={(event) => setExternalMemberNumber(event.target.value)} maxLength={100}/></label>
      </>}
    </fieldset>
    {submitError && <p className="form-error" role="alert">{t(submitError)}</p>}
    <div className="order-lines-editor">{lines.map((line) => {
      const product = products.find((entry) => entry.id === line.productId);
      const variant = product?.variants.find((entry) => entry.id === line.variantId);
      const catalogUnitPrice = variant?.price ?? product?.price ?? "";
      const activeUnitPrice = product && !line.isUnregistered && !line.manualPriceOverride ? catalogUnitPrice : line.unitPrice;
      const selectedAvailableQuantity = product ? availableStock(product, line.variantId) : 0;
      const stockRequired = Boolean(!line.isUnregistered && product && (product.inventoryTracked || ["OPTICAL_FRAME", "SUNGLASSES"].includes(product.productType)));
      const lineHasStock = !product || !stockRequired || (
        (!product.variants.length || Boolean(variant)) && line.quantity <= selectedAvailableQuantity
      );
      const lineHasServerStockError = Boolean(product && (
        stockErrorItemId === product.id || stockErrorItemId === variant?.id
      ));
      return <div className={`order-line-editor${line.isUnregistered ? " is-unregistered" : ""}`} key={line.key}>
        {line.isUnregistered && <div className="order-line-manual-fields">
          <label><LocalizedText>Item type</LocalizedText><SearchableSelect required value={line.customProductType ?? "OPTICAL_ACCESSORY"} onChange={(value) => updateLine(line.key, { customProductType: value as ManualOrderProductType })} options={(["UNCLASSIFIED", "OPTICAL_FRAME", "SUNGLASSES", "COMPLETE_PRESCRIPTION_GLASSES", "CONTACT_LENSES", "OPTICAL_ACCESSORY", "OPTICAL_SERVICE"] as const).map((type) => ({ value: type, label: t(type) }))}/></label>
          <label><LocalizedText>Item description</LocalizedText><input aria-label={t("Item description")} required minLength={2} maxLength={160} value={line.description} onChange={(event) => updateLine(line.key, { description: event.target.value })}/></label>
          <label><LocalizedText>Unit selling price before tax</LocalizedText><input aria-label={t("Unit selling price before tax")} required type="number" min="0.01" max="999999999.99" step="0.01" value={line.unitPrice} onChange={(event) => updateLine(line.key, { unitPrice: event.target.value })}/></label>
          <label><LocalizedText>Quantity</LocalizedText><input aria-label={t("Quantity")} type="number" min="1" max="100" step="1" value={line.quantity} onChange={(event) => updateLine(line.key, { quantity: Number(event.target.value) || 1 })}/></label>
          <small className="span-two"><LocalizedText>This item will be linked to the catalog later. An authorized manager can enter its actual cost on the invoice.</LocalizedText></small>
          {["COMPLETE_PRESCRIPTION_GLASSES", "CONTACT_LENSES"].includes(line.customProductType ?? "") && !prescriptionId && <small className="field-error" role="alert"><LocalizedText>Select a current customer prescription for this item.</LocalizedText></small>}
        </div>}
        <div style={{ display: line.isUnregistered ? "none" : "contents" }}>
        <SearchableSelect ariaLabel="Product or service" required={!line.isUnregistered && !inlineLens} placeholder="Select a catalog product" invalid={!lineHasStock || lineHasServerStockError} value={line.productId} options={orderableProducts.map((entry) => ({
          value: entry.id,
          label: `${entry.sku} · ${entry.name}${entry.inventoryTracked ? ` · ${t("Available")}: ${entry.variants.length ? entry.variants.reduce((sum, variant) => sum + availableStock(entry, variant.id), 0) : availableStock(entry, "")}` : ""}`,
          disabled: (entry.inventoryTracked || ["OPTICAL_FRAME", "SUNGLASSES"].includes(entry.productType)) &&
            (entry.variants.length ? entry.variants.every((variant) => availableStock(entry, variant.id) <= 0) : availableStock(entry, "") <= 0),
        }))} onChange={(value) => { setSubmitError(""); setStockErrorItemId(""); const selected = products.find((entry) => entry.id === value); updateLine(line.key, { productId: selected?.id ?? "", variantId: "", description: selected?.name ?? "", unitPrice: selected?.price ?? "", manualPriceOverride: false }); }}/>
        {product && product.variants.length > 0 && <SearchableSelect ariaLabel="Product variant" required placeholder="Select a variant" value={line.variantId} options={product.variants.map((variant) => ({
          value: variant.id,
          label: `${variant.sku} · ${[variant.color, variant.size].filter(Boolean).join(" ")} · ${t("Available")}: ${availableStock(product, variant.id)}`,
          disabled: (product.inventoryTracked || ["OPTICAL_FRAME", "SUNGLASSES"].includes(product.productType)) && availableStock(product, variant.id) <= 0,
        }))} invalid={!lineHasStock || lineHasServerStockError} onChange={(value) => { setSubmitError(""); setStockErrorItemId(""); const selectedVariant = product.variants.find((candidate) => candidate.id === value); updateLine(line.key, { variantId: value, ...(!line.manualPriceOverride ? { unitPrice: selectedVariant?.price ?? product.price } : {}) }); }}/>}
        <input aria-label="Quantity" type="number" min="1" max="100" value={line.quantity} onChange={(event) => { setSubmitError(""); setStockErrorItemId(""); updateLine(line.key, { quantity: Number(event.target.value) || 1 }); }}/>
        {stockRequired && (!lineHasStock || lineHasServerStockError) && <small className="field-error" role="alert"><LocalizedText>{lineHasServerStockError ? "Stock changed while placing the order. Check the available branch quantity." : "Quantity exceeds available branch stock."}</LocalizedText></small>}
        {product && canOverridePrices && <label style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12 }}>
          <input type="checkbox" checked={Boolean(line.manualPriceOverride)} onChange={(event) => updateLine(line.key, { manualPriceOverride: event.target.checked, unitPrice: event.target.checked ? catalogUnitPrice : catalogUnitPrice })}/>
          <span><LocalizedText>Manual</LocalizedText></span>
        </label>}
        {product && canOverridePrices && line.manualPriceOverride && <input aria-label="Override price" type="number" min="0" step="0.01" value={line.unitPrice} onChange={(event) => updateLine(line.key, { unitPrice: event.target.value })} placeholder={catalogUnitPrice}/>}
        </div>
        <strong>{money((Number(activeUnitPrice) || 0) * line.quantity)}</strong>
        <button type="button" className="icon-button" disabled={lines.length === 1 && !inlineLens} aria-label="Remove item" onClick={() => setLines((current) => current.filter((entry) => entry.key !== line.key))}>×</button>
      </div>;
    })}
      <div className="order-line-add-actions">
        <button type="button" className="text-button" onClick={() => addLine(false)}><Plus size={14}/><LocalizedText>Add catalog item</LocalizedText></button>
        <button type="button" className="text-button" onClick={() => addLine(true)}><Plus size={14}/><LocalizedText>Add unregistered item</LocalizedText></button>
        {inlineLensEnabled && !inlineLens && (
          <button type="button" className="secondary-button action-button" onClick={() => {
            setLines((current) => current.filter((line) => !isEmptyPlaceholderLine(line)));
            setInlineLens(createInitialInlineOnDemandLens(canUseUnregisteredLens));
          }}>
            <FlaskConical size={15}/><LocalizedText>Add on-demand lens</LocalizedText>
          </button>
        )}
        {!inlineLensEnabled && onCreatePrescriptionLensOrder && <button type="button" className="secondary-button action-button" onClick={() => onCreatePrescriptionLensOrder({ branchId, customerId })}><FlaskConical size={15}/><LocalizedText>Create prescription lens order</LocalizedText></button>}
      </div>
      {inlineLens && (
        <InlineOnDemandLensPanel
          state={inlineLens}
          onChange={(patch) => setInlineLens((current) => current ? { ...current, ...patch } : current)}
          onRemove={() => {
            setInlineLens(null);
            setLines((current) => current.length ? current : [{ key: 1, productId: "", variantId: "", description: "", quantity: 1, unitPrice: "", manualPriceOverride: false, isUnregistered: false }]);
          }}
          branchId={branchId}
          prescriptionId={prescriptionId}
          allowExpiredPrescription={expiredRxConfirmed}
          lensFamilies={lensFamilies}
          pricingRules={pricingRules}
          currencyCode={baseCurrencyCode}
          canOverridePrices={canOverridePrices}
          canUseUnregisteredLens={canUseUnregisteredLens}
          busy={busy}
        />
      )}
      <p className="workflow-template-summary"><LocalizedText>Add catalog or unregistered frames/items and optional on-demand lenses in this same order — no need to open a separate modal or reselect the customer.</LocalizedText></p>
    </div>
    <div className="order-form-total">
      <div>
        <span><LocalizedText>Order value</LocalizedText></span>
        <small style={{ display: "block", color: "#567087", fontWeight: 400, marginTop: 2 }}>
          <LocalizedText>Subtotal (excl. tax)</LocalizedText>: {money(subtotal)} · <LocalizedText>Included tax</LocalizedText>: {money(totalTax)} ({branchDefaultTaxRate}%{" "}
          <LocalizedText>branch default</LocalizedText>)
        </small>
      </div>
      <strong>{money(total)}</strong>
    </div>
    <div className="prescription-form-actions"><button type="button" className="secondary-button" onClick={onCancel}><LocalizedText>Cancel</LocalizedText></button><button className="primary-button action-button" disabled={busy || !branchId || !customerId || total === 0 || !linesReady}><Save size={15}/>{busy ? t("Saving...") : needsMainHubReceiver ? t("Register order & assign main-branch receiver") : t("Register order and prepare order file")}</button></div>
  </form>;
}

export function LabJobForm({ orderId, busy, onCancel, onSave }: {
  orderId: string; busy: boolean; onCancel: () => void; onSave: (payload: Parameters<typeof createLabJobAction>[0]) => void;
}) {
  return <form className="inline-edit-form" onSubmit={(event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    onSave({ orderId, cost: String(form.get("cost") ?? "0"), dueDate: String(form.get("dueDate") ?? ""), lensSpecifications: String(form.get("lensSpecifications") ?? "") });
  }}><input type="hidden" name="orderId" value={orderId}/><input name="cost" type="number" min="0" step="0.01" required placeholder="Lab cost"/><input name="dueDate" type="date"/><input name="lensSpecifications" placeholder="Lens specifications"/><button className="primary-button action-button" disabled={busy}>Create lab job</button><button type="button" className="text-button" onClick={onCancel}>Cancel</button></form>;
}

export function LabJobCard({ job, workstations, busy, canEdit, onSave }: { job: LabJob; workstations: LabWorkstationOption[]; busy: boolean; canEdit: boolean; onSave: (payload: Parameters<typeof updateLabJobAction>[0]) => void }) {
  const router = useRouter();
  const nextStatuses = labNext[job.status] ?? [];
  const [statusChoice, setStatusChoice] = useState("");
  const [workstationId, setWorkstationId] = useState(workstations[0]?.id ?? "");
  const status = nextStatuses.includes(statusChoice) ? statusChoice : nextStatuses[0] ?? "";
  const [qualityCheck, setQualityCheck] = useState<LabQualityCheck>(job.qualityCheck ?? {
    prescriptionVerified: true,
    rightLeftVerified: true,
    markingsVerified: true,
    edgingAndFitVerified: false,
    opticalQualityPassed: true,
    physicalQualityPassed: true,
    notes: "",
  });
  const checkItems: { key: keyof Omit<LabQualityCheck, "notes">; label: string }[] = [
    { key: "edgingAndFitVerified", label: "Lenses cut and fitted to match the frame size" },
  ];
  return <section className="lab-job-card">
    <div className="lab-job-heading"><FlaskConical size={16}/><div><strong>{job.number}</strong><span>{job.status.replaceAll("_", " ")} · due {job.dueDate ? new Date(job.dueDate).toLocaleDateString() : "not set"}</span></div></div>
    {canEdit && <div className="inline-edit-form lab-timer-controls">
      <SearchableSelect ariaLabel="Laboratory workstation" value={workstationId} placeholder="Select workstation" options={workstations.map((workstation) => ({ value: workstation.id, label: `${workstation.code} · ${workstation.name}` }))} onChange={setWorkstationId}/>
      <button type="button" className="secondary-button action-button" disabled={busy || !workstationId} onClick={async () => { const result = await startLabTimerAction({ labJobId: job.id, workstationId }); if (!result.error) router.refresh(); }}>Start timer</button>
      <form onSubmit={async (event) => { event.preventDefault(); const f = new FormData(event.currentTarget); const result = await stopLabTimerAction({ labJobId: job.id, notes: String(f.get("timerNotes") ?? "") }); if (!result.error) router.refresh(); }}><input name="timerNotes" placeholder="Timer note"/><button className="text-button" disabled={busy}>Stop timer</button></form>
    </div>}
    {canEdit && !["READY", "CANCELLED"].includes(job.status) && <form className="inline-edit-form lab-progress-form" onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      onSave({
        jobId: job.id,
        status,
        trackingNumber: String(form.get("trackingNumber") ?? ""),
        note: String(form.get("note") ?? ""),
        qualityCheck,
      });
    }}>
      <SearchableSelect ariaLabel="Laboratory status" name="status" value={status} options={nextStatuses.map((nextStatus) => ({ value: nextStatus, label: nextStatus.replaceAll("_", " ") }))} onChange={setStatusChoice}/>
      <input name="trackingNumber" defaultValue={job.trackingNumber ?? ""} placeholder="Tracking number"/>
      <input name="note" placeholder="Progress note"/>
      {["QUALITY_CONTROL", "READY"].includes(status) && <fieldset className="lab-quality-checks">
        <legend>Confirm lens cutting & frame fitting</legend>
        {checkItems.map((item) => <label key={item.key}><input type="checkbox" checked={qualityCheck[item.key]} onChange={(event) => setQualityCheck((current) => ({ ...current, [item.key]: event.target.checked }))}/>{item.label}</label>)}
        <textarea value={qualityCheck.notes} onChange={(event) => setQualityCheck((current) => ({ ...current, notes: event.target.value }))} maxLength={500} placeholder="Optional cutting / fit notes"/>
      </fieldset>}
      <button className="secondary-button action-button" disabled={busy || (status === "READY" && !qualityCheck.edgingAndFitVerified)}>Save progress</button>
    </form>}
    {job.qualityCheck && <p className="lab-qc-summary">QC recorded: {checkItems.filter((item) => job.qualityCheck?.[item.key]).length}/{checkItems.length} checks passed{job.qualityCheck.notes ? ` · ${job.qualityCheck.notes}` : ""}</p>}
    <details><summary>Lab timeline · {job.events.length}</summary>{job.events.map((event) => <p key={event.id}><strong>{event.status}</strong> · {new Date(event.createdAt).toLocaleString()}{event.note ? ` · ${event.note}` : ""}</p>)}</details>
  </section>;
}
