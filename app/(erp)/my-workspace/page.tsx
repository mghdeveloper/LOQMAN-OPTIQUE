import Link from "next/link";
import { Prisma } from "@prisma/client";
import { requireAnyPermission } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";
import { loadActiveLensPricingRules } from "@/lib/lens-pricing-matrices";
import { summarizeSaleableBatchStock } from "@/lib/inventory-batches";
import { getRequiredOrderDocumentCategories } from "@/lib/optical-workflow";
import { MyWorkspace } from "@/components/my-workspace";
import { LocalizedText } from "@/components/language-provider";
import {
  canOverrideOrderPrice,
  canPerformWorkflowStageByPermission,
  canSkipPriceApproval,
  canUserWorkCrossBranchAtHub,
  getPermittedStageCodes,
  hasAnyWorkflowStepPermission,
  WORKFLOW_STEP_PERMISSIONS,
} from "@/lib/optical-workflow-permissions";

export default async function MyWorkspacePage({ searchParams }: { searchParams: Promise<{ page?: string; q?: string }> }) {
  const query = await searchParams;
  const rawPage = Number(query.page ?? "1");
  const initialSearch = (query.q ?? "").trim().slice(0, 120);
  const workspacePage = Number.isInteger(rawPage) && rawPage > 0 ? Math.min(rawPage, 10_000) : 1;
  const workspacePageSize = 50;
  const user = await requireAnyPermission([
    "create_sales",
    "view_orders",
    "view_lab_jobs",
    "view_optical_workflow",
    "manage_optical_workflow",
    ...WORKFLOW_STEP_PERMISSIONS,
  ]);
  const prisma = getPrisma();
  const employee = await prisma.employee.findFirst({
    where: {
      userId: user.id,
      branch: { organizationId: user.organizationId },
      ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}),
    },
    include: { branch: { select: { name: true, isMainHub: true } }, department: { select: { name: true } }, user: { select: { fullName: true } } },
  });

  if (!employee || employee.status !== "ACTIVE") {
    return <main className="workspace my-workspace" dir="auto">
      <header className="page-heading"><div><span className="eyebrow"><LocalizedText>EMPLOYEE OPERATIONS</LocalizedText></span><h1><LocalizedText>My Workspace</LocalizedText></h1><p><LocalizedText>Your work queue is available only through an active employee profile linked to this account.</LocalizedText></p></div></header>
      <section className="panel my-workspace-empty">
        <h2><LocalizedText>Employee profile link required</LocalizedText></h2>
        <p><LocalizedText>Ask an HR manager to verify your account request, activate your employee record, and link it to this login. The workspace does not load order or customer data until the employee link is active.</LocalizedText></p>
        {user.permissions.has("manage_employees") && <Link className="secondary-button" href="/hr"><LocalizedText>Open employee records</LocalizedText></Link>}
      </section>
    </main>;
  }

  const hasStepPerm = hasAnyWorkflowStepPermission(user.permissions);
  const canCreateOrders = user.permissions.has("create_sales") || user.permissions.has("workflow_step_intake");
  const canCreateCustomers = user.permissions.has("create_customers") || user.permissions.has("create_sales") || user.permissions.has("workflow_step_intake");
  const canCreatePrescriptions = user.permissions.has("edit_customers") || user.permissions.has("workflow_step_intake");
  const canOverridePrices = canOverrideOrderPrice(user);
  const canReassignAttribution = user.roles.includes("Super Administrator") || user.permissions.has("reassign_attribution");
  const canViewPrescriptions = user.permissions.has("view_prescriptions") || user.permissions.has("workflow_step_forward_lens_specs") || user.permissions.has("workflow_step_verify_lenses") || user.permissions.has("workflow_step_supplier_lens_order");
  const canViewWorkflow = user.permissions.has("view_optical_workflow") || user.permissions.has("manage_optical_workflow") || hasStepPerm;
  const canManageWorkflow = user.permissions.has("manage_optical_workflow");
  const canViewPurchasing = user.permissions.has("view_purchasing") || user.permissions.has("workflow_step_supplier_lens_order");
  const canViewLensDetails = canViewPrescriptions && canViewPurchasing;
  const canCrossBranch = canUserWorkCrossBranchAtHub({
    isMainHubEmployee: Boolean(employee.branch.isMainHub),
    permissions: user.permissions,
    roles: user.roles,
  });
  const permittedStageCodes = getPermittedStageCodes(user.permissions, user.roles);
  const scopedBranchIds = user.workspaceOnly ? [employee.branchId] : user.branchIds;
  const hasGlobalBranchScope = (user.scopeAllBranches || canCrossBranch) && !user.workspaceOnly;
  const stageBranchScope: Prisma.OpticalOrderWorkflowStageWhereInput = user.scopeAllBranches || canCrossBranch
    ? {}
    : { branchId: employee.branchId };
  const accessibleBranches = hasGlobalBranchScope ? {} : { id: { in: scopedBranchIds } };
  const branchesWhere = { organizationId: user.organizationId, status: "ACTIVE" as const, ...accessibleBranches };
  const employeeRoleIds = (await prisma.userRole.findMany({ where: { userId: user.id }, select: { roleId: true } })).map(({ roleId }) => roleId);
  const departmentTargets: Prisma.OpticalOrderWorkflowStageWhereInput[] = [
    { assignedDepartmentId: null, assignedDepartment: null },
    ...(employee.departmentId ? [{ assignedDepartmentId: employee.departmentId }] : []),
    ...(employee.department ? [{ assignedDepartmentId: null, assignedDepartment: employee.department.name }] : []),
  ];
  const roleTargets: Prisma.OpticalOrderWorkflowStageWhereInput[] = [
    { assignedRoleId: null },
    ...(employeeRoleIds.length ? [{ assignedRoleId: { in: employeeRoleIds } }] : []),
  ];
  const stageVisibilityFilters: Prisma.OpticalOrderWorkflowStageWhereInput[] = permittedStageCodes === "ALL"
    ? [
        { assignedEmployeeId: employee.id, status: { notIn: ["COMPLETED", "SKIPPED"] } },
        {
          assignedEmployeeId: null,
          status: "READY",
          AND: [{ OR: departmentTargets }, { OR: roleTargets }],
        },
          { status: { in: ["BLOCKED", "READY", "IN_PROGRESS", "SUSPENDED", "REJECTED"] } },
      ]
    : permittedStageCodes.length
      ? [
          { assignedEmployeeId: employee.id, code: { in: permittedStageCodes }, status: { notIn: ["COMPLETED", "SKIPPED"] } },
          { code: { in: permittedStageCodes }, status: { in: ["BLOCKED", "READY", "IN_PROGRESS", "SUSPENDED", "REJECTED"] } },
        ]
      : [];
  const searchContains = (value: string) => ({ contains: value, mode: "insensitive" as const });
  const workspaceOrderRows = canViewWorkflow && stageVisibilityFilters.length ? await prisma.opticalOrder.findMany({
    where: {
      organizationId: user.organizationId,
      status: { notIn: ["DELIVERED", "CANCELLED"] },
      ...(!hasGlobalBranchScope ? { branchId: { in: scopedBranchIds } } : {}),
      workflowStages: { some: { organizationId: user.organizationId, ...stageBranchScope, OR: stageVisibilityFilters } },
      ...(initialSearch ? { AND: [{ OR: [
        { number: searchContains(initialSearch) },
        { customer: { fullName: searchContains(initialSearch) } },
        { branch: { name: searchContains(initialSearch) } },
        { workflowStages: { some: { organizationId: user.organizationId, ...stageBranchScope, AND: [
          { OR: stageVisibilityFilters },
          { OR: [
            { code: searchContains(initialSearch) },
            { label: searchContains(initialSearch) },
            { assignedEmployee: { is: { fullName: searchContains(initialSearch) } } },
            { assignedEmployee: { is: { user: { fullName: searchContains(initialSearch) } } } },
          ] },
        ] } } },
        { operationalIssues: { some: { OR: [{ issueNumber: searchContains(initialSearch) }, { description: searchContains(initialSearch) }] } } },
        ...(canViewPurchasing ? [{ opticalFrameProcurements: { some: { OR: [{ supplier: { name: searchContains(initialSearch) } }, { purchaseOrder: { is: { number: searchContains(initialSearch) } } }] } } }] : []),
        ...(canViewLensDetails ? [{ lensProcurementRequirements: { some: { OR: [{ supplier: { name: searchContains(initialSearch) } }, { purchaseOrder: { is: { number: searchContains(initialSearch) } } }, { supplierReference: searchContains(initialSearch) }] } } }] : []),
        { branchTransfers: { some: { OR: [{ dispatchReference: searchContains(initialSearch) }, { returnDispatchReference: searchContains(initialSearch) }] } } },
        { labJobs: { some: { trackingNumber: searchContains(initialSearch) } } },
      ] }] } : {}),
    },
    select: { id: true },
    orderBy: [{ expectedAt: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }, { id: "asc" }],
    skip: (workspacePage - 1) * workspacePageSize,
    take: workspacePageSize + 1,
  }) : [];
  const hasMoreWorkspacePages = workspaceOrderRows.length > workspacePageSize;
  const workspaceOrderIds = workspaceOrderRows.slice(0, workspacePageSize).map(({ id }) => id);
  const [branches, transferBranchRows, customers, employees, products, prescriptionRows, templateRows, bankAccounts, suppliers, labWorkstations, organization, mainHubBranch, assignedStages, incomingTransferRows, operationalTaskRows, operationalOrders, lensFamilyRows, lensPricingRules] = await Promise.all([
    canCreateOrders || canViewWorkflow ? prisma.branch.findMany({
      where: branchesWhere,
      select: { id: true, name: true, isMainHub: true, taxSettings: true, operationalConfig: { select: { paymentMethods: true } } },
      orderBy: { name: "asc" },
    }) : Promise.resolve([]),
    canManageWorkflow
      ? prisma.branch.findMany({
          where: { organizationId: user.organizationId, status: "ACTIVE" },
          select: { id: true, name: true },
          orderBy: { name: "asc" },
        })
      : Promise.resolve([]),
    canCreateOrders ? prisma.customer.findMany({
      where: {
        organizationId: user.organizationId,
        status: "ACTIVE",
        ...(!hasGlobalBranchScope ? { OR: [
          { registeredBranchId: { in: scopedBranchIds } },
          { sales: { some: { branchId: { in: scopedBranchIds } } } },
          { opticalOrders: { some: { branchId: { in: scopedBranchIds } } } },
        ] } : {}),
      },
      select: { id: true, fullName: true, customerNumber: true, phone: true },
      orderBy: { fullName: "asc" },
      take: 500,
    }) : Promise.resolve([]),
    canCreateOrders || canManageWorkflow || canReassignAttribution ? prisma.employee.findMany({
      where: {
        status: "ACTIVE",
        ...(hasGlobalBranchScope || (canReassignAttribution && user.scopeAllBranches) ? {} : { branchId: { in: user.branchIds.length ? user.branchIds : scopedBranchIds } }),
        ...(user.workspaceOnly && !canReassignAttribution ? { id: employee.id } : {}),
        branch: { organizationId: user.organizationId },
      },
      include: { user: { select: { fullName: true } } },
      orderBy: { employeeNumber: "asc" },
      take: 300,
    }) : Promise.resolve([]),
    canCreateOrders || canManageWorkflow ? prisma.product.findMany({
      where: { organizationId: user.organizationId, status: "ACTIVE" },
      select: {
        id: true, sku: true, name: true, retailPrice: true, purchaseCost: true, taxRate: true, productType: true, lensSourcingType: true, inventoryTracked: true,
        inventory: {
          where: { ...(user.scopeAllBranches ? {} : { branchId: { in: scopedBranchIds } }), warehouse: { status: "ACTIVE" } },
          select: {
            branchId: true, variantId: true, onHand: true, reserved: true,
            batches: { where: { status: "ACTIVE", quantityRemaining: { gt: 0 } }, select: { expiryDate: true, quantityRemaining: true } },
          },
        },
        variants: {
          where: { status: "ACTIVE" },
          select: {
            id: true, sku: true, color: true, size: true, retailPrice: true, purchaseCost: true,
            inventory: {
              where: { ...(user.scopeAllBranches ? {} : { branchId: { in: scopedBranchIds } }), warehouse: { status: "ACTIVE" } },
              select: {
                branchId: true, onHand: true, reserved: true,
                batches: { where: { status: "ACTIVE", quantityRemaining: { gt: 0 } }, select: { expiryDate: true, quantityRemaining: true } },
              },
            },
          },
          orderBy: { sku: "asc" },
        },
      },
      orderBy: { name: "asc" },
      take: 500,
    }) : Promise.resolve([]),
    canCreateOrders && canViewPrescriptions ? prisma.customerPrescription.findMany({
      where: {
        status: "ACTIVE",
        customer: { organizationId: user.organizationId },
        ...(!hasGlobalBranchScope ? { branchId: { in: scopedBranchIds } } : {}),
      },
      select: { id: true, customerId: true, date: true, expiresAt: true },
      orderBy: { date: "desc" },
      take: 500,
    }) : Promise.resolve([]),
    canViewWorkflow ? prisma.opticalWorkflowTemplate.findMany({
      where: {
        organizationId: user.organizationId,
        isActive: true,
        OR: [{ branchId: employee.branchId }, { branchId: null }],
      },
      select: {
        id: true, branchId: true, branch: { select: { name: true } }, name: true, description: true, revision: true,
        isActive: true, isDefault: true, requiresFrame: true, requiresInsurance: true, requiresLens: true,
        requiresAccessories: true, defaultDueDays: true, escalationAfterDays: true, defaultDepartment: true, stagePolicies: true,
      },
      orderBy: { branchId: "desc" },
    }) : Promise.resolve([]),
    canCreateOrders ? prisma.bankAccount.findMany({
      where: {
        organizationId: user.organizationId,
        isActive: true,
        ...(!hasGlobalBranchScope ? { OR: [{ branchId: null }, { branchId: { in: scopedBranchIds } }] } : {}),
      },
      select: { id: true, branchId: true, name: true, accountLastFour: true, currencyCode: true },
      orderBy: { name: "asc" },
    }) : Promise.resolve([]),
    canViewPurchasing ? prisma.supplier.findMany({
      where: { organizationId: user.organizationId, status: "ACTIVE" },
      select: { id: true, name: true, currencyCode: true },
      orderBy: { name: "asc" },
      take: 300,
    }) : Promise.resolve([]),
    prisma.labWorkstation.findMany({
      where: { organizationId: user.organizationId, branchId: employee.branchId, isActive: true },
      select: { id: true, branchId: true, name: true, code: true },
      orderBy: { name: "asc" },
    }),
    prisma.organization.findUnique({ where: { id: user.organizationId }, select: { baseCurrencyCode: true } }),
    prisma.branch.findFirst({ where: { organizationId: user.organizationId, status: "ACTIVE", isMainHub: true }, select: { id: true, name: true, employees: { where: { status: "ACTIVE" }, select: { id: true, branchId: true, employeeNumber: true, fullName: true, user: { select: { fullName: true } } }, orderBy: { employeeNumber: "asc" } } } }),
    canViewWorkflow && stageVisibilityFilters.length ? prisma.opticalOrderWorkflowStage.findMany({
      where: {
        organizationId: user.organizationId,
        ...stageBranchScope,
        orderId: { in: workspaceOrderIds },
        OR: stageVisibilityFilters,
        order: { status: { notIn: ["DELIVERED", "CANCELLED"] } },
      },
      include: {
        assignedEmployee: { select: { fullName: true, user: { select: { fullName: true } } } },
        events: { where: { action: { in: ["STAGE_PAUSED", "STAGE_RESUMED"] } }, orderBy: { createdAt: "asc" }, select: { action: true, createdAt: true, executionCycle: true } },
        order: {
          include: {
            customer: { select: { fullName: true } },
            branch: { select: { id: true, name: true, isMainHub: true } },
            items: { select: { id: true, description: true, quantity: true, unitPrice: true, catalogUnitPrice: true, isManualPrice: true } },
            insuranceRequests: { orderBy: { requestedAt: "desc" }, take: 1 },
            opticalFrameProcurements: {
              include: {
                supplier: { select: { name: true } },
                product: { select: { sku: true, name: true } },
                purchaseOrder: { select: { id: true, number: true, status: true, expectedAt: true } },
                purchaseOrderItem: { select: { quantityReceived: true, quantityRejected: true, quantityDamaged: true } },
              },
              orderBy: { createdAt: "desc" },
              take: 1,
            },
            labJobs: { include: { events: { orderBy: { createdAt: "desc" }, take: 15 } }, take: 1 },
            stockReservations: { select: { productId: true, variantId: true, status: true } },
            branchTransfers: {
              orderBy: { createdAt: "desc" },
              take: 1,
              include: {
                sourceBranch: { select: { name: true } },
                destinationBranch: { select: { name: true } },
                receiptDocuments: {
                  where: { category: { in: ["TRANSFER_RECEIPT_PHOTO", "TRANSFER_RETURN_RECEIPT_PHOTO"] } },
                  select: { id: true, category: true, originalName: true, mediaType: true, byteSize: true },
                  orderBy: { uploadedAt: "desc" },
                },
              },
            },
            workflowStages: {
              select: {
                id: true, code: true, label: true, status: true, required: true, dueAt: true, startedAt: true, sequence: true, assignedEmployeeId: true,
                assignedEmployee: { select: { fullName: true, user: { select: { fullName: true } } } },
                events: {
                  orderBy: { createdAt: "desc" },
                  take: 5,
                  select: { id: true, action: true, actorNameSnapshot: true, notes: true, createdAt: true },
                },
              },
              orderBy: { sequence: "asc" },
            },
            operationalIssues: {
              where: { status: { notIn: ["RESOLVED", "VERIFIED", "CLOSED"] } },
              select: {
                id: true, issueNumber: true, category: true, severity: true, status: true, description: true, dueAt: true, blockScope: true, stageId: true, affectedResources: true, affectedTaskCodes: true,
                assignedEmployeeId: true, rootCause: true, correctiveAction: true, resolutionNotes: true,
                assignedEmployee: { select: { fullName: true, user: { select: { fullName: true } } } },
                reporter: { select: { fullName: true } },
              },
            },
            workflowDocuments: {
              select: {
                id: true, documentKey: true, version: true, category: true, originalName: true, mediaType: true,
                byteSize: true, sha256: true, uploadedAt: true, uploadedBy: { select: { fullName: true } },
              },
              orderBy: [{ documentKey: "asc" }, { version: "desc" }],
            },
          },
        },
      },
      orderBy: [{ dueAt: "asc" }, { sequence: "asc" }],
      take: 750,
    }) : Promise.resolve([]),
    canViewWorkflow ? prisma.opticalOrderBranchTransfer.findMany({
      where: {
        organizationId: user.organizationId,
        OR: [
          { destinationBranchId: employee.branchId, status: { in: ["DISPATCHED", "RETURN_REQUIRED"] } },
          { sourceBranchId: employee.branchId, status: "RETURN_DISPATCHED" },
        ],
      },
      include: {
        order: { select: { id: true, number: true } },
        sourceBranch: { select: { name: true } },
        destinationBranch: { select: { name: true } },
        receiptDocuments: {
          where: { category: { in: ["TRANSFER_RECEIPT_PHOTO", "TRANSFER_RETURN_RECEIPT_PHOTO"] } },
          select: { id: true, category: true, originalName: true, mediaType: true, byteSize: true },
          orderBy: { uploadedAt: "desc" },
        },
      },
      orderBy: { dispatchedAt: "asc" },
      take: 100,
    }) : Promise.resolve([]),
    canViewWorkflow ? prisma.opticalTask.findMany({
      where: {
        organizationId: user.organizationId,
        branchId: employee.branchId,
        status: { notIn: ["COMPLETED", "CANCELLED", "REJECTED"] },
        ...(canManageWorkflow ? {} : { assigneeId: employee.id }),
      },
      include: {
        assignee: { select: { fullName: true, user: { select: { fullName: true } } } },
        workSessions: { where: { employeeId: employee.id, endedAt: null }, select: { id: true, sessionType: true, startedAt: true } },
        order: { select: { id: true, number: true, customer: { select: { fullName: true } }, workflowDocuments: { select: { id: true, originalName: true }, orderBy: { uploadedAt: "desc" }, take: 50 } } },
        relatedIssue: { select: { id: true, issueNumber: true, status: true } },
      },
      orderBy: [{ dueAt: "asc" }, { priority: "desc" }, { createdAt: "asc" }],
      take: 100,
    }) : Promise.resolve([]),
    canManageWorkflow ? prisma.opticalOrder.findMany({
      where: { organizationId: user.organizationId, status: { notIn: ["CANCELLED"] }, ...(!hasGlobalBranchScope ? { branchId: { in: scopedBranchIds } } : {}) },
      select: { id: true, number: true, status: true, isSuspended: true, customer: { select: { fullName: true } }, branch: { select: { name: true } } },
      orderBy: { createdAt: "desc" }, take: 300,
    }) : Promise.resolve([]),
    canCreateOrders && canViewPrescriptions ? prisma.product.findMany({
      where: { organizationId: user.organizationId, status: "ACTIVE", productType: "OPHTHALMIC_LENS", lensSourcingType: { not: null } },
      select: {
        id: true, sku: true, name: true, manufacturer: true, supplierId: true, lensSourcingType: true, retailPrice: true, taxRate: true, lensProcessingFee: true,
        manufacturerOption: { select: { name: true } },
        attributes: { select: { key: true, textValue: true, numberValue: true, booleanValue: true, masterData: { select: { name: true } } } },
      },
      orderBy: { name: "asc" }, take: 500,
    }) : Promise.resolve([]),
    canCreateOrders && canViewPrescriptions
      ? loadActiveLensPricingRules(prisma, user.organizationId)
      : Promise.resolve([]),
  ]);
  const taskOrderIds = [...new Set(assignedStages.map(({ orderId }) => orderId))];
  const lensRows = canViewLensDetails && taskOrderIds.length ? await prisma.lensProcurementRequirement.findMany({
    where: { opticalOrderId: { in: taskOrderIds }, status: { not: "CANCELLED" } },
    include: {
      product: { select: { sku: true, name: true } },
      supplier: { select: { name: true, currencyCode: true } },
      purchaseOrder: { select: { id: true, number: true, status: true } },
      opticalOrder: {
        select: {
          id: true, number: true, branchId: true, prescriptionId: true, lensOrderDetails: true,
          customer: { select: { fullName: true } }, branch: { select: { name: true } },
        },
      },
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  }) : [];
  const unregisteredLensRows = canViewLensDetails && taskOrderIds.length ? await prisma.unregisteredLensProcurementRequest.findMany({
    where: { opticalOrderId: { in: taskOrderIds }, status: { not: "CANCELLED" } },
    include: {
      supplier: { select: { name: true } },
      opticalOrder: {
        select: {
          id: true, number: true, branchId: true, prescriptionId: true,
          customer: { select: { fullName: true } }, branch: { select: { name: true } },
        },
      },
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  }) : [];
  if (canViewLensDetails && (lensRows.length || unregisteredLensRows.length)) {
    const prescriptionIds = [...new Set([
      ...lensRows.flatMap((row) => row.opticalOrder.prescriptionId ? [row.opticalOrder.prescriptionId] : []),
      ...unregisteredLensRows.flatMap((row) => row.opticalOrder.prescriptionId ? [row.opticalOrder.prescriptionId] : []),
    ])];
    if (prescriptionIds.length) {
      await prisma.prescriptionAccessLog.createMany({
        data: prescriptionIds.map((prescriptionId) => ({ prescriptionId, actorId: user.id, action: "LENS_PROCUREMENT_VIEWED" })),
      });
    }
  }
  const readRecord = (value: Prisma.JsonValue | null | undefined): Prisma.JsonObject | null =>
    value !== null && value !== undefined && typeof value === "object" && !Array.isArray(value) ? value : null;
  const readString = (record: Prisma.JsonObject | null, key: string) => {
    const value = record?.[key];
    return value === null || value === undefined ? "" : String(value);
  };
  const lensRequirements = lensRows.map((requirement) => {
    const details = readRecord(requirement.opticalOrder.lensOrderDetails);
    const eye = readRecord(details?.[requirement.eye === "RIGHT" ? "right" : "left"]);
    const family = readRecord(details?.family);
    const verification = readRecord(requirement.verifiedSpecifications);
    const mismatches = verification?.mismatches;
    const specifications = family?.specifications;
    return {
      id: requirement.id,
      orderId: requirement.opticalOrder.id,
      orderNumber: requirement.opticalOrder.number,
      customerName: requirement.opticalOrder.customer.fullName,
      branchName: requirement.opticalOrder.branch.name,
      eye: requirement.eye,
      productSku: requirement.product.sku,
      productName: requirement.product.name,
      manufacturer: readString(family, "manufacturer"),
      supplierName: requirement.supplier.name,
      currencyCode: requirement.supplier.currencyCode,
      baseCurrencyCode: organization?.baseCurrencyCode ?? "MAD",
      status: requirement.status,
      expectedCost: requirement.expectedCost.toString(),
      quotedCost: requirement.quotedCost?.toString() ?? null,
      quotedExchangeRate: requirement.quotedExchangeRate?.toString() ?? "1",
      quotedIncludesProcessing: requirement.quotedIncludesProcessing,
      quoteSubmittedById: requirement.quoteSubmittedById,
      supplierReference: requirement.supplierReference ?? "",
      expectedLeadTimeDays: requirement.expectedLeadTimeDays,
      expectedAt: requirement.expectedAt?.toISOString() ?? null,
      purchaseOrderNumber: requirement.purchaseOrder?.number ?? null,
      purchaseOrderId: requirement.purchaseOrder?.id ?? null,
      purchaseOrderStatus: requirement.purchaseOrder?.status ?? null,
      sph: readString(eye, "sph"),
      cyl: readString(eye, "cyl"),
      axis: readString(eye, "axis"),
      add: readString(eye, "add"),
      minimumDiameter: readString(details, "minimumDiameter"),
      familySpecifications: Array.isArray(specifications) ? specifications.filter((value): value is string => typeof value === "string") : [],
      lastVerificationFailures: Array.isArray(mismatches) ? mismatches.filter((value): value is string => typeof value === "string") : [],
    };
  });
  const readEye = (snapshot: Prisma.JsonObject | null, key: "right" | "left") => {
    const eye = readRecord(snapshot?.[key]);
    return {
      sph: readString(eye, "sph"),
      cyl: readString(eye, "cyl"),
      axis: readString(eye, "axis"),
      add: readString(eye, "add"),
    };
  };
  const unregisteredLensRequests = unregisteredLensRows.map((request) => {
    const snapshot = readRecord(request.prescriptionSnapshot);
    const specifications = Array.isArray(request.specifications)
      ? request.specifications.flatMap((value) => {
          const entry = readRecord(value);
          const key = readString(entry, "key");
          const specValue = readString(entry, "value");
          return key && specValue ? [{ key, value: specValue }] : [];
        })
      : [];
    return {
      id: request.id,
      orderId: request.opticalOrder.id,
      orderNumber: request.opticalOrder.number,
      customerName: request.opticalOrder.customer.fullName,
      branchName: request.opticalOrder.branch.name,
      status: request.status,
      lensName: request.lensName,
      manufacturer: request.manufacturer ?? "",
      specifications,
      rightPrescription: readEye(snapshot, "right"),
      leftPrescription: readEye(snapshot, "left"),
      minimumDiameter: request.minimumDiameter?.toString() ?? "",
      supplierId: request.supplierId,
      supplierName: request.supplier?.name ?? null,
      currencyCode: request.currencyCode,
      requestReference: request.requestReference ?? "",
      supplierQuoteReference: request.supplierQuoteReference ?? "",
      quotedCost: request.quotedCost?.toString() ?? "",
      quotedExchangeRate: request.quotedExchangeRate.toString(),
      expectedLeadTimeDays: request.expectedLeadTimeDays,
      expectedAt: request.expectedAt?.toISOString() ?? null,
      quoteSubmittedById: request.quoteSubmittedById,
      supplierOrderReference: request.supplierOrderReference ?? "",
      deliveryReference: request.deliveryReference ?? "",
    };
  });
  const todayUtc = new Date(new Date().toISOString().slice(0, 10));
  const prescriptions = prescriptionRows.map((prescription) => {
    const isExpired = Boolean(prescription.expiresAt && prescription.expiresAt < todayUtc);
    const expiryText = prescription.expiresAt ? prescription.expiresAt.toISOString().slice(0, 10) : null;
    const baseLabel = new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(prescription.date);
    return {
      id: prescription.id,
      customerId: prescription.customerId,
      label: isExpired && expiryText ? `${baseLabel} (Expired ${expiryText})` : baseLabel,
      isExpired,
      expiresAt: expiryText,
    };
  });
  const templates = templateRows.map((template) => ({
    id: template.id,
    branchId: template.branchId,
    branchName: template.branch?.name ?? null,
    name: template.name,
    description: template.description,
    revision: template.revision,
    isActive: template.isActive,
    isDefault: template.isDefault,
    requiresFrame: template.requiresFrame,
    requiresInsurance: template.requiresInsurance,
    requiresLens: template.requiresLens,
    requiresAccessories: template.requiresAccessories,
    defaultDueDays: template.defaultDueDays,
    escalationAfterDays: template.escalationAfterDays,
    defaultDepartment: template.defaultDepartment,
    stagePolicies: template.stagePolicies as Record<string, import("@/lib/optical-workflow").OpticalWorkflowStagePolicy>,
  }));
  const tasks = assignedStages.map((stage) => {
    const canActByPermission = canPerformWorkflowStageByPermission({
      stageCode: stage.code,
      permissions: user.permissions,
      roles: user.roles,
    });
    const requiredDocumentCategories = getRequiredOrderDocumentCategories(stage.order.workflowTemplateSnapshot, stage.order.warrantyIncluded);
    const uploadedDocumentCategories = new Set(stage.order.workflowDocuments.map(({ category }) => category));
    return {
    id: stage.id,
    orderId: stage.orderId,
    code: stage.code,
    label: stage.label,
    status: stage.status,
    effectiveState: stage.dependencyEvaluation && typeof stage.dependencyEvaluation === "object" && !Array.isArray(stage.dependencyEvaluation)
      && typeof (stage.dependencyEvaluation as Prisma.JsonObject).state === "string"
      ? String((stage.dependencyEvaluation as Prisma.JsonObject).state)
      : stage.status === "BLOCKED" ? "LOCKED" : stage.status === "REJECTED" ? "FAILED" : stage.status === "SKIPPED" ? "NOT_APPLICABLE" : stage.status,
    readinessReasons: stage.dependencyEvaluation && typeof stage.dependencyEvaluation === "object" && !Array.isArray(stage.dependencyEvaluation)
      && Array.isArray((stage.dependencyEvaluation as Prisma.JsonObject).reasons)
      ? ((stage.dependencyEvaluation as Prisma.JsonObject).reasons as Prisma.JsonArray).flatMap((entry) => entry && typeof entry === "object" && !Array.isArray(entry) && typeof entry.explanation === "string" ? [entry.explanation] : [])
      : [],
    dependencyRules: (() => {
      const evaluation = stage.dependencyEvaluation && typeof stage.dependencyEvaluation === "object" && !Array.isArray(stage.dependencyEvaluation)
        ? stage.dependencyEvaluation as Prisma.JsonObject
        : null;
      const rules = Array.isArray(evaluation?.dependencies) ? evaluation.dependencies : Array.isArray(stage.dependencySnapshot) ? stage.dependencySnapshot : [];
      return rules.flatMap((entry) => entry && typeof entry === "object" && !Array.isArray(entry)
        ? [{
            id: String(entry.id ?? ""), explanation: String(entry.explanation ?? ""), state: typeof entry.state === "string" ? entry.state : undefined,
            mandatory: entry.mandatory === true, overridePermissions: Array.isArray(entry.overridePermissions) ? entry.overridePermissions.filter((permission): permission is string => typeof permission === "string") : [],
          }]
        : []);
    })(),
    startedAt: stage.startedAt?.toISOString() ?? null,
    labWorkStartedAt: stage.labWorkStartedAt?.toISOString() ?? null,
    labTimerDurationSeconds: stage.labTimerDurationSeconds,
    labTimerState: stage.labTimerState,
    labPausedAt: stage.labPausedAt?.toISOString() ?? null,
    labDelayReason: stage.labDelayReason,
    labDelayType: stage.labDelayType,
    labDelayStartedAt: stage.labDelayStartedAt?.toISOString() ?? null,
    labAccumulatedSeconds: stage.labAccumulatedSeconds,
    timeEvents: stage.events.map((event) => ({ action: event.action, createdAt: event.createdAt.toISOString(), executionCycle: event.executionCycle })),
    executionCycle: stage.executionCycle,
    assignedEmployeeName: stage.assignedEmployee?.user?.fullName ?? stage.assignedEmployee?.fullName ?? null,
    sequence: stage.sequence,
    dueAt: stage.dueAt?.toISOString() ?? null,
    required: stage.required,
    instructions: stage.instructionsSnapshot ?? "",
    checklist: Array.isArray(stage.checklistSnapshot) ? stage.checklistSnapshot.filter((item): item is string => typeof item === "string") : [],
    checklistResults: stage.checklistResults && typeof stage.checklistResults === "object" && !Array.isArray(stage.checklistResults) ? stage.checklistResults as Record<string, boolean> : {},
    assignedDepartment: stage.assignedDepartment,
    assignedEmployeeId: stage.assignedEmployeeId,
    assignedToCurrentEmployee: stage.assignedEmployeeId === employee.id,
    canActByPermission,
    isClaimable: stage.assignedEmployeeId === null && stage.status === "READY" && canActByPermission,
    dependsOnCodes: Array.isArray(stage.dependsOnCodes) ? stage.dependsOnCodes.filter((code): code is string => typeof code === "string") : [],
    order: {
      id: stage.order.id,
      number: stage.order.number,
      status: stage.order.status,
      total: stage.order.total.toString(),
      paidAmount: stage.order.paidAmount.toString(),
      expectedAt: stage.order.expectedAt?.toISOString() ?? null,
      customer: stage.order.customer.fullName,
      branch: stage.order.branch.name,
      branchId: stage.order.branch.id,
      paperworkInvoiceReference: stage.order.paperworkInvoiceReference,
      isHubOrder: stage.order.isHubOrder || stage.order.branch.isMainHub,
      warrantyIncluded: stage.order.warrantyIncluded,
      requiredDocumentCategories,
      missingRequiredDocumentCategories: requiredDocumentCategories.filter((category) => !uploadedDocumentCategories.has(category)),
      warrantyDetails: stage.order.warrantyDetails,
      warrantyExpiresAt: stage.order.warrantyExpiresAt?.toISOString() ?? null,
      labQueuedAt: stage.order.labQueuedAt?.toISOString() ?? null,
      prescriptionSnapshot: stage.order.prescriptionSnapshot ? JSON.stringify(stage.order.prescriptionSnapshot) : null,
      hasManualPrice: stage.order.items.some((item) => item.isManualPrice),
      items: stage.order.items.map((item) => ({
        id: item.id,
        description: item.description,
        quantity: item.quantity,
        unitPrice: item.unitPrice.toString(),
        catalogUnitPrice: item.catalogUnitPrice?.toString() ?? null,
        isManualPrice: item.isManualPrice,
      })),
      branchTransfer: stage.order.branchTransfers[0] ? {
        id: stage.order.branchTransfers[0].id,
        status: stage.order.branchTransfers[0].status,
        sourceBranchId: stage.order.branchTransfers[0].sourceBranchId,
        sourceBranchName: stage.order.branchTransfers[0].sourceBranch.name,
        destinationBranchId: stage.order.branchTransfers[0].destinationBranchId,
        destinationBranchName: stage.order.branchTransfers[0].destinationBranch.name,
        requestNote: stage.order.branchTransfers[0].requestNote,
        dispatchReference: stage.order.branchTransfers[0].dispatchReference,
        dispatchNote: stage.order.branchTransfers[0].dispatchNote,
        receiptNote: stage.order.branchTransfers[0].receiptNote,
        receivedByName: stage.order.branchTransfers[0].receivedByName,
        receiverIdentityRef: stage.order.branchTransfers[0].receiverIdentityRef,
        receiverSignatureRef: stage.order.branchTransfers[0].receiverSignatureRef,
        returnDispatchReference: stage.order.branchTransfers[0].returnDispatchReference,
        returnHandedToName: stage.order.branchTransfers[0].returnHandedToName,
        returnReceivedByName: stage.order.branchTransfers[0].returnReceivedByName,
        returnIdentityRef: stage.order.branchTransfers[0].returnIdentityRef,
        returnSignatureRef: stage.order.branchTransfers[0].returnSignatureRef,
        returnNote: stage.order.branchTransfers[0].returnNote,
        receiptDocuments: stage.order.branchTransfers[0].receiptDocuments,
      } : null,
      issues: stage.order.operationalIssues.map((issue) => ({
        ...issue,
        dueAt: issue.dueAt?.toISOString() ?? null,
        assignedEmployeeName: issue.assignedEmployee?.user?.fullName ?? issue.assignedEmployee?.fullName ?? null,
        reporterName: issue.reporter.fullName,
      })),
      workflowStages: stage.order.workflowStages.map((workflowStage) => ({
        id: workflowStage.id,
        code: workflowStage.code,
        label: workflowStage.label,
        status: workflowStage.status,
        required: workflowStage.required,
        dueAt: workflowStage.dueAt?.toISOString() ?? null,
        startedAt: workflowStage.startedAt?.toISOString() ?? null,
        sequence: workflowStage.sequence,
        assigned: workflowStage.assignedEmployeeId === employee.id,
        events: workflowStage.events.map((event) => ({
          id: event.id,
          action: event.action,
          actorName: event.actorNameSnapshot ?? "",
          notes: event.notes ?? "",
          createdAt: event.createdAt.toISOString(),
        })),
      })),
      insuranceRequest: stage.order.insuranceRequests[0] ? {
        id: stage.order.insuranceRequests[0].id,
        number: stage.order.insuranceRequests[0].number,
        status: stage.order.insuranceRequests[0].status,
        insurerName: stage.order.insuranceRequests[0].insurerName,
        policyNumber: stage.order.insuranceRequests[0].policyNumber,
        memberNumber: stage.order.insuranceRequests[0].memberNumber,
        claimReference: stage.order.insuranceRequests[0].claimReference,
        notes: stage.order.insuranceRequests[0].notes,
      } : null,
      frameProcurement: stage.order.opticalFrameProcurements[0] ? {
        id: stage.order.opticalFrameProcurements[0].id,
        status: stage.order.opticalFrameProcurements[0].status,
        productId: stage.order.opticalFrameProcurements[0].productId,
        variantId: stage.order.opticalFrameProcurements[0].variantId,
        quantity: stage.order.opticalFrameProcurements[0].quantity,
        productName: stage.order.opticalFrameProcurements[0].product.name,
        productSku: stage.order.opticalFrameProcurements[0].product.sku,
        supplierName: stage.order.opticalFrameProcurements[0].supplier.name,
        purchaseOrderId: stage.order.opticalFrameProcurements[0].purchaseOrder?.id ?? null,
        purchaseOrderItemId: stage.order.opticalFrameProcurements[0].purchaseOrderItemId,
        purchaseOrderNumber: stage.order.opticalFrameProcurements[0].purchaseOrder?.number ?? null,
        purchaseOrderStatus: stage.order.opticalFrameProcurements[0].purchaseOrder?.status ?? null,
        expectedAt: stage.order.opticalFrameProcurements[0].purchaseOrder?.expectedAt?.toISOString() ?? null,
        remainingQuantity: Math.max(0, stage.order.opticalFrameProcurements[0].quantity
          - (stage.order.opticalFrameProcurements[0].purchaseOrderItem?.quantityReceived ?? 0)
          - (stage.order.opticalFrameProcurements[0].purchaseOrderItem?.quantityRejected ?? 0)
          - (stage.order.opticalFrameProcurements[0].purchaseOrderItem?.quantityDamaged ?? 0)),
        stockReserved: stage.order.stockReservations.some((reservation) => reservation.productId === stage.order.opticalFrameProcurements[0].productId && reservation.status === "RESERVED"),
      } : null,
      labJob: stage.order.labJobs[0] ? {
        id: stage.order.labJobs[0].id,
        number: stage.order.labJobs[0].number,
        status: stage.order.labJobs[0].status,
        cost: stage.order.labJobs[0].cost.toString(),
        dueDate: stage.order.labJobs[0].dueDate?.toISOString() ?? null,
        trackingNumber: stage.order.labJobs[0].trackingNumber,
        lensSpecifications: JSON.stringify(stage.order.labJobs[0].lensSpecifications ?? ""),
        qualityCheck: stage.order.labJobs[0].qualityCheck && typeof stage.order.labJobs[0].qualityCheck === "object" && !Array.isArray(stage.order.labJobs[0].qualityCheck) ? {
          prescriptionVerified: stage.order.labJobs[0].qualityCheck.prescriptionVerified === true,
          rightLeftVerified: stage.order.labJobs[0].qualityCheck.rightLeftVerified === true,
          markingsVerified: stage.order.labJobs[0].qualityCheck.markingsVerified === true,
          edgingAndFitVerified: stage.order.labJobs[0].qualityCheck.edgingAndFitVerified === true,
          opticalQualityPassed: stage.order.labJobs[0].qualityCheck.opticalQualityPassed === true,
          physicalQualityPassed: stage.order.labJobs[0].qualityCheck.physicalQualityPassed === true,
          notes: typeof stage.order.labJobs[0].qualityCheck.notes === "string" ? stage.order.labJobs[0].qualityCheck.notes : "",
        } : null,
        events: stage.order.labJobs[0].events.map((event) => ({ id: event.id, status: event.status, note: event.note, createdAt: event.createdAt.toISOString() })),
      } : null,
      documents: stage.order.workflowDocuments.map((document) => ({
        id: document.id,
        documentKey: document.documentKey,
        version: document.version,
        category: document.category,
        originalName: document.originalName,
        mediaType: document.mediaType,
        byteSize: document.byteSize,
        sha256: document.sha256,
        uploadedAt: document.uploadedAt.toISOString(),
        uploadedBy: document.uploadedBy.fullName,
      })),
      assignedStages: stage.order.workflowStages
        .filter((workflowStage) => workflowStage.assignedEmployeeId === employee.id || canPerformWorkflowStageByPermission({ stageCode: workflowStage.code, permissions: user.permissions, roles: user.roles }))
        .map(({ id, label }) => ({ id, label })),
    },
    };
  });
  const incomingTransfers = incomingTransferRows.map((transfer) => ({
    orderId: transfer.order.id,
    orderNumber: transfer.order.number,
    transfer: {
      id: transfer.id,
      status: transfer.status,
      sourceBranchId: transfer.sourceBranchId,
      sourceBranchName: transfer.sourceBranch.name,
      destinationBranchId: transfer.destinationBranchId,
      destinationBranchName: transfer.destinationBranch.name,
      requestNote: transfer.requestNote,
      dispatchReference: transfer.dispatchReference,
      dispatchNote: transfer.dispatchNote,
      receiptNote: transfer.receiptNote,
      receivedByName: transfer.receivedByName,
      receiverIdentityRef: transfer.receiverIdentityRef,
      receiverSignatureRef: transfer.receiverSignatureRef,
      returnDispatchReference: transfer.returnDispatchReference,
      returnHandedToName: transfer.returnHandedToName,
      returnReceivedByName: transfer.returnReceivedByName,
      returnIdentityRef: transfer.returnIdentityRef,
      returnSignatureRef: transfer.returnSignatureRef,
      returnNote: transfer.returnNote,
      receiptDocuments: transfer.receiptDocuments,
    },
  }));

  return <MyWorkspace
    workspacePage={workspacePage}
    hasMoreWorkspacePages={hasMoreWorkspacePages}
    initialSearch={initialSearch}
    employeeId={employee.id}
    employeeBranchId={employee.branchId}
    employeeName={employee.user?.fullName ?? employee.fullName ?? employee.employeeNumber}
    employeePosition={employee.position}
    asOf={new Date().toISOString()}
    tasks={tasks}
    operationalTasks={operationalTaskRows.map((task) => ({
      id: task.id, title: task.title, description: task.description, type: task.type, status: task.status, priority: task.priority,
      dueAt: task.dueAt?.toISOString() ?? null, triggerReason: task.triggerReason, assignee: task.assignee?.user?.fullName ?? task.assignee?.fullName ?? null,
      activeSession: task.workSessions[0] ? { type: task.workSessions[0].sessionType, startedAt: task.workSessions[0].startedAt.toISOString() } : null,
      approvalRequired: task.approvalRequired, approvedAt: task.approvedAt?.toISOString() ?? null,
      invoice: task.type === "POS_PRODUCT_CATALOG_LINK" && readString(readRecord(task.context), "saleId")
        ? { id: readString(readRecord(task.context), "saleId"), number: readString(readRecord(task.context), "saleNumber") }
        : null,
      order: task.order ? { id: task.order.id, number: task.order.number, customer: task.order.customer.fullName, documents: task.order.workflowDocuments } : null,
      issue: task.relatedIssue ? { id: task.relatedIssue.id, number: task.relatedIssue.issueNumber, status: task.relatedIssue.status } : null,
    }))}
    operationalOrders={operationalOrders.map((order) => ({ id: order.id, number: order.number, status: order.status, isSuspended: order.isSuspended, customer: order.customer.fullName, branch: order.branch.name }))}
    incomingTransfers={incomingTransfers}
    branches={branches.map((branch) => ({
      id: branch.id,
      label: branch.name,
      isMainHub: branch.isMainHub,
      defaultTaxRate:
        typeof branch.taxSettings === "object" &&
        branch.taxSettings !== null &&
        !Array.isArray(branch.taxSettings) &&
        typeof (branch.taxSettings as { standardRate?: unknown }).standardRate === "number" &&
        Number.isFinite((branch.taxSettings as { standardRate: number }).standardRate)
          ? (branch.taxSettings as { standardRate: number }).standardRate
          : 0,
      paymentMethods: Array.isArray(branch.operationalConfig?.paymentMethods)
        ? branch.operationalConfig.paymentMethods.filter((method): method is string => typeof method === "string")
        : [],
    }))}
    transferBranches={transferBranchRows.map((branch) => ({ id: branch.id, label: branch.name }))}
    bankAccounts={bankAccounts.map((account) => ({
      id: account.id, branchId: account.branchId, name: account.name, accountLastFour: account.accountLastFour, currencyCode: account.currencyCode,
    }))}
    customers={customers.map((customer) => ({
      id: customer.id, label: customer.fullName, fullName: customer.fullName,
      customerNumber: customer.customerNumber, phone: customer.phone,
    }))}
    employees={employees.map((record) => ({ id: record.id, label: record.user?.fullName ?? record.fullName ?? record.employeeNumber, branchId: record.branchId }))}
    products={products.map((product) => ({
      id: product.id,
      sku: product.sku,
      name: product.name,
      price: product.retailPrice.toString(),
      purchaseCost: product.purchaseCost.toString(),
      taxRate: product.taxRate.toString(),
      productType: product.productType,
      lensSourcingType: product.lensSourcingType,
      inventoryTracked: product.inventoryTracked,
      inventory: product.inventory.map((balance) => ({
        branchId: balance.branchId, variantId: balance.variantId,
        availableQuantity: summarizeSaleableBatchStock(balance, balance.batches).availableQuantity,
      })),
      variants: product.variants.map((variant) => ({
        id: variant.id, sku: variant.sku, color: variant.color, size: variant.size,
        price: variant.retailPrice?.toString() ?? null, purchaseCost: variant.purchaseCost?.toString() ?? null,
        inventory: variant.inventory.map((balance) => ({
          branchId: balance.branchId,
          availableQuantity: summarizeSaleableBatchStock(balance, balance.batches).availableQuantity,
        })),
      })),
    }))}
    prescriptions={prescriptions}
    workflowTemplates={templates}
    suppliers={suppliers.map((supplier) => ({ id: supplier.id, label: supplier.name, currencyCode: supplier.currencyCode }))}
    labWorkstations={labWorkstations}
    lensRequirements={lensRequirements}
    unregisteredLensRequests={unregisteredLensRequests}
    baseCurrencyCode={organization?.baseCurrencyCode ?? "MAD"}
    canCreateOrders={canCreateOrders}
    lensFamilies={lensFamilyRows.map((family) => ({
      id: family.id,
      sku: family.sku,
      name: family.name,
      manufacturer: family.manufacturerOption?.name ?? family.manufacturer,
      supplierId: family.supplierId,
      lensSourcingType: family.lensSourcingType,
      retailPrice: family.retailPrice.toString(),
      taxRate: family.taxRate.toString(),
      processingFee: family.lensProcessingFee?.toString() ?? null,
      specifications: family.attributes.map((attribute) => ({
        key: attribute.key,
        value: attribute.masterData?.name ?? attribute.textValue ?? attribute.numberValue?.toString() ?? String(attribute.booleanValue ?? ""),
      })).filter((attribute) => attribute.value.length > 0),
    }))}
    lensPricingRules={lensPricingRules.map((rule) => ({
      category: rule.category, code: rule.code, label: rule.label,
      supplierId: rule.supplierId, productId: rule.productId, priority: rule.priority,
    }))}
    canEditPrescriptions={canCreatePrescriptions}
    canCreateCustomers={canCreateCustomers}
    canCreatePrescriptions={canCreatePrescriptions}
    canOverridePrices={canOverridePrices}
    canReassignAttribution={canReassignAttribution}
    hasMainHub={Boolean(mainHubBranch)}
    mainHubBranchId={mainHubBranch?.id ?? null}
    mainHubEmployees={mainHubBranch?.employees.map((record) => ({ id: record.id, label: record.user?.fullName ?? record.fullName ?? record.employeeNumber, branchId: record.branchId })) ?? []}
    canManageWorkflow={canManageWorkflow}
    userPermissions={[...user.permissions]}
    userRoles={user.roles}
    workspaceOnly={user.workspaceOnly}
    canViewPrescriptions={canViewPrescriptions}
    canManageInsuranceRequests={user.permissions.has("manage_insurance_requests")}
    canCreateInsuranceRequests={user.permissions.has("create_insurance_requests")}
    canProcureFrames={canManageWorkflow && canViewPurchasing && user.permissions.has("create_purchase_orders")}
    canReceiveFrames={canViewPurchasing && user.permissions.has("receive_goods")}
    canManageLabJobs={canCreateOrders && user.permissions.has("view_lab_jobs")}
    canQuoteLens={canViewLensDetails && user.permissions.has("create_purchase_orders")}
    canApproveLens={canViewLensDetails && (user.permissions.has("approve_purchase_orders") || canSkipPriceApproval(user))}
    canSkipPriceApproval={canSkipPriceApproval(user)}
    canReceiveLens={canViewLensDetails && user.permissions.has("receive_goods")}
    currentUserId={user.id}
  />;
}
