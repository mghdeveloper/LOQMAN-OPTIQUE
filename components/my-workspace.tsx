"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, Bell, CheckCircle2, ChevronDown, CircleAlert, CircleCheck, Clock3, ExternalLink, List, Plus, Search, ShieldAlert, Sparkles, X } from "lucide-react";
import {
  createCustomerForPosAction,
  createCustomerPrescriptionAction,
  createOpticalOrderAction,
  createLabJobAction,
  approveOpticalTaskAction,
  completeOpticalTaskAction,
  setOpticalOrderSuspensionAction,
  requestOpticalCustomerChangeApprovalAction,
  requestOpticalFinancialReviewAction,
  createOpticalCustomerFollowUpAction,
  reportOpticalMaterialDiscrepancyAction,
  requestOpticalWorkflowExceptionAction,
  recordOpticalCustodyEventAction,
  recordOpticalOrderPaymentAction,
  reportOpticalOrderIssueAction,
  updateOpticalOrderIssueAction,
  updateLabJobAction,
  updateOpticalOrderWorkflowStageAction,
} from "@/app/optical-sales-actions";
import { handoverOpticalTaskAction, recordOpticalTaskCostAction, startOpticalTaskWorkSessionAction, stopOpticalTaskWorkSessionAction } from "@/app/optical-accounting-actions";
import { OpticalWorkflowDocuments, type OpticalWorkflowDocumentItem } from "@/components/optical-workflow-documents";
import { OpticalBranchTransfer, type OpticalBranchTransferOption } from "@/components/optical-branch-transfer";
import {
  FrameProcurementAction,
  InsuranceWorkflowAction,
  LabJobCard,
  LabJobForm,
  OrderForm,
} from "@/components/optical-order-workspace";
import { LensProcurementWorkspace, type LensProcurementRequirementOption, type UnregisteredLensProcurementOption } from "@/components/lens-procurement-workspace";
import { LabCountdownTimer } from "@/components/lab-countdown-timer";
import { PosLensOrderForm } from "@/components/pos-lens-order-form";
import { LocalizedText, useI18n } from "@/components/language-provider";
import { SearchableSelect } from "@/components/searchable-select";
import type { OpticalWorkflowTemplateOption } from "@/components/optical-workflow-template-manager";
import { canTransitionOpticalIssue, getOpticalWorkspaceOrderPriority } from "@/lib/optical-workflow";
import { getWorkflowStageCompletionLabel } from "@/lib/optical-workflow";
import { opticalIssueBlocksStage } from "@/lib/optical-issue-impact";
import { WORKSPACE_QUEUE_META, type WorkspaceQueueKey } from "@/lib/optical-workflow-permissions";
import { PRESCRIPTION_SOURCE_LABELS, PRESCRIPTION_SOURCES, getPrescriptionSourceLabel, type PrescriptionSourceValue } from "@/lib/prescription-source";

function formatPrescriptionSummary(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { od?: Record<string, unknown>; os?: Record<string, unknown>; pd?: unknown; source?: string };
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
      parsed.source ? `Source: ${getPrescriptionSourceLabel(parsed.source)}` : "",
      fmtEye("OD (Right)", parsed.od),
      fmtEye("OS (Left)", parsed.os),
      parsed.pd !== null && parsed.pd !== undefined && parsed.pd !== "" ? `PD: ${parsed.pd}` : "",
    ].filter(Boolean);
    return bits.length ? bits.join(" · ") : null;
  } catch {
    return null;
  }
}

function formatActiveTime(startedAt: string | null, events: { action: string; createdAt: string; executionCycle: number }[], cycle: number, now: number) {
  if (!startedAt) return "0m";
  let cursor = new Date(startedAt).getTime();
  let paused = false;
  let activeMs = 0;
  for (const event of events.filter((entry) => entry.executionCycle === cycle)) {
    const at = new Date(event.createdAt).getTime();
    if (event.action === "STAGE_PAUSED" && !paused) {
      activeMs += Math.max(0, at - cursor);
      paused = true;
    } else if (event.action === "STAGE_RESUMED" && paused) {
      cursor = at;
      paused = false;
    }
  }
  if (!paused) activeMs += Math.max(0, now - cursor);
  const minutes = Math.floor(activeMs / 60_000);
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return hours ? `${hours}h ${remainder}m` : `${remainder}m`;
}

type WorkspaceBranch = { id: string; label: string; defaultTaxRate?: number; paymentMethods: string[] };
type WorkspaceAccount = { id: string; branchId: string | null; name: string; accountLastFour: string | null; currencyCode: string };
type WorkspaceEmployee = { id: string; label: string; branchId: string };
type WorkspaceProduct = { id: string; sku: string; name: string; price: string; purchaseCost: string; taxRate: string; productType: string; lensSourcingType: string | null; inventoryTracked: boolean; inventory: { branchId: string; variantId: string | null; availableQuantity: number }[]; variants: { id: string; sku: string; color: string | null; size: string | null; price: string | null; purchaseCost: string | null; inventory: { branchId: string; availableQuantity: number }[] }[] };
type WorkspacePrescription = { id: string; customerId: string; label: string; isExpired?: boolean; expiresAt?: string | null };
type WorkspaceToast = { id: string; kind: "success" | "error" | "warning"; message: string; href?: string; orderNumber?: string; stageLabel?: string };
type WorkspaceTask = {
  id: string;
  orderId: string;
  code: string;
  label: string;
  status: string;
  effectiveState?: string;
  readinessReasons?: string[];
  dependencyRules?: { id: string; explanation: string; state?: string; mandatory: boolean; overridePermissions: string[] }[];
  assignedToCurrentEmployee: boolean;
  canActByPermission?: boolean;
  isClaimable: boolean;
  assignedEmployeeName?: string | null;
  assignedEmployeeId?: string | null;
  dueAt: string | null;
  startedAt: string | null;
  labWorkStartedAt?: string | null;
  labTimerDurationSeconds?: number;
  labTimerState?: string;
  labPausedAt?: string | null;
  labDelayReason?: string | null;
  labDelayType?: string | null;
  labDelayStartedAt?: string | null;
  labAccumulatedSeconds?: number;
  timeEvents: { action: string; createdAt: string; executionCycle: number }[];
  executionCycle: number;
  sequence: number;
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
    paperworkInvoiceReference: string | null;
    isHubOrder?: boolean;
    warrantyIncluded?: boolean;
    requiredDocumentCategories?: string[];
    missingRequiredDocumentCategories?: string[];
    warrantyDetails?: string | null;
    warrantyExpiresAt?: string | null;
    labQueuedAt?: string | null;
    prescriptionSnapshot?: string | null;
    hasManualPrice?: boolean;
    items?: { id: string; description: string; quantity: number; unitPrice: string; catalogUnitPrice: string | null; isManualPrice: boolean }[];
    branchTransfer: OpticalBranchTransferOption | null;
    issues: {
      id: string; issueNumber: string; category: string; severity: string; status: string; description: string; dueAt: string | null; blockScope: string; stageId: string | null; affectedResources: unknown; affectedTaskCodes: unknown;
      assignedEmployeeId: string | null; assignedEmployeeName: string | null; reporterName: string;
      rootCause: string | null; correctiveAction: string | null; resolutionNotes: string | null;
    }[];
    workflowStages: {
      id: string; code: string; label: string; status: string; required: boolean; dueAt: string | null; startedAt: string | null;
      sequence: number; assigned: boolean;
      events: { id: string; action: string; actorName: string; notes: string; createdAt: string }[];
    }[];
    documents: OpticalWorkflowDocumentItem[];
    assignedStages: { id: string; label: string }[];
    insuranceRequest: { id: string; number: string; status: string; insurerName: string; policyNumber?: string | null; memberNumber?: string | null; claimReference: string | null; notes: string | null } | null;
    frameProcurement: {
      id: string; status: string; productId: string; variantId: string | null; quantity: number; productName: string; productSku: string;
      supplierName: string; purchaseOrderId: string | null; purchaseOrderItemId: string | null; purchaseOrderNumber: string | null;
      purchaseOrderStatus: string | null; remainingQuantity: number; stockReserved: boolean; expectedAt?: string | null;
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
type WorkspaceCustomer = { id: string; label: string; fullName?: string; customerNumber?: string; phone?: string };
type WorkspaceLensFamily = {
  id: string; sku: string; name: string; manufacturer: string | null; supplierId: string | null; lensSourcingType: string | null;
  retailPrice: string; taxRate: string; processingFee: string | null; specifications: { key: string; value: string }[];
};
type WorkspaceLensPricingRule = { category: string; code: string; label: string; supplierId: string | null; productId: string | null; priority: number };
type WorkspaceOperationalTask = {
  id: string; title: string; description: string | null; type: string; status: string; priority: string; dueAt: string | null;
  triggerReason: string | null; assignee: string | null; approvalRequired: boolean; approvedAt: string | null; activeSession: { type: string; startedAt: string } | null;
  invoice: { id: string; number: string } | null;
  order: { id: string; number: string; customer: string; documents: { id: string; originalName: string }[] } | null; issue: { id: string; number: string; status: string } | null;
};
type WorkspaceOperationalOrder = { id: string; number: string; status: string; isSuspended: boolean; customer: string; branch: string };

export function MyWorkspace({
  workspacePage,
  hasMoreWorkspacePages,
  initialSearch,
  employeeId,
  employeeBranchId,
  employeeName,
  employeePosition,
  asOf,
  tasks,
  operationalTasks,
  operationalOrders,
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
  unregisteredLensRequests,
  baseCurrencyCode,
  canCreateOrders,
  canCreateCustomers = false,
  canCreatePrescriptions = false,
  canOverridePrices = false,
  canReassignAttribution = false,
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
  canSkipPriceApproval = false,
  canReceiveLens,
  currentUserId,
  lensFamilies,
  lensPricingRules,
  canEditPrescriptions,
}: {
  workspacePage: number;
  hasMoreWorkspacePages: boolean;
  initialSearch: string;
  employeeId: string;
  employeeBranchId: string;
  employeeName: string;
  employeePosition: string;
  asOf: string;
  tasks: WorkspaceTask[];
  operationalTasks: WorkspaceOperationalTask[];
  operationalOrders: WorkspaceOperationalOrder[];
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
  unregisteredLensRequests: UnregisteredLensProcurementOption[];
  baseCurrencyCode: string;
  canCreateOrders: boolean;
  canCreateCustomers?: boolean;
  canCreatePrescriptions?: boolean;
  canOverridePrices?: boolean;
  canReassignAttribution?: boolean;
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
  canSkipPriceApproval?: boolean;
  canReceiveLens: boolean;
  currentUserId: string;
  lensFamilies: WorkspaceLensFamily[];
  lensPricingRules: WorkspaceLensPricingRule[];
  canEditPrescriptions: boolean;
}) {
  const router = useRouter();
  const { t, locale } = useI18n();
  const [creating, setCreating] = useState(false);
  const [lensOrderPrefill, setLensOrderPrefill] = useState<{ branchId: string; customerId: string } | null>(null);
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
  const [operationalNotes, setOperationalNotes] = useState<Record<string, string>>({});
  const [operationalEvidence, setOperationalEvidence] = useState<Record<string, string>>({});
  const [operationalSessionTypes, setOperationalSessionTypes] = useState<Record<string, string>>({});
  const [operationalCosts, setOperationalCosts] = useState<Record<string, { category: string; amount: string; currencyCode: string; exchangeRate: string; description: string; isEstimate: boolean; isAdjustment: boolean }>>({});
  const [managerOrderId, setManagerOrderId] = useState("");
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<WorkspaceToast[]>([]);
  const alertedStartedSteps = useRef(new Set<string>());
  const quickPanelRef = useRef<HTMLElement | null>(null);
  const createOrderRef = useRef<HTMLElement | null>(null);
  const lensOrderRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (quickPanel === "NONE") return;
    const target = quickPanelRef.current;
    if (!target) return;
    const id = window.requestAnimationFrame(() => {
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    return () => window.cancelAnimationFrame(id);
  }, [quickPanel]);

  useEffect(() => {
    if (!creating) return;
    const target = createOrderRef.current;
    if (!target) return;
    const id = window.requestAnimationFrame(() => {
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    return () => window.cancelAnimationFrame(id);
  }, [creating]);

  useEffect(() => {
    if (!lensOrderPrefill) return;
    const target = lensOrderRef.current;
    if (!target) return;
    const id = window.requestAnimationFrame(() => {
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    return () => window.cancelAnimationFrame(id);
  }, [lensOrderPrefill]);
  const [now, setNow] = useState(() => new Date(asOf).getTime());
  const [search, setSearch] = useState(initialSearch);
  const [taskFilter, setTaskFilter] = useState<"ALL" | "READY" | "IN_PROGRESS" | "WAITING" | "BLOCKED" | "APPROVAL" | "OVERDUE" | "ISSUES" | "COMPLETED_TODAY" | "ORDER_RISK">("ALL");
  const [branchFilter, setBranchFilter] = useState("ALL");
  const [listView, setListView] = useState(false);
  const [activeQueue, setActiveQueue] = useState<WorkspaceQueueKey>("ALL");
  const permissionSet = useMemo(() => new Set(userPermissions), [userPermissions]);
  const isFullWorkflowManager = userRoles.includes("Super Administrator");
  const availableQueues = useMemo(() => WORKSPACE_QUEUE_META.filter((queue) => {
    if (queue.key === "ALL") return true;
    if (isFullWorkflowManager) return true;
    if (queue.permissions.some((code) => permissionSet.has(code))) return true;
    return tasks.some((task) => queue.stageCodes.includes(task.code));
  }), [isFullWorkflowManager, permissionSet, tasks]);
  const lensSearchByOrder = useMemo(() => {
    const index = new Map<string, string>();
    for (const requirement of lensRequirements) {
      const value = `${requirement.supplierName} ${requirement.purchaseOrderNumber ?? ""} ${requirement.supplierReference}`;
      index.set(requirement.orderNumber, `${index.get(requirement.orderNumber) ?? ""} ${value}`);
    }
    return index;
  }, [lensRequirements]);
  const localeTag = locale === "ar" ? "ar-MA" : locale === "fr" ? "fr-FR" : "en-US";
  const dateFormatter = useMemo(() => new Intl.DateTimeFormat(localeTag, { dateStyle: "medium" }), [localeTag]);
  useEffect(() => {
    const updateTime = () => setNow(Date.now());
    updateTime();
    const intervalId = window.setInterval(updateTime, 60_000);
    return () => window.clearInterval(intervalId);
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
      `${task.order.number} ${task.order.customer} ${task.order.branch} ${task.label} ${task.code} ${task.assignedEmployeeName ?? ""} ${task.order.issues.map((issue) => `${issue.id} ${issue.description}`).join(" ")} ${task.order.frameProcurement?.supplierName ?? ""} ${task.order.frameProcurement?.purchaseOrderNumber ?? ""} ${task.order.branchTransfer?.dispatchReference ?? ""} ${task.order.labJob?.trackingNumber ?? ""} ${lensSearchByOrder.get(task.order.number) ?? ""}`
        .toLocaleLowerCase()
        .includes(search.trim().toLocaleLowerCase()),
    );
    const matchesBranch = branchFilter === "ALL" || group.some((task) => task.order.branchId === branchFilter);
    const matchesFilter = taskFilter === "ALL"
      || (taskFilter === "OVERDUE" && group.some((task) => task.dueAt && new Date(task.dueAt).getTime() < now && !["COMPLETED", "SKIPPED"].includes(task.status)))
      || (taskFilter === "ISSUES" && group.some((task) => task.order.issues.some((issue) => !["RESOLVED", "VERIFIED", "CLOSED"].includes(issue.status))))
      || (taskFilter === "READY" && group.some((task) => (task.effectiveState ?? task.status) === "READY"))
      || (taskFilter === "IN_PROGRESS" && group.some((task) => task.status === "IN_PROGRESS"))
      || (taskFilter === "WAITING" && group.some((task) => ["WAITING_EXTERNAL", "WAITING_APPROVAL", "SUSPENDED"].includes(task.effectiveState ?? "")))
      || (taskFilter === "APPROVAL" && group.some((task) => (task.effectiveState ?? "").includes("APPROVAL")))
      || (taskFilter === "BLOCKED" && group.some((task) => ["LOCKED", "BLOCKED", "FAILED", "REJECTED"].includes(task.effectiveState ?? task.status)))
      || (taskFilter === "ORDER_RISK" && group.some((task) => task.order.expectedAt && new Date(task.order.expectedAt).getTime() < now && !["DELIVERED", "CANCELLED"].includes(task.order.status)))
      || (taskFilter === "COMPLETED_TODAY" && group.some((task) => task.order.workflowStages.some((stage) => stage.events.some((event) => ["STAGE_COMPLETED", "STAGE_RECEIVED"].includes(event.action) && new Date(event.createdAt).toDateString() === new Date(now).toDateString()))));
    return matchesQueue && matchesSearch && matchesBranch && matchesFilter;
  });
  const displayedGroups = focusedOrderId
    ? groupedTasks.filter((group) => group[0].orderId === focusedOrderId)
    : visibleGroups;
  const readyCount = tasks.filter((task) => (task.effectiveState ?? task.status) === "READY").length;
  const inProgressCount = tasks.filter((task) => task.status === "IN_PROGRESS").length;
  const waitingCount = tasks.filter((task) => ["WAITING_EXTERNAL", "WAITING_APPROVAL", "SUSPENDED"].includes(task.effectiveState ?? "")).length;
  const approvalCount = tasks.filter((task) => (task.effectiveState ?? "").includes("APPROVAL")).length;
  const overdueCount = tasks.filter((task) => task.dueAt && new Date(task.dueAt).getTime() < now && !["COMPLETED", "SKIPPED"].includes(task.status)).length;
  const blockedCount = tasks.filter((task) => ["LOCKED", "BLOCKED", "FAILED", "REJECTED"].includes(task.effectiveState ?? task.status)).length;
  const issueCount = [...new Set(tasks.flatMap(({ order }) => order.issues.filter((issue) => !["RESOLVED", "VERIFIED", "CLOSED"].includes(issue.status)).map((issue) => issue.id)))].length;
  const completedTodayCount = new Set(tasks.flatMap(({ order }) => order.workflowStages.filter((stage) => stage.events.some((event) => ["STAGE_COMPLETED", "STAGE_RECEIVED"].includes(event.action) && new Date(event.createdAt).toDateString() === new Date(now).toDateString())).map(({ id }) => id))).size;
  const unassignedCount = tasks.filter((task) => !task.assignedEmployeeId && !["COMPLETED", "SKIPPED"].includes(task.status)).length;
  const supplierDelays = tasks.filter((task) => task.code.includes("SUPPLIER") && task.order.frameProcurement?.expectedAt && new Date(task.order.frameProcurement.expectedAt).getTime() < now && task.order.frameProcurement.status !== "RECEIVED").length;
  const labDelays = tasks.filter((task) => task.order.labJob?.dueDate && new Date(task.order.labJob.dueDate).getTime() < now && !["READY", "COMPLETED", "CANCELLED"].includes(task.order.labJob.status)).length;
  const insuranceDelays = tasks.filter((task) => task.code === "INSURANCE_PROCESSING" && (task.effectiveState === "WAITING_EXTERNAL" || task.dueAt && new Date(task.dueAt).getTime() < now) && task.order.insuranceRequest && task.order.insuranceRequest.status !== "COMPLETED").length;
  const criticalIssues = new Set(tasks.flatMap(({ order }) => order.issues.filter((issue) => ["HIGH", "CRITICAL"].includes(issue.severity) && !["RESOLVED", "VERIFIED", "CLOSED"].includes(issue.status)).map((issue) => issue.id))).size;
  const atRiskOrders = new Set(tasks.filter((task) => task.order.expectedAt && new Date(task.order.expectedAt).getTime() < now && !["DELIVERED", "CANCELLED"].includes(task.order.status)).map((task) => task.orderId)).size;
  const employeeWorkload = useMemo(() => {
    const counts = new Map<string, number>();
    for (const task of tasks) if (task.assignedEmployeeName && !["COMPLETED", "SKIPPED"].includes(task.status)) counts.set(task.assignedEmployeeName, (counts.get(task.assignedEmployeeName) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  }, [tasks]);
  const branchWorkload = useMemo(() => {
    const counts = new Map<string, number>();
    for (const task of tasks) if (!["COMPLETED", "SKIPPED"].includes(task.status)) counts.set(task.order.branch, (counts.get(task.order.branch) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [tasks]);
  const recommendedTask = tasks.filter((task) => (task.assignedToCurrentEmployee || task.isClaimable && task.canActByPermission) && ["READY", "IN_PROGRESS"].includes(task.status))
    .sort((a, b) => {
      const aOverdue = a.dueAt && new Date(a.dueAt).getTime() < now ? 0 : 1;
      const bOverdue = b.dueAt && new Date(b.dueAt).getTime() < now ? 0 : 1;
      if (aOverdue !== bOverdue) return aOverdue - bOverdue;
      const aExpected = a.order.expectedAt ? new Date(a.order.expectedAt).getTime() : Number.MAX_SAFE_INTEGER;
      const bExpected = b.order.expectedAt ? new Date(b.order.expectedAt).getTime() : Number.MAX_SAFE_INTEGER;
      if (aExpected !== bExpected) return aExpected - bExpected;
      const aDue = a.dueAt ? new Date(a.dueAt).getTime() : Number.MAX_SAFE_INTEGER;
      const bDue = b.dueAt ? new Date(b.dueAt).getTime() : Number.MAX_SAFE_INTEGER;
      return aDue - bDue;
    })[0];

  const dismissToast = useCallback((id: string) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const notify = useCallback((message: string, kind: WorkspaceToast["kind"], href?: string, details?: Pick<WorkspaceToast, "orderNumber" | "stageLabel">) => {
    const id = `workspace-toast-${globalThis.crypto.randomUUID()}`;
    setToasts((current) => [...current, { id, kind, message, href, ...details }].slice(-4));
    window.setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 8000);
  }, []);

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
    if (busy) return { error: "An action is already being processed. Please wait." };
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

  return <main className="workspace my-workspace" dir="auto" aria-busy={busy}>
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
      {([
        { key: "READY", label: "Ready to work", count: readyCount, icon: <CheckCircle2 size={17}/> },
        { key: "IN_PROGRESS", label: "In progress", count: inProgressCount, icon: <Clock3 size={17}/> },
        { key: "WAITING", label: "Waiting for action", count: waitingCount, icon: <Bell size={17}/> },
        { key: "BLOCKED", label: "Blocked", count: blockedCount, icon: <ShieldAlert size={17}/>, tone: "is-warning" },
        { key: "APPROVAL", label: "Pending approval", count: approvalCount, icon: <CircleAlert size={17}/> },
        { key: "ISSUES", label: "Open issues", count: issueCount, icon: <AlertTriangle size={17}/>, tone: issueCount ? "is-danger" : "" },
        { key: "OVERDUE", label: "Overdue", count: overdueCount, icon: <AlertTriangle size={17}/>, tone: overdueCount ? "is-danger" : "" },
        { key: "COMPLETED_TODAY", label: "Completed today", count: completedTodayCount, icon: <CircleCheck size={17}/> },
      ] as const).map((metric) => <button type="button" key={metric.key} aria-pressed={taskFilter === metric.key} className={`my-workspace-metric${"tone" in metric && metric.tone ? ` ${metric.tone}` : ""}${taskFilter === metric.key ? " is-selected" : ""}`} onClick={() => { setTaskFilter((current) => current === metric.key ? "ALL" : metric.key); setSelectedOrderId(null); }}>
        <span>{metric.icon}<LocalizedText>{metric.label}</LocalizedText></span><strong>{metric.count}</strong><small><LocalizedText>On this page of your authorized work queue</LocalizedText></small>
      </button>)}
    </section>

    {recommendedTask && <section className="my-workspace-recommendation" aria-labelledby="workspace-next-heading">
      <div className="my-workspace-recommendation-icon"><Sparkles size={19}/></div>
      <div className="my-workspace-recommendation-copy">
        <span className="eyebrow"><LocalizedText>Recommended next action</LocalizedText></span>
        <h2 id="workspace-next-heading"><LocalizedText>{recommendedTask.status === "IN_PROGRESS" ? "Continue" : "Work on"}</LocalizedText> <LocalizedText>{recommendedTask.label}</LocalizedText> · {recommendedTask.order.number}</h2>
        <p>{recommendedTask.order.customer} · {recommendedTask.order.branch} · <LocalizedText>{recommendedTask.status.replaceAll("_", " ")}</LocalizedText></p>
        <small><LocalizedText>{recommendedTask.dueAt && new Date(recommendedTask.dueAt).getTime() < now ? "Recommended because this task is overdue." : recommendedTask.order.expectedAt ? "Recommended because this order has a customer delivery commitment." : "Recommended because this task is ready and you are authorized to act."}</LocalizedText>{recommendedTask.dueAt && <> · <LocalizedText>Due</LocalizedText> {dateFormatter.format(new Date(recommendedTask.dueAt))}</>}</small>
      </div>
      <button type="button" className="primary-button action-button" onClick={() => setSelectedOrderId(recommendedTask.orderId)}><LocalizedText>Open recommended task</LocalizedText><ExternalLink size={15}/></button>
    </section>}

    {canManageWorkflow && <section className="my-workspace-command-center" aria-label={t("Manager operational exceptions")}>
      <div><span className="eyebrow"><LocalizedText>Manager command center</LocalizedText></span><h2><LocalizedText>Operational exceptions</LocalizedText></h2><p><LocalizedText>Counts and workload for orders on this page.</LocalizedText></p></div>
      <button type="button" onClick={() => setTaskFilter("BLOCKED")}><strong>{blockedCount}</strong><span><LocalizedText>Blocked tasks</LocalizedText></span></button>
      <button type="button" onClick={() => setTaskFilter("OVERDUE")}><strong>{overdueCount}</strong><span><LocalizedText>Overdue tasks</LocalizedText></span></button>
      <button type="button" onClick={() => setTaskFilter("ISSUES")}><strong>{issueCount}</strong><span><LocalizedText>Open issues</LocalizedText></span></button>
      <button type="button" onClick={() => setTaskFilter("ISSUES")}><strong>{criticalIssues}</strong><span><LocalizedText>Critical issues</LocalizedText></span></button>
      <button type="button" onClick={() => setTaskFilter("ORDER_RISK")}><strong>{atRiskOrders}</strong><span><LocalizedText>Orders at risk</LocalizedText></span></button>
      <button type="button" onClick={() => setTaskFilter("ALL")}><strong>{unassignedCount}</strong><span><LocalizedText>Unassigned tasks</LocalizedText></span></button>
      <button type="button" onClick={() => setActiveQueue("SUPPLIER")}><strong>{supplierDelays}</strong><span><LocalizedText>Supplier delays</LocalizedText></span></button>
      <button type="button" onClick={() => setActiveQueue("CUSTOMER")}><strong>{insuranceDelays}</strong><span><LocalizedText>Insurance delays</LocalizedText></span></button>
      <button type="button" onClick={() => setActiveQueue("LAB")}><strong>{labDelays}</strong><span><LocalizedText>Laboratory delays</LocalizedText></span></button>
      {employeeWorkload.length > 0 && <div className="my-workspace-workload"><strong><LocalizedText>Open work by employee</LocalizedText></strong>{employeeWorkload.map(([name, count]) => <span key={name}>{name}<b>{count}</b></span>)}</div>}
      {branchWorkload.length > 0 && <div className="my-workspace-workload"><strong><LocalizedText>Open work by branch</LocalizedText></strong>{branchWorkload.map(([name, count]) => <span key={name}>{name}<b>{count}</b></span>)}</div>}
    </section>}
    {canManageWorkflow && <section className="panel" aria-label={t("Order exception actions")}>
      <div className="panel-head"><div><span className="eyebrow"><LocalizedText>Order controls</LocalizedText></span><h2 className="panel-title"><LocalizedText>Changes, holds, and exceptions</LocalizedText></h2><p><LocalizedText>Open an audited conditional workflow task against an order.</LocalizedText></p></div></div>
      <div className="workspace-form-grid">
        <label><LocalizedText>Optical order</LocalizedText><SearchableSelect ariaLabel="Optical order" value={managerOrderId} placeholder="Select order" options={[{ value: "", label: t("Select order") }, ...operationalOrders.map((order) => ({ value: order.id, label: `${order.number} · ${order.customer} · ${order.branch} · ${order.isSuspended ? t("Suspended") : t(order.status)}` }))]} onChange={setManagerOrderId}/></label>
        {managerOrderId && (() => { const order = operationalOrders.find((item) => item.id === managerOrderId); if (!order) return null; return <div className="prescription-form-actions span-two">
          <button type="button" className="secondary-button action-button" disabled={busy} onClick={() => { const reason = window.prompt(t("Reason for hold or resume")); if (reason?.trim()) void run(() => setOpticalOrderSuspensionAction({ orderId: order.id, action: order.isSuspended ? "RESUME" : "SUSPEND", reason })); }}><LocalizedText>{order.isSuspended ? "Resume order" : "Suspend order"}</LocalizedText></button>
          <button type="button" className="secondary-button action-button" disabled={busy || order.status !== "DELIVERED"} onClick={() => { const reason = window.prompt(t("Reason for after-sales follow-up")); if (!reason?.trim()) return; const due = window.prompt(t("Follow-up date and time (ISO format)"), new Date(Date.now() + 7 * 86400000).toISOString()); if (due) void run(() => createOpticalCustomerFollowUpAction({ orderId: order.id, dueAt: due, reason })); }}><LocalizedText>Schedule customer follow-up</LocalizedText></button>
          <button type="button" className="secondary-button action-button" disabled={busy} onClick={() => { const reason = window.prompt(t("Describe the supplier or material discrepancy")); if (!reason?.trim()) return; const type = window.prompt(t("Discrepancy type: MISSING_QUANTITY, DAMAGED_FRAME, DAMAGED_LENS, WRONG_SPECIFICATION, INCORRECT_SHIPMENT, MISSING_ACCESSORY, INVENTORY_DISCREPANCY"), "INCORRECT_SHIPMENT"); if (type && ["MISSING_QUANTITY", "DAMAGED_FRAME", "DAMAGED_LENS", "WRONG_SPECIFICATION", "INCORRECT_SHIPMENT", "MISSING_ACCESSORY", "INVENTORY_DISCREPANCY"].includes(type)) void run(() => reportOpticalMaterialDiscrepancyAction({ orderId: order.id, discrepancyType: type as "MISSING_QUANTITY" | "DAMAGED_FRAME" | "DAMAGED_LENS" | "WRONG_SPECIFICATION" | "INCORRECT_SHIPMENT" | "MISSING_ACCESSORY" | "INVENTORY_DISCREPANCY", description: reason })); }}><LocalizedText>Report material discrepancy</LocalizedText></button>
          <button type="button" className="secondary-button action-button" disabled={busy || ["DELIVERED", "CANCELLED"].includes(order.status)} onClick={() => { const reason = window.prompt(t("Reason for financial review")); if (!reason?.trim()) return; const amount = window.prompt(t("Financial impact amount (MAD; use negative for reduction)"), "0"); if (amount !== null) void run(() => requestOpticalFinancialReviewAction({ orderId: order.id, triggerType: "REWORK_COST", reason, amount })); }}><LocalizedText>Request financial review</LocalizedText></button>
          <button type="button" className="secondary-button action-button" disabled={busy || ["DELIVERED", "CANCELLED"].includes(order.status)} onClick={() => { const reason = window.prompt(t("Reason for customer specification change")); if (!reason?.trim()) return; const raw = window.prompt(t("Proposed changes JSON: prescriptionSnapshot, lensOrderDetails, lensSpecifications, expectedAt"), "{}"); if (!raw) return; try { const proposedChanges = JSON.parse(raw) as Record<string, unknown>; const stages = window.prompt(t("Affected completed stage codes, comma-separated"), "LENS_SPECS_FORWARD,LENS_PROCUREMENT,ASSEMBLY,FINAL_QUALITY_CONTROL"); void run(() => requestOpticalCustomerChangeApprovalAction({ orderId: order.id, reason, proposedChanges, affectedStageCodes: stages?.split(",").map((code) => code.trim()).filter(Boolean) ?? [] })); } catch { notify(t("Enter valid JSON for the proposed changes."), "error"); } }}><LocalizedText>Request customer change approval</LocalizedText></button>
          {(() => { const stage = tasks.find((item) => item.orderId === order.id && item.dependencyRules?.some((dependency) => dependency.mandatory && dependency.state === "MISSING")); const dependency = stage?.dependencyRules?.find((item) => item.mandatory && item.state === "MISSING"); const evidence = stage?.order.documents[0]; return stage && dependency && evidence ? <button type="button" className="secondary-button action-button" disabled={busy} onClick={() => { const reason = window.prompt(t("Exception reason")); const scope = window.prompt(t("Exception scope")); const ruleCode = window.prompt(t("Rule or control being bypassed"), `${stage.code}:${dependency.id}`); if (!reason?.trim() || !scope?.trim() || !ruleCode?.trim()) return; void run(() => requestOpticalWorkflowExceptionAction({ stageId: stage.id, dependencyId: dependency.id, ruleCode, reason, scope, expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(), evidenceDocumentId: evidence.id })); }}><LocalizedText>Request evidence-backed exception</LocalizedText> · {dependency.explanation}</button> : null; })()}
        </div>; })()}
      </div>
    </section>}

    {typeof document !== "undefined" && createPortal(<div className="workspace-toast-stack">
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
    </div>, document.body)}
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
    {quickPanel === "CUSTOMER" && canCreateCustomers && <section ref={quickPanelRef} className="panel my-workspace-create-order">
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
            setAddedCustomers((current) => current.some((c) => c.id === added.id) ? current : [{
              id: added.id,
              label: added.fullName,
              fullName: added.fullName,
              customerNumber: added.customerNumber,
              phone: String(form.get("phone") ?? ""),
            }, ...current]);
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
    {quickPanel === "PRESCRIPTION" && canCreatePrescriptions && <section ref={quickPanelRef} className="panel my-workspace-create-order">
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
            source: (PRESCRIPTION_SOURCES.includes(text("source") as PrescriptionSourceValue) ? text("source") : "DOCTOR") as PrescriptionSourceValue,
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
        <label><LocalizedText>Customer</LocalizedText><SearchableSelect ariaLabel="Customer" name="customerId" required placeholder="Select customer" options={localCustomers.map((customer) => ({ value: customer.id, label: customer.label }))}/></label>
        <label><LocalizedText>Prescription date</LocalizedText><input type="date" name="date" required defaultValue={new Date().toISOString().slice(0, 10)}/></label>
        <label><LocalizedText>Expiry date</LocalizedText><input type="date" name="expiresAt"/></label>
        <label><LocalizedText>Next exam</LocalizedText><input type="date" name="nextExamAt"/></label>
        <label><LocalizedText>Prescription source</LocalizedText><SearchableSelect ariaLabel="Prescription source" name="source" required defaultValue="DOCTOR" options={PRESCRIPTION_SOURCES.map((value) => ({ value, label: t(PRESCRIPTION_SOURCE_LABELS[value]) }))}/></label>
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
    {creating && canCreateOrders && <section ref={createOrderRef} className="panel my-workspace-create-order">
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
        canReassignAttribution={Boolean(canReassignAttribution || userRoles.includes("Super Administrator") || permissionSet.has("reassign_attribution"))}
        hasMainHub={hasMainHub}
        lensFamilies={lensFamilies}
        pricingRules={lensPricingRules}
        canUseUnregisteredLens={Boolean(userPermissions?.includes("workflow_step_intake") || canOverridePrices)}
        busy={busy}
        onCancel={() => setCreating(false)}
        currentEmployee={{ id: employeeId, label: employeeName, branchId: employeeBranchId }}
        onSave={async (payload) => {
          const result = await run(() => createOpticalOrderAction(payload));
          if (!result.error) setCreating(false);
          return result;
        }}
      />
    </section>}
    {lensOrderPrefill && canCreateOrders && canViewPrescriptions && <div ref={lensOrderRef} className="my-workspace-create-order"><PosLensOrderForm
      branches={branches.map((branch) => ({ id: branch.id, name: branch.label, paymentMethods: branch.paymentMethods }))}
      customers={localCustomers.map((customer) => ({
        id: customer.id,
        fullName: customer.fullName ?? customer.label,
        customerNumber: customer.customerNumber ?? "",
        phone: customer.phone ?? "",
      }))}
      prescriptions={localPrescriptions}
      lensFamilies={lensFamilies}
      pricingRules={lensPricingRules}
      frames={products.filter((product) => product.inventoryTracked && (product.productType === "OPTICAL_FRAME" || product.productType === "SUNGLASSES")).map((product) => ({
        id: product.id,
        sku: product.sku,
        name: product.name,
        retailPrice: product.price,
        variants: product.variants.map((variant) => ({ id: variant.id, sku: variant.sku, retailPrice: variant.price })),
      }))}
      bankAccounts={bankAccounts}
      canEditPrescriptions={canEditPrescriptions}
      canOverridePrices={canOverridePrices}
      canUseUnregisteredLens={Boolean(userPermissions?.includes("workflow_step_intake") || canOverridePrices)}
      currencyCode={baseCurrencyCode}
      initialBranchId={lensOrderPrefill.branchId}
      initialCustomerId={lensOrderPrefill.customerId}
      onClose={() => setLensOrderPrefill(null)}
    /></div>}

    {!!operationalTasks.length && <details className="panel operational-tasks-disclosure" aria-label={t("Additional operational tasks")}>
      <summary className="operational-tasks-summary">
        <div>
          <span className="eyebrow"><LocalizedText>Triggered work</LocalizedText></span>
          <h2 className="panel-title"><LocalizedText>Additional operational tasks</LocalizedText> · {operationalTasks.length}</h2>
          <p><LocalizedText>Conditional tasks for rework, reinspection, exceptions, follow-up, and after-sales work.</LocalizedText></p>
        </div>
        <ChevronDown size={18} className="operational-tasks-chevron" aria-hidden="true"/>
      </summary>
      <div className="operational-task-list">
        {operationalTasks.map((task) => <article className="panel operational-task-card" key={task.id}>
          <div className="panel-head"><div><strong dir="auto">{t(task.title)}</strong><p><LocalizedText>{task.type.replaceAll("_", " ")}</LocalizedText> · <LocalizedText>{task.priority}</LocalizedText> · <LocalizedText>{task.status.replaceAll("_", " ")}</LocalizedText></p></div>{task.dueAt && <span className="status-pill"><LocalizedText>Due</LocalizedText> {dateFormatter.format(new Date(task.dueAt))}</span>}</div>
          {task.triggerReason && <p className="operational-task-copy"><strong><LocalizedText>Generated because</LocalizedText>:</strong> <bdi dir="auto">{t(task.triggerReason)}</bdi></p>}
          {task.description && <p className="operational-task-copy"><strong><LocalizedText>Required work</LocalizedText>:</strong> <bdi dir="auto">{t(task.description)}</bdi></p>}
          <p className="operational-task-meta">
            <LocalizedText>Responsible</LocalizedText>: {task.assignee ?? <LocalizedText>Unassigned</LocalizedText>}
            {task.invoice ? <span> · <Link href={`/invoices/${task.invoice.id}`}><LocalizedText>Invoice</LocalizedText> <bdi dir="ltr">{task.invoice.number}</bdi></Link></span> : null}
            {task.order ? <span> · <Link href={`/orders#optical-order-${task.order.id}`}><LocalizedText>Order</LocalizedText> <bdi dir="ltr">{task.order.number}</bdi> · <bdi dir="auto">{task.order.customer}</bdi></Link></span> : null}
            {task.issue ? <span> · <LocalizedText>Issue</LocalizedText> <bdi dir="ltr">{task.issue.number}</bdi></span> : null}
          </p>
          {canManageWorkflow && <div className="workspace-form-grid"><label><LocalizedText>Handover to employee</LocalizedText><SearchableSelect ariaLabel="Handover to employee" value={operationalEvidence[`${task.id}:handover`] ?? ""} placeholder="Select receiving employee" options={[{ value: "", label: t("Select receiving employee") }, ...employees.filter((employee) => employee.branchId === employeeBranchId).map((employee) => ({ value: employee.id, label: employee.label }))]} onChange={(value) => setOperationalEvidence((current) => ({ ...current, [`${task.id}:handover`]: value }))}/></label><button type="button" className="secondary-button action-button" disabled={busy || !operationalEvidence[`${task.id}:handover`]} onClick={() => { const reason = window.prompt(t("Handover reason")); if (!reason?.trim()) return; void run(() => handoverOpticalTaskAction({ taskId: task.id, newAssigneeId: operationalEvidence[`${task.id}:handover`], reason })); }}><LocalizedText>Record handover</LocalizedText></button></div>}
          <div className="workspace-form-grid" style={{ margin: "12px 0" }}>
            <label><LocalizedText>Time category</LocalizedText><SearchableSelect ariaLabel="Time category" value={operationalSessionTypes[task.id] ?? "ACTIVE_WORK"} disabled={Boolean(task.activeSession)} options={["ACTIVE_WORK", "WAIT_INTERNAL_APPROVAL", "WAIT_SUPPLIER", "WAIT_CUSTOMER", "WAIT_MATERIAL", "WAIT_UNASSIGNED", "REWORK"].map((value) => ({ value, label: t(value.replaceAll("_", " ")) }))} onChange={(value) => setOperationalSessionTypes((current) => ({ ...current, [task.id]: value }))}/></label>
            {task.activeSession ? <button type="button" className="secondary-button action-button" disabled={busy} onClick={() => void run(() => stopOpticalTaskWorkSessionAction({ taskId: task.id }))}><LocalizedText>Stop tracked time</LocalizedText> · <LocalizedText>{task.activeSession.type.replaceAll("_", " ")}</LocalizedText></button> : <button type="button" className="secondary-button action-button" disabled={busy || task.status === "COMPLETED"} onClick={() => void run(() => startOpticalTaskWorkSessionAction({ taskId: task.id, sessionType: (operationalSessionTypes[task.id] ?? "ACTIVE_WORK") as "ACTIVE_WORK" | "WAIT_INTERNAL_APPROVAL" | "WAIT_SUPPLIER" | "WAIT_CUSTOMER" | "WAIT_MATERIAL" | "WAIT_UNASSIGNED" | "REWORK" }))}><LocalizedText>Start tracked time</LocalizedText></button>}
          </div>
          {permissionSet.has("manage_accounting") && <details className="my-workspace-issue-manage"><summary><LocalizedText>Record task cost</LocalizedText></summary><form className="workspace-form-grid" onSubmit={(event) => { event.preventDefault(); const cost = operationalCosts[task.id] ?? { category: "REWORK", amount: "", currencyCode: baseCurrencyCode, exchangeRate: "1", description: "", isEstimate: false }; void run(() => recordOpticalTaskCostAction({ taskId: task.id, ...cost })); }}>
            {(() => { const cost = operationalCosts[task.id] ?? { category: "REWORK", amount: "", currencyCode: baseCurrencyCode, exchangeRate: "1", description: "", isEstimate: false, isAdjustment: false }; const updateCost = (patch: Partial<typeof cost>) => setOperationalCosts((current) => ({ ...current, [task.id]: { ...cost, ...patch } })); return <>
              <label><LocalizedText>Cost category</LocalizedText><SearchableSelect ariaLabel="Cost category" value={cost.category} options={["FRAME", "LENS", "SUPPLIER", "SHIPPING", "LABORATORY", "REWORK", "REPAIR", "OTHER"].map((value) => ({ value, label: t(value) }))} onChange={(value) => updateCost({ category: value })}/></label>
              <label><LocalizedText>Amount</LocalizedText><input required inputMode="decimal" value={cost.amount} onChange={(event) => updateCost({ amount: event.target.value })}/></label>
              <label><LocalizedText>Currency</LocalizedText><input required maxLength={3} value={cost.currencyCode} onChange={(event) => updateCost({ currencyCode: event.target.value.toUpperCase() })}/></label>
              <label><LocalizedText>Exchange rate to base currency</LocalizedText><input required inputMode="decimal" value={cost.exchangeRate} onChange={(event) => updateCost({ exchangeRate: event.target.value })}/></label>
              <label className="span-two"><LocalizedText>Description</LocalizedText><input required minLength={5} value={cost.description} onChange={(event) => updateCost({ description: event.target.value })}/></label>
              <label><input type="checkbox" checked={cost.isEstimate} onChange={(event) => updateCost({ isEstimate: event.target.checked })}/> <LocalizedText>Estimate</LocalizedText></label>
              <label><input type="checkbox" checked={cost.isAdjustment} onChange={(event) => updateCost({ isAdjustment: event.target.checked, ...(event.target.checked ? { isEstimate: false } : {}) })}/> <LocalizedText>Controlled adjustment</LocalizedText></label>
              <button type="submit" className="secondary-button action-button" disabled={busy || !cost.amount || cost.description.trim().length < 5}><LocalizedText>Save cost record</LocalizedText></button>
            </>; })()}
          </form></details>}
          {task.approvalRequired && !task.approvedAt && canManageWorkflow && <button type="button" className="secondary-button action-button" disabled={busy} onClick={() => { const note = window.prompt(t("Approval reason")); if (!note?.trim()) return; const customerReference = task.type === "CUSTOMER_CHANGE_APPROVAL" ? window.prompt(t("Customer approval communication reference")) ?? undefined : undefined; void run(() => approveOpticalTaskAction(task.id, note, customerReference)); }}><LocalizedText>Approve task</LocalizedText></button>}
          {(!task.approvalRequired || task.approvedAt) && <div className="workspace-form-grid operational-task-complete-grid"><label className="span-two"><LocalizedText>Completion notes</LocalizedText><textarea rows={2} minLength={5} value={operationalNotes[task.id] ?? ""} onChange={(event) => setOperationalNotes((current) => ({ ...current, [task.id]: event.target.value }))} placeholder={t("Describe the work and evidence recorded")}/></label>{["REWORK", "QUALITY_REINSPECTION", "MATERIAL_EXCEPTION", "RETURN_WARRANTY"].includes(task.type) && <label><LocalizedText>Supporting evidence</LocalizedText><SearchableSelect ariaLabel="Supporting evidence" value={operationalEvidence[task.id] ?? ""} placeholder="Select an uploaded order document" options={[{ value: "", label: t("Select an uploaded order document") }, ...(task.order?.documents ?? []).map((document) => ({ value: document.id, label: document.originalName }))]} onChange={(value) => setOperationalEvidence((current) => ({ ...current, [task.id]: value }))}/></label>}{["QUALITY_REINSPECTION", "CUSTOMER_FOLLOW_UP"].includes(task.type) && <label><LocalizedText>{task.type === "QUALITY_REINSPECTION" ? "Inspection result" : "Customer contact outcome"}</LocalizedText><SearchableSelect ariaLabel={task.type === "QUALITY_REINSPECTION" ? t("Inspection result") : t("Customer contact outcome")} value={operationalEvidence[`${task.id}:result`] ?? ""} placeholder="Select result" options={[
              { value: "", label: t("Select result") },
              { value: "PASS", label: t(task.type === "QUALITY_REINSPECTION" ? "Pass" : "Customer satisfied") },
              { value: "FAIL", label: t(task.type === "QUALITY_REINSPECTION" ? "Fail" : "Issue reported") },
            ]} onChange={(value) => setOperationalEvidence((current) => ({ ...current, [`${task.id}:result`]: value }))}/></label>}<button type="button" className="primary-button action-button" disabled={busy || (operationalNotes[task.id] ?? "").trim().length < 5 || (["REWORK", "QUALITY_REINSPECTION", "MATERIAL_EXCEPTION", "RETURN_WARRANTY"].includes(task.type) && !operationalEvidence[task.id]) || (["QUALITY_REINSPECTION", "CUSTOMER_FOLLOW_UP"].includes(task.type) && !operationalEvidence[`${task.id}:result`])} onClick={() => void run(() => completeOpticalTaskAction({ taskId: task.id, notes: operationalNotes[task.id] ?? "", evidenceDocumentId: operationalEvidence[task.id], result: ["QUALITY_REINSPECTION", "CUSTOMER_FOLLOW_UP"].includes(task.type) ? operationalEvidence[`${task.id}:result`] as "PASS" | "FAIL" : undefined }))}><LocalizedText>Record completion</LocalizedText></button></div>}
        </article>)}
      </div>
    </details>}

    {!tasks.length && !operationalTasks.length && !incomingTransfers.length && <section className="panel my-workspace-empty">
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
        <form className="my-workspace-search-form" onSubmit={(event) => { event.preventDefault(); router.push(`/my-workspace?page=1${search.trim() ? `&q=${encodeURIComponent(search.trim())}` : ""}`); }}>
          <label className="my-workspace-search"><Search size={16}/><span className="sr-only"><LocalizedText>Search work</LocalizedText></span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t("Search order, customer, issue, supplier, purchase order, shipment or employee")}/></label>
          <button className="secondary-button action-button" type="submit"><Search size={15}/><LocalizedText>Search</LocalizedText></button>
        </form>
        <label><span className="sr-only"><LocalizedText>Filter branch</LocalizedText></span><SearchableSelect ariaLabel="Filter branch" value={branchFilter} options={[{ value: "ALL", label: t("All visible branches") }, ...branches.filter((branch) => tasks.some((task) => task.order.branchId === branch.id)).map((branch) => ({ value: branch.id, label: branch.label }))]} onChange={setBranchFilter}/></label>
        <label><span className="sr-only"><LocalizedText>Filter work</LocalizedText></span><SearchableSelect ariaLabel="Filter work" value={taskFilter} options={["ALL", "READY", "IN_PROGRESS", "WAITING", "BLOCKED", "APPROVAL", "OVERDUE", "ISSUES", "COMPLETED_TODAY", "ORDER_RISK"].map((value) => ({
          value,
          label: t(({ ALL: "All assigned work", READY: "Ready to work", IN_PROGRESS: "In progress", WAITING: "Waiting", BLOCKED: "Blocked or failed", APPROVAL: "Pending approval", OVERDUE: "Overdue work", ISSUES: "Orders with open issues", COMPLETED_TODAY: "Completed today", ORDER_RISK: "Orders at risk" } as const)[value as "ALL" | "READY" | "IN_PROGRESS" | "WAITING" | "BLOCKED" | "APPROVAL" | "OVERDUE" | "ISSUES" | "COMPLETED_TODAY" | "ORDER_RISK"]),
        }))} onChange={(value) => setTaskFilter(value as typeof taskFilter)}/></label>
        <button type="button" className="secondary-button action-button" aria-pressed={listView} onClick={() => setListView((value) => !value)}><List size={15}/><LocalizedText>{listView ? "Card view" : "Compact list"}</LocalizedText></button>
        <span className="my-workspace-result-count">{visibleGroups.length} / {groupedTasks.length} <LocalizedText>orders on this page</LocalizedText></span>
      </section>
    </>}

    <section className={`my-workspace-task-list${listView ? " is-list-view" : ""}`}>
      {displayedGroups.map((orderTasks) => {
        const order = orderTasks[0].order;
        const activeAssignedStages = orderTasks.filter((task) => (task.assignedToCurrentEmployee || task.canActByPermission) && ["READY", "IN_PROGRESS"].includes(task.status)).map(({ id, label }) => ({ id, label }));
        const rxSummary = formatPrescriptionSummary(order.prescriptionSnapshot ?? null);
        const canManageDocuments = canManageWorkflow && !workspaceOnly;
        const openIssues = order.issues.filter((issue) => !["VERIFIED", "CLOSED", "CANCELLED", "REJECTED_AS_INVALID"].includes(issue.status));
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
              {order.paperworkInvoiceReference && <span><LocalizedText>Paperwork invoice ID</LocalizedText>: {order.paperworkInvoiceReference}</span>}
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
          {openIssues.length > 0 && <div className="my-workspace-issues-panel">
            <div className="my-workspace-warning danger"><ShieldAlert size={16}/><div><strong><LocalizedText>These issues affect the order</LocalizedText></strong><p><LocalizedText>Resolve open issues before customer handover. The status below is the recorded operational state.</LocalizedText></p></div></div>
            {openIssues.map((issue) => <article className="my-workspace-issue-item" key={issue.id}>
              <header><strong>{issue.issueNumber} · <LocalizedText>{issue.category.replaceAll("_", " ")}</LocalizedText></strong><span className={`status-pill status-${issue.status.toLowerCase()}`}><LocalizedText>{issue.status.replaceAll("_", " ")}</LocalizedText></span></header>
              <p>{issue.description}</p><small><LocalizedText>{issue.severity}</LocalizedText> · <LocalizedText>Reported by</LocalizedText> {issue.reporterName}{issue.assignedEmployeeName && <> · <LocalizedText>Assigned to</LocalizedText> {issue.assignedEmployeeName}</>}{issue.dueAt && <> · <LocalizedText>Due</LocalizedText> {dateFormatter.format(new Date(issue.dueAt))}</>}</small>
              {canManageWorkflow && <details className="my-workspace-issue-manage"><summary><LocalizedText>Investigate or assign issue</LocalizedText></summary><form onSubmit={(event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                void run(() => updateOpticalOrderIssueAction({
                  issueId: issue.id,
                  status: String(form.get("status") ?? issue.status),
                  assignedEmployeeId: String(form.get("assignedEmployeeId") ?? ""),
                  rootCause: String(form.get("rootCause") ?? ""),
                  correctiveAction: String(form.get("correctiveAction") ?? ""),
                  resolutionNotes: String(form.get("resolutionNotes") ?? ""),
                }), `#optical-order-${order.id}`);
              }}>
                <label><LocalizedText>Issue status</LocalizedText><SearchableSelect ariaLabel="Issue status" name="status" defaultValue={issue.status} options={["OPEN", "UNDER_INVESTIGATION", "WAITING_FOR_SUPPLIER", "WAITING_FOR_EMPLOYEE", "CORRECTION_REQUIRED", "RESOLVED", "VERIFIED", "CLOSED"].filter((status) => status === issue.status || canTransitionOpticalIssue(issue.status, status)).map((status) => ({ value: status, label: t(status.replaceAll("_", " ")) }))}/></label>
                <label><LocalizedText>Issue owner</LocalizedText><SearchableSelect ariaLabel="Issue owner" name="assignedEmployeeId" defaultValue={issue.assignedEmployeeId ?? ""} options={[{ value: "", label: t("Unassigned") }, ...employees.filter((candidate) => candidate.branchId === order.branchId).map((candidate) => ({ value: candidate.id, label: candidate.label }))]}/></label>
                <label><LocalizedText>Root cause</LocalizedText><textarea name="rootCause" maxLength={2000} defaultValue={issue.rootCause ?? ""}/></label>
                <label><LocalizedText>Corrective action</LocalizedText><textarea name="correctiveAction" maxLength={2000} defaultValue={issue.correctiveAction ?? ""}/></label>
                <label className="span-two"><LocalizedText>Resolution / review notes</LocalizedText><textarea name="resolutionNotes" maxLength={2000} defaultValue={issue.resolutionNotes ?? ""}/></label>
                <button className="secondary-button action-button" disabled={busy}><LocalizedText>Save issue update</LocalizedText></button>
              </form></details>}
            </article>)}
          </div>}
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
              const canResume = Boolean(task.canActByPermission) && task.status === "SUSPENDED";
              const canClaim = task.isClaimable && Boolean(task.canActByPermission);
              const canReportIssue = canManageWorkflow || Boolean(task.canActByPermission);
              const pauseEvent = task.status === "SUSPENDED" ? order.workflowStages.find((stage) => stage.id === task.id)?.events.find((event) => event.action === "STAGE_PAUSED") : null;
              return <section className={`my-workspace-stage is-${task.status.toLowerCase().replaceAll("_", "-")}${isOverdue ? " is-overdue" : ""}`} key={task.id}>
                <div className="my-workspace-stage-heading">
                  <div className="my-workspace-stage-title"><span className="workflow-stage-index">{String(task.sequence).padStart(2, "0")}</span><div><h3><LocalizedText>{task.label}</LocalizedText></h3><span className="workflow-order-identifier">{order.number}</span></div></div>
                  <div className="my-workspace-stage-badges">
                    <span className={`status-pill status-${(task.effectiveState ?? task.status).toLowerCase()}`}><LocalizedText>{(task.effectiveState ?? task.status).replaceAll("_", " ")}</LocalizedText></span>
                    <span className="status-pill status-current-assignment"><LocalizedText>{task.assignedToCurrentEmployee ? "Assigned to you" : task.assignedEmployeeName ? "Assigned to employee" : task.isClaimable ? "Available to claim" : "Unassigned"}</LocalizedText></span>
                  </div>
                </div>
                {canClaim && <button className="secondary-button" type="button" disabled={busy} onClick={() => void run(() => updateOpticalOrderWorkflowStageAction({ stageId: task.id, action: "CLAIM", notes: "" }), `#optical-order-${order.id}`)}><LocalizedText>Claim this step</LocalizedText></button>}
                {canAct && task.status === "IN_PROGRESS" && <form className="my-workspace-pause-form" onSubmit={(event) => {
                  event.preventDefault();
                  const form = new FormData(event.currentTarget);
                  void run(() => updateOpticalOrderWorkflowStageAction({ stageId: task.id, action: "PAUSE", notes: String(form.get("reason") ?? "") }), `#optical-order-${order.id}`);
                }}><label><LocalizedText>Pause reason</LocalizedText><input name="reason" required minLength={3} maxLength={1000} placeholder={t("Record what is preventing this work")}/></label><button className="text-button" type="submit" disabled={busy}><LocalizedText>Pause task</LocalizedText></button></form>}
                {canResume && <div className="my-workspace-warning"><Bell size={15}/><LocalizedText>This task is paused. Resume it when the blocker is cleared.</LocalizedText><button className="secondary-button action-button" type="button" disabled={busy} onClick={() => void run(() => updateOpticalOrderWorkflowStageAction({ stageId: task.id, action: "RESUME", notes: "" }), `#optical-order-${order.id}`)}><LocalizedText>Resume task</LocalizedText></button></div>}
                {pauseEvent?.notes && <p className="my-workspace-warning"><strong><LocalizedText>Pause reason</LocalizedText>:</strong> {pauseEvent.notes}</p>}
                <p className="my-workspace-stage-meta">
                  {task.dueAt ? <><LocalizedText>Due</LocalizedText> {dateFormatter.format(new Date(task.dueAt))}</> : <LocalizedText>No deadline set</LocalizedText>}
                  {["IN_PROGRESS", "SUSPENDED"].includes(task.status) && <> · <LocalizedText>Active work time</LocalizedText> {formatActiveTime(task.startedAt, task.timeEvents, task.executionCycle, now)}</>}
                  {task.assignedEmployeeName && <> · <LocalizedText>Assigned to</LocalizedText>: {task.assignedEmployeeName}</>}
                  {!task.required && <> · <LocalizedText>Optional stage</LocalizedText></>}
                  {task.assignedDepartment && <> · <LocalizedText>{task.assignedDepartment}</LocalizedText></>}
                  {task.dependsOnCodes.length > 0 && <> · <LocalizedText>Requires</LocalizedText>: {task.dependsOnCodes.map((code) => <span key={code}><LocalizedText>{code.replaceAll("_", " ")}</LocalizedText> </span>)}</>}
                </p>
                {task.instructions && <p className="my-workspace-warning"><strong><LocalizedText>Stage instructions</LocalizedText>:</strong> {task.instructions}</p>}
                {task.status === "BLOCKED" && <p className="my-workspace-warning"><AlertTriangle size={15}/><LocalizedText>Waiting for earlier required stages to finish.</LocalizedText></p>}
                {(task.readinessReasons?.length ?? 0) > 0 && <ul className="my-workspace-warning" aria-label="Workflow readiness requirements">
                  {task.readinessReasons?.map((reason, index) => <li key={`${task.id}:readiness:${index}`}>{t(reason)}</li>)}
                </ul>}
                {(task.dependencyRules?.length ?? 0) > 0 && <details className="my-workspace-dependencies">
                  <summary><LocalizedText>Task dependencies</LocalizedText> · {task.dependencyRules?.filter((dependency) => dependency.state === "SATISFIED" || dependency.state === "OVERRIDDEN").length}/{task.dependencyRules?.filter((dependency) => dependency.mandatory).length} <LocalizedText>required complete</LocalizedText></summary>
                  <ul>{task.dependencyRules?.map((dependency) => <li key={dependency.id} className={`is-${(dependency.state ?? "missing").toLowerCase().replaceAll("_", "-")}`}><span aria-hidden="true">{dependency.state === "SATISFIED" || dependency.state === "OVERRIDDEN" ? "✓" : dependency.mandatory ? "!" : "○"}</span><span>{t(dependency.explanation)}</span><small><LocalizedText>{dependency.state ?? "Not evaluated"}</LocalizedText></small></li>)}</ul>
                </details>}
                {canManageWorkflow && task.dependencyRules?.filter((dependency) => dependency.mandatory && dependency.state === "MISSING" && dependency.overridePermissions.length).map((dependency) => (
                  <div className="my-workspace-complete-step" key={`${task.id}:override:${dependency.id}`}>
                    <p><LocalizedText>Formal exception review</LocalizedText>: {t(dependency.explanation)}</p>
                    <button className="secondary-button" type="button" disabled={busy || !order.documents.length} onClick={() => {
                      const reason = window.prompt(t("Record the authorized override reason"));
                      const scope = window.prompt(t("Exception scope"));
                      const evidence = order.documents[0];
                      if (!reason?.trim() || !scope?.trim() || !evidence) return;
                      void run(() => requestOpticalWorkflowExceptionAction({ stageId: task.id, dependencyId: dependency.id, ruleCode: `${task.code}:${dependency.id}`, reason, scope, expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(), evidenceDocumentId: evidence.id }), `#optical-order-${order.id}`);
                    }}><LocalizedText>Request evidence-backed exception</LocalizedText>{!order.documents.length && <> · <LocalizedText>Upload evidence first</LocalizedText></>}</button>
                  </div>
                ))}
                {task.status === "REJECTED" && <p className="my-workspace-warning danger"><AlertTriangle size={15}/><LocalizedText>This stage was rejected. Ask the workflow manager to reopen it after correction.</LocalizedText></p>}
                {task.code === "DOCUMENT_PREPARATION" && <div className="my-workspace-warning">
                  <strong><LocalizedText>Required document categories</LocalizedText>:</strong>{" "}
                  {order.requiredDocumentCategories?.length
                    ? order.requiredDocumentCategories.map((category) => <span key={category}><LocalizedText>{category}</LocalizedText> </span>)
                    : <LocalizedText>No additional documents are required for this order.</LocalizedText>}
                  {Boolean(order.requiredDocumentCategories?.length) && <p><LocalizedText>Upload each file using its matching category. Documents marked OTHER do not satisfy these requirements.</LocalizedText></p>}
                  {order.missingRequiredDocumentCategories?.length
                    ? <p><strong><LocalizedText>Missing categories</LocalizedText>:</strong>{" "}{order.missingRequiredDocumentCategories.map((category) => <span key={category}><LocalizedText>{category}</LocalizedText> </span>)}</p>
                    : order.requiredDocumentCategories?.length
                      ? <p><LocalizedText>All required document categories are uploaded. Complete the checklist and finish this step.</LocalizedText></p>
                      : null}
                </div>}
                {["LENS_SPECS_FORWARD", "LENS_SUPPLIER_ORDER", "LENS_VERIFICATION"].includes(task.code) && rxSummary && <p className="my-workspace-warning"><strong><LocalizedText>Prescription specs</LocalizedText>:</strong> {rxSummary}</p>}
                {task.code === "LAB_CUTTING_FITTING" && order.labQueuedAt && <p className="my-workspace-stage-meta"><LocalizedText>In lab queue since</LocalizedText>: {dateFormatter.format(new Date(order.labQueuedAt))}</p>}
                {task.code === "FINAL_ASSEMBLY" && <p className="my-workspace-warning"><LocalizedText>Separate step after lab cutting: mount lenses into the frame, clean eyewear, place in case, and add accessories before marking complete.</LocalizedText>{order.warrantyIncluded && <> · <LocalizedText>Include warranty card in case.</LocalizedText></>}</p>}
                {task.code === "FINAL_QC" && <p className="my-workspace-warning"><LocalizedText>Final check outside the laboratory step. Inspect lenses, frame fit, cleanliness, case, and accessories. Passing routes main-branch orders to sales or satellite orders to return delivery.</LocalizedText></p>}
                {task.code === "BRANCH_RECEPTION" && <p className="my-workspace-warning"><LocalizedText>Confirm the finished eyewear arrived at your branch in good condition. If damaged, report an issue below instead of confirming.</LocalizedText></p>}
                {task.code === "FRAME_REQUEST" && <p className="my-workspace-warning"><LocalizedText>Optional: upload frame work or inspection evidence if available.</LocalizedText></p>}
                {["DELIVERED", "CUSTOMER_DELIVERY"].includes(task.code) && balance > 0 && <p className="my-workspace-warning danger"><AlertTriangle size={15}/><LocalizedText>Do not hand over the order until the full balance is paid.</LocalizedText></p>}
                {canAct && task.code === "INSURANCE_PROCESSING" && <InsuranceWorkflowAction
                  orderId={order.id}
                  request={order.insuranceRequest}
                  canCreate={canCreateInsuranceRequests}
                  canManage={canManageInsuranceRequests}
                  busy={busy}
                  runAction={run}
                />}
                {canAct && task.code === "FRAME_REQUEST" && <FrameProcurementAction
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
                {canAct && ["LENS_PROCUREMENT", "LENS_SUPPLIER_ORDER", "LENS_VERIFICATION"].includes(task.code) && (lensRequirements.some((requirement) => requirement.orderNumber === order.number) || unregisteredLensRequests.some((request) => request.orderNumber === order.number)) && <LensProcurementWorkspace
                  requirements={lensRequirements.filter((requirement) => requirement.orderNumber === order.number)}
                  unregisteredRequests={unregisteredLensRequests.filter((request) => request.orderNumber === order.number)}
                  suppliers={suppliers}
                  canQuote={canQuoteLens}
                  canApprove={canApproveLens}
                  canSkipPriceApproval={canSkipPriceApproval}
                  canReceive={canReceiveLens}
                  currentUserId={currentUserId}
                  onNotice={(message, kind, href) => notify(message, kind, kind === "error" ? `#optical-order-${order.id}` : href, {
                    orderNumber: order.number,
                    stageLabel: task.label,
                  })}
                />}
                {canAct && ["LAB_CUTTING_FITTING", "ASSEMBLY"].includes(task.code) && <LabCountdownTimer
                  stageId={task.id}
                  timer={{
                    labWorkStartedAt: task.labWorkStartedAt ?? null,
                    labTimerDurationSeconds: task.labTimerDurationSeconds ?? 900,
                    labTimerState: task.labTimerState ?? "IDLE",
                    labPausedAt: task.labPausedAt ?? null,
                    labDelayReason: task.labDelayReason ?? null,
                    labDelayType: task.labDelayType ?? null,
                    labDelayStartedAt: task.labDelayStartedAt ?? null,
                    labAccumulatedSeconds: task.labAccumulatedSeconds ?? 0,
                  }}
                  canAct={canAct}
                  onChanged={(message, kind) => {
                    notify(message, kind, `#optical-order-${order.id}`, { orderNumber: order.number, stageLabel: task.label });
                    if (kind === "success") router.refresh();
                  }}
                />}
                {canAct && ["ASSEMBLY", "LAB_CUTTING_FITTING"].includes(task.code) && order.labJob && <LabJobCard
                  job={order.labJob}
                  workstations={labWorkstations.filter((workstation) => workstation.branchId === order.branchId)}
                  busy={busy}
                  canEdit={canManageLabJobs}
                  onSave={(payload) => run(() => updateLabJobAction(payload))}
                />}
                {canAct && task.code === "ASSEMBLY" && !order.labJob && canManageLabJobs && <LabJobForm
                  orderId={order.id}
                  busy={busy}
                  onCancel={() => undefined}
                  onSave={(payload) => { void run(() => createLabJobAction(payload)); }}
                />}
                {canAct && task.code === "DELIVERED" && order.status === "CUSTOMER_NOTIFIED" && balance === 0 && !openIssues.some((issue) => opticalIssueBlocksStage(issue, { id: task.id, code: task.code })) && <form className="my-workspace-handover" onSubmit={(event) => {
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
                {canAct && task.code === "CUSTOMER_DELIVERY" && ["READY", "IN_PROGRESS"].includes(task.status) && balance === 0 && !openIssues.some((issue) => opticalIssueBlocksStage(issue, { id: task.id, code: task.code })) && <form className="my-workspace-handover" onSubmit={(event) => {
                  event.preventDefault();
                  const form = new FormData(event.currentTarget);
                  void run(() => updateOpticalOrderWorkflowStageAction({
                    stageId: task.id,
                    action: "COMPLETE",
                    checklistResults: Object.fromEntries(task.checklist.map((item) => [item, form.get(`check-${item}`) === "on"])),
                    handedToName: String(form.get("handedToName") ?? ""),
                    receivedByName: String(form.get("receivedByName") ?? ""),
                    identityRef: String(form.get("identityRef") ?? ""),
                    signatureRef: String(form.get("signatureRef") ?? ""),
                    notes: String(form.get("note") ?? ""),
                  }), `#optical-order-${order.id}`);
                }}>
                  {task.checklist.map((item) => <label className="workflow-checklist-item" key={item}><input type="checkbox" name={`check-${item}`} required defaultChecked={task.checklistResults[item] === true}/><LocalizedText>{item}</LocalizedText></label>)}
                  <strong><LocalizedText>Confirm customer handover</LocalizedText>{order.warrantyIncluded ? <> · <LocalizedText>Include warranty card</LocalizedText></> : ""}</strong>
                  <label><LocalizedText>Released by</LocalizedText><input name="handedToName" defaultValue={employeeName} required minLength={2} maxLength={120}/></label>
                  <label><LocalizedText>Received by</LocalizedText><input name="receivedByName" defaultValue={order.customer} required minLength={2} maxLength={120}/></label>
                  <label><LocalizedText>Identity reference</LocalizedText><input name="identityRef" required minLength={2} maxLength={100}/></label>
                  <label><LocalizedText>Signed receipt reference</LocalizedText><input name="signatureRef" required minLength={2} maxLength={200}/></label>
                  <label className="span-two"><LocalizedText>Handover & warranty note</LocalizedText><input name="note" required minLength={3} maxLength={500}/></label>
                  <button className="primary-button action-button" disabled={busy}><LocalizedText>{getWorkflowStageCompletionLabel(task.code, Boolean(order.isHubOrder))}</LocalizedText></button>
                </form>}
                {canAct && task.code === "MAIN_BRANCH_RECEPTION" && task.status === "READY" && <form className="my-workspace-complete-step" onSubmit={(event) => {
                  event.preventDefault();
                  const form = new FormData(event.currentTarget);
                  const checklistResults = Object.fromEntries(task.checklist.map((item) => [item, form.get(`check-${item}`) === "on"]));
                  const packageCondition = String(form.get("packageCondition")) as "GOOD" | "PARTIAL" | "DAMAGED";
                  void run(() => updateOpticalOrderWorkflowStageAction({ stageId: task.id, action: packageCondition === "GOOD" ? "RECEIVE" : "REJECT", checklistResults, packageCondition, notes: String(form.get("notes") ?? ""), receivedByName: String(form.get("receivedByName") ?? "") }), `#optical-order-${order.id}`);
                }}>
                  <p><LocalizedText>The assigned employee confirms this delivery once. No Start step is needed.</LocalizedText></p>
                  {task.checklist.map((item) => <label className="workflow-checklist-item" key={item}><input type="checkbox" name={`check-${item}`} defaultChecked={task.checklistResults[item] === true}/><LocalizedText>{item}</LocalizedText></label>)}
                  <label><LocalizedText>Receiving employee</LocalizedText><input name="receivedByName" required minLength={2} maxLength={120} defaultValue={employeeName}/></label>
                  <label><LocalizedText>Package condition</LocalizedText><SearchableSelect ariaLabel="Package condition" name="packageCondition" defaultValue="GOOD" options={["GOOD", "PARTIAL", "DAMAGED"].map((value) => ({ value, label: t(({ GOOD: "Complete and undamaged", PARTIAL: "Shortage or partial arrival", DAMAGED: "Damaged package" } as const)[value as "GOOD" | "PARTIAL" | "DAMAGED"]) }))}/></label>
                  <label><LocalizedText>Receipt notes or exception details</LocalizedText><textarea name="notes" rows={2} minLength={3} maxLength={1000} required/></label>
                  <button className="primary-button action-button" disabled={busy}><LocalizedText>Confirm receipt or report exception</LocalizedText></button>
                </form>}
                {canAct && task.code !== "DELIVERED" && task.code !== "CUSTOMER_DELIVERY" && task.code !== "MAIN_BRANCH_RECEPTION" && <div className="my-workspace-stage-actions">
                  {["READY", "IN_PROGRESS"].includes(task.status) && <form className="my-workspace-complete-step" onSubmit={(event) => {
                    event.preventDefault();
                    const form = new FormData(event.currentTarget);
                    const communicationOutcome = String(form.get("communicationOutcome") ?? "");
                    const communicationMethod = String(form.get("communicationMethod") ?? "");
                    const packageCondition = String(form.get("packageCondition") ?? "");
                    void run(() => updateOpticalOrderWorkflowStageAction({
                      stageId: task.id,
                      action: task.code === "CUSTOMER_NOTIFICATION" && form.get("communicationOutcome") !== "SUCCESSFUL_CONTACT" ? "RECORD_CONTACT_ATTEMPT" : task.code === "BRANCH_RECEPTION" && form.get("packageCondition") !== "GOOD" ? "REJECT" : "COMPLETE",
                      checklistResults: Object.fromEntries(task.checklist.map((item) => [item, form.get(`check-${item}`) === "on"])),
                      notes: String(form.get("notes") ?? ""),
                      handedToName: String(form.get("handedToName") ?? "") || undefined,
                      receivedByName: String(form.get("receivedByName") ?? "") || undefined,
                      dispatchReference: String(form.get("dispatchReference") ?? "") || undefined,
                      supplierReference: String(form.get("supplierReference") ?? "") || undefined,
                      communicationOutcome: communicationOutcome ? communicationOutcome as "SUCCESSFUL_CONTACT" | "NO_ANSWER" | "FAILED_CONTACT" | "RESCHEDULED" : undefined,
                      communicationMethod: communicationMethod ? communicationMethod as "PHONE" | "SMS" | "WHATSAPP" | "EMAIL" | "IN_PERSON" | "OTHER" : undefined,
                      messageReference: String(form.get("messageReference") ?? "") || undefined,
                      packageCondition: packageCondition ? packageCondition as "GOOD" | "PARTIAL" | "DAMAGED" : undefined,
                    }), `#optical-order-${order.id}`);
                  }}>
                    {task.checklist.map((item) => <label className="workflow-checklist-item" key={item}><input type="checkbox" name={`check-${item}`} required={!["BRANCH_RECEPTION", "CUSTOMER_NOTIFICATION"].includes(task.code)} defaultChecked={task.checklistResults[item] === true}/><LocalizedText>{item}</LocalizedText></label>)}
                    {["OUTBOUND_DELIVERY", "RETURN_DELIVERY"].includes(task.code) && <>
                      <label><LocalizedText>Courier / handed to</LocalizedText><input name="handedToName" defaultValue={employeeName} required minLength={2} maxLength={120}/></label>
                      <label><LocalizedText>Carrier receiving contact</LocalizedText><input name="receivedByName" required minLength={2} maxLength={120}/></label>
                      <label><LocalizedText>Package / dispatch reference</LocalizedText><input name="dispatchReference" required minLength={2} maxLength={120} placeholder={`DSP-${order.number}`}/></label>
                    </>}
                    {["MAIN_BRANCH_RECEPTION", "BRANCH_RECEPTION"].includes(task.code) && <><label><LocalizedText>Received by</LocalizedText><input name="receivedByName" defaultValue={employeeName} required minLength={2} maxLength={120}/></label><label><LocalizedText>Package condition</LocalizedText><SearchableSelect ariaLabel="Package condition" name="packageCondition" defaultValue="GOOD" options={["GOOD", "PARTIAL", "DAMAGED"].map((value) => ({ value, label: t(({ GOOD: "Complete and undamaged", PARTIAL: "Shortage or partial arrival", DAMAGED: "Damaged package" } as const)[value as "GOOD" | "PARTIAL" | "DAMAGED"]) }))}/></label></>}
                    {task.code === "LENS_SUPPLIER_ORDER" && !unregisteredLensRequests.some((r) => r.orderNumber === order.number && r.status === "RECEIVED") && <label><LocalizedText>Supplier order reference / invoice (optional)</LocalizedText><input name="supplierReference" maxLength={120}/></label>}
                    {task.code === "CUSTOMER_NOTIFICATION" && <><label><LocalizedText>Communication outcome</LocalizedText><SearchableSelect ariaLabel="Communication outcome" name="communicationOutcome" defaultValue="SUCCESSFUL_CONTACT" options={["SUCCESSFUL_CONTACT", "NO_ANSWER", "FAILED_CONTACT", "RESCHEDULED"].map((value) => ({ value, label: t(({ SUCCESSFUL_CONTACT: "Successful contact", NO_ANSWER: "No answer", FAILED_CONTACT: "Failed contact", RESCHEDULED: "Rescheduled" } as const)[value as "SUCCESSFUL_CONTACT" | "NO_ANSWER" | "FAILED_CONTACT" | "RESCHEDULED"]) }))}/></label><label><LocalizedText>Communication method</LocalizedText><SearchableSelect ariaLabel="Communication method" name="communicationMethod" required placeholder="Select method" options={["PHONE", "SMS", "WHATSAPP", "EMAIL", "IN_PERSON", "OTHER"].map((method) => ({ value: method, label: t(method) }))}/></label><label><LocalizedText>Message reference (optional)</LocalizedText><input name="messageReference" maxLength={160}/></label></>}
                    {["FRAME_REQUEST", "LENS_SPECS_FORWARD", "CUSTOMER_NOTIFICATION", "LENS_VERIFICATION", "LAB_CUTTING_FITTING", "ASSEMBLY", "FINAL_ASSEMBLY", "FINAL_QC", "FINAL_QUALITY_CONTROL", "BRANCH_RECEPTION", "OUTBOUND_DELIVERY", "RETURN_DELIVERY"].includes(task.code) && <label><LocalizedText>{task.code === "CUSTOMER_NOTIFICATION" ? "Record how and when the customer was contacted" : task.code === "LENS_VERIFICATION" ? "Lens verification notes (checked OD/OS, coating, diameter vs order)" : task.code === "FINAL_ASSEMBLY" ? "Assembly, cleaning, case & accessories note" : ["FINAL_QC", "FINAL_QUALITY_CONTROL"].includes(task.code) ? "Final quality inspection notes" : task.code === "BRANCH_RECEPTION" ? "Arrival condition note" : ["OUTBOUND_DELIVERY", "RETURN_DELIVERY"].includes(task.code) ? "Package contents and carrier handover note" : task.code === "FRAME_REQUEST" ? "Frame work and inspection notes" : "Technical work and inspection result"}</LocalizedText><textarea name="notes" rows={2} minLength={task.code === "FRAME_REQUEST" ? 10 : ["FINAL_QC", "FINAL_QUALITY_CONTROL"].includes(task.code) ? 5 : 3} required placeholder={t("Add step notes")}/></label>}
                    <button className="primary-button action-button" disabled={busy || (["LAB_CUTTING_FITTING", "ASSEMBLY"].includes(task.code) && task.labTimerState === "PAUSED_TECHNICAL")}><LocalizedText>{task.code === "CUSTOMER_NOTIFICATION" ? "Save contact outcome" : getWorkflowStageCompletionLabel(task.code, Boolean(order.isHubOrder))}</LocalizedText></button>
                  </form>}
                  {canAct && task.code === "LENS_VERIFICATION" && <button className="text-button danger-text" type="button" disabled={busy} onClick={() => {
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
                    <label><LocalizedText>Severity</LocalizedText><SearchableSelect ariaLabel="Severity" name="severity" defaultValue="NORMAL" options={["LOW", "NORMAL", "HIGH", "CRITICAL"].map((severity) => ({ value: severity, label: t(severity) }))}/></label>
                    <label><LocalizedText>Category</LocalizedText><SearchableSelect ariaLabel="Category" name="category" defaultValue="UNKNOWN" options={["DATA_ENTRY", "SUPPLIER_DEFECT", "MANUFACTURING_DEFECT", "CUSTOMER_INFORMATION", "PRESCRIPTION_MEASUREMENT", "TRANSPORT_DAMAGE", "PROCESS_SYSTEM", "UNKNOWN"].map((category) => ({ value: category, label: t(category.replaceAll("_", " ")) }))}/></label>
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
              <label><LocalizedText>Payment method</LocalizedText><SearchableSelect ariaLabel="Payment method" name="method" defaultValue="CASH" options={["CASH", "CARD", "BANK_TRANSFER", "DIGITAL"].map((method) => ({ value: method, label: t(method.replaceAll("_", " ")) }))}/></label>
              <label><LocalizedText>Payment reference</LocalizedText><input name="reference" maxLength={100}/></label>
              <label><LocalizedText>Bank account (if applicable)</LocalizedText><SearchableSelect ariaLabel="Bank account (if applicable)" name="bankAccountId" defaultValue="" options={[{ value: "", label: t("Not selected") }, ...bankAccounts.filter((account) => account.currencyCode === baseCurrencyCode && (!account.branchId || account.branchId === order.branchId)).map((account) => ({ value: account.id, label: `${account.name}${account.accountLastFour ? ` ···· ${account.accountLastFour}` : ""}` }))]}/></label>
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
              <label><LocalizedText>Related step</LocalizedText><SearchableSelect ariaLabel="Related step" name="stageId" defaultValue="" options={[{ value: "", label: t("Whole order") }, ...order.assignedStages.map((stage) => ({ value: stage.id, label: t(stage.label) }))]}/></label>
              <label><LocalizedText>Severity</LocalizedText><SearchableSelect ariaLabel="Severity" name="severity" defaultValue="NORMAL" options={["LOW", "NORMAL", "HIGH", "CRITICAL"].map((severity) => ({ value: severity, label: t(severity) }))}/></label>
              <label><LocalizedText>Category</LocalizedText><SearchableSelect ariaLabel="Category" name="category" defaultValue="UNKNOWN" options={["DATA_ENTRY", "SUPPLIER_DEFECT", "MANUFACTURING_DEFECT", "CUSTOMER_INFORMATION", "PRESCRIPTION_MEASUREMENT", "TRANSPORT_DAMAGE", "PROCESS_SYSTEM", "UNKNOWN"].map((category) => ({ value: category, label: t(category.replaceAll("_", " ")) }))}/></label>
              <label><LocalizedText>Describe the problem and evidence</LocalizedText><textarea name="description" rows={3} minLength={5} required/></label>
              <button className="secondary-button action-button" disabled={busy}><LocalizedText>Send issue alert</LocalizedText></button>
            </form>
          </details>}

          {(canManageDocuments || activeAssignedStages.length > 0) && <OpticalWorkflowDocuments
            orderId={order.id}
            stages={canManageDocuments ? order.assignedStages : activeAssignedStages}
            documents={order.documents}
            missingRequiredCategories={order.missingRequiredDocumentCategories}
            canManage={canManageDocuments}
            canUpload={canManageDocuments || activeAssignedStages.length > 0}
          />}
          </div>
        </article>;
      })}
      {!!tasks.length && !focusedOrderId && !visibleGroups.length && <section className="panel my-workspace-empty"><Search size={22}/><h2><LocalizedText>No work matches these filters</LocalizedText></h2><p><LocalizedText>Change the search or filter to see other assigned orders.</LocalizedText></p></section>}
    </section>
    {(workspacePage > 1 || hasMoreWorkspacePages) && <nav className="my-workspace-pagination" aria-label={t("Workspace task pages")}>
      <button className="secondary-button action-button" type="button" disabled={busy || workspacePage <= 1} onClick={() => router.push(`/my-workspace?page=${workspacePage - 1}${search.trim() ? `&q=${encodeURIComponent(search.trim())}` : ""}`)}><ArrowLeft size={15}/><LocalizedText>Previous page</LocalizedText></button>
      <span><LocalizedText>Order page</LocalizedText> {workspacePage}</span>
      <button className="secondary-button action-button" type="button" disabled={busy || !hasMoreWorkspacePages} onClick={() => router.push(`/my-workspace?page=${workspacePage + 1}${search.trim() ? `&q=${encodeURIComponent(search.trim())}` : ""}`)}><LocalizedText>Next page</LocalizedText><ExternalLink size={15}/></button>
    </nav>}
  </main>;
}
