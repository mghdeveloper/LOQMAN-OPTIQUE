"use server";

import { randomBytes, randomUUID } from "node:crypto";
import { AppointmentStatus, BranchOnboardingStatus, CashMovementType, CustomerReturnStatus, InsuranceRequestStatus, JournalEntryStatus, OpticalOrderStatus, Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAnyPermission, requirePermission } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";
import { prescriptionAttachmentUrlSchema } from "@/lib/prescription-attachment";
import { areLensProcurementRequirementsFulfilled, customLensReceiptMismatches, matchLensAvailability, type LensMatchResult, type LensVariantCandidate, type PrescriptionEye } from "@/lib/lens-fulfillment";
import { reserveOrderInventory } from "@/lib/lens-reservations";
import { addLineToOpticalInvoice, cancelUnpaidOpticalInvoice, createOpticalOrderInvoice, priceOpticalInvoiceLines } from "@/lib/optical-invoice";
import { decrementInventoryWithBatches } from "@/lib/inventory-batches";
import { hasPassedLaboratoryQualityCheck, type LaboratoryQualityCheck } from "@/lib/laboratory-qc";
import { canUpdateInsuranceRequestStatus } from "@/lib/insurance-request-workflow";
import { recordAutomaticInsuranceTax } from "@/lib/insurance-tax";
import { ALL_WORKFLOW_STAGE_CODES, OPTICAL_WORKFLOW_STAGE_CODES, canClaimOpticalWorkflowStage, canTransitionOpticalIssue, createHubSpokeWorkflowStages, createOpticalWorkflowStages, getOpticalWorkflowStagePolicy, isHubSpokeOrder, isOpticalOrderFullyPaid, isOpticalOrderReadyForHandover, isWorkflowStageUnlocked } from "@/lib/optical-workflow";
import { canActOnOpticalWorkflowStage, employeeAssignedWorkflowStageWhere, findAccessibleOpticalWorkflowStage } from "@/lib/optical-workflow-access";
import { canOverrideOrderPrice, canPerformWorkflowStageByPermission, canUserWorkCrossBranchAtHub, STAGE_CODE_TO_PERMISSION, WORKFLOW_STEP_PERMISSIONS } from "@/lib/optical-workflow-permissions";
import { recordInvoicePaymentAction } from "@/app/invoice-actions";
import { calculateLensOrderPrice } from "@/lib/lens-pricing";

const scopedBranch = (user: Awaited<ReturnType<typeof requirePermission>>, branchId: string) => ({
  id: branchId,
  organizationId: user.organizationId,
  status: "ACTIVE" as const,
  onboardingStatus: BranchOnboardingStatus.ACTIVE,
  ...(user.scopeAllBranches ? {} : { userAccess: { some: { userId: user.id } } }),
});

const scopedCustomer = (user: Awaited<ReturnType<typeof requirePermission>>, customerId: string) => ({
  id: customerId,
  organizationId: user.organizationId,
  ...(!user.scopeAllBranches ? { OR: [
    { registeredBranchId: { in: user.branchIds } },
    { sales: { some: { branchId: { in: user.branchIds } } } },
    { opticalOrders: { some: { branchId: { in: user.branchIds } } } },
    { appointments: { some: { branchId: { in: user.branchIds } } } },
    { returns: { some: { branchId: { in: user.branchIds } } } },
    { insuranceRequests: { some: { branchId: { in: user.branchIds } } } },
    { prescriptions: { some: { branchId: { in: user.branchIds } } } },
  ] } : {}),
});

type WorkspaceAccessReader = Pick<Prisma.TransactionClient, "employee" | "opticalOrderWorkflowStage">;
type ActionUser = Awaited<ReturnType<typeof requirePermission>>;

function isOpticalWorkflowSupervisor(user: ActionUser) {
  return user.permissions.has("manage_employees")
    || user.roles.some((role) => ["Super Administrator", "Company Administrator", "Global Operations Manager", "Regional Manager", "Branch Manager", "Sales Manager"].includes(role));
}

async function hasWorkspaceOrderAssignment(
  reader: WorkspaceAccessReader,
  user: ActionUser,
  orderId: string,
  options: { stageId?: string; stageCodes?: string[] } = {},
) {
  if (!user.workspaceOnly) return true;
  const employee = await reader.employee.findFirst({
    where: { userId: user.id, status: "ACTIVE", branch: { organizationId: user.organizationId } },
    select: { id: true },
  });
  if (!employee) return false;
  return Boolean(await reader.opticalOrderWorkflowStage.findFirst({
    where: employeeAssignedWorkflowStageWhere({
      orderId,
      employeeId: employee.id,
      ...options,
    }),
    select: { id: true },
  }));
}

const isPrescriptionExpired = (expiresAt: Date | null) =>
  expiresAt !== null && expiresAt < new Date(new Date().toISOString().slice(0, 10));

function jsonRecord(value: Prisma.JsonValue | null | undefined): Prisma.JsonObject | null {
  return value !== null && value !== undefined && typeof value === "object" && !Array.isArray(value) ? value : null;
}

function storedLaboratoryQualityCheck(value: Prisma.JsonValue | null | undefined): LaboratoryQualityCheck | null {
  const record = jsonRecord(value);
  if (!record) return null;
  const keys = ["prescriptionVerified", "rightLeftVerified", "markingsVerified", "edgingAndFitVerified", "opticalQualityPassed", "physicalQualityPassed"] as const;
  if (keys.some((key) => typeof record[key] !== "boolean")) return null;
  return {
    prescriptionVerified: record.prescriptionVerified === true,
    rightLeftVerified: record.rightLeftVerified === true,
    markingsVerified: record.markingsVerified === true,
    edgingAndFitVerified: record.edgingAndFitVerified === true,
    opticalQualityPassed: record.opticalQualityPassed === true,
    physicalQualityPassed: record.physicalQualityPassed === true,
    notes: typeof record.notes === "string" ? record.notes : "",
  };
}

function jsonNumber(record: Prisma.JsonObject | null, key: string): number | null {
  const value = record?.[key];
  if (typeof value !== "string" && typeof value !== "number") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export async function createCustomerForPosAction(input: { branchId: string; fullName: string; phone: string; email: string }) {
  const user = await requireAnyPermission(["create_sales", "create_customers", "workflow_step_intake"]);
  const parsed = z.object({
    branchId: z.uuid(),
    fullName: z.string().trim().min(2).max(120),
    phone: z.string().trim().min(5).max(32),
    email: z.union([z.email().max(254), z.literal("")]),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the customer details." };
  const prisma = getPrisma();
  const branch = await prisma.branch.findFirst({ where: scopedBranch(user, parsed.data.branchId), select: { id: true } });
  if (!branch) return { error: "Select a branch within your access." };
  const employee = await prisma.employee.findFirst({ where: { userId: user.id, branchId: branch.id, status: "ACTIVE" }, select: { id: true } });
  const customer = await prisma.$transaction(async (tx) => {
    const created = await tx.customer.create({
      data: {
        organizationId: user.organizationId,
        customerNumber: `CUS-${Date.now()}-${randomBytes(3).toString("hex").toUpperCase()}`,
        fullName: parsed.data.fullName,
        phone: parsed.data.phone,
        email: parsed.data.email || null,
        registeredBranchId: branch.id,
        assignedEmployeeId: employee?.id ?? null,
        createdById: user.id,
      },
      select: { id: true, customerNumber: true, fullName: true },
    });
    await writeCustomerEvent(tx, { organizationId: user.organizationId, customerId: created.id, branchId: branch.id, actorId: user.id, type: "REGISTERED", title: "Customer registered at point of sale" });
    await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "customer.created_at_pos", entity: "Customer", entityId: created.id, branchId: branch.id } });
    return created;
  });
  revalidatePath("/customers");
  revalidatePath("/my-workspace");
  return { success: `${customer.fullName} added.`, customer };
}

async function writeCustomerEvent(
  tx: Prisma.TransactionClient,
  input: { organizationId: string; customerId: string; branchId?: string | null; actorId: string; type: string; title: string; description?: string | null },
) {
  return tx.customerTimelineEvent.create({
    data: {
      organizationId: input.organizationId,
      customerId: input.customerId,
      branchId: input.branchId ?? null,
      actorId: input.actorId,
      type: input.type,
      title: input.title,
      description: input.description ?? null,
    },
  });
}

function prescriptionEye(value: Prisma.JsonValue): PrescriptionEye | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const field = (key: string) => {
    const item = value[key];
    return typeof item === "string" || typeof item === "number" ? String(item) : "";
  };
  const sph = field("sph");
  const cyl = field("cyl");
  if (!/^-?\d+(?:\.\d{1,2})?$/.test(sph) || !/^-?\d+(?:\.\d{1,2})?$/.test(cyl)) return null;
  const axis = field("axis");
  if ((axis && (!/^\d{1,3}$/.test(axis) || Number(axis) > 180)) || (Number(cyl) !== 0 && !axis)) return null;
  const add = field("add");
  if (add && !/^\d+(?:\.\d{1,2})?$/.test(add)) return null;
  return {
    sph,
    cyl,
    ...(axis ? { axis } : {}),
    ...(add ? { add } : {}),
  };
}

async function findLensAvailability(
  tx: Pick<Prisma.TransactionClient, "product">,
  input: { organizationId: string; branchId: string; productId: string; right: PrescriptionEye; left: PrescriptionEye; minimumDiameter: string },
): Promise<{ match: LensMatchResult; family: { id: string; sku: string; name: string; lensSourcingType: string | null; supplierId: string | null; supplierName: string | null; supplierLeadTimeDays: number | null; processingFee: string | null; processingCost: string | null; retailPrice: string; purchaseCost: string; manufacturer: string | null; specifications: { key: string; value: string }[] } } | null> {
  const family = await tx.product.findFirst({
    where: { id: input.productId, organizationId: input.organizationId, productType: "OPHTHALMIC_LENS", status: "ACTIVE" },
    include: {
      manufacturerOption: { select: { name: true, isActive: true } },
      supplier: { select: { id: true, name: true, status: true, leadTimeDays: true } },
      attributes: { include: { masterData: { select: { name: true } } } },
      variants: {
        where: { status: "ACTIVE" },
        include: {
          inventory: {
            where: { branchId: input.branchId, warehouse: { status: "ACTIVE" } },
            include: { batches: { where: { status: "ACTIVE", quantityRemaining: { gt: 0 } }, select: { expiryDate: true, quantityRemaining: true } } },
          },
        },
      },
    },
  });
  if (!family || (family.manufacturerMasterDataId && !family.manufacturerOption?.isActive)) return null;
  const ranges: Record<string, string | undefined> = {};
  const specifications = family.attributes.map((attribute) => {
    const value = attribute.masterData?.name ?? attribute.textValue ?? attribute.numberValue?.toString() ?? (attribute.booleanValue === null ? "" : String(attribute.booleanValue));
    if (["sphMin", "sphMax", "cylMin", "cylMax", "addMin", "addMax", "diameterMin", "diameterMax"].includes(attribute.key)) ranges[attribute.key] = value;
    return { key: attribute.key, value };
  }).filter((attribute) => attribute.value !== "");
  const variants: LensVariantCandidate[] = family.variants.map((variant) => {
    const available = variant.inventory.reduce((sum, balance) => {
      const tracked = balance.batches.reduce((quantity, batch) => quantity + batch.quantityRemaining, 0);
      const saleable = Math.max(0, balance.onHand - tracked) + balance.batches
        .filter((batch) => !batch.expiryDate || batch.expiryDate > new Date(new Date().toISOString().slice(0, 10)))
        .reduce((quantity, batch) => quantity + batch.quantityRemaining, 0);
      return sum + Math.max(0, Math.min(balance.onHand - balance.reserved, saleable - balance.reserved));
    }, 0);
    return {
      id: variant.id,
      sku: variant.sku,
      lensEyeSide: variant.lensEyeSide,
      stockUnit: variant.stockUnit,
      sph: variant.sph?.toString() ?? null,
      cyl: variant.cyl?.toString() ?? null,
      axis: variant.axis,
      addPower: variant.addPower?.toString() ?? null,
      diameter: variant.diameter?.toString() ?? null,
      rightSph: variant.rightSph?.toString() ?? null,
      rightCyl: variant.rightCyl?.toString() ?? null,
      rightAxis: variant.rightAxis,
      rightAddPower: variant.rightAddPower?.toString() ?? null,
      leftSph: variant.leftSph?.toString() ?? null,
      leftCyl: variant.leftCyl?.toString() ?? null,
      leftAxis: variant.leftAxis,
      leftAddPower: variant.leftAddPower?.toString() ?? null,
      available,
      retailPrice: variant.retailPrice?.toString() ?? null,
      purchaseCost: variant.purchaseCost?.toString() ?? null,
    };
  });
  return {
    family: {
      id: family.id,
      sku: family.sku,
      name: family.name,
      lensSourcingType: family.lensSourcingType,
      supplierId: family.supplier?.status === "ACTIVE" ? family.supplier.id : null,
      supplierName: family.supplier?.status === "ACTIVE" ? family.supplier.name : null,
      supplierLeadTimeDays: family.supplier?.status === "ACTIVE" ? family.supplier.leadTimeDays : null,
      processingFee: family.lensProcessingFee?.toString() ?? null,
      processingCost: family.lensProcessingCost?.toString() ?? null,
      retailPrice: family.retailPrice.toString(),
      purchaseCost: family.purchaseCost.toString(),
      manufacturer: family.manufacturerOption?.name ?? family.manufacturer,
      specifications,
    },
    match: matchLensAvailability({
      source: family.lensSourcingType,
      variants,
      right: input.right,
      left: input.left,
      ranges,
      minimumDiameter: input.minimumDiameter,
      supplierAvailable: family.supplier?.status === "ACTIVE",
      manufacturingEnabled: family.lensSourcingType === "CUSTOM_MADE" && Boolean(family.supplier?.status === "ACTIVE" && family.manufacturerOption?.isActive),
      expectedLeadTimeDays: family.supplier?.leadTimeDays ?? null,
    }),
  };
}

export async function checkLensAvailabilityAction(input: { branchId: string; prescriptionId: string; productId: string; minimumDiameter: string }) {
  const user = await requirePermission("create_sales");
  await requirePermission("view_prescriptions");
  if (user.workspaceOnly) return { error: "Use the assigned My Workspace steps for optical order work." };
  const parsed = z.object({
    branchId: z.uuid(),
    prescriptionId: z.uuid(),
    productId: z.uuid(),
    minimumDiameter: z.string().regex(/^\d+(?:\.\d{1,2})?$/).refine((value) => Number(value) > 0),
  }).safeParse(input);
  if (!parsed.success) return { error: "Select a branch, prescription, and lens family." };
  const prisma = getPrisma();
  const [branch, prescription] = await Promise.all([
    prisma.branch.findFirst({ where: scopedBranch(user, parsed.data.branchId), select: { id: true } }),
    prisma.customerPrescription.findFirst({
      where: { id: parsed.data.prescriptionId, status: "ACTIVE", customer: { organizationId: user.organizationId } },
      select: { id: true, customerId: true, branchId: true, od: true, os: true, expiresAt: true },
    }),
  ]);
  if (!branch) return { error: "Select an active branch within your access." };
  if (!prescription) return { error: "Prescription not found in your organization." };
  if (isPrescriptionExpired(prescription.expiresAt)) return { error: "Select a current, unexpired prescription for lens matching." };
  if (prescription.branchId && !user.scopeAllBranches && !user.branchIds.includes(prescription.branchId)) return { error: "You do not have access to this prescription's branch." };
  const customer = await prisma.customer.findFirst({ where: scopedCustomer(user, prescription.customerId), select: { id: true } });
  if (!customer) return { error: "You do not have access to this customer's prescription." };
  const right = prescriptionEye(prescription.od);
  const left = prescriptionEye(prescription.os);
  if (!right || !left) return { error: "Record valid SPH and CYL values (enter 0 when absent) and AXIS for each eye with non-zero CYL before matching." };
  const result = await findLensAvailability(prisma, { organizationId: user.organizationId, branchId: branch.id, productId: parsed.data.productId, right, left, minimumDiameter: parsed.data.minimumDiameter });
  if (!result) return { error: "Select an active ophthalmic lens family." };
  await prisma.prescriptionAccessLog.create({ data: { prescriptionId: prescription.id, actorId: user.id, action: "LENS_AVAILABILITY_CHECKED" } });
  return { availability: result.match, family: result.family };
}

async function releaseOrderReservations(tx: Prisma.TransactionClient, opticalOrderId: string) {
  const [lensReservations, stockReservations] = await Promise.all([
    tx.lensReservation.findMany({ where: { opticalOrderId, status: "RESERVED" }, include: { inventoryBalance: { select: { id: true, version: true, reserved: true } } } }),
    tx.opticalOrderStockReservation.findMany({ where: { opticalOrderId, status: "RESERVED" }, include: { inventoryBalance: { select: { id: true, version: true, reserved: true } } } }),
  ]);
  for (const reservation of [...lensReservations, ...stockReservations]) {
    const changedBalance = await tx.inventoryBalance.updateMany({
      where: { id: reservation.inventoryBalance.id, version: reservation.inventoryBalance.version, reserved: { gte: reservation.quantity } },
      data: { reserved: { decrement: reservation.quantity }, version: { increment: 1 } },
    });
    if (changedBalance.count !== 1) throw new Error("Stock reservations changed concurrently. Refresh and retry.");
    if ("eye" in reservation) {
      await tx.lensReservation.update({ where: { id: reservation.id }, data: { status: "RELEASED", releasedAt: new Date() } });
    } else {
      await tx.opticalOrderStockReservation.update({ where: { id: reservation.id }, data: { status: "RELEASED", releasedAt: new Date() } });
    }
  }
}

async function consumeOrderReservations(tx: Prisma.TransactionClient, input: { opticalOrderId: string; orderNumber: string; actorId: string }) {
  const [lensReservations, stockReservations] = await Promise.all([
    tx.lensReservation.findMany({ where: { opticalOrderId: input.opticalOrderId, status: "RESERVED" }, include: { inventoryBalance: { select: { id: true, onHand: true, reserved: true, version: true, currentCost: true } } } }),
    tx.opticalOrderStockReservation.findMany({ where: { opticalOrderId: input.opticalOrderId, status: "RESERVED" }, include: { inventoryBalance: { select: { id: true, onHand: true, reserved: true, version: true, currentCost: true } } } }),
  ]);
  let totalConsumedCost = new Prisma.Decimal(0);
  for (const reservation of [...lensReservations, ...stockReservations]) {
    const balance = reservation.inventoryBalance;
    const releasedFromReservation = await tx.inventoryBalance.updateMany({
      where: { id: balance.id, version: balance.version, reserved: { gte: reservation.quantity }, onHand: { gte: reservation.quantity } },
      data: { reserved: { decrement: reservation.quantity }, version: { increment: 1 } },
    });
    if (releasedFromReservation.count !== 1) throw new Error("Reserved stock changed before laboratory consumption. Refresh and retry.");
    const currentBalance = await tx.inventoryBalance.findUnique({
      where: { id: balance.id },
      select: { id: true, onHand: true, reserved: true, version: true, currentCost: true },
    });
    if (!currentBalance) throw new Error("Reserved inventory balance no longer exists.");
    const allocations = await decrementInventoryWithBatches(tx, {
      balance: currentBalance,
      quantity: reservation.quantity,
      type: "SALE",
      reason: `Optical order ${input.orderNumber} laboratory consumption`,
      reference: input.orderNumber,
      actorId: input.actorId,
    });
    const batchQuantity = allocations.reduce((sum, allocation) => sum + allocation.quantity, 0);
    const consumedCost = allocations.reduce((sum, allocation) => sum.plus(allocation.unitCost.mul(allocation.quantity)), new Prisma.Decimal(0))
      .plus(reservation.unitCostSnapshot.mul(reservation.quantity - batchQuantity)).toDecimalPlaces(2);
    totalConsumedCost = totalConsumedCost.plus(consumedCost);
    if ("eye" in reservation) {
      await tx.lensReservation.update({ where: { id: reservation.id }, data: { status: "CONSUMED", consumedAt: new Date(), consumedCost } });
    } else {
      await tx.opticalOrderStockReservation.update({ where: { id: reservation.id }, data: { status: "CONSUMED", consumedAt: new Date(), consumedCost } });
    }
  }
  if (totalConsumedCost.greaterThan(0)) {
    const order = await tx.opticalOrder.findUnique({
      where: { id: input.opticalOrderId },
      select: { organizationId: true, branchId: true, saleId: true },
    });
    const sale = order?.saleId
      ? await tx.sale.findUnique({ where: { id: order.saleId }, select: { id: true, number: true } })
      : null;
    if (order && sale) {
      const now = new Date();
      const period = await tx.fiscalPeriod.findFirst({
        where: { organizationId: order.organizationId, status: "OPEN", startsAt: { lte: now }, endsAt: { gte: now } },
        select: { id: true },
      });
      if (!period) throw new Error("An open fiscal period is required to post optical order inventory cost.");
      const accounts = await tx.account.findMany({
        where: { organizationId: order.organizationId, code: { in: ["1200", "5000"] }, isActive: true },
        select: { id: true, code: true },
      });
      const accountByCode = new Map(accounts.map((account) => [account.code, account.id]));
      if (!accountByCode.has("1200") || !accountByCode.has("5000")) {
        throw new Error("Configure the inventory and cost-of-goods accounts before laboratory stock consumption.");
      }
      await tx.sale.update({
        where: { id: sale.id },
        data: { costAmount: { increment: totalConsumedCost.toDecimalPlaces(2) } },
      });
      await tx.journalEntry.create({
        data: {
          organizationId: order.organizationId,
          branchId: order.branchId,
          periodId: period.id,
          createdById: input.actorId,
          postedById: input.actorId,
          number: `JE-COGS-${sale.number}`,
          entryDate: now,
          description: `Optical order ${input.orderNumber} inventory consumption`,
          status: JournalEntryStatus.POSTED,
          sourceType: "SALE_COGS",
          sourceId: sale.id,
          postedAt: now,
          lines: {
            create: [
              { accountId: accountByCode.get("5000")!, debit: totalConsumedCost, credit: new Prisma.Decimal(0) },
              { accountId: accountByCode.get("1200")!, debit: new Prisma.Decimal(0), credit: totalConsumedCost },
            ],
          },
        },
      });
    }
  }
}

export async function createPrescriptionLensOrderAction(input: {
  idempotencyKey: string;
  branchId: string;
  customerId: string;
  prescriptionId: string;
  lensFamilyId: string;
  pricingCharacteristics: { baseTypeCode: string; materialCode: string; indexCode: string; tintCode: string; coatingCodes: string[]; customOptionCodes: string[]; fittingFeeCode: string };
  frameProductId: string;
  frameVariantId: string;
  frameMeasurements: string;
  fittingMeasurements: string;
  minimumDiameter: string;
  professionalReviewConfirmed: boolean;
  deposit: string;
  depositMethod: string;
  depositBankAccountId?: string;
  notes: string;
}) {
  const user = await requirePermission("create_sales");
  await requirePermission("view_prescriptions");
  if (user.workspaceOnly) return { error: "Use the optical order form in My Workspace to create an order." };
  const parsed = z.object({
    idempotencyKey: z.uuid(),
    branchId: z.uuid(),
    customerId: z.uuid(),
    prescriptionId: z.uuid(),
    lensFamilyId: z.uuid(),
    pricingCharacteristics: z.object({ baseTypeCode: z.string().trim().max(60), materialCode: z.string().trim().max(60), indexCode: z.string().trim().max(60), tintCode: z.string().trim().max(60), coatingCodes: z.array(z.string().trim().max(60)).max(20), customOptionCodes: z.array(z.string().trim().max(60)).max(20), fittingFeeCode: z.string().trim().max(60) }),
    frameProductId: z.union([z.uuid(), z.literal("")]),
    frameVariantId: z.union([z.uuid(), z.literal("")]),
    frameMeasurements: z.string().trim().max(800),
    fittingMeasurements: z.string().trim().max(800),
    minimumDiameter: z.string().regex(/^\d+(?:\.\d{1,2})?$/).refine((value) => Number(value) > 0),
    professionalReviewConfirmed: z.boolean(),
    deposit: z.string().regex(/^\d+(?:\.\d{1,2})?$/),
    depositMethod: z.enum(["CASH", "CARD", "BANK_TRANSFER", "DIGITAL"]),
    depositBankAccountId: z.union([z.uuid(), z.literal("")]).optional(),
    notes: z.string().trim().max(1000),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the optical lens order details." };
  if (!parsed.data.professionalReviewConfirmed) return { error: "A qualified optical professional must review and confirm the prescription before ordering lenses." };
  if (parsed.data.frameVariantId && !parsed.data.frameProductId) return { error: "Select a frame product before selecting its variant." };
  const prisma = getPrisma();
  const existing = await prisma.opticalOrder.findUnique({ where: { lensOrderRequestKey: parsed.data.idempotencyKey }, select: { id: true, number: true, organizationId: true } });
  if (existing) {
    if (existing.organizationId !== user.organizationId) return { error: "This optical order request key is unavailable." };
    return { success: `Optical order ${existing.number} was already created.`, orderId: existing.id, orderNumber: existing.number };
  }
  const number = `ORD-${new Date().getFullYear()}-${randomBytes(4).toString("hex").toUpperCase()}`;
  const jobNumber = `LAB-${new Date().getFullYear()}-${randomBytes(4).toString("hex").toUpperCase()}`;
  try {
    const result = await prisma.$transaction(async (tx) => {
      const branch = await tx.branch.findFirst({
        where: scopedBranch(user, parsed.data.branchId),
        select: { id: true, operationalConfig: { select: { paymentMethods: true } } },
      });
      const customer = await tx.customer.findFirst({ where: { ...scopedCustomer(user, parsed.data.customerId), status: "ACTIVE" }, select: { id: true, fullName: true } });
      if (!branch || !customer) throw new Error("Select an active customer and operational branch within your access.");
      const configuredMethods = Array.isArray(branch.operationalConfig?.paymentMethods)
        ? branch.operationalConfig.paymentMethods.filter((method): method is string => typeof method === "string")
        : [];
      const allowedMethods = configuredMethods.length ? configuredMethods : ["CASH", "CARD", "BANK_TRANSFER", "DIGITAL"];
      if (Number(parsed.data.deposit) > 0 && !allowedMethods.includes(parsed.data.depositMethod)) throw new Error("Select a payment method enabled for this branch.");
      const prescription = await tx.customerPrescription.findFirst({
        where: { id: parsed.data.prescriptionId, customerId: customer.id, status: "ACTIVE", customer: { organizationId: user.organizationId } },
        select: { id: true, branchId: true, od: true, os: true, pd: true, date: true, expiresAt: true },
      });
      if (!prescription) throw new Error("Select an active prescription belonging to this customer.");
      if (prescription.branchId && !user.scopeAllBranches && !user.branchIds.includes(prescription.branchId)) throw new Error("You do not have access to this prescription's branch.");
      if (isPrescriptionExpired(prescription.expiresAt)) throw new Error("This prescription has expired and cannot be used for a lens order.");
      const right = prescriptionEye(prescription.od);
      const left = prescriptionEye(prescription.os);
      if (!right || !left) throw new Error("Record valid SPH and CYL values (enter 0 when absent) and AXIS for each eye with non-zero CYL before ordering lenses.");
      const lensMatch = await findLensAvailability(tx, {
        organizationId: user.organizationId,
        branchId: branch.id,
        productId: parsed.data.lensFamilyId,
        right,
        left,
        minimumDiameter: parsed.data.minimumDiameter,
      });
      if (!lensMatch) throw new Error("Select an active lens family with an available manufacturer.");
      if (!lensMatch.match.fulfillment) throw new Error(`LENS_MATCH:${lensMatch.match.status}`);

      const familyRecord = await tx.product.findFirst({
        where: { id: lensMatch.family.id, organizationId: user.organizationId },
        select: { id: true, retailPrice: true, purchaseCost: true, taxRate: true, supplierId: true, lensProcessingFee: true, lensProcessingCost: true },
      });
      if (!familyRecord) throw new Error("Selected lens family is no longer available.");
      let madeToOrderPricing: ReturnType<typeof calculateLensOrderPrice> = { ok: false, error: "Not a made on demand lens.", missingCategory: "BASE_TYPE" };
      let madeToOrderCharacteristicLabels: Record<string, string | string[] | null> = {};
      if (lensMatch.match.fulfillment === "CUSTOM_MADE") {
        const pricingRules = await tx.lensPricingRule.findMany({ where: { organizationId: user.organizationId, isActive: true } });
        const ruleLabel = (category: string, code: string) => {
          const candidates = pricingRules.filter((rule) => rule.category === category && rule.code === code
            && (!rule.productId || rule.productId === lensMatch.family.id)
            && (!rule.supplierId || rule.supplierId === lensMatch.family.supplierId))
            .sort((a, b) => Number(Boolean(b.productId)) - Number(Boolean(a.productId))
              || Number(Boolean(b.supplierId)) - Number(Boolean(a.supplierId))
              || b.priority - a.priority);
          return candidates[0]?.label ?? code;
        };
        madeToOrderPricing = calculateLensOrderPrice({
          rules: pricingRules.map((rule) => ({ ...rule })),
          right: { sph: right.sph, cyl: right.cyl, axis: right.axis, add: right.add },
          left: { sph: left.sph, cyl: left.cyl, axis: left.axis, add: left.add },
          selection: {
            baseTypeCode: parsed.data.pricingCharacteristics.baseTypeCode,
            materialCode: parsed.data.pricingCharacteristics.materialCode || null,
            indexCode: parsed.data.pricingCharacteristics.indexCode || null,
            tintCode: parsed.data.pricingCharacteristics.tintCode || null,
            coatingCodes: parsed.data.pricingCharacteristics.coatingCodes,
            customOptionCodes: parsed.data.pricingCharacteristics.customOptionCodes,
            fittingFeeCode: parsed.data.pricingCharacteristics.fittingFeeCode || null,
            supplierId: lensMatch.family.supplierId,
            productId: lensMatch.family.id,
            taxRate: familyRecord.taxRate,
          },
        });
        if (!madeToOrderPricing.ok) throw new Error(madeToOrderPricing.error);
        madeToOrderCharacteristicLabels = {
          baseType: ruleLabel("BASE_TYPE", parsed.data.pricingCharacteristics.baseTypeCode),
          material: parsed.data.pricingCharacteristics.materialCode ? ruleLabel("MATERIAL", parsed.data.pricingCharacteristics.materialCode) : null,
          index: parsed.data.pricingCharacteristics.indexCode ? ruleLabel("INDEX", parsed.data.pricingCharacteristics.indexCode) : null,
          tint: parsed.data.pricingCharacteristics.tintCode ? ruleLabel("TINT", parsed.data.pricingCharacteristics.tintCode) : null,
          coatings: parsed.data.pricingCharacteristics.coatingCodes.map((code) => ruleLabel("COATING", code)),
          additionalOptions: parsed.data.pricingCharacteristics.customOptionCodes.map((code) => ruleLabel("CUSTOM_OPTION", code)),
          fittingFee: parsed.data.pricingCharacteristics.fittingFeeCode ? ruleLabel("FITTING_FEE", parsed.data.pricingCharacteristics.fittingFeeCode) : null,
        };
      }
      const frame = parsed.data.frameProductId
        ? await tx.product.findFirst({
          where: { id: parsed.data.frameProductId, organizationId: user.organizationId, status: "ACTIVE", productType: { in: ["OPTICAL_FRAME", "SUNGLASSES"] }, inventoryTracked: true },
          select: { id: true, sku: true, name: true, retailPrice: true, purchaseCost: true, taxRate: true, variants: { where: { status: "ACTIVE" }, select: { id: true, sku: true, retailPrice: true, purchaseCost: true } } },
        })
        : null;
      if (parsed.data.frameProductId && !frame) throw new Error("Choose an active, stock-tracked frame in this organization.");
      const frameVariant = parsed.data.frameVariantId ? frame?.variants.find((variant) => variant.id === parsed.data.frameVariantId) : null;
      if (parsed.data.frameVariantId && !frameVariant) throw new Error("The selected frame variant does not belong to that frame.");
      if (frame && frame.variants.length && !frameVariant) throw new Error("Choose a specific frame variant before reserving frame stock.");

      const lensLines = lensMatch.match.fulfillment === "CUSTOM_MADE" && madeToOrderPricing.ok
        ? [...([
            { eye: "RIGHT" as const, price: madeToOrderPricing.breakdown.right.selling, cost: madeToOrderPricing.breakdown.right.cost },
            { eye: "LEFT" as const, price: madeToOrderPricing.breakdown.left.selling, cost: madeToOrderPricing.breakdown.left.cost },
          ]).map(({ eye, price, cost }) => ({
            productId: familyRecord.id,
            variantId: null,
            description: `${lensMatch.family.name} · ${eye === "RIGHT" ? "right eye (OD)" : "left eye (OS)"} · made on demand`,
            sku: null,
            quantity: 1,
            unitPrice: new Prisma.Decimal(price),
            unitCost: new Prisma.Decimal(cost),
            taxRate: familyRecord.taxRate,
            eye,
          })), ...(madeToOrderPricing.breakdown.sharedLines.length ? [{
            productId: familyRecord.id,
            variantId: null,
            description: `${lensMatch.family.name} · shared pair characteristics and options · made on demand`,
            sku: null,
            quantity: 1,
            unitPrice: new Prisma.Decimal(madeToOrderPricing.breakdown.sharedLines.reduce((sum, line) => sum.plus(line.selling), new Prisma.Decimal(0))),
            unitCost: new Prisma.Decimal(madeToOrderPricing.breakdown.sharedLines.reduce((sum, line) => sum.plus(line.cost), new Prisma.Decimal(0))),
            taxRate: familyRecord.taxRate,
            eye: "PAIR" as const,
          }] : [])]
        : lensMatch.match.options.length
        ? lensMatch.match.options.map((option) => ({
          productId: familyRecord.id,
          variantId: option.variantId,
          description: `${lensMatch.family.name} · ${option.eye === "PAIR" ? "individually specified OD/OS pair" : option.eye === "RIGHT" ? "right eye (OD)" : "left eye (OS)"} · ${option.sku}`,
          sku: option.sku,
          quantity: option.quantity,
          unitPrice: new Prisma.Decimal(option.unitPrice || familyRecord.retailPrice.toString()),
          unitCost: new Prisma.Decimal(option.unitCost || familyRecord.purchaseCost.toString()),
          taxRate: familyRecord.taxRate,
          eye: option.eye,
        }))
        : (["RIGHT", "LEFT"] as const).map((eye) => ({
          productId: familyRecord.id,
          variantId: null,
          description: `${lensMatch.family.name} · ${eye === "RIGHT" ? "right eye (OD)" : "left eye (OS)"} · custom manufacture`,
          sku: null,
          quantity: 1,
          unitPrice: familyRecord.retailPrice,
          unitCost: familyRecord.purchaseCost,
          taxRate: familyRecord.taxRate,
          eye,
        }));
      const processingFee = lensMatch.match.fulfillment === "FINISHED_STOCK" || lensMatch.match.fulfillment === "CUSTOM_MADE"
        ? new Prisma.Decimal(0)
        : new Prisma.Decimal(lensMatch.family.processingFee ?? "0");
      const processingCost = lensMatch.match.fulfillment === "FINISHED_STOCK" || lensMatch.match.fulfillment === "CUSTOM_MADE"
        ? new Prisma.Decimal(0)
        : new Prisma.Decimal(lensMatch.family.processingCost ?? "0");
      const items = [
        ...(frame && frameVariant ? [{
          productId: frame.id,
          variantId: frameVariant.id,
          description: `${frameVariant.sku} · ${frame.name}`,
          sku: frameVariant.sku,
          quantity: 1,
          unitPrice: frameVariant.retailPrice ?? frame.retailPrice,
          taxRate: frame.taxRate,
          unitCostSnapshot: frameVariant.purchaseCost ?? frame.purchaseCost,
          costSnapshot: frameVariant.purchaseCost ?? frame.purchaseCost,
        }] : frame ? [{
          productId: frame.id,
          variantId: null,
          description: `${frame.sku} · ${frame.name}`,
          sku: frame.sku,
          quantity: 1,
          unitPrice: frame.retailPrice,
          taxRate: frame.taxRate,
          unitCostSnapshot: frame.purchaseCost,
          costSnapshot: frame.purchaseCost,
        }] : []),
        ...lensLines.map((line) => ({
          productId: line.productId,
          variantId: line.variantId,
          description: line.description,
          sku: line.sku,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          taxRate: line.taxRate,
          unitCostSnapshot: line.unitCost,
          costSnapshot: line.unitCost.mul(line.quantity),
        })),
        ...(processingFee.greaterThan(0) ? [{
          productId: null,
          variantId: null,
          description: "Lens laboratory processing and fitting",
          sku: null,
          quantity: 1,
          unitPrice: processingFee,
          taxRate: familyRecord.taxRate,
          unitCostSnapshot: processingCost,
          costSnapshot: processingCost,
        }] : []),
      ];
      const invoice = priceOpticalInvoiceLines(items.map((item) => ({
        productId: item.productId,
        variantId: item.variantId,
        description: item.description,
        sku: item.sku,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        taxRate: item.taxRate,
        unitCostSnapshot: item.unitCostSnapshot,
      })));
      const total = invoice.total;
      const deposit = new Prisma.Decimal(parsed.data.deposit).toDecimalPlaces(2);
      if (deposit.greaterThan(total)) throw new Error("Deposit cannot exceed the optical order total.");
      const configuredLeadDays = lensMatch.match.fulfillment === "CUSTOM_MADE" ? lensMatch.family.supplierLeadTimeDays : null;
      const expectedAt = configuredLeadDays === null ? null : new Date(Date.now() + configuredLeadDays * 86400000);
      const orderStatus = lensMatch.match.fulfillment === "CUSTOM_MADE" ? OpticalOrderStatus.WAITING_FOR_LENSES : OpticalOrderStatus.IN_LABORATORY;
      const workflowTemplate = await tx.opticalWorkflowTemplate.findFirst({
        where: { organizationId: user.organizationId, isActive: true, isDefault: true, OR: [{ branchId: branch.id }, { branchId: null }] },
        orderBy: { branchId: "desc" },
      });
      const details: Prisma.InputJsonValue = {
        source: lensMatch.match.fulfillment,
        right,
        left,
        family: { id: lensMatch.family.id, sku: lensMatch.family.sku, name: lensMatch.family.name, manufacturer: lensMatch.family.manufacturer, specifications: lensMatch.match.fulfillment === "CUSTOM_MADE" ? [] : lensMatch.family.specifications },
        options: lensMatch.match.options,
        frame: frame ? { id: frame.id, sku: frame.sku, name: frame.name, variantId: frameVariant?.id ?? null } : null,
        frameMeasurements: parsed.data.frameMeasurements,
        fittingMeasurements: parsed.data.fittingMeasurements,
        minimumDiameter: parsed.data.minimumDiameter,
        ...(madeToOrderPricing.ok ? {
          characteristics: madeToOrderCharacteristicLabels,
          characteristicCodes: {
            baseTypeCode: parsed.data.pricingCharacteristics.baseTypeCode,
            materialCode: parsed.data.pricingCharacteristics.materialCode || null,
            indexCode: parsed.data.pricingCharacteristics.indexCode || null,
            tintCode: parsed.data.pricingCharacteristics.tintCode || null,
            coatingCodes: parsed.data.pricingCharacteristics.coatingCodes,
            customOptionCodes: parsed.data.pricingCharacteristics.customOptionCodes,
            fittingFeeCode: parsed.data.pricingCharacteristics.fittingFeeCode || null,
          },
          pricing: {
            rightSelling: madeToOrderPricing.breakdown.right.selling,
            leftSelling: madeToOrderPricing.breakdown.left.selling,
            netSellingExclTax: madeToOrderPricing.breakdown.netSellingExclTax,
            taxAmount: madeToOrderPricing.breakdown.taxAmount,
            totalInclTax: madeToOrderPricing.breakdown.totalInclTax,
          },
        } : {}),
        professionalReview: { confirmed: true, reviewedById: user.id, reviewedAt: new Date().toISOString() },
        processingFee: processingFee.toString(),
        processingCost: processingCost.toString(),
        expectedLeadTimeDays: configuredLeadDays,
      };
      const created = await tx.opticalOrder.create({
        data: {
          organizationId: user.organizationId,
          branchId: branch.id,
          customerId: customer.id,
          createdById: user.id,
          prescriptionId: prescription.id,
          workflowTemplateId: workflowTemplate?.id ?? null,
          workflowTemplateVersion: workflowTemplate?.revision ?? null,
          workflowTemplateSnapshot: workflowTemplate
            ? {
                name: workflowTemplate.name,
                revision: workflowTemplate.revision,
                requiresFrame: workflowTemplate.requiresFrame,
                requiresInsurance: workflowTemplate.requiresInsurance,
                requiresLens: lensMatch.match.fulfillment === "CUSTOM_MADE",
                requiresAccessories: workflowTemplate.requiresAccessories,
                defaultDueDays: workflowTemplate.defaultDueDays,
                escalationAfterDays: workflowTemplate.escalationAfterDays,
                defaultDepartment: workflowTemplate.defaultDepartment,
                stagePolicies: workflowTemplate.stagePolicies,
              }
            : Prisma.JsonNull,
          number,
          lensOrderRequestKey: parsed.data.idempotencyKey,
          status: orderStatus,
          total,
          deposit,
          paidAmount: deposit,
          expectedAt,
          notes: parsed.data.notes || null,
          prescriptionSnapshot: { od: prescription.od, os: prescription.os, pd: prescription.pd?.toString() ?? null, date: prescription.date.toISOString() },
          lensOrderDetails: details,
          items: {
            create: items.map((item) => ({
              productId: item.productId,
              variantId: item.variantId,
              description: item.description,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              unitCostSnapshot: item.unitCostSnapshot,
              costSnapshot: item.costSnapshot,
            })),
          },
          events: { create: { actorId: user.id, status: orderStatus, description: "Prescription lens order confirmed after professional review and stock matching." } },
        },
      });

      const workflowDefinitions = createOpticalWorkflowStages({
        requiresFrame: workflowTemplate?.requiresFrame ?? false,
        requiresInsurance: workflowTemplate?.requiresInsurance ?? false,
        requiresLens: lensMatch.match.fulfillment === "CUSTOM_MADE",
        requiresAccessories: workflowTemplate?.requiresAccessories ?? false,
      }).map((stage) => ({
        ...stage,
        status: stage.code === "LENS_PROCUREMENT" && lensMatch.match.fulfillment === "CUSTOM_MADE"
            ? "READY"
          : stage.code === "ASSEMBLY" && lensMatch.match.fulfillment !== "CUSTOM_MADE"
            ? "IN_PROGRESS"
            : stage.status,
      }));
      const actorEmployee = await tx.employee.findFirst({
        where: { userId: user.id, branchId: branch.id, status: "ACTIVE" },
        select: { id: true },
      });
      const policyDepartmentIds = [...new Set(OPTICAL_WORKFLOW_STAGE_CODES.flatMap((code) => {
        const departmentId = getOpticalWorkflowStagePolicy(workflowTemplate?.stagePolicies, code).departmentId;
        return departmentId ? [departmentId] : [];
      }))];
      const policyDepartments = policyDepartmentIds.length
        ? await tx.department.findMany({ where: { id: { in: policyDepartmentIds } }, select: { id: true, name: true } })
        : [];
      const policyDepartmentNames = new Map(policyDepartments.map(({ id, name }) => [id, name]));
      for (const stage of workflowDefinitions) {
        const policy = getOpticalWorkflowStagePolicy(workflowTemplate?.stagePolicies, stage.code);
        const createdStage = await tx.opticalOrderWorkflowStage.create({
          data: {
            organizationId: user.organizationId,
            branchId: branch.id,
            orderId: created.id,
            code: stage.code,
            label: stage.label,
            sequence: stage.sequence,
            status: stage.status,
            required: stage.required,
            dependsOnCodes: stage.dependsOnCodes,
            assignedDepartment: (policy.departmentId ? policyDepartmentNames.get(policy.departmentId) : null) ?? workflowTemplate?.defaultDepartment ?? null,
            assignedDepartmentId: policy.departmentId ?? null,
            assignedRoleId: policy.roleId ?? null,
            ...(["ORDER_REGISTRATION", "DOCUMENT_PREPARATION"].includes(stage.code) && actorEmployee ? { assignedEmployeeId: actorEmployee.id } : {}),
            ...(["READY", "IN_PROGRESS"].includes(stage.status) && workflowTemplate
              ? { dueAt: new Date(Date.now() + (policy.dueDays ?? workflowTemplate.defaultDueDays) * 86400000) }
              : {}),
            ...(stage.code === "LENS_PROCUREMENT" ? { dueAt: expectedAt ?? (workflowTemplate ? new Date(Date.now() + (policy.dueDays ?? workflowTemplate.defaultDueDays) * 86400000) : null) } : {}),
          },
          select: { id: true, code: true, status: true },
        });
        if (stage.status !== "BLOCKED") {
          await tx.opticalOrderWorkflowEvent.create({
            data: {
              organizationId: user.organizationId,
              branchId: branch.id,
              orderId: created.id,
              stageId: createdStage.id,
              actorId: user.id,
              actorEmployeeId: actorEmployee?.id ?? null,
              actorNameSnapshot: user.fullName,
              roleSnapshot: user.roles.join(", "),
              action: stage.status === "IN_PROGRESS" ? "STAGE_STARTED" : stage.status === "READY" ? "STAGE_READY" : "STAGE_COMPLETED",
              previousStatus: "BLOCKED",
              newStatus: stage.status,
              notes: stage.code === "ORDER_REGISTRATION"
                ? "Prescription order registered through optical POS."
                : stage.code === "DOCUMENT_PREPARATION"
                  ? "Prescription and lens specifications captured by the POS workflow."
                  : stage.code === "ASSEMBLY"
                    ? "Laboratory job created with the optical order."
                    : null,
            },
          });
        }
      }

      if (frame) {
        const frameCost = frameVariant?.purchaseCost ?? frame.purchaseCost;
        await reserveOrderInventory(tx, { organizationId: user.organizationId, opticalOrderId: created.id, branchId: branch.id, productId: frame.id, variantId: frameVariant?.id ?? null, quantity: 1, actorId: user.id, expectedUnitCost: frameCost });
      }
      if (lensMatch.match.fulfillment !== "CUSTOM_MADE") {
        for (const line of lensLines) {
          if (!line.variantId) throw new Error("Matched stock lens is missing its variant reference.");
          await reserveOrderInventory(tx, {
            organizationId: user.organizationId,
            opticalOrderId: created.id,
            branchId: branch.id,
            productId: line.productId,
            variantId: line.variantId,
            quantity: line.quantity,
            actorId: user.id,
            eye: line.eye,
            expectedUnitCost: line.unitCost,
          });
        }
      }
      const expectedLabCost = lensLines.reduce((sum, line) => sum.plus(line.unitCost.mul(line.quantity)), new Prisma.Decimal(0)).plus(processingCost);
      const labJob = await tx.labJob.create({
        data: {
          organizationId: user.organizationId,
          branchId: branch.id,
          customerId: customer.id,
          orderId: created.id,
          createdById: user.id,
          number: jobNumber,
          status: "NEW",
          cost: expectedLabCost,
          dueDate: expectedAt,
          lensSourcingType: lensMatch.match.fulfillment,
          lensSpecifications: details,
          rightLensSpecifications: right,
          leftLensSpecifications: left,
          prescriptionSnapshot: created.prescriptionSnapshot ?? Prisma.JsonNull,
          frameMeasurements: parsed.data.frameMeasurements ? { notes: parsed.data.frameMeasurements } : Prisma.JsonNull,
          fittingMeasurements: parsed.data.fittingMeasurements ? { notes: parsed.data.fittingMeasurements } : Prisma.JsonNull,
          events: { create: { actorId: user.id, status: "NEW", note: `Automatically created for optical order ${created.number}.` } },
        },
      });
      if (lensMatch.match.fulfillment === "CUSTOM_MADE") {
        if (!lensMatch.family.supplierId) throw new Error("Custom manufacturing requires an active configured supplier.");
        await tx.lensProcurementRequirement.createMany({
          data: (["RIGHT", "LEFT"] as const).map((eye) => ({
            organizationId: user.organizationId,
            opticalOrderId: created.id,
            labJobId: labJob.id,
            productId: familyRecord.id,
            supplierId: lensMatch.family.supplierId!,
            eye,
            quantity: 1,
            expectedCost: (lensLines.find((line) => line.eye === eye)?.unitCost ?? familyRecord.purchaseCost)
              .plus(madeToOrderPricing.ok
                ? new Prisma.Decimal(madeToOrderPricing.breakdown.sharedLines.reduce((sum, line) => sum.plus(line.cost), new Prisma.Decimal(0))).div(2)
                : 0),
            expectedLeadTimeDays: configuredLeadDays,
            expectedAt,
            createdById: user.id,
          })),
        });
      }
      const organization = await tx.organization.findUnique({
        where: { id: user.organizationId },
        select: { baseCurrencyCode: true },
      });
      if (!organization) throw new Error("Organization not found while issuing an optical invoice.");
      const sale = await createOpticalOrderInvoice(tx, {
        organizationId: user.organizationId,
        branchId: branch.id,
        customerId: customer.id,
        salesEmployeeId: actorEmployee?.id ?? null,
        createdById: user.id,
        currencyCode: organization.baseCurrencyCode,
        orderNumber: created.number,
        items: invoice.items,
        subtotal: invoice.subtotal,
        tax: invoice.tax,
        total: invoice.total,
        deposit,
        depositMethod: parsed.data.depositMethod,
        depositBankAccountId: parsed.data.depositBankAccountId || null,
      });
      await tx.opticalOrder.update({ where: { id: created.id }, data: { saleId: sale.id } });
      await tx.prescriptionAccessLog.create({ data: { prescriptionId: prescription.id, actorId: user.id, action: "LENS_ORDER_CREATED" } });
      await writeCustomerEvent(tx, { organizationId: user.organizationId, customerId: customer.id, branchId: branch.id, actorId: user.id, type: "ORDER", title: `Optical lens order ${created.number} created`, description: `Lens fulfillment: ${lensMatch.match.fulfillment.replaceAll("_", " ").toLowerCase()}.` });
      await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "optical_lens_order.created", entity: "OpticalOrder", entityId: created.id, branchId: branch.id, metadata: { fulfillment: lensMatch.match.fulfillment, labJobId: labJob.id } } });
      return { id: created.id, number: created.number, jobNumber: labJob.number, status: orderStatus };
    }, { isolationLevel: "Serializable" });
    revalidatePath("/orders");
    revalidatePath("/laboratory");
    revalidatePath("/inventory");
    revalidatePath("/customers");
    revalidatePath("/pos");
    revalidatePath("/invoices");
    revalidatePath("/finance");
    revalidatePath("/accounting");
    return { success: `Optical order ${result.number} and laboratory job ${result.jobNumber} created.`, orderId: result.id, orderNumber: result.number };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Stock changed while confirming the lens order. Recheck availability and retry." };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const duplicate = await prisma.opticalOrder.findUnique({ where: { lensOrderRequestKey: parsed.data.idempotencyKey }, select: { id: true, number: true, organizationId: true } });
      if (duplicate?.organizationId === user.organizationId) return { success: `Optical order ${duplicate.number} was already created.`, orderId: duplicate.id, orderNumber: duplicate.number };
    }
    if (error instanceof Error && (
      error.message.startsWith("Select an active customer") ||
      error.message.startsWith("Select an active prescription") ||
      error.message.startsWith("You do not have access") ||
      error.message.startsWith("Record explicit") ||
      error.message.startsWith("This prescription") ||
      error.message.startsWith("Select an active lens family") ||
      error.message.startsWith("Choose an active") ||
      error.message.startsWith("The selected frame") ||
      error.message.startsWith("Choose a specific frame") ||
      error.message.startsWith("Not enough unreserved") ||
      error.message.startsWith("Tracked lot quantities") ||
      error.message.startsWith("Lens stock reservations") ||
      error.message.startsWith("LENS_MATCH:") ||
      error.message.startsWith("Stock changed") ||
      error.message.startsWith("Deposit cannot") ||
      error.message.startsWith("Choose a bank account only") ||
      error.message.startsWith("Select the bank account receiving") ||
      error.message.startsWith("Select an active bank account") ||
      error.message.startsWith("Open this branch's cash register") ||
      error.message.startsWith("An open fiscal period is required to issue") ||
      error.message.startsWith("Configure the invoice, customer receivable") ||
      error.message.startsWith("Organization not found") ||
      error.message.startsWith("Custom manufacturing") ||
      error.message.startsWith("Select a payment method enabled")
    )) return { error: error.message.startsWith("LENS_MATCH:") ? error.message.slice("LENS_MATCH:".length) : error.message };
    throw error;
  }
}

const eyeSchema = z.object({
  sph: z.string().trim().min(1).max(12),
  cyl: z.string().trim().max(12).optional(),
  axis: z.string().trim().max(8).optional(),
  add: z.string().trim().max(12).optional(),
  pd: z.string().trim().max(12).optional(),
  nearPd: z.string().trim().max(12).optional(),
  prism: z.string().trim().max(12).optional(),
  base: z.string().trim().max(24).optional(),
});

const prescriptionInput = z.object({
  customerId: z.uuid(),
  branchId: z.uuid(),
  date: z.iso.date(),
  expiresAt: z.union([z.iso.date(), z.literal("")]).optional(),
  nextExamAt: z.union([z.iso.date(), z.literal("")]).optional(),
  doctorName: z.string().trim().max(120).optional(),
  pd: z.string().trim().max(12).optional(),
  attachmentUrl: prescriptionAttachmentUrlSchema.optional(),
  notes: z.string().trim().max(1000).optional(),
  od: eyeSchema,
  os: eyeSchema,
});

export async function createCustomerPrescriptionAction(input: z.input<typeof prescriptionInput>) {
  const user = await requireAnyPermission(["view_prescriptions", "workflow_step_intake"]);
  if (!user.roles.includes("Super Administrator") && !user.permissions.has("edit_customers") && !user.permissions.has("workflow_step_intake")) {
    return { error: "You do not have permission to record prescriptions." };
  }
  const parsed = prescriptionInput.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the prescription details." };
  if (parsed.data.expiresAt && parsed.data.expiresAt < parsed.data.date) return { error: "Expiry date must be on or after the prescription date." };
  const prisma = getPrisma();
  const [customer, branch] = await Promise.all([
    prisma.customer.findFirst({ where: { ...scopedCustomer(user, parsed.data.customerId), status: "ACTIVE" }, select: { id: true, fullName: true } }),
    prisma.branch.findFirst({ where: scopedBranch(user, parsed.data.branchId), select: { id: true } }),
  ]);
  if (!customer || !branch) return { error: "Select an active customer and a branch within your access." };
  const date = new Date(`${parsed.data.date}T00:00:00.000Z`);
  const prescription = await prisma.$transaction(async (tx) => {
    await tx.customerPrescription.updateMany({
      where: { customerId: customer.id, status: "ACTIVE", ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}) },
      data: { status: "SUPERSEDED" },
    });
    const created = await tx.customerPrescription.create({
      data: {
        customerId: customer.id,
        branchId: branch.id,
        enteredById: user.id,
        od: parsed.data.od,
        os: parsed.data.os,
        pd: parsed.data.pd ? new Prisma.Decimal(parsed.data.pd) : null,
        date,
        expiresAt: parsed.data.expiresAt ? new Date(`${parsed.data.expiresAt}T00:00:00.000Z`) : null,
        nextExamAt: parsed.data.nextExamAt ? new Date(`${parsed.data.nextExamAt}T00:00:00.000Z`) : null,
        doctorName: parsed.data.doctorName || null,
        attachmentUrl: parsed.data.attachmentUrl || null,
        notes: parsed.data.notes || null,
      },
      select: { id: true, date: true },
    });
    await tx.prescriptionAccessLog.create({ data: { prescriptionId: created.id, actorId: user.id, action: "CREATED" } });
    await writeCustomerEvent(tx, { organizationId: user.organizationId, customerId: customer.id, branchId: branch.id, actorId: user.id, type: "PRESCRIPTION", title: "Prescription recorded", description: `Prescription dated ${parsed.data.date}.` });
    await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "prescription.created", entity: "CustomerPrescription", entityId: created.id, branchId: branch.id } });
    return created;
  });
  revalidatePath("/prescriptions");
  revalidatePath("/customers");
  revalidatePath("/my-workspace");
  return { success: `Prescription for ${customer.fullName} saved.`, prescriptionId: prescription.id };
}

export async function updateCustomerPrescriptionAction(input: {
  prescriptionId: string;
  reason: string;
  date: string;
  expiresAt: string;
  nextExamAt: string;
  doctorName: string;
  pd: string;
  attachmentUrl: string;
  notes: string;
  od: z.input<typeof eyeSchema>;
  os: z.input<typeof eyeSchema>;
}) {
  const user = await requirePermission("view_prescriptions");
  await requirePermission("edit_customers");
  const parsed = z.object({
    prescriptionId: z.uuid(),
    reason: z.string().trim().min(4).max(250),
    date: z.iso.date(),
    expiresAt: z.union([z.iso.date(), z.literal("")]),
    nextExamAt: z.union([z.iso.date(), z.literal("")]),
    doctorName: z.string().trim().max(120),
    pd: z.string().trim().max(12),
    attachmentUrl: prescriptionAttachmentUrlSchema,
    notes: z.string().trim().max(1000),
    od: eyeSchema,
    os: eyeSchema,
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the prescription details." };
  if (parsed.data.expiresAt && parsed.data.expiresAt < parsed.data.date) return { error: "Expiry date must be on or after the prescription date." };
  const prisma = getPrisma();
  const existing = await prisma.customerPrescription.findFirst({
    where: { id: parsed.data.prescriptionId, customer: { organizationId: user.organizationId } },
    select: { id: true, customerId: true, branchId: true, od: true, os: true, pd: true, date: true, expiresAt: true, nextExamAt: true, doctorName: true, status: true, attachmentUrl: true, notes: true },
  });
  if (!existing) return { error: "Prescription not found in your organization." };
  if (existing.branchId && !user.scopeAllBranches && !user.branchIds.includes(existing.branchId)) return { error: "You do not have access to this prescription's branch." };
  await prisma.$transaction(async (tx) => {
    await tx.customerPrescriptionRevision.create({
      data: {
        prescriptionId: existing.id,
        changedById: user.id,
        reason: parsed.data.reason,
        snapshot: {
          od: existing.od as Prisma.InputJsonValue,
          os: existing.os as Prisma.InputJsonValue,
          pd: existing.pd?.toString() ?? null,
          date: existing.date.toISOString(),
          expiresAt: existing.expiresAt?.toISOString() ?? null,
          nextExamAt: existing.nextExamAt?.toISOString() ?? null,
          doctorName: existing.doctorName,
          status: existing.status,
          attachmentUrl: existing.attachmentUrl,
          notes: existing.notes,
        },
      },
    });
    await tx.customerPrescription.update({
      where: { id: existing.id },
      data: {
        od: parsed.data.od,
        os: parsed.data.os,
        pd: parsed.data.pd ? new Prisma.Decimal(parsed.data.pd) : null,
        date: new Date(`${parsed.data.date}T00:00:00.000Z`),
        expiresAt: parsed.data.expiresAt ? new Date(`${parsed.data.expiresAt}T00:00:00.000Z`) : null,
        nextExamAt: parsed.data.nextExamAt ? new Date(`${parsed.data.nextExamAt}T00:00:00.000Z`) : null,
        doctorName: parsed.data.doctorName || null,
        attachmentUrl: parsed.data.attachmentUrl || null,
        notes: parsed.data.notes || null,
      },
    });
    await tx.prescriptionAccessLog.create({ data: { prescriptionId: existing.id, actorId: user.id, action: "UPDATED" } });
    await writeCustomerEvent(tx, { organizationId: user.organizationId, customerId: existing.customerId, branchId: existing.branchId, actorId: user.id, type: "PRESCRIPTION", title: "Prescription updated", description: parsed.data.reason });
    await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "prescription.updated", entity: "CustomerPrescription", entityId: existing.id, branchId: existing.branchId, metadata: { reason: parsed.data.reason } } });
  });
  revalidatePath("/prescriptions");
  revalidatePath("/customers");
  return { success: "Prescription updated; the previous values are preserved in its history." };
}

export async function addCustomerTimelineEventAction(input: {
  customerId: string;
  type: "NOTE" | "COMPLAINT" | "MAINTENANCE" | "REMINDER";
  title: string;
  description: string;
}) {
  const user = await requirePermission("edit_customers");
  const parsed = z.object({
    customerId: z.uuid(),
    type: z.enum(["NOTE", "COMPLAINT", "MAINTENANCE", "REMINDER"]),
    title: z.string().trim().min(2).max(120),
    description: z.string().trim().max(1000),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the note." };
  const prisma = getPrisma();
  const customer = await prisma.customer.findFirst({ where: scopedCustomer(user, parsed.data.customerId), select: { id: true, registeredBranchId: true } });
  if (!customer) return { error: "Customer not found." };
  await prisma.$transaction(async (tx) => {
    const branchId = user.scopeAllBranches ? customer.registeredBranchId : user.branchIds[0] ?? null;
    await writeCustomerEvent(tx, { organizationId: user.organizationId, customerId: customer.id, branchId, actorId: user.id, type: parsed.data.type, title: parsed.data.title, description: parsed.data.description });
    await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: `customer.${parsed.data.type.toLowerCase()}_recorded`, entity: "Customer", entityId: customer.id, branchId } });
  });
  revalidatePath("/customers");
  return { success: `${parsed.data.type.toLocaleLowerCase()} added to the customer timeline.` };
}

export async function updateCustomerProfileAction(input: {
  customerId: string;
  fullName: string;
  phone: string;
  email: string;
  address: string;
  countryCode: string;
  city: string;
  dateOfBirth: string;
  preferredLanguage: string;
  notes: string;
}) {
  const user = await requirePermission("edit_customers");
  const parsed = z.object({
    customerId: z.uuid(),
    fullName: z.string().trim().min(2).max(120),
    phone: z.string().trim().min(5).max(32),
    email: z.union([z.email().max(254), z.literal("")]),
    address: z.string().trim().max(250),
    countryCode: z.string().trim().length(2).transform((value) => value.toUpperCase()),
    city: z.string().trim().max(100),
    dateOfBirth: z.union([z.iso.date(), z.literal("")]),
    preferredLanguage: z.string().trim().min(2).max(10),
    notes: z.string().trim().max(1000),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the customer profile." };
  const prisma = getPrisma();
  const customer = await prisma.customer.findFirst({ where: scopedCustomer(user, parsed.data.customerId), select: { id: true, registeredBranchId: true } });
  if (!customer) return { error: "Customer not found." };
  if (customer.registeredBranchId && !user.scopeAllBranches && !user.branchIds.includes(customer.registeredBranchId)) return { error: "Customer is outside your branch access." };
  await prisma.$transaction(async (tx) => {
    await tx.customer.update({
      where: { id: customer.id },
      data: {
        fullName: parsed.data.fullName,
        phone: parsed.data.phone,
        email: parsed.data.email || null,
        address: parsed.data.address || null,
        countryCode: parsed.data.countryCode,
        city: parsed.data.city || null,
        dateOfBirth: parsed.data.dateOfBirth ? new Date(`${parsed.data.dateOfBirth}T00:00:00.000Z`) : null,
        preferredLanguage: parsed.data.preferredLanguage,
        notes: parsed.data.notes || null,
      },
    });
    await writeCustomerEvent(tx, { organizationId: user.organizationId, customerId: customer.id, branchId: customer.registeredBranchId, actorId: user.id, type: "PROFILE_UPDATED", title: "Customer profile updated" });
    await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "customer.profile_updated", entity: "Customer", entityId: customer.id, branchId: customer.registeredBranchId } });
  });
  revalidatePath("/customers");
  return { success: "Customer profile updated." };
}

export async function mergeCustomerRecordsAction(input: { targetCustomerId: string; duplicateCustomerId: string }) {
  const user = await requirePermission("edit_customers");
  if (!user.scopeAllBranches) return { error: "Customer merges require organization-wide customer access." };
  const parsed = z.object({ targetCustomerId: z.uuid(), duplicateCustomerId: z.uuid() }).safeParse(input);
  if (!parsed.success || parsed.data.targetCustomerId === parsed.data.duplicateCustomerId) return { error: "Choose two different customer records." };
  const prisma = getPrisma();
  const [target, duplicate] = await Promise.all([
    prisma.customer.findFirst({ where: { id: parsed.data.targetCustomerId, organizationId: user.organizationId, status: "ACTIVE" }, select: { id: true, customerNumber: true, registeredBranchId: true } }),
    prisma.customer.findFirst({ where: { id: parsed.data.duplicateCustomerId, organizationId: user.organizationId, status: "ACTIVE" }, select: { id: true, customerNumber: true, registeredBranchId: true } }),
  ]);
  if (!target || !duplicate) return { error: "Both customer records must be active in your organization." };
  if (!user.scopeAllBranches && [target.registeredBranchId, duplicate.registeredBranchId].some((id) => id && !user.branchIds.includes(id))) return { error: "Both customers must be within your branch access." };
  await prisma.$transaction(async (tx) => {
    await tx.sale.updateMany({ where: { customerId: duplicate.id }, data: { customerId: target.id } });
    await tx.customerPrescription.updateMany({ where: { customerId: duplicate.id }, data: { customerId: target.id } });
    await tx.opticalOrder.updateMany({ where: { customerId: duplicate.id }, data: { customerId: target.id } });
    await tx.appointment.updateMany({ where: { customerId: duplicate.id }, data: { customerId: target.id } });
    await tx.customerReturn.updateMany({ where: { customerId: duplicate.id }, data: { customerId: target.id } });
    await tx.insuranceClaimRequest.updateMany({ where: { customerId: duplicate.id }, data: { customerId: target.id } });
    await tx.customerTimelineEvent.updateMany({ where: { customerId: duplicate.id }, data: { customerId: target.id } });
    await tx.customer.update({ where: { id: duplicate.id }, data: { status: "INACTIVE", notes: `${duplicate.customerNumber} merged into ${target.customerNumber}` } });
    await writeCustomerEvent(tx, { organizationId: user.organizationId, customerId: target.id, actorId: user.id, type: "MERGE", title: "Customer records merged", description: `Merged customer ${duplicate.customerNumber}.` });
    await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "customer.records_merged", entity: "Customer", entityId: target.id, metadata: { mergedCustomerId: duplicate.id } } });
  });
  revalidatePath("/customers");
  return { success: `Customer ${duplicate.customerNumber} merged into ${target.customerNumber}; history was preserved.` };
}

const orderLineSchema = z.object({
  productId: z.uuid().optional(),
  variantId: z.uuid().optional(),
  description: z.string().trim().min(2).max(160),
  quantity: z.number().int().min(1).max(100),
  unitPrice: z.string().regex(/^\d+(?:\.\d{1,2})?$/).optional(),
  manualPriceOverride: z.boolean().optional(),
}).superRefine((item, context) => {
  if (item.variantId && !item.productId) context.addIssue({ code: "custom", message: "Choose a base product for each variant." });
  if (!item.productId && !item.unitPrice) context.addIssue({ code: "custom", message: "Enter a price for custom service lines." });
  if (item.manualPriceOverride && !item.unitPrice) context.addIssue({ code: "custom", message: "Enter a manual override price." });
});

export async function createOpticalOrderAction(input: {
  idempotencyKey: string;
  customerId: string;
  branchId: string;
  assignedEmployeeId: string;
  mainHubReceiverEmployeeId?: string;
  paperworkInvoiceReference?: string;
  assignToCurrentEmployee?: boolean;
  prescriptionId: string;
  requiresFrame: boolean;
  requiresInsurance: boolean;
  requiresLens: boolean;
  requiresAccessories: boolean;
  workflowTemplateId?: string;
  workflowMode?: "STANDARD" | "HUB_SPOKE";
  warrantyIncluded?: boolean;
  warrantyDetails?: string;
  warrantyExpiresAt?: string;
  expectedAt: string;
  notes: string;
  deposit: string;
  depositMethod: string;
  depositBankAccountId?: string;
  items: z.input<typeof orderLineSchema>[];
}) {
  const user = await requireAnyPermission(["create_sales", "workflow_step_intake"]);
  const parsed = z.object({
    idempotencyKey: z.uuid(),
    customerId: z.uuid(),
    branchId: z.uuid(),
    assignedEmployeeId: z.union([z.uuid(), z.literal("")]),
    mainHubReceiverEmployeeId: z.union([z.uuid(), z.literal("")]).optional(),
    paperworkInvoiceReference: z.string().trim().max(100).optional().default(""),
    assignToCurrentEmployee: z.boolean().optional(),
    prescriptionId: z.union([z.uuid(), z.literal("")]),
    requiresFrame: z.boolean(),
    requiresInsurance: z.boolean(),
    requiresLens: z.boolean(),
    requiresAccessories: z.boolean(),
    workflowTemplateId: z.union([z.uuid(), z.literal("")]).optional(),
    workflowMode: z.enum(["STANDARD", "HUB_SPOKE"]).optional(),
    warrantyIncluded: z.boolean().optional(),
    warrantyDetails: z.string().trim().max(500).optional(),
    warrantyExpiresAt: z.union([z.iso.date(), z.literal("")]).optional(),
    expectedAt: z.union([z.iso.date(), z.literal("")]),
    notes: z.string().trim().max(1000),
    deposit: z.string().regex(/^\d+(?:\.\d{1,2})?$/),
    depositMethod: z.enum(["CASH", "CARD", "BANK_TRANSFER", "DIGITAL"]),
    depositBankAccountId: z.union([z.uuid(), z.literal("")]).optional(),
    items: z.array(orderLineSchema).min(1).max(30),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the order details." };
  const prisma = getPrisma();
  const priorOrder = await prisma.opticalOrder.findUnique({
    where: { lensOrderRequestKey: parsed.data.idempotencyKey },
    select: { id: true, number: true, organizationId: true },
  });
  if (priorOrder) {
    if (priorOrder.organizationId !== user.organizationId) return { error: "This optical order request key is unavailable." };
    return { success: `Order ${priorOrder.number} was already created.`, orderId: priorOrder.id };
  }
  if (parsed.data.prescriptionId) await requirePermission("view_prescriptions");
  const [customer, branch, organization, mainHubBranch] = await Promise.all([
    prisma.customer.findFirst({ where: { ...scopedCustomer(user, parsed.data.customerId), status: "ACTIVE" }, select: { id: true, fullName: true } }),
    prisma.branch.findFirst({
      where: scopedBranch(user, parsed.data.branchId),
      select: { id: true, isMainHub: true, operationalConfig: { select: { paymentMethods: true } } },
    }),
    prisma.organization.findUnique({ where: { id: user.organizationId }, select: { baseCurrencyCode: true } }),
    prisma.branch.findFirst({
      where: { organizationId: user.organizationId, status: "ACTIVE", isMainHub: true },
      select: { id: true, name: true },
    }),
  ]);
  if (!customer || !branch) return { error: "Select an active customer and a branch within your access." };
  if (!organization) throw new Error("Organization not found while issuing an optical invoice.");
  const configuredPaymentMethods = Array.isArray(branch.operationalConfig?.paymentMethods)
    ? branch.operationalConfig.paymentMethods.filter((method): method is string => typeof method === "string")
    : [];
  const enabledPaymentMethods = configuredPaymentMethods.length ? configuredPaymentMethods : ["CASH", "CARD", "BANK_TRANSFER", "DIGITAL"];
  if (Number(parsed.data.deposit) > 0 && !enabledPaymentMethods.includes(parsed.data.depositMethod)) {
    return { error: "Select a payment method enabled for this branch." };
  }
  const workflowTemplate = parsed.data.workflowTemplateId
    ? await prisma.opticalWorkflowTemplate.findFirst({
        where: {
          id: parsed.data.workflowTemplateId,
          organizationId: user.organizationId,
          isActive: true,
          OR: [{ branchId: null }, { branchId: branch.id }],
        },
      })
    : await prisma.opticalWorkflowTemplate.findFirst({
        where: { organizationId: user.organizationId, isActive: true, isDefault: true, OR: [{ branchId: branch.id }, { branchId: null }] },
        orderBy: { branchId: "desc" },
      });
  if (parsed.data.workflowTemplateId && !workflowTemplate) return { error: "Choose an active workflow template available to this branch." };
  const assignToCurrentEmployee = user.workspaceOnly || parsed.data.assignToCurrentEmployee === true;
  const employee = assignToCurrentEmployee
    ? await prisma.employee.findFirst({
        where: { userId: user.id, branchId: branch.id, status: "ACTIVE", branch: { organizationId: user.organizationId } },
        select: { id: true, fullName: true, employeeNumber: true, user: { select: { fullName: true } } },
      })
    : parsed.data.assignedEmployeeId
      ? await prisma.employee.findFirst({
        where: { id: parsed.data.assignedEmployeeId, branchId: branch.id, status: "ACTIVE" },
        select: { id: true, fullName: true, employeeNumber: true, user: { select: { fullName: true } } },
      })
      : null;
  if (assignToCurrentEmployee && !employee) return { error: "An active employee profile linked to your account is required to create an assigned order at this branch." };
  if (!assignToCurrentEmployee && parsed.data.assignedEmployeeId && !employee) return { error: "Select an active employee at the order branch." };
  let prescription: { id: string; od: Prisma.JsonValue; os: Prisma.JsonValue; pd: Prisma.Decimal | null; date: Date; expiresAt: Date | null } | null = null;
  if (parsed.data.prescriptionId) {
    prescription = await prisma.customerPrescription.findFirst({
      where: {
        id: parsed.data.prescriptionId,
        customerId: customer.id,
        status: "ACTIVE",
        ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}),
      },
      select: { id: true, od: true, os: true, pd: true, date: true, expiresAt: true },
    });
    if (!prescription) return { error: "Select a current prescription belonging to this customer." };
    if (isPrescriptionExpired(prescription.expiresAt)) return { error: "The selected prescription has expired and cannot be used for an optical order." };
  }
  const productIds = [...new Set(parsed.data.items.flatMap((item) => item.productId ? [item.productId] : []))];
  const products = productIds.length ? await prisma.product.findMany({
    where: { id: { in: productIds }, organizationId: user.organizationId, status: "ACTIVE" },
    select: { id: true, sku: true, name: true, retailPrice: true, purchaseCost: true, taxRate: true, productType: true, inventoryTracked: true, variants: { where: { status: "ACTIVE" }, select: { id: true, sku: true, color: true, size: true, retailPrice: true, purchaseCost: true } } },
  }) : [];
  if (products.length !== productIds.length) return { error: "One or more selected catalog products are unavailable." };
  const productsById = new Map(products.map((product) => [product.id, product]));
  const allowPriceOverride = canOverrideOrderPrice(user);
  if (parsed.data.items.some((item) => item.productId && item.manualPriceOverride) && !allowPriceOverride) {
    return { error: "You do not have permission to manually override catalog prices." };
  }
  const mappedLines = parsed.data.items.map((item) => {
    const product = item.productId ? productsById.get(item.productId) : null;
    const variant = item.variantId ? product?.variants.find((candidate) => candidate.id === item.variantId) : null;
    if ((item.variantId && !variant) || (product?.inventoryTracked && product.variants.length > 0 && !variant)) return null;
    const catalogUnitPrice = product ? variant?.retailPrice ?? product.retailPrice : null;
    const isManualPrice = !product || Boolean(item.manualPriceOverride && item.unitPrice !== undefined);
    const unitPrice = product
      ? (isManualPrice && item.unitPrice !== undefined ? new Prisma.Decimal(item.unitPrice) : catalogUnitPrice!)
      : new Prisma.Decimal(item.unitPrice ?? "0");
    const description = product ? `${variant?.sku ?? product.sku} · ${product.name}` : item.description;
    const unitCostSnapshot = product?.inventoryTracked ? variant?.purchaseCost ?? product.purchaseCost : new Prisma.Decimal(0);
    return {
      productId: product?.id ?? null,
      variantId: variant?.id ?? null,
      description,
      sku: variant?.sku ?? product?.sku ?? null,
      quantity: item.quantity,
      unitPrice,
      catalogUnitPrice,
      isManualPrice,
      taxRate: product?.taxRate ?? new Prisma.Decimal(0),
      unitCostSnapshot,
    };
  });
  if (mappedLines.some((line) => line === null)) return { error: "Choose a valid variant for each tracked product." };
  const lines = mappedLines.filter((line): line is NonNullable<typeof line> => line !== null);
  const resolvedWorkflowMode: "STANDARD" | "HUB_SPOKE" = parsed.data.workflowMode
    ?? (workflowTemplate?.workflowMode === "HUB_SPOKE" ? "HUB_SPOKE" : mainHubBranch ? "HUB_SPOKE" : "STANDARD");
  const isHubOrder = branch.isMainHub;
  if (resolvedWorkflowMode === "HUB_SPOKE" && !isHubOrder && !mainHubBranch) {
    return { error: "Configure an active main branch before creating a hub workflow order." };
  }
  const mainHubReceiver = resolvedWorkflowMode === "HUB_SPOKE" && !isHubOrder && mainHubBranch && parsed.data.mainHubReceiverEmployeeId
    ? await prisma.employee.findFirst({
      where: { id: parsed.data.mainHubReceiverEmployeeId, branchId: mainHubBranch.id, status: "ACTIVE", branch: { organizationId: user.organizationId } },
      select: { id: true, fullName: true, employeeNumber: true, user: { select: { fullName: true } } },
    })
    : null;
  if (resolvedWorkflowMode === "HUB_SPOKE" && !isHubOrder && (!parsed.data.mainHubReceiverEmployeeId || !mainHubReceiver)) {
    return { error: "Choose an active employee at the main branch to receive this order." };
  }
  const warrantyIncluded = Boolean(parsed.data.warrantyIncluded);
  const warrantyDetails = warrantyIncluded ? (parsed.data.warrantyDetails || null) : null;
  const warrantyExpiresAt = warrantyIncluded && parsed.data.warrantyExpiresAt ? new Date(`${parsed.data.warrantyExpiresAt}T00:00:00.000Z`) : null;
  const invoice = priceOpticalInvoiceLines(lines);
  const total = invoice.total;
  const deposit = new Prisma.Decimal(parsed.data.deposit).toDecimalPlaces(2);
  if (deposit.greaterThan(total)) return { error: "Deposit cannot exceed the order total." };
  const number = `ORD-${new Date().getFullYear()}-${randomBytes(4).toString("hex").toUpperCase()}`;
  const order = await prisma.$transaction(async (tx) => {
    const transactionBranch = await tx.branch.findFirst({
      where: scopedBranch(user, branch.id),
      select: { operationalConfig: { select: { paymentMethods: true } } },
    });
    if (!transactionBranch) throw new Error("Select an active customer and a branch within your access.");
    const transactionMethods = Array.isArray(transactionBranch.operationalConfig?.paymentMethods)
      ? transactionBranch.operationalConfig.paymentMethods.filter((method): method is string => typeof method === "string")
      : [];
    const transactionEnabledMethods = transactionMethods.length ? transactionMethods : ["CASH", "CARD", "BANK_TRANSFER", "DIGITAL"];
    if (deposit.greaterThan(0) && !transactionEnabledMethods.includes(parsed.data.depositMethod)) {
      throw new Error("Select a payment method enabled for this branch.");
    }
    const created = await tx.opticalOrder.create({
      data: {
        organizationId: user.organizationId,
        branchId: branch.id,
        customerId: customer.id,
        createdById: user.id,
        assignedEmployeeId: employee?.id ?? null,
        prescriptionId: prescription?.id ?? null,
        workflowTemplateId: workflowTemplate?.id ?? null,
        workflowTemplateVersion: workflowTemplate?.revision ?? null,
        isHubOrder,
        warrantyIncluded,
        warrantyDetails,
        warrantyExpiresAt,
        workflowTemplateSnapshot: {
          name: workflowTemplate?.name ?? (resolvedWorkflowMode === "HUB_SPOKE" ? "Multi-branch hub workflow" : "Standard optical order"),
          revision: workflowTemplate?.revision ?? 1,
          workflowMode: resolvedWorkflowMode,
          isHubOrder,
          mainHubBranchId: mainHubBranch?.id ?? null,
          requiresFrame: (workflowTemplate?.requiresFrame ?? false) || parsed.data.requiresFrame,
          requiresInsurance: (workflowTemplate?.requiresInsurance ?? false) || parsed.data.requiresInsurance,
          requiresLens: (workflowTemplate?.requiresLens ?? false) || parsed.data.requiresLens,
          requiresAccessories: (workflowTemplate?.requiresAccessories ?? false) || parsed.data.requiresAccessories,
          defaultDueDays: workflowTemplate?.defaultDueDays ?? 3,
          escalationAfterDays: workflowTemplate?.escalationAfterDays ?? 2,
          defaultDepartment: workflowTemplate?.defaultDepartment ?? null,
          stagePolicies: (workflowTemplate?.stagePolicies ?? {}) as Prisma.InputJsonValue,
        },
        number,
        lensOrderRequestKey: parsed.data.idempotencyKey,
        total,
        deposit,
        paidAmount: deposit,
        prescriptionSnapshot: prescription ? { od: prescription.od as Prisma.InputJsonValue, os: prescription.os as Prisma.InputJsonValue, pd: prescription.pd?.toString() ?? null, date: prescription.date.toISOString() } : Prisma.JsonNull,
        expectedAt: parsed.data.expectedAt ? new Date(`${parsed.data.expectedAt}T00:00:00.000Z`) : null,
        notes: parsed.data.notes || null,
        paperworkInvoiceReference: parsed.data.paperworkInvoiceReference || null,
        items: {
          create: lines.map(({ productId, variantId, description, quantity, unitPrice, catalogUnitPrice, isManualPrice, unitCostSnapshot }) => ({
            productId,
            variantId,
            description,
            quantity,
            unitPrice,
            catalogUnitPrice,
            isManualPrice,
            unitCostSnapshot,
            costSnapshot: unitCostSnapshot.mul(quantity),
          })),
        },
        events: { create: { actorId: user.id, status: "NEW", description: warrantyIncluded ? `Order created with warranty${warrantyDetails ? `: ${warrantyDetails}` : ""}.` : "Order created." } },
      },
    });
    const requiresFrame = (workflowTemplate?.requiresFrame ?? false) || parsed.data.requiresFrame;
    const requiresInsurance = (workflowTemplate?.requiresInsurance ?? false) || parsed.data.requiresInsurance;
    const requiresLens = (workflowTemplate?.requiresLens ?? false) || parsed.data.requiresLens;
    const requiresAccessories = (workflowTemplate?.requiresAccessories ?? false) || parsed.data.requiresAccessories;
    const workflowStages = resolvedWorkflowMode === "HUB_SPOKE"
      ? createHubSpokeWorkflowStages({
          isMainHubOrigin: isHubOrder,
          requiresFrame,
          requiresInsurance,
          requiresLens,
          requiresAccessories,
        })
      : createOpticalWorkflowStages({
          requiresFrame,
          requiresInsurance,
          requiresLens,
          requiresAccessories,
        });
    const policyDepartmentIds = [...new Set(OPTICAL_WORKFLOW_STAGE_CODES.flatMap((code) => {
      const departmentId = getOpticalWorkflowStagePolicy(workflowTemplate?.stagePolicies, code).departmentId;
      return departmentId ? [departmentId] : [];
    }))];
    const policyDepartments = policyDepartmentIds.length
      ? await tx.department.findMany({ where: { id: { in: policyDepartmentIds } }, select: { id: true, name: true } })
      : [];
    const policyDepartmentNames = new Map(policyDepartments.map(({ id, name }) => [id, name]));
    const stageRows = [];
    for (const stage of workflowStages) {
      const policy = getOpticalWorkflowStagePolicy(workflowTemplate?.stagePolicies, stage.code);
      const stageBranchId = stage.code === "MAIN_BRANCH_RECEPTION" && !isHubOrder && mainHubBranch ? mainHubBranch.id : branch.id;
      const assignedStageEmployeeId = stage.code === "MAIN_BRANCH_RECEPTION" && !isHubOrder
        ? mainHubReceiver?.id ?? null
        : ["ORDER_REGISTRATION", "DOCUMENT_PREPARATION"].includes(stage.code) ? employee?.id ?? null : null;
      const createdStage = await tx.opticalOrderWorkflowStage.create({
        data: {
          organizationId: user.organizationId,
          branchId: stageBranchId,
          orderId: created.id,
          code: stage.code,
          label: stage.label,
          sequence: stage.sequence,
          status: stage.status,
          required: stage.required,
          dependsOnCodes: stage.dependsOnCodes,
          assignedDepartment: (policy.departmentId ? policyDepartmentNames.get(policy.departmentId) : null) ?? workflowTemplate?.defaultDepartment ?? null,
          assignedDepartmentId: policy.departmentId ?? null,
          assignedRoleId: policy.roleId ?? null,
          instructionsSnapshot: policy.instructions ?? null,
          checklistSnapshot: (policy.checklist ?? []) as Prisma.InputJsonValue,
          dueAt: workflowTemplate && ["READY", "IN_PROGRESS"].includes(stage.status)
            ? new Date(Date.now() + (policy.dueDays ?? workflowTemplate.defaultDueDays) * 86400000)
            : null,
          assignedEmployeeId: assignedStageEmployeeId,
        },
        select: { id: true, code: true, status: true, branchId: true, assignedEmployee: { select: { id: true, fullName: true, employeeNumber: true, user: { select: { fullName: true } } } } },
      });
      stageRows.push(createdStage);
    }
    const actorEmployee = await tx.employee.findFirst({
      where: { userId: user.id, branchId: branch.id, status: "ACTIVE" },
      select: { id: true },
    });
    const workflowActor = { organizationId: user.organizationId, branchId: branch.id, orderId: created.id, actorId: user.id, actorEmployeeId: actorEmployee?.id ?? null, actorNameSnapshot: user.fullName, roleSnapshot: user.roles.join(", ") };
    for (const stage of stageRows) {
      if (stage.status === "COMPLETED" || stage.status === "READY") {
        const stageAssignee = stage.assignedEmployee;
        await tx.opticalOrderWorkflowEvent.create({
          data: {
            ...workflowActor,
            branchId: stage.branchId,
            stageId: stage.id,
            action: stage.status === "COMPLETED" ? "STAGE_COMPLETED" : "STAGE_READY",
            previousStatus: "BLOCKED",
            newStatus: stage.status,
            newAssignedEmployeeId: stageAssignee?.id ?? null,
            newAssignedEmployeeNameSnapshot: stageAssignee ? stageAssignee.fullName ?? stageAssignee.user?.fullName ?? stageAssignee.employeeNumber : null,
            notes: stage.status === "COMPLETED" ? stage.code === "ORDER_REGISTRATION" ? "Initial order registration." : "Order is already at the main branch." : null,
          },
        });
      }
    }
    for (const line of lines) {
      if (!line.productId) continue;
      const product = productsById.get(line.productId);
      if (!product?.inventoryTracked) continue;
      const isFrame = product.productType === "OPTICAL_FRAME" || product.productType === "SUNGLASSES";
      const reservations = await reserveOrderInventory(tx, {
        organizationId: user.organizationId,
        opticalOrderId: created.id,
        branchId: branch.id,
        productId: product.id,
        variantId: line.variantId,
        quantity: line.quantity,
        actorId: user.id,
        expectedUnitCost: line.unitCostSnapshot,
        skipIfInsufficient: isFrame && parsed.data.requiresFrame,
      });
      if (!reservations.length && isFrame && parsed.data.requiresFrame) {
        await tx.opticalOrderEvent.create({
          data: {
            orderId: created.id,
            actorId: user.id,
            status: created.status,
            description: "Frame stock was unavailable at order creation; procure or reserve a frame through the frame workflow.",
          },
        });
      }
    }
    const sale = await createOpticalOrderInvoice(tx, {
      organizationId: user.organizationId,
      branchId: branch.id,
      customerId: customer.id,
      salesEmployeeId: actorEmployee?.id ?? null,
      createdById: user.id,
      currencyCode: organization.baseCurrencyCode,
      orderNumber: created.number,
      items: invoice.items,
      subtotal: invoice.subtotal,
      tax: invoice.tax,
      total: invoice.total,
      deposit,
      depositMethod: parsed.data.depositMethod,
      depositBankAccountId: parsed.data.depositBankAccountId || null,
    });
    await tx.opticalOrder.update({ where: { id: created.id }, data: { saleId: sale.id } });
    if (requiresInsurance) {
      await recordAutomaticInsuranceTax(tx, {
        organizationId: user.organizationId,
        branchId: branch.id,
        orderId: created.id,
        orderNumber: created.number,
        customerName: customer.fullName,
        actorId: user.id,
      });
    }
    await writeCustomerEvent(tx, { organizationId: user.organizationId, customerId: customer.id, branchId: branch.id, actorId: user.id, type: "ORDER", title: `Optical order ${number} created`, description: `Order total ${total.toFixed(2)} MAD.` });
    await tx.auditLog.create({
      data: {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "optical_order.created",
        entity: "OpticalOrder",
        entityId: created.id,
        branchId: branch.id,
        metadata: {
          workflowMode: resolvedWorkflowMode,
          isHubOrder,
          warrantyIncluded,
          manualPriceLines: lines.filter((line) => line.isManualPrice).map((line) => ({
            description: line.description,
            catalogUnitPrice: line.catalogUnitPrice?.toString() ?? null,
            manualUnitPrice: line.unitPrice.toString(),
          })),
        },
      },
    });
    return created;
  }, { isolationLevel: "Serializable" }).catch(async (error: unknown) => {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Order stock changed concurrently. Refresh and retry." };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const duplicate = await prisma.opticalOrder.findUnique({
        where: { lensOrderRequestKey: parsed.data.idempotencyKey },
        select: { id: true, number: true, organizationId: true },
      });
      if (duplicate?.organizationId === user.organizationId) return { success: `Order ${duplicate.number} was already created.`, orderId: duplicate.id };
    }
    if (error instanceof Error && (
      error.message.startsWith("Not enough unreserved, unexpired stock") ||
      error.message.startsWith("Stock changed while reserving optical order items") ||
      error.message.startsWith("Tracked lot quantities exceed") ||
      error.message.startsWith("Deposit cannot exceed") ||
      error.message.startsWith("Choose a bank account only") ||
      error.message.startsWith("Select the bank account receiving") ||
      error.message.startsWith("Select an active bank account") ||
      error.message.startsWith("Open this branch's cash register") ||
      error.message.startsWith("An open fiscal period is required to issue") ||
      error.message.startsWith("Configure the invoice, customer receivable") ||
      error.message.startsWith("Select a payment method enabled")
    )) return { error: error.message };
    throw error;
  });
  if ("error" in order) return order;
  if ("success" in order) return order;
  revalidatePath("/orders");
  revalidatePath("/my-workspace");
  revalidatePath("/customers");
  revalidatePath("/invoices");
  revalidatePath("/finance");
  revalidatePath("/accounting");
  revalidatePath("/insurance");
  revalidatePath("/purchasing");
  revalidatePath("/laboratory");
  return { success: `Order ${order.number} created.`, orderId: order.id };
}

const opticalWorkflowStagePolicyInputSchema = z.object({
  dueDays: z.number().int().min(0).max(365).optional(),
  escalationAfterDays: z.number().int().min(1).max(365).optional(),
  idleAfterHours: z.number().int().min(1).max(8760).optional(),
  departmentId: z.union([z.uuid(), z.literal("")]).optional(),
  roleId: z.union([z.uuid(), z.literal("")]).optional(),
  notifyDepartment: z.boolean().optional(),
  notifyBranchManager: z.boolean().optional(),
  instructions: z.string().trim().max(800).optional(),
  checklist: z.array(z.string().trim().min(1).max(160)).max(24).optional(),
});

const opticalWorkflowTemplateInputSchema = z.object({
  branchId: z.union([z.uuid(), z.literal("")]),
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(500),
  isActive: z.boolean(),
  isDefault: z.boolean(),
  requiresFrame: z.boolean(),
  requiresInsurance: z.boolean(),
  requiresLens: z.boolean(),
  requiresAccessories: z.boolean(),
  defaultDueDays: z.number().int().min(0).max(365),
  escalationAfterDays: z.number().int().min(1).max(365),
  defaultDepartment: z.string().trim().max(80),
  stagePolicies: z.record(z.string(), opticalWorkflowStagePolicyInputSchema),
}).superRefine((input, context) => {
  for (const code of Object.keys(input.stagePolicies)) {
    if (!(ALL_WORKFLOW_STAGE_CODES as readonly string[]).includes(code)) {
      context.addIssue({ code: "custom", path: ["stagePolicies", code], message: "Unsupported workflow stage policy." });
    }
  }
});

export async function createOpticalWorkflowTemplateAction(input: z.input<typeof opticalWorkflowTemplateInputSchema>) {
  const user = await requirePermission("manage_optical_workflow");
  if (user.workspaceOnly) return { error: "Workflow templates can only be managed from the workflow administration page." };
  const parsed = opticalWorkflowTemplateInputSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the workflow template." };
  if (!parsed.data.isActive && parsed.data.isDefault) return { error: "An inactive template cannot be the default." };
  if (!parsed.data.branchId && !user.scopeAllBranches) return { error: "Organization-wide templates require organization-wide branch access." };
  if (parsed.data.branchId && !user.scopeAllBranches && !user.branchIds.includes(parsed.data.branchId)) {
    return { error: "The template branch is outside your access." };
  }
  const prisma = getPrisma();
  const departmentIds = [...new Set(Object.values(parsed.data.stagePolicies).flatMap(({ departmentId }) => departmentId ? [departmentId] : []))];
  const roleIds = [...new Set(Object.values(parsed.data.stagePolicies).flatMap(({ roleId }) => roleId ? [roleId] : []))];
  const [departments, roles] = await Promise.all([
    departmentIds.length ? prisma.department.findMany({ where: { id: { in: departmentIds }, OR: [{ organizationId: user.organizationId }, { organizationId: null }] }, select: { id: true } }) : [],
    roleIds.length ? prisma.role.findMany({ where: { id: { in: roleIds }, organizationId: user.organizationId }, select: { id: true } }) : [],
  ]);
  if (departments.length !== departmentIds.length) return { error: "Select departments from your organization." };
  if (roles.length !== roleIds.length) return { error: "Select roles from your organization." };
  if (parsed.data.branchId) {
    const branch = await prisma.branch.findFirst({
      where: { id: parsed.data.branchId, organizationId: user.organizationId, status: "ACTIVE" },
      select: { id: true },
    });
    if (!branch) return { error: "Choose an active branch in your organization." };
  }
  try {
    await prisma.$transaction(async (tx) => {
      if (parsed.data.isDefault) {
        await tx.opticalWorkflowTemplate.updateMany({
          where: { organizationId: user.organizationId, branchId: parsed.data.branchId || null, isDefault: true },
          data: { isDefault: false },
        });
      }
      const template = await tx.opticalWorkflowTemplate.create({
        data: {
          organizationId: user.organizationId,
          branchId: parsed.data.branchId || null,
          name: parsed.data.name,
          description: parsed.data.description || null,
          isActive: parsed.data.isActive,
          isDefault: parsed.data.isDefault,
          requiresFrame: parsed.data.requiresFrame,
          requiresInsurance: parsed.data.requiresInsurance,
          requiresLens: parsed.data.requiresLens,
          requiresAccessories: parsed.data.requiresAccessories,
          defaultDueDays: parsed.data.defaultDueDays,
          escalationAfterDays: parsed.data.escalationAfterDays,
          defaultDepartment: parsed.data.defaultDepartment || null,
          stagePolicies: parsed.data.stagePolicies as Prisma.InputJsonValue,
          createdById: user.id,
          updatedById: user.id,
        },
        select: { id: true, name: true, revision: true, branchId: true },
      });
      await tx.auditLog.create({
        data: {
          organizationId: user.organizationId,
          actorId: user.id,
          action: "optical_workflow.template_created",
          entity: "OpticalWorkflowTemplate",
          entityId: template.id,
          branchId: template.branchId,
          metadata: { name: template.name, revision: template.revision, isDefault: parsed.data.isDefault },
        },
      });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { error: "A template with this name already exists in that scope." };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Template settings changed concurrently. Refresh and retry." };
    throw error;
  }
  revalidatePath("/orders");
  return { success: "Workflow template created." };
}

export async function updateOpticalWorkflowTemplateAction(input: {
  templateId: string;
  revision: number;
  settings: Omit<z.input<typeof opticalWorkflowTemplateInputSchema>, "branchId">;
}) {
  const user = await requirePermission("manage_optical_workflow");
  if (user.workspaceOnly) return { error: "Workflow templates can only be managed from the workflow administration page." };
  const parsed = z.object({
    templateId: z.uuid(),
    revision: z.number().int().positive(),
    settings: opticalWorkflowTemplateInputSchema.omit({ branchId: true }),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the workflow template." };
  if (!parsed.data.settings.isActive && parsed.data.settings.isDefault) return { error: "An inactive template cannot be the default." };
  const prisma = getPrisma();
  const current = await prisma.opticalWorkflowTemplate.findFirst({
    where: { id: parsed.data.templateId, organizationId: user.organizationId },
    select: { id: true, branchId: true, revision: true, name: true },
  });
  if (!current) return { error: "Workflow template not found." };
  if (current.branchId ? (!user.scopeAllBranches && !user.branchIds.includes(current.branchId)) : !user.scopeAllBranches) {
    return { error: "You cannot administer templates outside your branch access." };
  }
  try {
    await prisma.$transaction(async (tx) => {
      if (parsed.data.settings.isDefault) {
        await tx.opticalWorkflowTemplate.updateMany({
          where: {
            organizationId: user.organizationId,
            branchId: current.branchId,
            isDefault: true,
            id: { not: current.id },
          },
          data: { isDefault: false },
        });
      }
      const changed = await tx.opticalWorkflowTemplate.updateMany({
        where: { id: current.id, organizationId: user.organizationId, revision: parsed.data.revision },
        data: {
          name: parsed.data.settings.name,
          description: parsed.data.settings.description || null,
          isActive: parsed.data.settings.isActive,
          isDefault: parsed.data.settings.isActive && parsed.data.settings.isDefault,
          requiresFrame: parsed.data.settings.requiresFrame,
          requiresInsurance: parsed.data.settings.requiresInsurance,
          requiresLens: parsed.data.settings.requiresLens,
          requiresAccessories: parsed.data.settings.requiresAccessories,
          defaultDueDays: parsed.data.settings.defaultDueDays,
          escalationAfterDays: parsed.data.settings.escalationAfterDays,
          defaultDepartment: parsed.data.settings.defaultDepartment || null,
          stagePolicies: parsed.data.settings.stagePolicies as Prisma.InputJsonValue,
          revision: { increment: 1 },
          updatedById: user.id,
        },
      });
      if (changed.count !== 1) throw new Error("Template settings changed concurrently. Refresh and retry.");
      await tx.auditLog.create({
        data: {
          organizationId: user.organizationId,
          actorId: user.id,
          action: "optical_workflow.template_updated",
          entity: "OpticalWorkflowTemplate",
          entityId: current.id,
          branchId: current.branchId,
          metadata: { previousRevision: current.revision, newRevision: current.revision + 1 },
        },
      });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { error: "A template with this name already exists in that scope." };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Template settings changed concurrently. Refresh and retry." };
    if (error instanceof Error && error.message.startsWith("Template settings changed concurrently")) return { error: error.message };
    throw error;
  }
  revalidatePath("/orders");
  return { success: "Workflow template saved. Existing orders keep their saved template snapshot." };
}

export async function createOpticalOrderFramePurchaseOrderAction(input: {
  orderId: string;
  productId: string;
  variantId: string;
  supplierId: string;
  quantity: number;
  supplierUnitCost: string;
  exchangeRate: string;
  expectedAt: string;
  supplierReference: string;
}) {
  const user = await requirePermission("manage_optical_workflow");
  await requirePermission("view_purchasing");
  await requirePermission("create_purchase_orders");
  const parsed = z.object({
    orderId: z.uuid(),
    productId: z.uuid(),
    variantId: z.union([z.uuid(), z.literal("")]),
    supplierId: z.uuid(),
    quantity: z.number().int().min(1).max(100),
    supplierUnitCost: z.string().regex(/^\d{1,12}(?:\.\d{1,2})?$/).refine((value) => Number(value) > 0),
    exchangeRate: z.string().regex(/^\d{1,10}(?:\.\d{1,8})?$/).refine((value) => Number(value) > 0),
    expectedAt: z.union([z.iso.date(), z.literal("")]),
    supplierReference: z.string().trim().max(100),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the frame procurement details." };
  const prisma = getPrisma();
  if (!await hasWorkspaceOrderAssignment(prisma, user, parsed.data.orderId, { stageCodes: ["FRAME_REQUEST"] })) {
    return { error: "The frame procurement step is not assigned to your employee profile." };
  }
  const [order, product, supplier, organization] = await Promise.all([
    prisma.opticalOrder.findFirst({
      where: {
        id: parsed.data.orderId,
        organizationId: user.organizationId,
        status: { notIn: ["CANCELLED", "DELIVERED"] },
        branch: user.scopeAllBranches ? {} : { id: { in: user.branchIds } },
      },
      select: { id: true, number: true, branchId: true, status: true },
    }),
    prisma.product.findFirst({
      where: { id: parsed.data.productId, organizationId: user.organizationId, status: "ACTIVE", productType: "OPTICAL_FRAME", inventoryTracked: true },
      select: {
        id: true, sku: true, name: true, purchaseCost: true, retailPrice: true, taxRate: true,
        variants: { where: { status: "ACTIVE" }, select: { id: true, sku: true, color: true, size: true } },
      },
    }),
    prisma.supplier.findFirst({
      where: { id: parsed.data.supplierId, organizationId: user.organizationId, status: "ACTIVE" },
      select: { id: true, name: true, currencyCode: true },
    }),
    prisma.organization.findUnique({ where: { id: user.organizationId }, select: { baseCurrencyCode: true } }),
  ]);
  if (!order) return { error: "Optical order not found in your branch scope or is already closed." };
  if (!product) return { error: "Choose an active, stock-tracked optical frame." };
  if (!supplier) return { error: "Choose an active supplier in this organization." };
  if (!organization) throw new Error("Organization not found while creating frame procurement.");
  const variant = parsed.data.variantId ? product.variants.find((candidate) => candidate.id === parsed.data.variantId) : null;
  if (parsed.data.variantId && !variant) return { error: "Choose a variant that belongs to the selected frame." };
  if (product.variants.length && !variant) return { error: "Choose a frame variant before ordering." };
  const [existingFrameLine, existingFrameReservation] = await Promise.all([
    prisma.opticalOrderItem.findFirst({
      where: { orderId: order.id, productId: product.id, variantId: variant?.id ?? null },
      select: { id: true },
    }),
    prisma.opticalOrderStockReservation.findFirst({
      where: {
        opticalOrderId: order.id,
        productId: product.id,
        variantId: variant?.id ?? null,
        status: { in: ["RESERVED", "CONSUMED"] },
      },
      select: { id: true },
    }),
  ]);
  if (existingFrameLine || existingFrameReservation) return { error: "This frame is already included in the optical order." };
  const supplierUnitCost = new Prisma.Decimal(parsed.data.supplierUnitCost);
  const exchangeRate = new Prisma.Decimal(parsed.data.exchangeRate);
  if (supplier.currencyCode === organization.baseCurrencyCode && !exchangeRate.equals(1)) {
    return { error: "Use an exchange rate of 1 when supplier and organization currencies match." };
  }
  const baseUnitCost = supplierUnitCost.mul(exchangeRate).toDecimalPlaces(2);
  const tax = baseUnitCost.mul(parsed.data.quantity).mul(product.taxRate).div(100).toDecimalPlaces(2);
  const purchaseOrderNumber = `PO-${new Date().getFullYear()}-${randomBytes(4).toString("hex").toUpperCase()}`;
  const frameDescription = `${variant?.sku ?? product.sku} · ${product.name}`;
  try {
    await prisma.$transaction(async (tx) => {
      const stage = await tx.opticalOrderWorkflowStage.findFirst({
        where: { orderId: order.id, code: "FRAME_REQUEST", status: { notIn: ["COMPLETED", "SKIPPED"] } },
        select: { id: true },
      });
      if (!stage) throw new Error("The frame workflow stage is not open for procurement.");
      const existing = await tx.opticalFrameProcurementRequest.findFirst({
        where: { opticalOrderId: order.id, status: { in: ["PENDING_APPROVAL", "ORDERED", "RECEIVED"] } },
        select: { id: true },
      });
      if (existing) throw new Error("A frame procurement request already exists for this order.");
      const purchaseOrder = await tx.purchaseOrder.create({
        data: {
          organizationId: user.organizationId,
          number: purchaseOrderNumber,
          supplierId: supplier.id,
          branchId: order.branchId,
          total: baseUnitCost.mul(parsed.data.quantity).plus(tax).toDecimalPlaces(2),
          currencyCode: supplier.currencyCode,
          exchangeRate,
          status: "PENDING_APPROVAL",
          expectedAt: parsed.data.expectedAt ? new Date(`${parsed.data.expectedAt}T00:00:00.000Z`) : null,
          notes: [
            `Optical frame procurement for order ${order.number}.`,
            `Frame: ${frameDescription}.`,
            parsed.data.supplierReference ? `Supplier reference: ${parsed.data.supplierReference}.` : "",
          ].filter(Boolean).join("\n"),
          items: {
            create: {
              productId: product.id,
              variantId: variant?.id ?? null,
              quantityOrdered: parsed.data.quantity,
              unitCost: baseUnitCost,
              supplierUnitCost,
              landedUnitCost: baseUnitCost,
              originalCurrencyAmount: supplierUnitCost.mul(parsed.data.quantity),
              taxRate: product.taxRate,
            },
          },
        },
        include: { items: { select: { id: true } } },
      });
      const purchaseOrderItem = purchaseOrder.items[0];
      if (!purchaseOrderItem) throw new Error("Frame purchase order line was not created.");
      const procurement = await tx.opticalFrameProcurementRequest.create({
        data: {
          organizationId: user.organizationId,
          branchId: order.branchId,
          opticalOrderId: order.id,
          productId: product.id,
          variantId: variant?.id ?? null,
          supplierId: supplier.id,
          purchaseOrderId: purchaseOrder.id,
          purchaseOrderItemId: purchaseOrderItem.id,
          quantity: parsed.data.quantity,
          supplierUnitCost,
          exchangeRate,
          createdById: user.id,
        },
      });
      await tx.auditLog.createMany({
        data: [
          {
            organizationId: user.organizationId,
            actorId: user.id,
            action: "optical_frame_procurement.requested",
            entity: "OpticalFrameProcurementRequest",
            entityId: procurement.id,
            branchId: order.branchId,
            metadata: { opticalOrderId: order.id, purchaseOrderId: purchaseOrder.id, productId: product.id, variantId: variant?.id ?? null, quantity: parsed.data.quantity },
          },
          {
            organizationId: user.organizationId,
            actorId: user.id,
            action: "purchase_order.requested",
            entity: "PurchaseOrder",
            entityId: purchaseOrder.id,
            branchId: order.branchId,
            metadata: { opticalFrameProcurementId: procurement.id },
          },
        ],
      });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Frame procurement changed concurrently. Refresh and retry." };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { error: "A frame procurement request already exists for this order." };
    if (error instanceof Error && (error.message.startsWith("The frame workflow stage") || error.message.startsWith("A frame procurement request") || error.message.startsWith("Frame purchase order line"))) {
      return { error: error.message };
    }
    throw error;
  }
  revalidatePath("/orders");
  revalidatePath("/purchasing");
  return { success: "Frame purchase order submitted for approval." };
}

export async function reserveReceivedOpticalOrderFrameAction(procurementId: string) {
  const user = await requirePermission("manage_optical_workflow");
  const parsed = z.uuid().safeParse(procurementId);
  if (!parsed.success) return { error: "Select a valid frame procurement request." };
  const prisma = getPrisma();
  try {
    await prisma.$transaction(async (tx) => {
      const procurement = await tx.opticalFrameProcurementRequest.findFirst({
        where: {
          id: parsed.data,
          organizationId: user.organizationId,
          status: "RECEIVED",
          branch: user.scopeAllBranches ? {} : { id: { in: user.branchIds } },
        },
        include: {
          product: { select: { id: true, sku: true, name: true, retailPrice: true, taxRate: true } },
          variant: { select: { id: true, sku: true, color: true, size: true, retailPrice: true } },
          purchaseOrder: { select: { number: true } },
          opticalOrder: {
            select: {
              id: true,
              number: true,
              branchId: true,
              status: true,
              saleId: true,
              items: { select: { productId: true, variantId: true, quantity: true } },
            },
          },
        },
      });
      if (!procurement || !procurement.purchaseOrder) throw new Error("Received frame procurement was not found in your branch scope.");
      if (!await hasWorkspaceOrderAssignment(tx, user, procurement.opticalOrderId, { stageCodes: ["FRAME_REQUEST"] })) {
        throw new Error("The frame procurement step is not assigned to your employee profile.");
      }
      if (["CANCELLED", "DELIVERED"].includes(procurement.opticalOrder.status)) throw new Error("Optical order is already closed.");
      const stage = await tx.opticalOrderWorkflowStage.findFirst({
        where: { orderId: procurement.opticalOrderId, code: "FRAME_REQUEST", status: { notIn: ["COMPLETED", "SKIPPED"] } },
        select: { id: true },
      });
      if (!stage) throw new Error("The frame workflow stage is not open for stock reservation.");
      const existing = await tx.opticalOrderStockReservation.findFirst({
        where: {
          opticalOrderId: procurement.opticalOrderId,
          productId: procurement.productId,
          variantId: procurement.variantId,
          status: { in: ["RESERVED", "CONSUMED"] },
        },
        select: { id: true },
      });
      if (existing) throw new Error("This frame is already reserved for the optical order.");
      const unitCost = procurement.supplierUnitCost.mul(procurement.exchangeRate).toDecimalPlaces(2);
      const costs = await reserveOrderInventory(tx, {
        organizationId: user.organizationId,
        opticalOrderId: procurement.opticalOrderId,
        branchId: procurement.branchId,
        productId: procurement.productId,
        variantId: procurement.variantId,
        quantity: procurement.quantity,
        actorId: user.id,
        expectedUnitCost: unitCost,
      });
      const weightedCost = costs.length
        ? costs.reduce((total, allocation) => total.plus(allocation.unitCost.mul(allocation.quantity)), new Prisma.Decimal(0)).div(procurement.quantity).toDecimalPlaces(2)
        : unitCost;
      const retailPrice = procurement.variant?.retailPrice ?? procurement.product.retailPrice;
      const description = `${procurement.variant?.sku ?? procurement.product.sku} · ${procurement.product.name}${procurement.variant ? ` · ${[procurement.variant.color, procurement.variant.size].filter(Boolean).join(" ")}` : ""}`;
      const existingFrameQuantity = procurement.opticalOrder.items
        .filter((item) => item.productId === procurement.productId && item.variantId === procurement.variantId)
        .reduce((quantity, item) => quantity + item.quantity, 0);
      if (existingFrameQuantity > 0 && existingFrameQuantity < procurement.quantity) {
        throw new Error("The existing frame invoice line quantity is lower than the received procurement quantity.");
      }
      if (existingFrameQuantity === 0) {
        const invoiceLine = await addLineToOpticalInvoice(tx, {
          saleId: procurement.opticalOrder.saleId,
          organizationId: user.organizationId,
          branchId: procurement.branchId,
          actorId: user.id,
          quantity: procurement.quantity,
          unitPrice: retailPrice,
          taxRate: procurement.product.taxRate,
        });
        const changed = await tx.opticalOrder.updateMany({
          where: { id: procurement.opticalOrderId, status: { notIn: ["CANCELLED", "DELIVERED"] } },
          data: { total: { increment: invoiceLine.total } },
        });
        if (changed.count !== 1) throw new Error("Optical order changed before the frame could be reserved.");
        await tx.opticalOrderItem.create({
          data: {
            orderId: procurement.opticalOrderId,
            productId: procurement.productId,
            variantId: procurement.variantId,
            description,
            quantity: procurement.quantity,
            unitPrice: retailPrice,
            unitCostSnapshot: weightedCost,
            costSnapshot: weightedCost.mul(procurement.quantity),
          },
        });
        await tx.saleItem.create({
          data: {
            saleId: invoiceLine.saleId,
            productId: procurement.productId,
            variantId: procurement.variantId,
            descriptionSnapshot: description,
            skuSnapshot: procurement.variant?.sku ?? procurement.product.sku,
            quantity: procurement.quantity,
            unitPrice: retailPrice,
            taxAmount: invoiceLine.tax,
            originalUnitPrice: retailPrice,
            discountAmount: new Prisma.Decimal(0),
            unitCostSnapshot: weightedCost,
            costSnapshot: weightedCost.mul(procurement.quantity),
          },
        });
        if (invoiceLine.customerId) {
          await writeCustomerEvent(tx, {
            organizationId: user.organizationId,
            customerId: invoiceLine.customerId,
            branchId: procurement.branchId,
            actorId: user.id,
            type: "ORDER",
            title: `Frame added to ${procurement.opticalOrder.number}`,
            description: `${description} · invoice increased by ${invoiceLine.total.toFixed(2)} ${invoiceLine.currencyCode}.`,
          });
        }
      }
      await tx.opticalOrderEvent.create({
        data: {
          orderId: procurement.opticalOrderId,
          actorId: user.id,
          status: procurement.opticalOrder.status,
          description: `Reserved received frame for ${procurement.purchaseOrder.number}: ${description} × ${procurement.quantity}.`,
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: user.organizationId,
          actorId: user.id,
          action: "optical_frame_procurement.reserved",
          entity: "OpticalFrameProcurementRequest",
          entityId: procurement.id,
          branchId: procurement.branchId,
          metadata: { opticalOrderId: procurement.opticalOrderId, saleId: procurement.opticalOrder.saleId, productId: procurement.productId, variantId: procurement.variantId, quantity: procurement.quantity, invoiceLineAlreadyPresent: existingFrameQuantity > 0 },
        },
      });
    }, { isolationLevel: "Serializable" });
    revalidatePath("/orders");
    revalidatePath("/inventory");
    revalidatePath("/invoices");
    revalidatePath("/finance");
    revalidatePath("/accounting");
    revalidatePath("/customers");
    return { success: "Received frame is reserved for this order." };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Frame stock changed concurrently. Refresh and retry." };
    if (error instanceof Error && (
      error.message.startsWith("Received frame procurement") ||
      error.message.startsWith("Optical order is already closed") ||
      error.message.startsWith("The frame workflow stage") ||
      error.message.startsWith("This frame is already reserved") ||
      error.message.startsWith("Tracked lot quantities") ||
      error.message.startsWith("Stock changed while reserving") ||
      error.message.startsWith("Not enough unreserved") ||
      error.message.startsWith("Optical order changed") ||
      error.message.startsWith("The existing frame invoice line quantity") ||
      error.message.startsWith("An active invoice is required") ||
      error.message.startsWith("Optical order invoice changed") ||
      error.message.startsWith("An open fiscal period is required to post the optical invoice adjustment") ||
      error.message.startsWith("Configure receivable, sales and tax accounts") ||
      error.message.startsWith("Optical invoice customer receivable")
    )) return { error: error.message };
    throw error;
  }
}

async function notifyOpticalWorkflowUsers(
  tx: Prisma.TransactionClient,
  input: {
    organizationId: string;
    branchId: string;
    orderId: string;
    orderNumber: string;
    issueId: string;
    issueNumber: string;
    severity: string;
    userIds: (string | null | undefined)[];
    excludeUserId: string;
  },
) {
  const recipients = [...new Set(input.userIds.filter((id): id is string => Boolean(id) && id !== input.excludeUserId))];
  if (!recipients.length) return;
  await tx.userNotification.createMany({
    data: recipients.map((userId) => ({
      organizationId: input.organizationId,
      branchId: input.branchId,
      userId,
      type: "optical_workflow.issue_reported",
      title: `${input.severity} optical workflow issue reported`,
      message: `${input.issueNumber}: an issue needs attention on optical order ${input.orderNumber}.`,
      href: `/orders#optical-order-${input.orderId}`,
      sourceId: input.issueId,
    })),
    skipDuplicates: true,
  });
}

export async function updateOpticalOrderWorkflowStageAction(input: {
  stageId: string;
  action: "START" | "COMPLETE" | "RECEIVE" | "REJECT" | "REOPEN" | "ASSIGN" | "ROUTE_TO_GROUP" | "CLAIM" | "SKIP" | "SET_DEADLINE";
  notes: string;
  checklistResults?: Record<string, boolean>;
  assignedEmployeeId?: string;
  assignedDepartmentId?: string;
  assignedRoleId?: string;
  dueAt?: string;
  handedToName?: string;
  receivedByName?: string;
  identityRef?: string;
  signatureRef?: string;
  supplierReference?: string;
  dispatchReference?: string;
}) {
  const user = await requireAnyPermission(["manage_optical_workflow", "view_optical_workflow", ...WORKFLOW_STEP_PERMISSIONS]);
  const parsed = z.object({
    stageId: z.uuid(),
    action: z.enum(["START", "COMPLETE", "RECEIVE", "REJECT", "REOPEN", "ASSIGN", "ROUTE_TO_GROUP", "CLAIM", "SKIP", "SET_DEADLINE"]),
    notes: z.string().trim().max(1000),
    checklistResults: z.record(z.string(), z.boolean()).optional().default({}),
    assignedEmployeeId: z.union([z.uuid(), z.literal("")]).optional(),
    assignedDepartmentId: z.union([z.uuid(), z.literal("")]).optional(),
    assignedRoleId: z.union([z.uuid(), z.literal("")]).optional(),
    dueAt: z.union([z.iso.date(), z.literal("")]).optional(),
    handedToName: z.string().trim().max(120).optional(),
    receivedByName: z.string().trim().max(120).optional(),
    identityRef: z.string().trim().max(100).optional(),
    signatureRef: z.string().trim().max(500).optional(),
    supplierReference: z.string().trim().max(120).optional(),
    dispatchReference: z.string().trim().max(120).optional(),
  }).safeParse(input);
  if (!parsed.success) return { error: "Review the workflow update." };
  if (parsed.data.action === "REJECT" && parsed.data.notes.length < 3) return { error: "Provide a clear rejection reason." };
  if (parsed.data.action === "SKIP" && parsed.data.notes.length < 3) return { error: "Record why this optional step was not required." };
  if (parsed.data.action === "ASSIGN" && !parsed.data.assignedEmployeeId) return { error: "Choose an employee for this assignment." };
  if (parsed.data.action === "SET_DEADLINE" && !parsed.data.dueAt) return { error: "Choose a valid stage deadline." };

  const prisma = getPrisma();
  try {
    await prisma.$transaction(async (tx) => {
      const actorEmpAnyBranch = await tx.employee.findFirst({
        where: { userId: user.id, status: "ACTIVE", branch: { organizationId: user.organizationId } },
        select: { id: true, branchId: true, departmentId: true, department: { select: { name: true } }, fullName: true, employeeNumber: true, branch: { select: { isMainHub: true } } },
      });
      const canCrossBranch = canUserWorkCrossBranchAtHub({
        isMainHubEmployee: Boolean(actorEmpAnyBranch?.branch.isMainHub),
        permissions: user.permissions,
        roles: user.roles,
      });
      const stage = await findAccessibleOpticalWorkflowStage(tx, {
        id: parsed.data.stageId,
        organizationId: user.organizationId,
        scopeAllBranches: user.scopeAllBranches || canCrossBranch,
        branchIds: user.branchIds,
      });
      if (!stage) throw new Error("Workflow stage not found in your branch scope.");
      if (parsed.data.action === "RECEIVE" && stage.code !== "MAIN_BRANCH_RECEPTION") throw new Error("Only main-branch reception can be confirmed with this action.");
      const actorEmployee = actorEmpAnyBranch && actorEmpAnyBranch.branchId === stage.branchId
        ? actorEmpAnyBranch
        : actorEmpAnyBranch && canCrossBranch
          ? actorEmpAnyBranch
          : null;
      if (parsed.data.action === "RECEIVE" && (!actorEmployee || actorEmployee.id !== stage.assignedEmployeeId)) {
        throw new Error("Only the employee assigned to receive this order can confirm its arrival.");
      }
      const isSupervisor = isOpticalWorkflowSupervisor(user);
      const isBranchManager = user.id === stage.branch.manager?.userId;
      const hasStepPermission = canPerformWorkflowStageByPermission({
        stageCode: stage.code,
        permissions: user.permissions,
        roles: user.roles,
      });
      const isExecutionAction = ["START", "COMPLETE", "RECEIVE", "REJECT", "CLAIM", "SKIP"].includes(parsed.data.action);
      if (isExecutionAction && !hasStepPermission) {
        throw new Error("You do not have permission to perform this workflow step.");
      }
      const actorRoleIds = (await tx.userRole.findMany({ where: { userId: user.id }, select: { roleId: true } })).map(({ roleId }) => roleId);
      const canClaim = parsed.data.action === "CLAIM"
        && stage.status === "READY"
        && !stage.assignedEmployeeId
        && Boolean(actorEmployee)
        && hasStepPermission
        && (hasStepPermission || canClaimOpticalWorkflowStage({
          employeeDepartmentId: actorEmployee?.departmentId ?? null,
          employeeDepartmentName: actorEmployee?.department?.name ?? null,
          employeeRoleIds: actorRoleIds,
          assignedDepartmentId: stage.assignedDepartmentId,
          assignedDepartmentName: stage.assignedDepartment,
          assignedRoleId: stage.assignedRoleId,
        }));
      const canWorkAssignedStage = canActOnOpticalWorkflowStage({
        userId: user.id,
        employeeId: actorEmployee?.id ?? null,
        assignedEmployeeId: stage.assignedEmployeeId,
        branchManagerUserId: stage.branch.manager?.userId ?? null,
        isSupervisor,
        workspaceOnly: user.workspaceOnly,
        hasStepPermission,
      });
      if (!canWorkAssignedStage && !canClaim) {
        throw new Error("This workflow step is not assigned to your employee profile.");
      }
      if (["ASSIGN", "ROUTE_TO_GROUP", "SET_DEADLINE", "REOPEN"].includes(parsed.data.action) && !user.workspaceOnly && !isSupervisor && !isBranchManager) {
        throw new Error("Only a workflow supervisor can reassign, reopen, or change workflow deadlines.");
      }
      if (user.workspaceOnly && ["ASSIGN", "ROUTE_TO_GROUP", "SET_DEADLINE", "REOPEN"].includes(parsed.data.action)) {
        throw new Error("Workspace-only accounts cannot reassign, reopen, or change workflow deadlines.");
      }
      const isHubOrderWorkflow = isHubSpokeOrder(stage.order.workflowTemplateSnapshot);
      const activeTransfer = await tx.opticalOrderBranchTransfer.findFirst({
        where: { orderId: stage.orderId, status: { in: ["REQUESTED", "DISPATCHED", "RETURN_REQUIRED", "RETURN_DISPATCHED"] } },
        select: { id: true },
      });
      const transferManagedStage = isHubOrderWorkflow && ["OUTBOUND_DELIVERY", "MAIN_BRANCH_RECEPTION", "RETURN_DELIVERY", "BRANCH_RECEPTION"].includes(stage.code);
      if (!transferManagedStage && activeTransfer && ["START", "COMPLETE", "RECEIVE", "REJECT", "CLAIM", "SKIP"].includes(parsed.data.action)) {
        throw new Error("Pause workflow changes until the active branch transfer is received or cancelled.");
      }

      const assignedEmployeeId = parsed.data.action === "ASSIGN"
        ? parsed.data.assignedEmployeeId!
        : parsed.data.action === "CLAIM"
          ? actorEmployee!.id
          : parsed.data.action === "ROUTE_TO_GROUP"
            ? null
            : stage.assignedEmployeeId;
      let assignedUserId: string | null = null;
      let assignedDepartmentId = stage.assignedDepartmentId;
      let assignedRoleId = stage.assignedRoleId;
      let assignedDepartmentName = stage.assignedDepartment;
      let assignedRoleName: string | null = null;
      let assignedEmployeeNameSnapshot = stage.assignedEmployee
        ? stage.assignedEmployee.fullName ?? stage.assignedEmployee.user?.fullName ?? stage.assignedEmployee.employeeNumber
        : null;
      if (parsed.data.action === "ASSIGN" || parsed.data.action === "CLAIM") {
        if (parsed.data.action === "CLAIM") {
          assignedUserId = user.id;
          assignedEmployeeNameSnapshot = actorEmployee?.fullName ?? user.fullName ?? actorEmployee?.employeeNumber ?? null;
        } else {
        const employee = await tx.employee.findFirst({
          where: { id: parsed.data.assignedEmployeeId!, branchId: stage.branchId, status: "ACTIVE", branch: { organizationId: user.organizationId } },
          select: { id: true, userId: true, fullName: true, employeeNumber: true, user: { select: { fullName: true } } },
        });
        if (!employee) throw new Error("Choose an active employee assigned to this branch.");
        assignedUserId = employee.userId;
        assignedEmployeeNameSnapshot = employee.fullName ?? employee.user?.fullName ?? employee.employeeNumber;
        }
      } else if (parsed.data.action === "ROUTE_TO_GROUP") {
        assignedDepartmentId = parsed.data.assignedDepartmentId || null;
        assignedRoleId = parsed.data.assignedRoleId || null;
        if (assignedDepartmentId) {
          const department = await tx.department.findFirst({
            where: { id: assignedDepartmentId, OR: [{ organizationId: user.organizationId }, { organizationId: null }] },
            select: { id: true, name: true },
          });
          if (!department) throw new Error("Choose a department in your organization.");
          assignedDepartmentName = department.name;
        } else {
          assignedDepartmentName = null;
        }
        if (assignedRoleId) {
          const role = await tx.role.findFirst({ where: { id: assignedRoleId, organizationId: user.organizationId }, select: { name: true } });
          if (!role) throw new Error("Choose a role in your organization.");
          assignedRoleName = role.name;
        }
        if (!assignedDepartmentId && !assignedRoleId) assignedDepartmentName = null;
      }

      let nextStatus = stage.status;
      if (parsed.data.action === "START") {
        if (stage.status !== "READY") throw new Error("Only a ready stage can be started.");
        nextStatus = "IN_PROGRESS";
      } else if (parsed.data.action === "COMPLETE" || parsed.data.action === "RECEIVE") {
        if (parsed.data.action === "RECEIVE" ? stage.status !== "READY" : !["READY", "IN_PROGRESS"].includes(stage.status)) {
          throw new Error(parsed.data.action === "RECEIVE" ? "Only a ready main-branch reception can be confirmed." : "Start this workflow step before completing it.");
        }
        const checklistItems = Array.isArray(stage.checklistSnapshot)
          ? stage.checklistSnapshot.filter((item): item is string => typeof item === "string")
          : [];
        const missingChecklistItems = checklistItems.filter((item) => parsed.data.checklistResults[item] !== true);
        if (missingChecklistItems.length) throw new Error("Complete every required workflow checklist item before finishing this step.");
        const dependencies = Array.isArray(stage.dependsOnCodes) ? stage.dependsOnCodes.filter((code): code is string => typeof code === "string") : [];
        const completedCodes = new Set((await tx.opticalOrderWorkflowStage.findMany({
          where: { orderId: stage.orderId, status: { in: ["COMPLETED", "SKIPPED"] } },
          select: { code: true },
        })).map(({ code }) => code));
        if (!isWorkflowStageUnlocked(dependencies, completedCodes)) throw new Error("Complete the required earlier stages before confirming this one.");
        const openIssues = await tx.opticalOrderIssue.count({
          where: {
            orderId: stage.orderId,
            status: { notIn: ["RESOLVED", "VERIFIED", "CLOSED"] },
            OR: [
              { stageId: stage.id },
              { stageId: null, severity: { in: ["HIGH", "CRITICAL"] } },
            ],
          },
        });
        if (openIssues) throw new Error("Resolve or formally verify this stage's open issues before completing it.");
        if (stage.code === "LENS_PROCUREMENT") {
          const requirements = await tx.lensProcurementRequirement.findMany({
            where: { opticalOrderId: stage.orderId },
            select: {
              status: true,
              quantity: true,
              productId: true,
              supplierId: true,
              receivedAt: true,
              verifiedSpecifications: true,
              purchaseOrder: {
                select: {
                  organizationId: true,
                  branchId: true,
                  supplierId: true,
                  status: true,
                  items: { select: { productId: true, quantityReceived: true } },
                },
              },
            },
          });
          if (!areLensProcurementRequirementsFulfilled(requirements, user.organizationId, stage.branchId)) {
            throw new Error("Link and verify the actual supplier lens orders before completing lens procurement.");
          }
        }
        if (stage.code === "INSURANCE_PROCESSING") {
          const claim = await tx.insuranceClaimRequest.findFirst({
            where: { opticalOrderId: stage.orderId, status: "COMPLETED" },
            select: { id: true },
          });
          if (!claim) throw new Error("Complete the linked insurance request before confirming insurance processing.");
        }
        if (stage.code === "FRAME_REQUEST") {
          if (parsed.data.notes.length < 10) throw new Error("Record the frame work performed and its inspection result.");
          const latestFrameProcurement = await tx.opticalFrameProcurementRequest.findFirst({
            where: { opticalOrderId: stage.orderId },
            orderBy: { createdAt: "desc" },
            select: { id: true, productId: true, variantId: true, status: true },
          });
          if (latestFrameProcurement && ["PENDING_APPROVAL", "ORDERED"].includes(latestFrameProcurement.status)) {
            throw new Error("Approve and receive the linked frame purchase order before completing this stage.");
          }
          if (latestFrameProcurement?.status === "REJECTED") {
            throw new Error("Replace the rejected frame procurement before completing this stage.");
          }
          if (latestFrameProcurement?.status === "RECEIVED") {
            const reservedFrame = await tx.opticalOrderStockReservation.count({
              where: {
                opticalOrderId: stage.orderId,
                productId: latestFrameProcurement.productId,
                variantId: latestFrameProcurement.variantId,
                status: { in: ["RESERVED", "CONSUMED"] },
              },
            });
            if (!reservedFrame) throw new Error("Reserve the received frame for this order before completing the stage.");
          }
        }
        if (stage.code === "ASSEMBLY" || stage.code === "FINAL_QUALITY_CONTROL") {
          const job = await tx.labJob.findFirst({
            where: { orderId: stage.orderId, status: "READY" },
            select: { id: true, number: true, qualityCheck: true },
          });
          if (!job) throw new Error("Complete the linked laboratory job before confirming assembly or final quality control.");
          if (stage.code === "FINAL_QUALITY_CONTROL" && !hasPassedLaboratoryQualityCheck(storedLaboratoryQualityCheck(job.qualityCheck))) {
            throw new Error("All recorded laboratory quality checks must pass before final order quality control.");
          }
        }
        if (stage.code === "CUSTOMER_NOTIFICATION" && parsed.data.notes.length < 3) {
          throw new Error("Record how and when the customer was notified.");
        }
        if (stage.code === "LENS_VERIFICATION") {
          const lensReqs = await tx.lensProcurementRequirement.findMany({
            where: { opticalOrderId: stage.orderId, status: { not: "CANCELLED" } },
            select: {
              status: true,
              quantity: true,
              productId: true,
              supplierId: true,
              receivedAt: true,
              verifiedSpecifications: true,
              purchaseOrder: {
                select: {
                  organizationId: true,
                  branchId: true,
                  supplierId: true,
                  status: true,
                  items: { select: { productId: true, quantityReceived: true } },
                },
              },
            },
          });
          if (lensReqs.length && !areLensProcurementRequirementsFulfilled(lensReqs, user.organizationId, stage.branchId)) {
            throw new Error("Link and verify the actual supplier lens orders before completing lens procurement.");
          }
        }
        if (stage.code === "FINAL_QC") {
          const job = await tx.labJob.findFirst({
            where: { orderId: stage.orderId },
            select: { id: true, status: true, qualityCheck: true },
          });
          if (job?.qualityCheck && !hasPassedLaboratoryQualityCheck(storedLaboratoryQualityCheck(job.qualityCheck))) {
            throw new Error("All recorded laboratory quality checks must pass before final order quality control.");
          }
        }
        if (stage.code === "DELIVERED" || stage.code === "CUSTOMER_DELIVERY") {
          if (stage.code === "DELIVERED" && stage.order.status !== "CUSTOMER_NOTIFIED") {
            throw new Error("Notify the customer and update the order before confirming delivery.");
          }
          if (!isOpticalOrderFullyPaid(stage.order.total, stage.order.paidAmount)) {
            throw new Error("Record full payment before confirming customer handover.");
          }
          const handover = await tx.opticalCustodyEvent.findFirst({
            where: { orderId: stage.orderId, eventType: "CUSTOMER_HANDOVER", status: "CONFIRMED" },
            select: { id: true },
          });
          if (!handover && !(stage.code === "CUSTOMER_DELIVERY" && parsed.data.receivedByName && parsed.data.receivedByName.length >= 2)) {
            throw new Error("Record and confirm the customer handover before completing delivery.");
          }
        }
        nextStatus = "COMPLETED";
      } else if (parsed.data.action === "REJECT") {
        if (!["READY", "IN_PROGRESS"].includes(stage.status)) throw new Error("Only a ready or in-progress stage can be rejected.");
        nextStatus = "REJECTED";
      } else if (parsed.data.action === "SKIP") {
        if (stage.required) throw new Error("Required workflow steps cannot be skipped.");
        if (stage.status !== "READY") throw new Error("Only a ready optional step can be marked not required.");
        const dependencies = Array.isArray(stage.dependsOnCodes) ? stage.dependsOnCodes.filter((code): code is string => typeof code === "string") : [];
        const completedCodes = new Set((await tx.opticalOrderWorkflowStage.findMany({
          where: { orderId: stage.orderId, status: { in: ["COMPLETED", "SKIPPED"] } },
          select: { code: true },
        })).map(({ code }) => code));
        if (!isWorkflowStageUnlocked(dependencies, completedCodes)) throw new Error("Complete the required earlier stages before skipping this optional step.");
        nextStatus = "SKIPPED";
      } else if (parsed.data.action === "REOPEN") {
        if (!["COMPLETED", "REJECTED"].includes(stage.status)) throw new Error("Only a completed or rejected stage can be returned for correction.");
        nextStatus = "READY";
      }
      const nextDueAt = parsed.data.action === "SET_DEADLINE" && parsed.data.dueAt
        ? new Date(`${parsed.data.dueAt}T00:00:00.000Z`)
        : stage.dueAt;

      const latestEvent = parsed.data.action === "REOPEN"
        ? await tx.opticalOrderWorkflowEvent.findFirst({ where: { stageId: stage.id }, orderBy: { createdAt: "desc" }, select: { id: true } })
        : null;
      const stagesToBlock: { id: string; branchId: string; code: string; label: string; status: string }[] = [];
      if (parsed.data.action === "REOPEN") {
        const orderStages = await tx.opticalOrderWorkflowStage.findMany({
          where: { orderId: stage.orderId },
          select: { id: true, branchId: true, code: true, status: true, dependsOnCodes: true, label: true },
        });
        const descendantCodes = new Set([stage.code]);
        let changedDescendants = true;
        while (changedDescendants) {
          changedDescendants = false;
          for (const candidate of orderStages) {
            const dependencies = Array.isArray(candidate.dependsOnCodes) ? candidate.dependsOnCodes.filter((code): code is string => typeof code === "string") : [];
            if (!descendantCodes.has(candidate.code) && dependencies.some((code) => descendantCodes.has(code))) {
              descendantCodes.add(candidate.code);
              changedDescendants = true;
            }
          }
        }
        const descendants = orderStages.filter((candidate) => candidate.id !== stage.id && descendantCodes.has(candidate.code));
        if (descendants.some((candidate) => ["IN_PROGRESS", "COMPLETED", "REJECTED"].includes(candidate.status))) {
          throw new Error("A later workflow stage has already started or completed. Resolve it before reopening this stage.");
        }
        stagesToBlock.push(...descendants.filter((candidate) => candidate.status === "READY"));
      }
      const changed = await tx.opticalOrderWorkflowStage.updateMany({
        where: {
          id: stage.id,
          status: stage.status,
          ...(parsed.data.action === "CLAIM" ? { assignedEmployeeId: null } : {}),
        },
        data: {
          status: nextStatus,
          assignedEmployeeId,
          assignedDepartment: assignedDepartmentName,
          assignedDepartmentId,
          assignedRoleId,
          dueAt: nextDueAt,
          ...(parsed.data.action === "START" || parsed.data.action === "RECEIVE" || (parsed.data.action === "COMPLETE" && stage.status === "READY") ? { startedAt: new Date() } : {}),
          ...(parsed.data.action === "REOPEN" ? { completedAt: null, startedAt: null, checklistResults: Prisma.DbNull } : {}),
          ...(["COMPLETE", "RECEIVE", "SKIP"].includes(parsed.data.action) ? { completedAt: new Date() } : {}),
          ...(["COMPLETE", "RECEIVE"].includes(parsed.data.action) ? { checklistResults: parsed.data.checklistResults as Prisma.InputJsonValue } : {}),
        },
      });
      if (changed.count !== 1) throw new Error("This workflow stage changed concurrently. Refresh and retry.");

      const event = await tx.opticalOrderWorkflowEvent.create({
        data: {
          organizationId: user.organizationId,
          branchId: stage.branchId,
          orderId: stage.orderId,
          stageId: stage.id,
          actorId: user.id,
          actorEmployeeId: actorEmployee?.id ?? null,
          actorNameSnapshot: user.fullName,
          roleSnapshot: user.roles.join(", "),
          action: parsed.data.action === "ASSIGN" ? "ASSIGNED"
            : parsed.data.action === "CLAIM" ? "CLAIMED"
              : parsed.data.action === "ROUTE_TO_GROUP" ? "ROUTED_TO_GROUP"
                : parsed.data.action === "SKIP" ? "STAGE_SKIPPED"
                  : parsed.data.action === "RECEIVE" ? "STAGE_RECEIVED"
                : parsed.data.action === "SET_DEADLINE" ? "DEADLINE_SET" : `STAGE_${parsed.data.action}`,
          previousStatus: stage.status,
          newStatus: nextStatus,
          previousAssignedEmployeeId: stage.assignedEmployeeId,
          newAssignedEmployeeId: assignedEmployeeId,
          previousAssignedEmployeeNameSnapshot: stage.assignedEmployee
            ? stage.assignedEmployee.fullName ?? stage.assignedEmployee.user?.fullName ?? stage.assignedEmployee.employeeNumber
            : null,
          newAssignedEmployeeNameSnapshot: assignedEmployeeNameSnapshot,
          previousDueAt: stage.dueAt,
          newDueAt: nextDueAt,
          notes: parsed.data.notes || (parsed.data.action === "ROUTE_TO_GROUP"
            ? [assignedDepartmentName, assignedRoleName].filter(Boolean).join(" · ") || "Routed to the general claim queue."
            : null),
          relatedEventId: latestEvent?.id ?? null,
        },
        select: { id: true },
      });

      // --- Integrated ERP ("one brain") transitions for hub-and-spoke stages ---
      if (parsed.data.action === "COMPLETE" && stage.code === "DOCUMENT_PREPARATION" && isHubOrderWorkflow && !stage.order.isHubOrder) {
        const hubBranch = await tx.branch.findFirst({
          where: { organizationId: user.organizationId, status: "ACTIVE", isMainHub: true, id: { not: stage.branchId } },
          select: { id: true },
        });
        if (hubBranch) {
          const existingTransfer = await tx.opticalOrderBranchTransfer.findFirst({
            where: { orderId: stage.orderId, status: { in: ["REQUESTED", "DISPATCHED", "RETURN_REQUIRED"] } },
            select: { id: true },
          });
          if (!existingTransfer) {
            await tx.opticalOrderBranchTransfer.create({
              data: {
                organizationId: user.organizationId,
                orderId: stage.orderId,
                sourceBranchId: stage.branchId,
                destinationBranchId: hubBranch.id,
                requestedById: user.id,
                status: "REQUESTED",
                requestNote: parsed.data.notes || "Auto-queued for delivery to main branch.",
              },
            });
          }
        }
      }
      if (parsed.data.action === "COMPLETE" && stage.code === "OUTBOUND_DELIVERY") {
        const transfer = await tx.opticalOrderBranchTransfer.findFirst({
          where: { orderId: stage.orderId, status: "REQUESTED" },
          select: { id: true, destinationBranchId: true },
        });
        if (transfer) {
          await tx.opticalOrderBranchTransfer.update({
            where: { id: transfer.id },
            data: {
              status: "DISPATCHED",
              dispatchedById: user.id,
              dispatchedAt: new Date(),
              dispatchReference: parsed.data.dispatchReference || `DSP-${stage.order.number}`,
              dispatchNote: parsed.data.notes || "Picked up by courier for main branch.",
            },
          });
        }
        await tx.opticalCustodyEvent.create({
          data: {
            organizationId: user.organizationId,
            branchId: stage.branchId,
            orderId: stage.orderId,
            eventType: "LAB_SENT",
            status: "CONFIRMED",
            actorId: user.id,
            handedToName: parsed.data.handedToName || user.fullName,
            receivedByName: parsed.data.receivedByName || "Courier in transit",
            identityRef: parsed.data.identityRef || null,
            signatureRef: parsed.data.signatureRef || null,
            note: parsed.data.notes || "Dispatched from branch to main hub.",
          },
        });
      }
        if (["COMPLETE", "RECEIVE"].includes(parsed.data.action) && stage.code === "MAIN_BRANCH_RECEPTION") {
        const transfer = await tx.opticalOrderBranchTransfer.findFirst({
          where: { orderId: stage.orderId, status: "DISPATCHED" },
          select: { id: true, destinationBranchId: true },
        });
        if (transfer) {
          await tx.opticalOrderBranchTransfer.update({
            where: { id: transfer.id },
            data: {
              status: "RECEIVED",
              receivedById: user.id,
              receivedAt: new Date(),
              receivedByName: parsed.data.receivedByName || stage.assignedEmployee?.fullName || stage.assignedEmployee?.user?.fullName || user.fullName,
              receiverIdentityRef: parsed.data.identityRef || null,
              receiverSignatureRef: parsed.data.signatureRef || null,
              receiptNote: parsed.data.notes || "Received in good condition at main branch.",
            },
          });
        }
        await tx.opticalCustodyEvent.create({
          data: {
            organizationId: user.organizationId,
            branchId: transfer?.destinationBranchId ?? stage.branchId,
            orderId: stage.orderId,
            eventType: "BRANCH_RECEIVED",
            status: "CONFIRMED",
            actorId: user.id,
            receivedByName: parsed.data.receivedByName || stage.assignedEmployee?.fullName || stage.assignedEmployee?.user?.fullName || user.fullName,
            identityRef: parsed.data.identityRef || null,
            signatureRef: parsed.data.signatureRef || null,
            note: parsed.data.notes || "Received at main branch.",
          },
        });
        const hasLensStep = await tx.opticalOrderWorkflowStage.count({
          where: { orderId: stage.orderId, code: { in: ["LENS_SPECS_FORWARD", "LENS_SUPPLIER_ORDER", "LENS_VERIFICATION"] } },
        });
        const targetOrderStatus: OpticalOrderStatus = hasLensStep ? "WAITING_FOR_LENSES" : "CONFIRMED";
        if (stage.order.status === "NEW" || stage.order.status === "CONFIRMED") {
          await tx.opticalOrder.update({ where: { id: stage.orderId }, data: { status: targetOrderStatus } });
          await tx.opticalOrderEvent.create({
            data: { orderId: stage.orderId, actorId: user.id, status: targetOrderStatus, description: parsed.data.notes || "Order received at main branch." },
          });
        }
      }
      if (parsed.data.action === "COMPLETE" && stage.code === "LENS_SUPPLIER_ORDER" && parsed.data.supplierReference) {
        await tx.opticalOrderEvent.create({
          data: { orderId: stage.orderId, actorId: user.id, status: "WAITING_FOR_LENSES", description: `Supplier ref: ${parsed.data.supplierReference}. ${parsed.data.notes}`.trim() },
        });
      }
      if (parsed.data.action === "COMPLETE" && stage.code === "LENS_VERIFICATION") {
        await tx.opticalOrder.update({
          where: { id: stage.orderId },
          data: { status: "IN_LABORATORY", labQueuedAt: new Date() },
        });
        await tx.opticalOrderEvent.create({
          data: { orderId: stage.orderId, actorId: user.id, status: "IN_LABORATORY", description: parsed.data.notes || "Lenses verified against original order and added to lab queue." },
        });
        const existingJob = await tx.labJob.findFirst({ where: { orderId: stage.orderId }, select: { id: true } });
        if (!existingJob) {
          const jobNumber = `LAB-${new Date().getFullYear()}-${randomBytes(3).toString("hex").toUpperCase()}`;
          await tx.labJob.create({
            data: {
              organizationId: user.organizationId,
              branchId: stage.branchId,
              customerId: stage.order.customerId,
              orderId: stage.orderId,
              createdById: user.id,
              number: jobNumber,
              status: "PREPARING",
              cost: new Prisma.Decimal("0.00"),
              events: { create: { actorId: user.id, status: "PREPARING", note: parsed.data.notes || "Lenses verified; queued for laboratory cutting & fitting." } },
            },
          });
        } else {
          await tx.labJobEvent.create({
            data: { jobId: existingJob.id, actorId: user.id, status: "PREPARING", note: parsed.data.notes || "Lenses verified; queued for laboratory cutting & fitting." },
          });
        }
      }
      if (parsed.data.action === "COMPLETE" && stage.code === "LAB_CUTTING_FITTING") {
        await tx.opticalOrder.update({
          where: { id: stage.orderId },
          data: { status: "IN_LABORATORY" },
        });
        const existingJob = await tx.labJob.findFirst({ where: { orderId: stage.orderId }, select: { id: true, status: true } });
        if (!existingJob) {
          const jobNumber = `LAB-${new Date().getFullYear()}-${randomBytes(3).toString("hex").toUpperCase()}`;
          await tx.labJob.create({
            data: {
              organizationId: user.organizationId,
              branchId: stage.branchId,
              customerId: stage.order.customerId,
              orderId: stage.orderId,
              createdById: user.id,
              number: jobNumber,
              status: "RECEIVED",
              cost: new Prisma.Decimal("0.00"),
              events: { create: { actorId: user.id, status: "RECEIVED", note: parsed.data.notes || "Cutting and fitting completed; sent to final assembly." } },
            },
          });
        } else if (!["READY", "CANCELLED"].includes(existingJob.status)) {
          await tx.labJob.update({ where: { id: existingJob.id }, data: { status: "RECEIVED" } });
          await tx.labJobEvent.create({
            data: { jobId: existingJob.id, actorId: user.id, status: "RECEIVED", note: parsed.data.notes || "Retrieved from lab for final assembly." },
          });
        }
      }
      if (parsed.data.action === "COMPLETE" && stage.code === "FINAL_ASSEMBLY") {
        await tx.opticalOrder.update({ where: { id: stage.orderId }, data: { status: "QUALITY_CONTROL" } });
        await tx.opticalOrderEvent.create({
          data: { orderId: stage.orderId, actorId: user.id, status: "QUALITY_CONTROL", description: parsed.data.notes || "Final assembly, cleaning, case & accessories completed." },
        });
        const existingJob = await tx.labJob.findFirst({ where: { orderId: stage.orderId }, select: { id: true, status: true } });
        if (existingJob && !["READY", "CANCELLED"].includes(existingJob.status)) {
          await tx.labJob.update({ where: { id: existingJob.id }, data: { status: "QUALITY_CONTROL" } });
          await tx.labJobEvent.create({
            data: { jobId: existingJob.id, actorId: user.id, status: "QUALITY_CONTROL", note: parsed.data.notes || "Final assembly, cleaning, case & accessories completed." },
          });
        }
      }
      if (parsed.data.action === "COMPLETE" && (stage.code === "FINAL_QUALITY_CONTROL" || stage.code === "FINAL_QC") && ["QUALITY_CONTROL", "IN_LABORATORY", "CONFIRMED"].includes(stage.order.status)) {
        const orderChanged = await tx.opticalOrder.updateMany({
          where: { id: stage.orderId, status: { in: ["QUALITY_CONTROL", "IN_LABORATORY", "CONFIRMED"] } },
          data: { status: "READY" },
        });
        if (orderChanged.count !== 1) throw new Error("The optical order status changed during final quality review.");
        const existingJob = await tx.labJob.findFirst({ where: { orderId: stage.orderId }, select: { id: true, status: true } });
        if (existingJob && existingJob.status !== "CANCELLED") {
          await tx.labJob.update({ where: { id: existingJob.id }, data: { status: "READY", qualityCheckedById: user.id, qualityCheckedAt: new Date() } });
          await tx.labJobEvent.create({
            data: { jobId: existingJob.id, actorId: user.id, status: "READY", note: parsed.data.notes || "Final optical order quality control passed." },
          });
        }
        await tx.opticalOrderEvent.create({
          data: { orderId: stage.orderId, actorId: user.id, status: "READY", description: parsed.data.notes || "Final optical order quality control passed." },
        });
        await writeCustomerEvent(tx, {
          organizationId: user.organizationId,
          customerId: stage.order.customerId,
          branchId: stage.branchId,
          actorId: user.id,
          type: "ORDER",
          title: `Order ${stage.order.number} ready for customer`,
          description: parsed.data.notes,
        });
      }
      if (parsed.data.action === "COMPLETE" && stage.code === "RETURN_DELIVERY") {
        await tx.opticalCustodyEvent.create({
          data: {
            organizationId: user.organizationId,
            branchId: stage.branchId,
            orderId: stage.orderId,
            eventType: "LAB_RECEIVED",
            status: "CONFIRMED",
            actorId: user.id,
            handedToName: parsed.data.handedToName || user.fullName,
            receivedByName: parsed.data.receivedByName || "Courier return transit",
            identityRef: parsed.data.identityRef || null,
            signatureRef: parsed.data.signatureRef || null,
            note: parsed.data.notes || `Return dispatch ref: ${parsed.data.dispatchReference || stage.order.number}`,
          },
        });
      }
      if (parsed.data.action === "COMPLETE" && stage.code === "BRANCH_RECEPTION") {
        await tx.opticalCustodyEvent.create({
          data: {
            organizationId: user.organizationId,
            branchId: stage.branchId,
            orderId: stage.orderId,
            eventType: "BRANCH_RECEIVED",
            status: "CONFIRMED",
            actorId: user.id,
            receivedByName: parsed.data.receivedByName || user.fullName,
            identityRef: parsed.data.identityRef || null,
            signatureRef: parsed.data.signatureRef || null,
            note: parsed.data.notes || "Finished eyewear received in good condition at origin branch.",
          },
        });
        await tx.opticalOrder.update({ where: { id: stage.orderId }, data: { status: "CUSTOMER_NOTIFIED" } });
        await tx.opticalOrderEvent.create({
          data: { orderId: stage.orderId, actorId: user.id, status: "CUSTOMER_NOTIFIED", description: parsed.data.notes || "Confirmed at origin branch; ready for customer handover." },
        });
      }
      if (parsed.data.action === "COMPLETE" && stage.code === "CUSTOMER_NOTIFICATION" && stage.order.status === "READY") {
        const orderChanged = await tx.opticalOrder.updateMany({
          where: { id: stage.orderId, status: "READY" },
          data: { status: "CUSTOMER_NOTIFIED" },
        });
        if (orderChanged.count !== 1) throw new Error("The optical order status changed while recording customer notification.");
        await tx.opticalOrderEvent.create({
          data: { orderId: stage.orderId, actorId: user.id, status: "CUSTOMER_NOTIFIED", description: parsed.data.notes },
        });
        await writeCustomerEvent(tx, {
          organizationId: user.organizationId,
          customerId: stage.order.customerId,
          branchId: stage.branchId,
          actorId: user.id,
          type: "ORDER",
          title: `Order ${stage.order.number} customer notified`,
          description: parsed.data.notes,
        });
      }
      if (parsed.data.action === "COMPLETE" && (stage.code === "DELIVERED" || stage.code === "CUSTOMER_DELIVERY")) {
        if (stage.code === "CUSTOMER_DELIVERY" && parsed.data.receivedByName && parsed.data.receivedByName.length >= 2) {
          const existingHandover = await tx.opticalCustodyEvent.findFirst({
            where: { orderId: stage.orderId, eventType: "CUSTOMER_HANDOVER", status: "CONFIRMED" },
            select: { id: true },
          });
          if (!existingHandover) {
            await tx.opticalCustodyEvent.create({
              data: {
                organizationId: user.organizationId,
                branchId: stage.branchId,
                orderId: stage.orderId,
                eventType: "CUSTOMER_HANDOVER",
                status: "CONFIRMED",
                actorId: user.id,
                handedToName: parsed.data.handedToName || user.fullName,
                receivedByName: parsed.data.receivedByName,
                identityRef: parsed.data.identityRef || null,
                signatureRef: parsed.data.signatureRef || null,
                note: parsed.data.notes || (stage.order.warrantyIncluded ? "Handed over with warranty." : "Handed over to customer."),
              },
            });
          }
        }
        const orderChanged = await tx.opticalOrder.updateMany({
          where: { id: stage.orderId, status: { in: ["READY", "CUSTOMER_NOTIFIED"] } },
          data: { status: "DELIVERED", deliveredAt: new Date() },
        });
        if (orderChanged.count !== 1) throw new Error("The optical order status changed before delivery could be recorded.");
        await tx.opticalOrderEvent.create({
          data: { orderId: stage.orderId, actorId: user.id, status: "DELIVERED", description: parsed.data.notes || "Order delivered to customer." },
        });
        await writeCustomerEvent(tx, {
          organizationId: user.organizationId,
          customerId: stage.order.customerId,
          branchId: stage.branchId,
          actorId: user.id,
          type: "ORDER",
          title: `Order ${stage.order.number} delivered`,
          description: parsed.data.notes,
        });
      }

      if ((parsed.data.action === "ASSIGN" || parsed.data.action === "CLAIM") && assignedEmployeeId) {
        if (assignedUserId && assignedUserId !== user.id) {
          await tx.userNotification.create({
            data: {
              organizationId: user.organizationId,
              userId: assignedUserId,
              branchId: stage.branchId,
              type: "optical_workflow.stage_assigned",
              title: "Optical order stage assigned",
              message: `${stage.order.number}: ${stage.label}`,
              href: "/orders",
              sourceId: event.id,
            },
          });
        }
      }

      for (const candidate of stagesToBlock) {
        const blocked = await tx.opticalOrderWorkflowStage.updateMany({
          where: { id: candidate.id, status: "READY" },
          data: { status: "BLOCKED" },
        });
        if (!blocked.count) throw new Error("A dependent stage changed while the correction was being returned.");
        await tx.opticalOrderWorkflowEvent.create({
          data: {
            organizationId: user.organizationId,
            branchId: candidate.branchId,
            orderId: stage.orderId,
            stageId: candidate.id,
            actorId: user.id,
            actorNameSnapshot: user.fullName,
            roleSnapshot: user.roles.join(", "),
            action: "STAGE_BLOCKED_FOR_CORRECTION",
            previousStatus: "READY",
            newStatus: "BLOCKED",
            notes: `Waiting for correction in ${stage.label}.`,
            relatedEventId: event.id,
          },
        });
      }

      if (parsed.data.action === "REJECT") {
        const issueNumber = `ISS-${new Date().getFullYear()}-${randomBytes(4).toString("hex").toUpperCase()}`;
        const issue = await tx.opticalOrderIssue.create({
          data: {
            organizationId: user.organizationId,
            branchId: stage.branchId,
            orderId: stage.orderId,
            stageId: stage.id,
            linkedEventId: event.id,
            issueNumber,
            category: `${stage.code}_REJECTION`,
            severity: "NORMAL",
            description: parsed.data.notes,
            reportedById: user.id,
          },
          select: { id: true },
        });
        await notifyOpticalWorkflowUsers(tx, {
          organizationId: user.organizationId,
          branchId: stage.branchId,
          orderId: stage.orderId,
          orderNumber: stage.order.number,
          issueId: issue.id,
          issueNumber,
          severity: "NORMAL",
          userIds: [stage.order.branch.manager?.userId, stage.order.assignedEmployee?.userId, stage.assignedEmployee?.userId],
          excludeUserId: user.id,
        });
      }

      if (parsed.data.action === "COMPLETE" || parsed.data.action === "SKIP") {
        const remainingStages = await tx.opticalOrderWorkflowStage.findMany({
          where: { orderId: stage.orderId, status: "BLOCKED" },
          select: {
            id: true,
            code: true,
            label: true,
            branchId: true,
            dependsOnCodes: true,
            assignedDepartmentId: true,
            assignedRoleId: true,
            assignedEmployee: { select: { userId: true } },
          },
        });
        const completedCodes = new Set((await tx.opticalOrderWorkflowStage.findMany({
          where: { orderId: stage.orderId, status: { in: ["COMPLETED", "SKIPPED"] } },
          select: { code: true },
        })).map(({ code }) => code));
        const orderWorkflowSnapshot = jsonRecord(stage.order.workflowTemplateSnapshot);
        const defaultDueDays = Math.min(365, Math.max(0, jsonNumber(orderWorkflowSnapshot, "defaultDueDays") ?? 3));
        for (const candidate of remainingStages) {
          const dependencies = Array.isArray(candidate.dependsOnCodes) ? candidate.dependsOnCodes.filter((code): code is string => typeof code === "string") : [];
          if (!isWorkflowStageUnlocked(dependencies, completedCodes)) continue;
          const unlocked = await tx.opticalOrderWorkflowStage.updateMany({
            where: { id: candidate.id, status: "BLOCKED" },
            data: {
              status: "READY",
              dueAt: new Date(Date.now() + (getOpticalWorkflowStagePolicy(stage.order.workflowTemplateSnapshot, candidate.code).dueDays ?? defaultDueDays) * 86400000),
            },
          });
          if (unlocked.count) {
            const unlockedEvent = await tx.opticalOrderWorkflowEvent.create({
              data: {
                organizationId: user.organizationId,
                branchId: candidate.branchId,
                orderId: stage.orderId,
                stageId: candidate.id,
                actorNameSnapshot: "Workflow system",
                action: "STAGE_UNLOCKED",
                previousStatus: "BLOCKED",
                newStatus: "READY",
                notes: `Required stages completed before ${candidate.label}.`,
                relatedEventId: event.id,
              },
              select: { id: true },
            });
            const departmentUsers = candidate.assignedDepartmentId
              ? await tx.employee.findMany({
                  where: {
                    branchId: candidate.branchId,
                    status: "ACTIVE",
                    departmentId: candidate.assignedDepartmentId,
                    userId: { not: null },
                    user: { organizationId: user.organizationId },
                  },
                  select: { userId: true },
                })
              : [];
            const roleUsers = candidate.assignedRoleId
              ? await tx.userRole.findMany({
                  where: { roleId: candidate.assignedRoleId, user: { organizationId: user.organizationId, status: "ACTIVE" } },
                  select: { userId: true },
                })
              : [];
            const requiredPermCode = STAGE_CODE_TO_PERMISSION[candidate.code];
            const permUsers = requiredPermCode
              ? await tx.user.findMany({
                  where: {
                    organizationId: user.organizationId,
                    status: "ACTIVE",
                    OR: [
                      { roles: { some: { role: { permissions: { some: { permission: { code: requiredPermCode } } } } } } },
                      { permissionOverrides: { some: { granted: true, permission: { code: requiredPermCode } } } },
                    ],
                  },
                  select: { id: true },
                })
              : [];
            const assignedUserId = candidate.assignedEmployee?.userId;
            const recipients = [...new Set([
              assignedUserId,
              ...departmentUsers.map(({ userId }) => userId),
              ...roleUsers.map(({ userId }) => userId),
              ...permUsers.map(({ id }) => id),
            ].filter((userId): userId is string => Boolean(userId) && userId !== user.id))];
            if (recipients.length) {
              await tx.userNotification.createMany({
                data: recipients.map((userId) => ({
                  organizationId: user.organizationId,
                  userId,
                  branchId: candidate.branchId,
                  type: "optical_workflow.stage_ready",
                  title: "Optical workflow stage ready",
                  message: `${stage.order.number}: ${candidate.label}`,
                  href: "/my-workspace",
                  sourceId: unlockedEvent.id,
                })),
                skipDuplicates: true,
              });
            }
          }
        }
      }

      await tx.auditLog.create({
        data: {
          organizationId: user.organizationId,
          actorId: user.id,
          action: `optical_workflow.${parsed.data.action.toLowerCase()}`,
          entity: "OpticalOrderWorkflowStage",
          entityId: stage.id,
          branchId: stage.branchId,
          metadata: { orderId: stage.orderId, stageCode: stage.code, previousStatus: stage.status, newStatus: nextStatus },
        },
      });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Workflow changed concurrently. Refresh and retry." };
    if (error instanceof Error && (
      error.message.startsWith("Workflow stage not found") ||
      error.message.startsWith("You do not have permission to perform this workflow step") ||
      error.message.startsWith("This workflow step is not assigned") ||
      error.message.startsWith("Only a workflow supervisor") ||
      error.message.startsWith("Workspace-only accounts cannot") ||
      error.message.startsWith("Choose an active employee") ||
      error.message.startsWith("Only a ready") ||
      error.message.startsWith("Only a completed") ||
      error.message.startsWith("A later workflow stage") ||
      error.message.startsWith("A dependent stage changed") ||
      error.message.startsWith("Link and verify the actual supplier") ||
      error.message.startsWith("Complete the required earlier stages") ||
      error.message.startsWith("Upload the customer's frame/prescription card") ||
      error.message.startsWith("Complete the linked insurance request") ||
      error.message.startsWith("Record the frame work") ||
      error.message.startsWith("Upload frame work or inspection evidence") ||
      error.message.startsWith("Approve and receive the linked frame") ||
      error.message.startsWith("Replace the rejected frame") ||
      error.message.startsWith("Reserve the received frame") ||
      error.message.startsWith("Complete the linked laboratory job") ||
      error.message.startsWith("All recorded laboratory quality") ||
      error.message.startsWith("Record how and when") ||
      error.message.startsWith("The optical order must be ready") ||
      error.message.startsWith("Record full payment") ||
      error.message.startsWith("The optical order status changed") ||
      error.message.startsWith("Complete the required") ||
      error.message.startsWith("Resolve or formally") ||
      error.message.startsWith("This workflow stage changed")
    )) return { error: error.message };
    throw error;
  }
  revalidatePath("/orders");
  revalidatePath("/laboratory");
  revalidatePath("/purchasing");
  revalidatePath("/finance");
  revalidatePath("/insurance");
  revalidatePath("/invoices");
  revalidatePath("/my-workspace");
  return { success: "Workflow stage updated." };
}

export async function reportOpticalOrderIssueAction(input: {
  orderId: string;
  stageId: string;
  category: string;
  severity: string;
  description: string;
  linkedEventId: string;
}) {
  const user = await requireAnyPermission(["manage_optical_workflow", "view_optical_workflow", ...WORKFLOW_STEP_PERMISSIONS]);
  const parsed = z.object({
    orderId: z.uuid(),
    stageId: z.union([z.uuid(), z.literal("")]),
    category: z.enum(["DATA_ENTRY", "SUPPLIER_DEFECT", "MANUFACTURING_DEFECT", "CUSTOMER_INFORMATION", "PRESCRIPTION_MEASUREMENT", "TRANSPORT_DAMAGE", "PROCESS_SYSTEM", "UNKNOWN"]),
    severity: z.enum(["LOW", "NORMAL", "HIGH", "CRITICAL"]),
    description: z.string().trim().min(5).max(2000),
    linkedEventId: z.union([z.uuid(), z.literal("")]),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the issue details." };
  const prisma = getPrisma();
  const actorEmp = await prisma.employee.findFirst({
    where: { userId: user.id, status: "ACTIVE", branch: { organizationId: user.organizationId } },
    select: { id: true, branch: { select: { isMainHub: true } } },
  });
  const canCrossBranch = canUserWorkCrossBranchAtHub({
    isMainHubEmployee: Boolean(actorEmp?.branch.isMainHub),
    permissions: user.permissions,
    roles: user.roles,
  });
  const order = await prisma.opticalOrder.findFirst({
    where: { id: parsed.data.orderId, organizationId: user.organizationId, branch: user.scopeAllBranches || canCrossBranch ? {} : { id: { in: user.branchIds } } },
    select: {
      id: true,
      number: true,
      branchId: true,
      assignedEmployee: { select: { userId: true } },
      branch: { select: { manager: { select: { userId: true } } } },
    },
  });
  if (!order) return { error: "Order not found in your branch scope." };
  if (user.workspaceOnly && parsed.data.stageId) {
    const stageForCheck = await prisma.opticalOrderWorkflowStage.findFirst({
      where: { id: parsed.data.stageId, orderId: order.id },
      select: { code: true, assignedEmployeeId: true },
    });
    const allowedByStep = Boolean(stageForCheck && canPerformWorkflowStageByPermission({ stageCode: stageForCheck.code, permissions: user.permissions, roles: user.roles }));
    if (!allowedByStep && !await hasWorkspaceOrderAssignment(prisma, user, order.id, { stageId: parsed.data.stageId })) {
      return { error: "Report issues only against a workflow step assigned to your employee profile." };
    }
  }
  let selectedStage: {
    assignedEmployeeId: string | null;
    assignedDepartmentId: string | null;
    assignedDepartment: string | null;
    assignedRoleId: string | null;
    status: string;
    assignedEmployee: { userId: string | null } | null;
  } | null = null;
  if (parsed.data.stageId) {
    selectedStage = await prisma.opticalOrderWorkflowStage.findFirst({
      where: { id: parsed.data.stageId, orderId: order.id },
      select: {
        assignedEmployeeId: true,
        assignedDepartmentId: true,
        assignedDepartment: true,
        assignedRoleId: true,
        status: true,
        assignedEmployee: { select: { userId: true } },
      },
    });
    if (!selectedStage) return { error: "Choose a stage belonging to this order." };
  }
  const actorEmployee = await prisma.employee.findFirst({
    where: { userId: user.id, status: "ACTIVE", branchId: order.branchId },
    select: { id: true, departmentId: true, department: { select: { name: true } } },
  });
  const canManageWorkflow = user.roles.includes("Super Administrator") || user.permissions.has("manage_optical_workflow");
  const isSupervisor = isOpticalWorkflowSupervisor(user);
  const isBranchManager = user.id === order.branch.manager?.userId;
  let canReportAgainstStage = false;
  if (selectedStage) {
    const actorRoleIds = (await prisma.userRole.findMany({ where: { userId: user.id }, select: { roleId: true } })).map(({ roleId }) => roleId);
    const canClaim = selectedStage.status === "READY"
      && !selectedStage.assignedEmployeeId
      && Boolean(actorEmployee)
      && canClaimOpticalWorkflowStage({
        employeeDepartmentId: actorEmployee?.departmentId ?? null,
        employeeDepartmentName: actorEmployee?.department?.name ?? null,
        employeeRoleIds: actorRoleIds,
        assignedDepartmentId: selectedStage.assignedDepartmentId,
        assignedDepartmentName: selectedStage.assignedDepartment,
        assignedRoleId: selectedStage.assignedRoleId,
      });
    canReportAgainstStage = canManageWorkflow
      || isSupervisor
      || isBranchManager
      || Boolean(actorEmployee && actorEmployee.id === selectedStage.assignedEmployeeId)
      || canClaim;
  }
  if (!selectedStage && !canManageWorkflow && !isSupervisor && !isBranchManager) {
    return { error: "Choose one of your assigned steps to report an issue." };
  }
  if (selectedStage && !canReportAgainstStage) {
    return { error: "Report issues only against a step assigned or available to your employee profile." };
  }
  if (parsed.data.linkedEventId) {
    const linkedEvent = await prisma.opticalOrderWorkflowEvent.findFirst({
      where: { id: parsed.data.linkedEventId, orderId: order.id, ...(parsed.data.stageId ? { stageId: parsed.data.stageId } : {}) },
      select: { id: true },
    });
    if (!linkedEvent) return { error: "The linked confirmation does not belong to this order and stage." };
  }
  const issueNumber = `ISS-${new Date().getFullYear()}-${randomBytes(4).toString("hex").toUpperCase()}`;
  const issue = await prisma.$transaction(async (tx) => {
    const created = await tx.opticalOrderIssue.create({
      data: {
        organizationId: user.organizationId,
        branchId: order.branchId,
        orderId: order.id,
        stageId: parsed.data.stageId || null,
        linkedEventId: parsed.data.linkedEventId || null,
        issueNumber,
        category: parsed.data.category,
        severity: parsed.data.severity,
        description: parsed.data.description,
        reportedById: user.id,
      },
      select: { id: true, stageId: true },
    });
    if (created.stageId) {
      const eventActorEmployee = await tx.employee.findFirst({ where: { userId: user.id, branchId: order.branchId, status: "ACTIVE" }, select: { id: true } });
      await tx.opticalOrderWorkflowEvent.create({
        data: {
          organizationId: user.organizationId,
          branchId: order.branchId,
          orderId: order.id,
          stageId: created.stageId,
          actorId: user.id,
          actorEmployeeId: eventActorEmployee?.id ?? null,
          actorNameSnapshot: user.fullName,
          roleSnapshot: user.roles.join(", "),
          action: "ISSUE_REPORTED",
          notes: `${issueNumber}: ${parsed.data.description}`,
          relatedEventId: parsed.data.linkedEventId || null,
        },
      });
    }
    await notifyOpticalWorkflowUsers(tx, {
      organizationId: user.organizationId,
      branchId: order.branchId,
      orderId: order.id,
      orderNumber: order.number,
      issueId: created.id,
      issueNumber,
      severity: parsed.data.severity,
      userIds: [order.branch.manager?.userId, order.assignedEmployee?.userId, selectedStage?.assignedEmployee?.userId],
      excludeUserId: user.id,
    });
    await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "optical_issue.reported", entity: "OpticalOrderIssue", entityId: created.id, branchId: order.branchId } });
    return created;
  }, { isolationLevel: "Serializable" });
  revalidatePath("/orders");
  return { success: `Issue ${issueNumber} reported.`, issueId: issue.id };
}

export async function updateOpticalOrderIssueAction(input: {
  issueId: string;
  status: string;
  assignedEmployeeId: string;
  rootCause: string;
  correctiveAction: string;
  resolutionNotes: string;
}) {
  const user = await requirePermission("manage_optical_workflow");
  if (user.workspaceOnly) return { error: "Issue assignment and resolution are reserved for workflow managers." };
  const parsed = z.object({
    issueId: z.uuid(),
    status: z.enum(["OPEN", "UNDER_INVESTIGATION", "WAITING_FOR_SUPPLIER", "WAITING_FOR_EMPLOYEE", "CORRECTION_REQUIRED", "RESOLVED", "VERIFIED", "CLOSED"]),
    assignedEmployeeId: z.union([z.uuid(), z.literal("")]),
    rootCause: z.string().trim().max(2000),
    correctiveAction: z.string().trim().max(2000),
    resolutionNotes: z.string().trim().max(2000),
  }).safeParse(input);
  if (!parsed.success) return { error: "Review the issue update." };
  if (["RESOLVED", "VERIFIED", "CLOSED"].includes(parsed.data.status) && !parsed.data.resolutionNotes) {
    return { error: "Add resolution notes before resolving or closing an issue." };
  }
  const prisma = getPrisma();
  try {
    await prisma.$transaction(async (tx) => {
      const issue = await tx.opticalOrderIssue.findFirst({
        where: { id: parsed.data.issueId, organizationId: user.organizationId, branch: user.scopeAllBranches ? {} : { id: { in: user.branchIds } } },
        select: { id: true, issueNumber: true, branchId: true, orderId: true, stageId: true, status: true, linkedEventId: true, reportedById: true, order: { select: { number: true } } },
      });
      if (!issue) throw new Error("Issue not found in your branch scope.");
      if (!canTransitionOpticalIssue(issue.status, parsed.data.status)) throw new Error(`Cannot move an issue from ${issue.status.replaceAll("_", " ")} to ${parsed.data.status.replaceAll("_", " ")}.`);
      if (["VERIFIED", "CLOSED"].includes(parsed.data.status) && issue.reportedById === user.id) {
        throw new Error("A different authorized manager must verify or close the issue.");
      }
      let assigneeUserId: string | null = null;
      if (parsed.data.assignedEmployeeId) {
        const employee = await tx.employee.findFirst({
          where: { id: parsed.data.assignedEmployeeId, branchId: issue.branchId, status: "ACTIVE", branch: { organizationId: user.organizationId } },
          select: { id: true, userId: true },
        });
        if (!employee) throw new Error("Choose an active employee assigned to this branch.");
        assigneeUserId = employee.userId;
      }
        if (["VERIFIED", "CLOSED"].includes(parsed.data.status) && !parsed.data.rootCause) {
          throw new Error("Record the investigation root cause before verifying or closing the issue.");
        }
      const updated = await tx.opticalOrderIssue.updateMany({
        where: { id: issue.id, status: issue.status },
        data: {
          status: parsed.data.status,
          assignedEmployeeId: parsed.data.assignedEmployeeId || null,
          rootCause: parsed.data.rootCause || null,
          correctiveAction: parsed.data.correctiveAction || null,
          resolutionNotes: parsed.data.resolutionNotes || null,
          ...(parsed.data.status === "RESOLVED" || parsed.data.status === "VERIFIED" || parsed.data.status === "CLOSED"
            ? { resolvedAt: new Date() }
            : {}),
          ...(parsed.data.status === "VERIFIED" || parsed.data.status === "CLOSED" ? { finalReviewerId: user.id } : {}),
        },
      });
      if (updated.count !== 1) throw new Error("Issue changed concurrently. Refresh and retry.");
      if (issue.stageId) {
        const actorEmployee = await tx.employee.findFirst({ where: { userId: user.id, branchId: issue.branchId, status: "ACTIVE" }, select: { id: true } });
        await tx.opticalOrderWorkflowEvent.create({
          data: {
            organizationId: user.organizationId,
            branchId: issue.branchId,
            orderId: issue.orderId,
            stageId: issue.stageId,
            actorId: user.id,
            actorEmployeeId: actorEmployee?.id ?? null,
            actorNameSnapshot: user.fullName,
            roleSnapshot: user.roles.join(", "),
            action: "ISSUE_STATUS_CHANGED",
            previousStatus: issue.status,
            newStatus: parsed.data.status,
            notes: parsed.data.resolutionNotes || parsed.data.correctiveAction || null,
            relatedEventId: issue.linkedEventId,
          },
        });
      }
      if (assigneeUserId && assigneeUserId !== user.id) {
        await tx.userNotification.create({
          data: {
            organizationId: user.organizationId,
            userId: assigneeUserId,
            branchId: issue.branchId,
            type: "optical_workflow.issue_assigned",
            title: "Optical workflow issue assigned",
            message: `${issue.issueNumber}: follow up on order ${issue.order.number}.`,
            href: `/orders#optical-order-${issue.orderId}`,
            sourceId: issue.id,
          },
        });
      }
      await tx.auditLog.create({
        data: { organizationId: user.organizationId, actorId: user.id, action: "optical_issue.updated", entity: "OpticalOrderIssue", entityId: issue.id, branchId: issue.branchId, metadata: { previousStatus: issue.status, newStatus: parsed.data.status } },
      });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Issue changed concurrently. Refresh and retry." };
    if (error instanceof Error && (
      error.message.startsWith("Issue not found") ||
      error.message.startsWith("Cannot move an issue") ||
      error.message.startsWith("A different authorized manager") ||
      error.message.startsWith("Record the investigation root cause") ||
      error.message.startsWith("Choose an active employee") ||
      error.message.startsWith("Issue changed concurrently")
    )) return { error: error.message };
    throw error;
  }
  revalidatePath("/orders");
  return { success: "Issue updated." };
}

export async function submitLensProcurementQuoteAction(input: {
  requirementId: string;
  quotedCost: string;
  quotedExchangeRate: string;
  quotedIncludesProcessing: boolean;
  supplierReference: string;
  expectedLeadTimeDays: number | null;
}) {
  const user = await requirePermission("view_purchasing");
  await requirePermission("create_purchase_orders");
  await requirePermission("view_prescriptions");
  const parsed = z.object({
    requirementId: z.uuid(),
    quotedCost: z.string().max(15).regex(/^\d{1,12}(?:\.\d{1,2})?$/).refine((value) => Number.isFinite(Number(value)) && Number(value) > 0),
    quotedExchangeRate: z.string().max(19).regex(/^\d{1,10}(?:\.\d{1,8})?$/).refine((value) => Number.isFinite(Number(value)) && Number(value) > 0),
    quotedIncludesProcessing: z.boolean(),
    supplierReference: z.string().trim().min(2).max(100),
    expectedLeadTimeDays: z.number().int().min(1).max(365).nullable(),
  }).safeParse(input);
  if (!parsed.success) return { error: "Enter valid supplier quotation details." };
  const prisma = getPrisma();
  const requirement = await prisma.lensProcurementRequirement.findFirst({
    where: { id: parsed.data.requirementId, organizationId: user.organizationId, status: "OPEN" },
    include: { opticalOrder: { select: { id: true, branchId: true, status: true } }, supplier: { select: { id: true, status: true } } },
  });
  if (!requirement) return { error: "This lens procurement requirement is no longer open." };
  if (!await hasWorkspaceOrderAssignment(prisma, user, requirement.opticalOrderId, { stageCodes: ["LENS_PROCUREMENT"] })) {
    return { error: "The lens procurement step is not assigned to your employee profile." };
  }
  if (!user.scopeAllBranches && !user.branchIds.includes(requirement.opticalOrder.branchId)) return { error: "You do not have access to this order's branch." };
  if (!["WAITING_FOR_LENSES", "IN_LABORATORY"].includes(requirement.opticalOrder.status)) return { error: "The linked optical order is not awaiting lens procurement." };
  if (requirement.supplier.status !== "ACTIVE") return { error: "The configured lens supplier is no longer active." };
  const expectedAt = parsed.data.expectedLeadTimeDays === null
    ? null
    : new Date(Date.now() + parsed.data.expectedLeadTimeDays * 86400000);
  let changed: boolean;
  try {
    changed = await prisma.$transaction(async (tx) => {
      const result = await tx.lensProcurementRequirement.updateMany({
        where: { id: requirement.id, status: "OPEN", purchaseOrderId: null },
        data: {
          quotedCost: new Prisma.Decimal(parsed.data.quotedCost),
          quotedExchangeRate: new Prisma.Decimal(parsed.data.quotedExchangeRate),
          quotedIncludesProcessing: parsed.data.quotedIncludesProcessing,
          supplierReference: parsed.data.supplierReference,
          quoteSubmittedById: user.id,
          quotedAt: new Date(),
          expectedLeadTimeDays: parsed.data.expectedLeadTimeDays,
          expectedAt,
        },
      });
      if (result.count !== 1) return false;
      await tx.auditLog.create({
        data: {
          organizationId: user.organizationId,
          actorId: user.id,
          action: "lens_procurement.quote_recorded",
          entity: "LensProcurementRequirement",
          entityId: requirement.id,
          branchId: requirement.opticalOrder.branchId,
          metadata: {
            quotedCost: parsed.data.quotedCost,
            quotedExchangeRate: parsed.data.quotedExchangeRate,
            quotedIncludesProcessing: parsed.data.quotedIncludesProcessing,
            supplierReference: parsed.data.supplierReference,
            expectedLeadTimeDays: parsed.data.expectedLeadTimeDays,
          },
        },
      });
      const leadTimes = await tx.lensProcurementRequirement.findMany({
        where: { opticalOrderId: requirement.opticalOrder.id, status: { not: "CANCELLED" } },
        select: { expectedAt: true },
      });
      const expectedDates = leadTimes.map((item) => item.expectedAt);
      const orderExpectedAt = expectedDates.length && expectedDates.every((date): date is Date => date !== null)
        ? new Date(Math.max(...expectedDates.map((date) => date.getTime())))
        : null;
      await tx.opticalOrder.update({ where: { id: requirement.opticalOrder.id }, data: { expectedAt: orderExpectedAt } });
      await tx.labJob.updateMany({ where: { orderId: requirement.opticalOrder.id }, data: { dueDate: orderExpectedAt } });
      return true;
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "This lens requirement changed concurrently. Refresh and retry." };
    throw error;
  }
  if (!changed) return { error: "This lens requirement changed while the quotation was being recorded. Refresh and retry." };
  revalidatePath("/purchasing");
  revalidatePath("/orders");
  revalidatePath("/laboratory");
  return { success: "Supplier quote recorded and submitted for authorized approval." };
}

export async function approveLensProcurementRequirementAction(requirementId: string) {
  const user = await requirePermission("view_purchasing");
  await requirePermission("approve_purchase_orders");
  await requirePermission("view_prescriptions");
  const parsed = z.uuid().safeParse(requirementId);
  if (!parsed.success) return { error: "Select a valid lens procurement requirement." };
  const prisma = getPrisma();
  const number = `PO-${new Date().getFullYear()}-${randomBytes(4).toString("hex").toUpperCase()}`;
  try {
    const result = await prisma.$transaction(async (tx) => {
      const requirement = await tx.lensProcurementRequirement.findFirst({
        where: { id: parsed.data, organizationId: user.organizationId, status: "OPEN", purchaseOrderId: null },
        include: {
          product: { select: { id: true, sku: true, name: true, taxRate: true, status: true } },
          supplier: { select: { id: true, name: true, currencyCode: true, status: true } },
          opticalOrder: { select: { id: true, number: true, branchId: true, status: true, prescriptionId: true, lensOrderDetails: true } },
        },
      });
      if (!requirement || !requirement.quotedCost || !requirement.quotedExchangeRate || !requirement.supplierReference) throw new Error("A current supplier quote is required before approval.");
      if (!await hasWorkspaceOrderAssignment(tx, user, requirement.opticalOrderId, { stageCodes: ["LENS_PROCUREMENT"] })) {
        throw new Error("The lens procurement step is not assigned to your employee profile.");
      }
      if (!requirement.quoteSubmittedById) throw new Error("Re-record the supplier quote before approval so the submitter is identified.");
      if (requirement.quoteSubmittedById === user.id) throw new Error("The person who submitted the quote cannot approve it.");
      if (!user.scopeAllBranches && !user.branchIds.includes(requirement.opticalOrder.branchId)) throw new Error("You do not have access to this order's branch.");
      if (!["WAITING_FOR_LENSES", "IN_LABORATORY"].includes(requirement.opticalOrder.status)) throw new Error("The linked optical order is not awaiting lens procurement.");
      if (requirement.supplier.status !== "ACTIVE" || requirement.product.status !== "ACTIVE") throw new Error("The configured supplier or lens family is no longer active.");
      const branch = await tx.branch.findFirst({
        where: { id: requirement.opticalOrder.branchId, organizationId: user.organizationId },
        select: { id: true },
      });
      if (!branch) throw new Error("The linked order branch is unavailable.");
      const details = jsonRecord(requirement.opticalOrder.lensOrderDetails);
      const eyeDetails = jsonRecord(details?.[requirement.eye === "RIGHT" ? "right" : "left"]);
      if (!details || !eyeDetails) throw new Error("The customer order is missing its prescription snapshot.");
      const familyDetails = jsonRecord(details.family);
      const specifications = Array.isArray(familyDetails?.specifications) ? familyDetails.specifications : [];
      const quotedCost = requirement.quotedCost;
      const exchangeRate = requirement.quotedExchangeRate;
      const baseUnitCost = quotedCost.mul(exchangeRate).toDecimalPlaces(2);
      const tax = baseUnitCost.mul(requirement.product.taxRate).div(100).toDecimalPlaces(2);
      const purchaseOrder = await tx.purchaseOrder.create({
        data: {
          organizationId: user.organizationId,
          number,
          supplierId: requirement.supplierId,
          branchId: branch.id,
          total: baseUnitCost.mul(requirement.quantity).plus(tax.mul(requirement.quantity)).toDecimalPlaces(2),
          currencyCode: requirement.supplier.currencyCode,
          exchangeRate,
          status: "PENDING_APPROVAL",
          expectedAt: requirement.expectedAt,
          notes: [
            `Custom lens procurement for optical order ${requirement.opticalOrder.number}.`,
            `Eye: ${requirement.eye === "RIGHT" ? "RIGHT (OD)" : "LEFT (OS)"}.`,
            `Family: ${requirement.product.sku} · ${requirement.product.name}.`,
            `Prescription: ${JSON.stringify(eyeDetails)}.`,
            `Minimum diameter: ${String(details.minimumDiameter ?? "not configured")} mm.`,
            `Family specifications: ${JSON.stringify(specifications)}.`,
            `Supplier quotation reference: ${requirement.supplierReference}.`,
            `Supplier quote includes configured processing charges: ${requirement.quotedIncludesProcessing ? "yes" : "no"}.`,
          ].join("\n"),
          items: {
            create: {
              productId: requirement.product.id,
              quantityOrdered: requirement.quantity,
              unitCost: baseUnitCost,
              supplierUnitCost: quotedCost,
              landedUnitCost: baseUnitCost,
              originalCurrencyAmount: quotedCost.mul(requirement.quantity),
              taxRate: requirement.product.taxRate,
            },
          },
        },
        select: { id: true, number: true },
      });
      const changed = await tx.lensProcurementRequirement.updateMany({
        where: { id: requirement.id, status: "OPEN", purchaseOrderId: null },
        data: { status: "APPROVED", purchaseOrderId: purchaseOrder.id },
      });
      if (changed.count !== 1) throw new Error("This lens requirement changed during approval. Refresh and retry.");
      if (requirement.opticalOrder.prescriptionId) {
        await tx.prescriptionAccessLog.create({
          data: { prescriptionId: requirement.opticalOrder.prescriptionId, actorId: user.id, action: "LENS_PROCUREMENT_PO_CREATED" },
        });
      }
      await tx.auditLog.create({
        data: {
          organizationId: user.organizationId,
          actorId: user.id,
          action: "lens_procurement.purchase_order_requested",
          entity: "LensProcurementRequirement",
          entityId: requirement.id,
          branchId: branch.id,
          metadata: { purchaseOrderId: purchaseOrder.id, purchaseOrderNumber: purchaseOrder.number, eye: requirement.eye },
        },
      });
      return purchaseOrder;
    }, { isolationLevel: "Serializable" });
    revalidatePath("/purchasing");
    revalidatePath("/orders");
    return { success: "Purchase order submitted for independent approval.", purchaseOrderId: result.id };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "The lens requirement changed concurrently. Refresh and retry approval." };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { error: "A purchase order was already created for this requirement." };
    if (error instanceof Error && (
      error.message.startsWith("A current supplier quote") ||
      error.message.startsWith("Re-record the supplier quote") ||
      error.message.startsWith("The person who submitted the quote") ||
      error.message.startsWith("You do not have access") ||
      error.message.startsWith("The linked optical order") ||
      error.message.startsWith("The configured supplier") ||
      error.message.startsWith("The linked order branch") ||
      error.message.startsWith("The customer order is missing") ||
      error.message.startsWith("This lens requirement changed")
    )) return { error: error.message };
    throw error;
  }
}

export async function verifyAndReceiveLensProcurementAction(input: {
  requirementId: string;
  sph: string;
  cyl: string;
  axis: string;
  add: string;
  diameter: string;
  receivedFamilySku: string;
  receivedManufacturer: string;
  deliveryReference: string;
  eyeIdentityConfirmed: boolean;
  familyAndTreatmentsConfirmed: boolean;
}) {
  const user = await requirePermission("view_purchasing");
  await requirePermission("receive_goods");
  await requirePermission("view_prescriptions");
  const parsed = z.object({
    requirementId: z.uuid(),
    sph: z.string().regex(/^-?\d+(?:\.\d{1,2})?$/),
    cyl: z.string().regex(/^-?\d+(?:\.\d{1,2})?$/),
    axis: z.union([z.literal(""), z.string().regex(/^\d{1,3}$/).refine((value) => Number(value) <= 180)]),
    add: z.union([z.literal(""), z.string().regex(/^\d+(?:\.\d{1,2})?$/)]),
    diameter: z.string().regex(/^\d+(?:\.\d{1,2})?$/).refine((value) => Number(value) > 0),
    receivedFamilySku: z.string().trim().min(1).max(80),
    receivedManufacturer: z.string().trim().max(120),
    deliveryReference: z.string().trim().max(100),
    eyeIdentityConfirmed: z.boolean(),
    familyAndTreatmentsConfirmed: z.boolean(),
  }).safeParse(input);
  if (!parsed.success) return { error: "Review the received lens specifications and try again." };
  const prisma = getPrisma();
  try {
    const result = await prisma.$transaction(async (tx) => {
      const requirement = await tx.lensProcurementRequirement.findFirst({
        where: { id: parsed.data.requirementId, organizationId: user.organizationId, status: "ORDERED", purchaseOrderId: { not: null } },
        include: {
          product: { select: { id: true, sku: true, name: true } },
          supplier: { select: { id: true, name: true } },
          purchaseOrder: {
            include: {
              supplier: { select: { id: true } },
              items: true,
            },
          },
          opticalOrder: {
            select: { id: true, number: true, branchId: true, status: true, prescriptionId: true, lensOrderDetails: true },
          },
        },
      });
      if (!requirement?.purchaseOrder) throw new Error("Lens purchase order is not approved or is outside your access.");
      if (!await hasWorkspaceOrderAssignment(tx, user, requirement.opticalOrderId, { stageCodes: ["LENS_PROCUREMENT"] })) {
        throw new Error("The lens procurement step is not assigned to your employee profile.");
      }
      if (!user.scopeAllBranches && !user.branchIds.includes(requirement.opticalOrder.branchId)) throw new Error("You do not have access to this order's branch.");
      if (
        requirement.purchaseOrder.organizationId !== user.organizationId ||
        requirement.purchaseOrder.branchId !== requirement.opticalOrder.branchId ||
        requirement.purchaseOrder.supplierId !== requirement.supplierId ||
        requirement.purchaseOrder.supplier.id !== requirement.supplierId
      ) {
        throw new Error("The linked lens purchase order does not match this order's supplier, branch, or organization.");
      }
      if (!["APPROVED", "PARTIALLY_RECEIVED"].includes(requirement.purchaseOrder.status)) throw new Error("Lens purchase order is not approved for receiving.");
      if (requirement.eye !== "RIGHT" && requirement.eye !== "LEFT") throw new Error("Custom lens procurement must be tied to a single eye.");
      const purchaseOrderItem = requirement.purchaseOrder.items.find((item) => item.productId === requirement.productId);
      if (!purchaseOrderItem || purchaseOrderItem.quantityOrdered - purchaseOrderItem.quantityReceived - purchaseOrderItem.quantityRejected - purchaseOrderItem.quantityDamaged < requirement.quantity) {
        throw new Error("The purchase order has no outstanding line for this lens requirement.");
      }
      const details = jsonRecord(requirement.opticalOrder.lensOrderDetails);
      const expectedEye = jsonRecord(details?.[requirement.eye === "RIGHT" ? "right" : "left"]);
      if (!details || !expectedEye) throw new Error("The customer order is missing its prescription snapshot.");
      const expectedFamily = jsonRecord(details.family);
      const expectedAxis = jsonNumber(expectedEye, "axis");
      const expectedAdd = jsonNumber(expectedEye, "add");
      const familySku = typeof expectedFamily?.sku === "string" ? expectedFamily.sku : "";
      const familyManufacturer = typeof expectedFamily?.manufacturer === "string" ? expectedFamily.manufacturer : null;
      const mismatches = customLensReceiptMismatches({
        expected: {
          sph: String(expectedEye.sph ?? ""),
          cyl: String(expectedEye.cyl ?? ""),
          ...(expectedAxis === null ? {} : { axis: String(expectedAxis) }),
          ...(expectedAdd === null ? {} : { add: String(expectedAdd) }),
        },
        minimumDiameter: String(details.minimumDiameter ?? ""),
        familySku,
        manufacturer: familyManufacturer,
        observed: {
          sph: parsed.data.sph,
          cyl: parsed.data.cyl,
          axis: parsed.data.axis,
          add: parsed.data.add,
          diameter: parsed.data.diameter,
          familySku: parsed.data.receivedFamilySku,
          manufacturer: parsed.data.receivedManufacturer,
        },
        eyeIdentityConfirmed: parsed.data.eyeIdentityConfirmed,
        familySpecificationsConfirmed: parsed.data.familyAndTreatmentsConfirmed,
      });
      if (familySku !== requirement.product.sku) mismatches.push("The ordered lens family does not match the catalog family.");

      const verification = {
        decision: mismatches.length ? "REJECTED" : "ACCEPTED",
        receivedAt: new Date().toISOString(),
        receivedById: user.id,
        eye: requirement.eye,
        deliveryReference: parsed.data.deliveryReference,
        observed: {
          sph: parsed.data.sph,
          cyl: parsed.data.cyl,
          axis: parsed.data.axis || null,
          add: parsed.data.add || null,
          diameter: parsed.data.diameter,
          familySku: parsed.data.receivedFamilySku,
          manufacturer: parsed.data.receivedManufacturer,
        },
        expected: { sph: expectedEye.sph ?? null, cyl: expectedEye.cyl ?? null, axis: expectedEye.axis ?? null, add: expectedEye.add ?? null, minimumDiameter: details.minimumDiameter ?? null },
        orderedFamily: {
          sku: familySku,
          manufacturer: familyManufacturer,
          specifications: expectedFamily?.specifications ?? null,
        },
        familyConfirmed: parsed.data.familyAndTreatmentsConfirmed,
        eyeIdentityConfirmed: parsed.data.eyeIdentityConfirmed,
        mismatches,
      };
      if (mismatches.length) {
        const recorded = await tx.lensProcurementRequirement.updateMany({
          where: { id: requirement.id, status: "ORDERED" },
          data: { verifiedSpecifications: verification },
        });
        if (recorded.count !== 1) throw new Error("This lens requirement changed while recording the rejected delivery.");
        await tx.auditLog.create({
          data: {
            organizationId: user.organizationId,
            actorId: user.id,
            action: "lens_procurement.delivery_rejected",
            entity: "LensProcurementRequirement",
            entityId: requirement.id,
            branchId: requirement.opticalOrder.branchId,
            metadata: { purchaseOrderId: requirement.purchaseOrder.id, mismatches },
          },
        });
        if (requirement.opticalOrder.prescriptionId) {
          await tx.prescriptionAccessLog.create({
            data: { prescriptionId: requirement.opticalOrder.prescriptionId, actorId: user.id, action: "LENS_DELIVERY_REJECTED" },
          });
        }
        return { accepted: false as const, error: "Received lens details do not match the order. Review the recorded mismatch list before trying again.", mismatches };
      }

      const updatedRequirement = await tx.lensProcurementRequirement.updateMany({
        where: { id: requirement.id, status: "ORDERED" },
        data: { status: "RECEIVED", receivedAt: new Date(), verifiedSpecifications: verification },
      });
      if (updatedRequirement.count !== 1) throw new Error("This lens requirement was received concurrently. Refresh and retry.");
      await tx.purchaseOrderItem.update({
        where: { id: purchaseOrderItem.id },
        data: { quantityReceived: { increment: requirement.quantity } },
      });
      const fullyReceived = requirement.purchaseOrder.items.every((item) =>
        item.id === purchaseOrderItem.id
          ? item.quantityReceived + requirement.quantity + item.quantityRejected + item.quantityDamaged >= item.quantityOrdered
          : item.quantityReceived + item.quantityRejected + item.quantityDamaged >= item.quantityOrdered,
      );
      const purchaseStatus = fullyReceived ? "RECEIVED" : "PARTIALLY_RECEIVED";
      await tx.purchaseOrder.update({ where: { id: requirement.purchaseOrder.id }, data: { status: purchaseStatus } });
      const payable = purchaseOrderItem.unitCost.mul(requirement.quantity)
        .plus(purchaseOrderItem.unitCost.mul(requirement.quantity).mul(purchaseOrderItem.taxRate).div(100).toDecimalPlaces(2)).toDecimalPlaces(2);
      if (payable.greaterThan(0)) {
        await tx.supplier.update({ where: { id: requirement.supplierId }, data: { balance: { increment: payable } } });
        await tx.supplierLedgerEntry.create({
          data: {
            organizationId: user.organizationId,
            supplierId: requirement.supplierId,
            branchId: requirement.opticalOrder.branchId,
            purchaseOrderId: requirement.purchaseOrder.id,
            type: "PURCHASE_RECEIPT",
            reference: requirement.purchaseOrder.number,
            description: `Custom optical lens received for ${requirement.opticalOrder.number} · ${requirement.eye}.`,
            amount: payable,
          },
        });
      }
      const eyeLabel = requirement.eye === "RIGHT" ? "right eye (OD)" : "left eye (OS)";
      const opticalItem = await tx.opticalOrderItem.findFirst({
        where: { orderId: requirement.opticalOrder.id, productId: requirement.productId, description: { contains: eyeLabel } },
        select: { id: true, quantity: true },
      });
      if (!opticalItem) throw new Error("The customer order is missing its matching eye-specific lens line.");
      await tx.opticalOrderItem.update({
        where: { id: opticalItem.id },
        data: { unitCostSnapshot: purchaseOrderItem.unitCost, costSnapshot: purchaseOrderItem.unitCost.mul(opticalItem.quantity) },
      });
      const outstandingRequirements = await tx.lensProcurementRequirement.count({
        where: { opticalOrderId: requirement.opticalOrder.id, status: { not: "RECEIVED" } },
      });
      if (outstandingRequirements === 0) {
        const fulfillmentEvidence = await tx.lensProcurementRequirement.findMany({
          where: { opticalOrderId: requirement.opticalOrder.id },
          select: {
            status: true,
            quantity: true,
            productId: true,
            supplierId: true,
            receivedAt: true,
            verifiedSpecifications: true,
            purchaseOrder: {
              select: {
                organizationId: true,
                branchId: true,
                supplierId: true,
                status: true,
                items: { select: { productId: true, quantityReceived: true } },
              },
            },
          },
        });
        if (!areLensProcurementRequirementsFulfilled(fulfillmentEvidence, user.organizationId, requirement.opticalOrder.branchId)) {
          throw new Error("Link and verify the actual supplier lens orders before completing lens procurement.");
        }
        if (requirement.opticalOrder.status !== "WAITING_FOR_LENSES") throw new Error("The optical order is no longer waiting for custom lenses.");
        await tx.opticalOrder.update({ where: { id: requirement.opticalOrder.id }, data: { status: OpticalOrderStatus.IN_LABORATORY } });
        await tx.opticalOrderEvent.create({
          data: { orderId: requirement.opticalOrder.id, actorId: user.id, status: OpticalOrderStatus.IN_LABORATORY, description: "All custom lenses were received and verified against the prescription." },
        });
        const job = await tx.labJob.findFirst({ where: { orderId: requirement.opticalOrder.id }, select: { id: true, number: true, status: true, cost: true } });
        if (!job) throw new Error("The customer order has no linked laboratory job.");
        if (!["NEW", "PREPARING", "SENT", "ACCEPTED", "RECEIVED"].includes(job.status)) throw new Error("The laboratory job is not in a state that can accept received custom lenses.");
        const receivedRequirements = await tx.lensProcurementRequirement.findMany({
          where: { opticalOrderId: requirement.opticalOrder.id, status: "RECEIVED" },
          select: { quotedCost: true, quotedExchangeRate: true, quotedIncludesProcessing: true },
        });
        const details = jsonRecord(requirement.opticalOrder.lensOrderDetails);
        const processingIncluded = receivedRequirements.some((item) => item.quotedIncludesProcessing);
        const processingCost = processingIncluded ? 0 : jsonNumber(details, "processingCost") ?? 0;
        const actualLabCost = receivedRequirements.reduce(
          (sum, item) => sum.plus((item.quotedCost ?? new Prisma.Decimal(0)).mul(item.quotedExchangeRate ?? new Prisma.Decimal(1))),
          new Prisma.Decimal(processingCost),
        ).toDecimalPlaces(2);
        await tx.labJob.update({ where: { id: job.id }, data: { status: "RECEIVED", cost: actualLabCost } });
        await tx.labJobEvent.create({ data: { jobId: job.id, actorId: user.id, status: "RECEIVED", note: "Both custom lenses received and specification-verified." } });
        const workflowLensStage = await tx.opticalOrderWorkflowStage.findFirst({
          where: { orderId: requirement.opticalOrder.id, code: "LENS_PROCUREMENT", status: { in: ["READY", "IN_PROGRESS"] } },
          select: { id: true, branchId: true, status: true },
        });
        if (workflowLensStage) {
          const actorEmployee = await tx.employee.findFirst({
            where: { userId: user.id, branchId: requirement.opticalOrder.branchId, status: "ACTIVE" },
            select: { id: true },
          });
          const completedStage = await tx.opticalOrderWorkflowStage.updateMany({
            where: { id: workflowLensStage.id, status: workflowLensStage.status },
            data: { status: "COMPLETED", completedAt: new Date() },
          });
          if (completedStage.count !== 1) throw new Error("The lens workflow stage changed concurrently.");
          const lensEvent = await tx.opticalOrderWorkflowEvent.create({
            data: {
              organizationId: user.organizationId,
              branchId: workflowLensStage.branchId,
              orderId: requirement.opticalOrder.id,
              stageId: workflowLensStage.id,
              actorId: user.id,
              actorEmployeeId: actorEmployee?.id ?? null,
              actorNameSnapshot: user.fullName,
              roleSnapshot: user.roles.join(", "),
              action: "STAGE_COMPLETED",
              previousStatus: workflowLensStage.status,
              newStatus: "COMPLETED",
              notes: "All custom lens requirements were received and verified against the prescription.",
            },
            select: { id: true },
          });
          const assemblyStage = await tx.opticalOrderWorkflowStage.findFirst({
            where: { orderId: requirement.opticalOrder.id, code: "ASSEMBLY", status: "BLOCKED" },
            select: { id: true, branchId: true, label: true },
          });
          if (assemblyStage) {
            const started = await tx.opticalOrderWorkflowStage.updateMany({
              where: { id: assemblyStage.id, status: "BLOCKED" },
              data: { status: "IN_PROGRESS", startedAt: new Date() },
            });
            if (started.count) {
              await tx.opticalOrderWorkflowEvent.create({
                data: {
                  organizationId: user.organizationId,
                  branchId: assemblyStage.branchId,
                  orderId: requirement.opticalOrder.id,
                  stageId: assemblyStage.id,
                  actorId: user.id,
                  actorEmployeeId: actorEmployee?.id ?? null,
                  actorNameSnapshot: user.fullName,
                  roleSnapshot: user.roles.join(", "),
                  action: "STAGE_STARTED",
                  previousStatus: "BLOCKED",
                  newStatus: "IN_PROGRESS",
                  notes: `Custom lenses verified; laboratory job ${job.number} may proceed.`,
                  relatedEventId: lensEvent.id,
                },
              });
            }
          }
        }
      }
      if (requirement.opticalOrder.prescriptionId) {
        await tx.prescriptionAccessLog.create({
          data: { prescriptionId: requirement.opticalOrder.prescriptionId, actorId: user.id, action: "LENS_DELIVERY_VERIFIED" },
        });
      }
      await tx.auditLog.create({
        data: {
          organizationId: user.organizationId,
          actorId: user.id,
          action: "lens_procurement.delivery_verified",
          entity: "LensProcurementRequirement",
          entityId: requirement.id,
          branchId: requirement.opticalOrder.branchId,
          metadata: { purchaseOrderId: requirement.purchaseOrder.id, eye: requirement.eye, payable: payable.toFixed(2), purchaseStatus },
        },
      });
      return { accepted: true as const, purchaseOrderId: requirement.purchaseOrder.id };
    }, { isolationLevel: "Serializable" });
    revalidatePath("/purchasing");
    revalidatePath("/orders");
    revalidatePath("/laboratory");
    revalidatePath("/suppliers");
    if (!result.accepted) return { error: result.error, verificationMismatches: result.mismatches };
    return { success: "Verified custom lens receipt and linked it to the customer order.", purchaseOrderId: result.purchaseOrderId };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Lens receipt or purchase order changed concurrently. Refresh and retry." };
    if (error instanceof Error && (
      error.message.startsWith("Lens purchase order") ||
      error.message.startsWith("The linked lens purchase order") ||
      error.message.startsWith("The lens procurement step") ||
      error.message.startsWith("You do not have access") ||
      error.message.startsWith("Custom lens procurement must be tied") ||
      error.message.startsWith("The lens supplier") ||
      error.message.startsWith("The purchase order has no outstanding") ||
      error.message.startsWith("The customer order is missing") ||
      error.message.startsWith("Link and verify the actual supplier lens orders") ||
      error.message.startsWith("This lens requirement changed while recording") ||
      error.message.startsWith("This lens requirement was received") ||
      error.message.startsWith("The customer order is missing its matching") ||
      error.message.startsWith("The optical order is no longer waiting") ||
      error.message.startsWith("The lens workflow stage changed concurrently") ||
      error.message.startsWith("The customer order has no linked") ||
      error.message.startsWith("The laboratory job is not")
    )) return { error: error.message };
    throw error;
  }
}

const orderStatusTransitions: Record<OpticalOrderStatus, OpticalOrderStatus[]> = {
  NEW: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["WAITING_FOR_LENSES", "IN_LABORATORY", "CANCELLED"],
  WAITING_FOR_LENSES: ["IN_LABORATORY", "CANCELLED"],
  IN_LABORATORY: ["QUALITY_CONTROL", "CANCELLED"],
  QUALITY_CONTROL: ["READY", "IN_LABORATORY", "CANCELLED"],
  READY: ["CUSTOMER_NOTIFIED"],
  CUSTOMER_NOTIFIED: [],
  DELIVERED: [],
  CANCELLED: [],
};

export async function transitionOpticalOrderAction(input: { orderId: string; status: OpticalOrderStatus; note: string }) {
  const user = await requirePermission("create_sales");
  if (user.workspaceOnly) return { error: "Update order progress through the workflow step assigned to your employee profile." };
  const parsed = z.object({ orderId: z.uuid(), status: z.nativeEnum(OpticalOrderStatus), note: z.string().trim().max(300) }).safeParse(input);
  if (!parsed.success) return { error: "Select a valid order status." };
  const prisma = getPrisma();
  let orderNumber = "";
  try {
    orderNumber = await prisma.$transaction(async (tx) => {
      const order = await tx.opticalOrder.findFirst({
        where: { id: parsed.data.orderId, organizationId: user.organizationId, branch: user.scopeAllBranches ? {} : { id: { in: user.branchIds } } },
        select: { id: true, number: true, customerId: true, branchId: true, status: true, total: true, paidAmount: true, saleId: true },
      });
      if (!order) throw new Error("Order not found in your branch scope.");
      if (!orderStatusTransitions[order.status].includes(parsed.data.status)) throw new Error(`Cannot move an order from ${order.status.replaceAll("_", " ")} to ${parsed.data.status.replaceAll("_", " ")}.`);
      const activeTransfer = await tx.opticalOrderBranchTransfer.findFirst({
        where: { orderId: order.id, status: { in: ["REQUESTED", "DISPATCHED", "RETURN_REQUIRED", "RETURN_DISPATCHED"] } },
        select: { id: true },
      });
      if (activeTransfer) throw new Error("Resolve the active branch transfer before changing the optical order status.");
      if (parsed.data.status === "DELIVERED" && !isOpticalOrderReadyForHandover(order.status, order.total, order.paidAmount)) {
        if (order.status !== "CUSTOMER_NOTIFIED") throw new Error("Notify the customer and update the order before confirming handover.");
        throw new Error("Record full payment before confirming customer handover.");
      }
      if (parsed.data.status === "DELIVERED") {
        const handover = await tx.opticalCustodyEvent.findFirst({
          where: { orderId: order.id, eventType: "CUSTOMER_HANDOVER", status: "CONFIRMED" },
          select: { id: true },
        });
        if (!handover) throw new Error("Record and confirm the customer handover before marking the order delivered.");
      }
      const workflowStages = await tx.opticalOrderWorkflowStage.findMany({
        where: { orderId: order.id },
        select: { code: true, status: true },
      });
      if (workflowStages.length) {
        const statusByCode = new Map(workflowStages.map(({ code, status }) => [code, status]));
        const requiredStageStatus: Partial<Record<OpticalOrderStatus, { code: string; statuses: string[] }>> = {
          IN_LABORATORY: { code: "ASSEMBLY", statuses: ["IN_PROGRESS", "COMPLETED"] },
          QUALITY_CONTROL: { code: "ASSEMBLY", statuses: ["COMPLETED"] },
          READY: { code: "FINAL_QUALITY_CONTROL", statuses: ["COMPLETED"] },
          CUSTOMER_NOTIFIED: { code: "CUSTOMER_NOTIFICATION", statuses: ["COMPLETED"] },
          DELIVERED: { code: "DELIVERED", statuses: ["COMPLETED"] },
        };
        const requiredStage = requiredStageStatus[parsed.data.status];
        if (requiredStage && !requiredStage.statuses.includes(statusByCode.get(requiredStage.code) ?? "")) {
          throw new Error(`Complete the ${requiredStage.code.replaceAll("_", " ").toLowerCase()} workflow stage before changing the order status.`);
        }
      }
      if (parsed.data.status === "IN_LABORATORY") {
        const outstandingLenses = await tx.lensProcurementRequirement.count({
          where: { opticalOrderId: order.id, status: { not: "RECEIVED" } },
        });
        if (outstandingLenses > 0) throw new Error("Receive and verify every custom lens before moving the order into the laboratory.");
      }
      if (parsed.data.status === "CANCELLED") {
        if (parsed.data.note.length < 5) throw new Error("Provide a clear reason before cancelling the optical order.");
        const [consumedLens, consumedStock] = await Promise.all([
          tx.lensReservation.count({ where: { opticalOrderId: order.id, status: "CONSUMED" } }),
          tx.opticalOrderStockReservation.count({ where: { opticalOrderId: order.id, status: "CONSUMED" } }),
        ]);
        if (consumedLens + consumedStock > 0) throw new Error("Order stock has already been consumed. Complete the documented return or rework process instead of releasing it.");
        const committedProcurement = await tx.lensProcurementRequirement.count({
          where: { opticalOrderId: order.id, OR: [{ purchaseOrderId: { not: null } }, { status: "RECEIVED" }] },
        });
        if (committedProcurement > 0) throw new Error("Supplier procurement is already committed. Resolve the supplier order before cancelling this optical order.");
        await cancelUnpaidOpticalInvoice(tx, {
          saleId: order.saleId,
          organizationId: user.organizationId,
          branchId: order.branchId,
          actorId: user.id,
          reason: parsed.data.note,
        });
        await releaseOrderReservations(tx, order.id);
        await tx.lensProcurementRequirement.updateMany({
          where: { opticalOrderId: order.id, status: { in: ["OPEN", "APPROVED"] } },
          data: { status: "CANCELLED" },
        });
        const labJobs = await tx.labJob.findMany({
          where: { orderId: order.id, status: { notIn: ["CANCELLED", "READY"] } },
          select: { id: true },
        });
        if (labJobs.length) {
          await tx.labJob.updateMany({ where: { id: { in: labJobs.map((job) => job.id) } }, data: { status: "CANCELLED" } });
          await tx.labJobEvent.createMany({ data: labJobs.map((job) => ({ jobId: job.id, actorId: user.id, status: "CANCELLED", note: `Optical order ${order.number} cancelled.` })) });
        }
      }
      await tx.opticalOrder.update({ where: { id: order.id }, data: { status: parsed.data.status, ...(parsed.data.status === "DELIVERED" ? { deliveredAt: new Date() } : {}) } });
      await tx.opticalOrderEvent.create({ data: { orderId: order.id, actorId: user.id, status: parsed.data.status, description: parsed.data.note || null } });
      await writeCustomerEvent(tx, { organizationId: user.organizationId, customerId: order.customerId, branchId: order.branchId, actorId: user.id, type: "ORDER", title: `Order ${order.number}: ${parsed.data.status.replaceAll("_", " ").toLowerCase()}`, description: parsed.data.note });
      await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "optical_order.status_changed", entity: "OpticalOrder", entityId: order.id, branchId: order.branchId, metadata: { status: parsed.data.status } } });
      return order.number;
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Order stock or status changed concurrently. Refresh and retry." };
    if (error instanceof Error && (
      error.message.startsWith("Order not found") ||
      error.message.startsWith("Cannot move an order") ||
      error.message.startsWith("Resolve the active branch transfer") ||
      error.message.startsWith("Record full payment") ||
      error.message.startsWith("Complete the") ||
      error.message.startsWith("Receive and verify every custom lens") ||
      error.message.startsWith("Order stock has already") ||
      error.message.startsWith("Supplier procurement is already committed") ||
      error.message.startsWith("Stock reservations changed") ||
      error.message.startsWith("Provide a clear reason before cancelling") ||
      error.message.startsWith("Reverse or refund every invoice payment") ||
      error.message.startsWith("Optical invoice totals are inconsistent") ||
      error.message.startsWith("An open fiscal period is required to cancel") ||
      error.message.startsWith("Configure receivable, sales and tax accounts before cancelling") ||
      error.message.startsWith("Customer receivable balance is inconsistent") ||
      error.message.startsWith("Optical invoice changed concurrently") ||
      error.message.startsWith("The optical order invoice was not found")
    )) return { error: error.message };
    throw error;
  }
  revalidatePath("/orders");
  revalidatePath("/my-workspace");
  revalidatePath("/customers");
  revalidatePath("/inventory");
  revalidatePath("/invoices");
  revalidatePath("/finance");
  revalidatePath("/accounting");
  return { success: `Order ${orderNumber} updated.` };
}

export async function recordOpticalOrderPaymentAction(input: { orderId: string; amount: string; method: string; reference: string; bankAccountId?: string }) {
  const user = await requireAnyPermission(["create_sales", "collect_invoice_payments", "workflow_step_customer_delivery"]);
  const parsed = z.object({
    orderId: z.uuid(),
    amount: z.string().regex(/^\d+(?:\.\d{1,2})?$/),
    method: z.enum(["CASH", "CARD", "BANK_TRANSFER", "DIGITAL"]),
    reference: z.string().trim().max(100),
    bankAccountId: z.union([z.uuid(), z.literal("")]).optional(),
  }).safeParse(input);
  if (!parsed.success) return { error: "Enter valid payment details." };
  const amount = new Prisma.Decimal(parsed.data.amount);
  if (!amount.greaterThan(0)) return { error: "Payment must be greater than zero." };
  const prisma = getPrisma();
  const order = await prisma.opticalOrder.findFirst({
    where: {
      id: parsed.data.orderId,
      organizationId: user.organizationId,
      branch: user.scopeAllBranches ? {} : { id: { in: user.branchIds } },
      status: { notIn: ["DELIVERED", "CANCELLED"] },
    },
    select: { id: true, saleId: true },
  });
  if (!order?.saleId) return { error: "An active optical order invoice is required before recording payments." };
  if (!await hasWorkspaceOrderAssignment(prisma, user, order.id)) {
    return { error: "This order is not assigned to your employee profile." };
  }
  const result = await recordInvoicePaymentAction({
    saleId: order.saleId,
    paymentDate: new Date().toISOString().slice(0, 10),
    notes: `Payment for optical order ${order.id}`,
    idempotencyKey: randomUUID(),
    payments: [{
      method: parsed.data.method,
      amount: parsed.data.amount,
      reference: parsed.data.reference,
      bankAccountId: parsed.data.bankAccountId ?? "",
    }],
  });
  revalidatePath("/orders");
  return result;
}

export async function createLabWorkstationAction(input: { branchId: string; name: string; code: string }) {
  const user = await requirePermission("manage_optical_workflow");
  if (user.workspaceOnly) return { error: "Laboratory workstations can only be configured from the laboratory administration page." };
  const parsed = z.object({
    branchId: z.uuid(),
    name: z.string().trim().min(2).max(80),
    code: z.string().trim().min(2).max(30).toUpperCase(),
  }).safeParse(input);
  if (!parsed.success) return { error: "Enter a workstation name and code." };
  const prisma = getPrisma();
  try {
    await prisma.labWorkstation.create({
      data: {
        organizationId: user.organizationId,
        branchId: parsed.data.branchId,
        name: parsed.data.name,
        code: parsed.data.code,
      },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { error: "This workstation code already exists at the branch." };
    throw error;
  }
  revalidatePath("/laboratory");
  revalidatePath("/orders");
  return { success: "Laboratory workstation created." };
}

export async function startLabTimerAction(input: { labJobId: string; workstationId: string }) {
  const user = await requirePermission("create_sales");
  const parsed = z.object({ labJobId: z.uuid(), workstationId: z.uuid() }).safeParse(input);
  if (!parsed.success) return { error: "Select a lab job and workstation." };
  const prisma = getPrisma();
  try {
    await prisma.$transaction(async (tx) => {
      const job = await tx.labJob.findFirst({
        where: { id: parsed.data.labJobId, organizationId: user.organizationId, branch: user.scopeAllBranches ? {} : { id: { in: user.branchIds } } },
        select: { id: true, branchId: true, status: true, orderId: true },
      });
      if (!job?.branchId) throw new Error("Laboratory job is outside your branch access.");
      if (!await hasWorkspaceOrderAssignment(tx, user, job.orderId ?? "", { stageCodes: ["ASSEMBLY", "FINAL_QUALITY_CONTROL"] })) {
        throw new Error("The laboratory step is not assigned to your employee profile.");
      }
      const employee = await tx.employee.findFirst({
        where: { userId: user.id, branchId: job.branchId, status: "ACTIVE" },
        select: { id: true },
      });
      if (!employee) throw new Error("Link this user to an active employee profile before starting a timer.");
      const workstation = await tx.labWorkstation.findFirst({
        where: { id: parsed.data.workstationId, organizationId: user.organizationId, branchId: job.branchId, isActive: true },
        select: { id: true },
      });
      if (!workstation) throw new Error("Select an active workstation in this branch.");
      const existing = await tx.labTimerEntry.findFirst({
        where: { labJobId: job.id, status: "RUNNING" },
        select: { id: true },
      });
      if (existing) throw new Error("This laboratory job already has a running timer.");
      await tx.labTimerEntry.create({
        data: {
          organizationId: user.organizationId,
          branchId: job.branchId,
          labJobId: job.id,
          workstationId: workstation.id,
          employeeId: employee.id,
          startedAt: new Date(),
        },
      });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Error && (
      error.message.startsWith("Laboratory job") ||
      error.message.startsWith("Link this user") ||
      error.message.startsWith("Select an active workstation") ||
      error.message.startsWith("This laboratory job")
    )) return { error: error.message };
    throw error;
  }
  revalidatePath("/laboratory");
  return { success: "Laboratory timer started." };
}

export async function stopLabTimerAction(input: { labJobId: string; notes: string }) {
  const user = await requirePermission("create_sales");
  const parsed = z.object({ labJobId: z.uuid(), notes: z.string().trim().max(500) }).safeParse(input);
  if (!parsed.success) return { error: "Select a valid laboratory timer." };
  const prisma = getPrisma();
  try {
    await prisma.$transaction(async (tx) => {
      const timer = await tx.labTimerEntry.findFirst({
        where: { labJobId: parsed.data.labJobId, status: "RUNNING", organizationId: user.organizationId },
        include: { labJob: { select: { branchId: true, orderId: true } } },
        orderBy: { startedAt: "desc" },
      });
      if (!timer) throw new Error("No running timer was found for this laboratory job.");
      if (timer.branchId && !user.scopeAllBranches && !user.branchIds.includes(timer.branchId)) throw new Error("Timer is outside your branch access.");
      if (user.workspaceOnly) {
        const employee = await tx.employee.findFirst({
          where: { userId: user.id, status: "ACTIVE", branchId: timer.branchId },
          select: { id: true },
        });
        if (!employee || timer.employeeId !== employee.id) throw new Error("You can only stop a timer started from your employee profile.");
        if (!await hasWorkspaceOrderAssignment(tx, user, timer.labJob.orderId ?? "", { stageCodes: ["ASSEMBLY", "FINAL_QUALITY_CONTROL"] })) {
          throw new Error("The laboratory step is not assigned to your employee profile.");
        }
      }
      const now = new Date();
      const elapsedSeconds = Math.max(0, Math.floor((now.getTime() - timer.startedAt.getTime()) / 1000));
      await tx.labTimerEntry.update({
        where: { id: timer.id },
        data: { status: "STOPPED", stoppedAt: now, elapsedSeconds, notes: parsed.data.notes || null },
      });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Error && (error.message.startsWith("No running timer") || error.message.startsWith("Timer is outside") || error.message.startsWith("You can only stop") || error.message.startsWith("The laboratory step"))) return { error: error.message };
    throw error;
  }
  revalidatePath("/laboratory");
  return { success: "Laboratory timer stopped." };
}

export async function recordOpticalCustodyEventAction(input: {
  orderId: string;
  eventType: "BRANCH_RECEIVED" | "LAB_SENT" | "LAB_RECEIVED" | "CUSTOMER_HANDOVER";
  handedToName: string;
  receivedByName: string;
  identityRef: string;
  signatureRef: string;
  receiverId: string;
  note: string;
}) {
  const user = await requireAnyPermission(["manage_optical_workflow", "workflow_step_customer_delivery", "workflow_step_outbound_delivery", "workflow_step_return_delivery", "workflow_step_main_reception", "workflow_step_branch_reception"]);
  const parsed = z.object({
    orderId: z.uuid(),
    eventType: z.enum(["BRANCH_RECEIVED", "LAB_SENT", "LAB_RECEIVED", "CUSTOMER_HANDOVER"]),
    handedToName: z.string().trim().max(120),
    receivedByName: z.string().trim().max(120),
    identityRef: z.string().trim().max(100),
    signatureRef: z.string().trim().max(500),
    receiverId: z.union([z.uuid(), z.literal("")]),
    note: z.string().trim().max(500),
  }).safeParse(input);
  if (!parsed.success) return { error: "Review the custody handover details." };
  if (parsed.data.eventType === "CUSTOMER_HANDOVER" &&
    (parsed.data.handedToName.length < 2 || parsed.data.receivedByName.length < 2 || parsed.data.identityRef.length < 2 || parsed.data.signatureRef.length < 2)) {
    return { error: "For customer handover, record the person handing over, the recipient, identity reference, and signature reference." };
  }
  const prisma = getPrisma();
  try {
    await prisma.$transaction(async (tx) => {
      const order = await tx.opticalOrder.findFirst({
        where: { id: parsed.data.orderId, organizationId: user.organizationId, branch: user.scopeAllBranches ? {} : { id: { in: user.branchIds } } },
        select: { id: true, number: true, customerId: true, branchId: true, status: true, total: true, paidAmount: true, branch: { select: { manager: { select: { userId: true } } } } },
      });
      if (!order) throw new Error("Optical order is outside your branch access.");
      if (!await hasWorkspaceOrderAssignment(tx, user, order.id)) throw new Error("This order is not assigned to your employee profile.");
      let deliveredStage: { id: string; branchId: string; status: string; dependsOnCodes: Prisma.JsonValue; startedAt: Date | null; assignedEmployeeId: string | null } | null = null;
      if (parsed.data.eventType === "CUSTOMER_HANDOVER") {
        if (!order.paidAmount.greaterThanOrEqualTo(order.total)) throw new Error("Full payment is required before customer handover.");
        if (order.status !== "CUSTOMER_NOTIFIED") throw new Error("Notify the customer and update the order before customer handover.");
        const existingHandover = await tx.opticalCustodyEvent.findFirst({
          where: { orderId: order.id, eventType: "CUSTOMER_HANDOVER", status: "CONFIRMED" },
          select: { id: true },
        });
        if (existingHandover) throw new Error("Customer handover has already been confirmed for this order.");

        deliveredStage = await tx.opticalOrderWorkflowStage.findFirst({
          where: { orderId: order.id, code: { in: ["DELIVERED", "CUSTOMER_DELIVERY"] } },
          select: { id: true, branchId: true, status: true, dependsOnCodes: true, startedAt: true, assignedEmployeeId: true },
        });
        if (!deliveredStage) throw new Error("The delivery workflow stage is missing; restore the order workflow before handover.");
        const employee = await tx.employee.findFirst({ where: { userId: user.id, status: "ACTIVE", branchId: order.branchId }, select: { id: true } });
        const isSupervisor = isOpticalWorkflowSupervisor(user);
        const hasDeliveryStepPerm = canPerformWorkflowStageByPermission({
          stageCode: "CUSTOMER_DELIVERY",
          permissions: user.permissions,
          roles: user.roles,
        });
        if (!canActOnOpticalWorkflowStage({
          userId: user.id,
          employeeId: employee?.id ?? null,
          assignedEmployeeId: deliveredStage.assignedEmployeeId,
          branchManagerUserId: order.branch.manager?.userId ?? null,
          isSupervisor,
          workspaceOnly: user.workspaceOnly,
          hasStepPermission: hasDeliveryStepPerm,
        })) {
          throw new Error("The delivery step is not assigned to your employee profile.");
        }
        if (!["READY", "IN_PROGRESS"].includes(deliveredStage.status)) {
          throw new Error("The delivery workflow stage is not ready for handover.");
        }
        const dependencies = Array.isArray(deliveredStage.dependsOnCodes)
          ? deliveredStage.dependsOnCodes.filter((code): code is string => typeof code === "string")
          : [];
        const completedCodes = new Set((await tx.opticalOrderWorkflowStage.findMany({
          where: { orderId: order.id, status: { in: ["COMPLETED", "SKIPPED"] } },
          select: { code: true },
        })).map(({ code }) => code));
        if (!isWorkflowStageUnlocked(dependencies, completedCodes)) throw new Error("Complete the required earlier stages before confirming customer handover.");
        const openIssues = await tx.opticalOrderIssue.count({
          where: {
            orderId: order.id,
            status: { notIn: ["RESOLVED", "VERIFIED", "CLOSED"] },
          },
        });
        if (openIssues) throw new Error("Resolve or formally verify delivery issues before customer handover.");
      }
      await tx.opticalCustodyEvent.create({
        data: {
          organizationId: user.organizationId,
          branchId: order.branchId,
          orderId: order.id,
          actorId: user.id,
          receiverId: parsed.data.receiverId || null,
          eventType: parsed.data.eventType,
          status: "CONFIRMED",
          handedToName: parsed.data.handedToName || null,
          receivedByName: parsed.data.receivedByName || null,
          identityRef: parsed.data.identityRef || null,
          signatureRef: parsed.data.signatureRef || null,
          note: parsed.data.note || null,
        },
      });
      if (parsed.data.eventType === "CUSTOMER_HANDOVER") {
        const deliveredAt = new Date();
        const updatedOrder = await tx.opticalOrder.updateMany({
          where: { id: order.id, status: "CUSTOMER_NOTIFIED", paidAmount: { gte: order.total } },
          data: { status: "DELIVERED", deliveredAt },
        });
        if (updatedOrder.count !== 1) throw new Error("Order payment or status changed before handover. Refresh and retry.");
        await tx.opticalOrderEvent.create({
          data: { orderId: order.id, actorId: user.id, status: "DELIVERED", description: parsed.data.note || `Customer handover recorded for ${parsed.data.receivedByName}.` },
        });
        await writeCustomerEvent(tx, {
          organizationId: user.organizationId,
          customerId: order.customerId,
          branchId: order.branchId,
          actorId: user.id,
          type: "ORDER",
          title: `Order ${order.number} delivered`,
          description: parsed.data.note || `Received by ${parsed.data.receivedByName}.`,
        });
        if (deliveredStage) {
          const completedAt = new Date();
          const updatedStage = await tx.opticalOrderWorkflowStage.updateMany({
            where: { id: deliveredStage.id, status: { in: ["READY", "IN_PROGRESS"] } },
            data: { status: "COMPLETED", startedAt: deliveredStage.startedAt ?? completedAt, completedAt },
          });
          if (updatedStage.count !== 1) throw new Error("The delivery workflow stage changed before handover could be recorded.");
          await tx.opticalOrderWorkflowEvent.create({
            data: {
              organizationId: user.organizationId,
              branchId: deliveredStage.branchId,
              orderId: order.id,
              stageId: deliveredStage.id,
              actorId: user.id,
              actorNameSnapshot: user.fullName,
              roleSnapshot: user.roles.join(", "),
              action: "STAGE_COMPLETED",
              previousStatus: deliveredStage.status,
              newStatus: "COMPLETED",
              notes: parsed.data.note || `Customer handover confirmed for ${parsed.data.receivedByName}.`,
            },
          });
        }
        await tx.auditLog.create({
          data: {
            organizationId: user.organizationId,
            actorId: user.id,
            action: "optical_order.customer_handover",
            entity: "OpticalOrder",
            entityId: order.id,
            branchId: order.branchId,
            metadata: { receivedByName: parsed.data.receivedByName, identityRef: parsed.data.identityRef },
          },
        });
      }
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Error && (
      error.message.startsWith("Optical order is outside") ||
      error.message.startsWith("Full payment") ||
      error.message.startsWith("Notify the customer") ||
      error.message.startsWith("Customer handover has already") ||
      error.message.startsWith("The delivery step is not assigned") ||
      error.message.startsWith("The delivery workflow stage") ||
      error.message.startsWith("Complete the required earlier") ||
      error.message.startsWith("Resolve or formally verify delivery") ||
      error.message.startsWith("Order payment or status changed") ||
      error.message.startsWith("The delivery workflow stage changed")
    )) return { error: error.message };
    throw error;
  }
  revalidatePath("/orders");
  revalidatePath("/laboratory");
  return { success: "Custody event recorded." };
}

export async function createOpticalTaskAction(input: {
  branchId: string;
  assigneeId: string;
  orderId: string;
  labJobId: string;
  title: string;
  description: string;
  type: string;
  priority: "LOW" | "NORMAL" | "HIGH" | "URGENT";
  dueAt: string;
}) {
  const user = await requirePermission("manage_optical_workflow");
  if (user.workspaceOnly) return { error: "General optical tasks are assigned by managers; My Workspace only exposes your assigned workflow steps." };
  const parsed = z.object({
    branchId: z.uuid(),
    assigneeId: z.union([z.uuid(), z.literal("")]),
    orderId: z.union([z.uuid(), z.literal("")]),
    labJobId: z.union([z.uuid(), z.literal("")]),
    title: z.string().trim().min(2).max(120),
    description: z.string().trim().max(1000),
    type: z.string().trim().min(2).max(50),
    priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]),
    dueAt: z.union([z.iso.datetime(), z.literal("")]),
  }).safeParse(input);
  if (!parsed.success) return { error: "Review the task details." };
  const prisma = getPrisma();
  await prisma.$transaction(async (tx) => {
    if (parsed.data.assigneeId) {
      const assignee = await tx.employee.findFirst({
        where: { id: parsed.data.assigneeId, branchId: parsed.data.branchId, status: "ACTIVE", branch: { organizationId: user.organizationId } },
        select: { id: true },
      });
      if (!assignee) throw new Error("Select an active employee at this branch.");
    }
    await tx.opticalTask.create({
      data: {
        organizationId: user.organizationId,
        branchId: parsed.data.branchId,
        assigneeId: parsed.data.assigneeId || null,
        creatorId: user.id,
        orderId: parsed.data.orderId || null,
        labJobId: parsed.data.labJobId || null,
        title: parsed.data.title,
        description: parsed.data.description || null,
        type: parsed.data.type,
        priority: parsed.data.priority,
        dueAt: parsed.data.dueAt ? new Date(parsed.data.dueAt) : null,
      },
    });
  }, { isolationLevel: "Serializable" });
  revalidatePath("/laboratory");
  revalidatePath("/orders");
  revalidatePath("/hr");
  return { success: "Optical task created." };
}

export async function completeOpticalTaskAction(taskId: string) {
  const user = await requirePermission("manage_optical_workflow");
  if (user.workspaceOnly) return { error: "General optical tasks are managed from the task administration page." };
  const parsed = z.uuid().safeParse(taskId);
  if (!parsed.success) return { error: "Select a valid task." };
  const prisma = getPrisma();
  const task = await prisma.opticalTask.findFirst({
    where: {
      id: parsed.data,
      organizationId: user.organizationId,
      branch: user.scopeAllBranches ? {} : { id: { in: user.branchIds } },
      status: { notIn: ["COMPLETED", "CANCELLED"] },
    },
    select: { id: true },
  });
  if (!task) return { error: "Task not found in your branch scope or already closed." };
  await prisma.opticalTask.update({
    where: { id: task.id },
    data: { status: "COMPLETED", completedAt: new Date() },
  });
  revalidatePath("/laboratory");
  revalidatePath("/orders");
  revalidatePath("/hr");
  return { success: "Task completed." };
}

export async function createLabJobAction(input: { orderId: string; cost: string; dueDate: string; lensSpecifications: string }) {
  const user = await requirePermission("create_sales");
  await requirePermission("view_lab_jobs");
  const parsed = z.object({
    orderId: z.uuid(),
    cost: z.string().regex(/^\d+(?:\.\d{1,2})?$/),
    dueDate: z.union([z.iso.date(), z.literal("")]),
    lensSpecifications: z.string().trim().max(1500),
  }).safeParse(input);
  if (!parsed.success) return { error: "Review the laboratory job details." };
  const prisma = getPrisma();
  const number = `LAB-${new Date().getFullYear()}-${randomBytes(4).toString("hex").toUpperCase()}`;
  try {
    const job = await prisma.$transaction(async (tx) => {
      const order = await tx.opticalOrder.findFirst({
        where: { id: parsed.data.orderId, organizationId: user.organizationId, status: { in: ["CONFIRMED", "WAITING_FOR_LENSES", "IN_LABORATORY"] }, branch: user.scopeAllBranches ? {} : { id: { in: user.branchIds } } },
        include: { labJobs: { select: { id: true } } },
      });
      if (!order) throw new Error("Order not found in your branch scope.");
      if (!await hasWorkspaceOrderAssignment(tx, user, order.id, { stageCodes: ["ASSEMBLY"] })) {
        throw new Error("The assembly step is not assigned to your employee profile.");
      }
      if (order.labJobs.length) throw new Error("This order already has a laboratory job.");
      const assemblyStage = await tx.opticalOrderWorkflowStage.findFirst({
        where: { orderId: order.id, code: "ASSEMBLY" },
        select: { id: true, status: true },
      });
      if (assemblyStage && !["READY", "IN_PROGRESS"].includes(assemblyStage.status)) {
        throw new Error("Complete the required documents and component stages before sending the order to the laboratory.");
      }
      const created = await tx.labJob.create({
        data: {
          organizationId: user.organizationId,
          branchId: order.branchId,
          customerId: order.customerId,
          orderId: order.id,
          createdById: user.id,
          number,
          cost: new Prisma.Decimal(parsed.data.cost),
          dueDate: parsed.data.dueDate ? new Date(`${parsed.data.dueDate}T00:00:00.000Z`) : null,
          lensSpecifications: parsed.data.lensSpecifications || Prisma.JsonNull,
          prescriptionSnapshot: order.prescriptionSnapshot ?? Prisma.JsonNull,
          events: { create: { actorId: user.id, status: "NEW", note: "Laboratory job created from optical order." } },
        },
      });
      await tx.opticalOrder.update({ where: { id: order.id }, data: { status: "IN_LABORATORY" } });
      await tx.opticalOrderEvent.create({ data: { orderId: order.id, actorId: user.id, status: "IN_LABORATORY", description: `Laboratory job ${number} created.` } });
      if (assemblyStage?.status === "READY") {
        const changed = await tx.opticalOrderWorkflowStage.updateMany({
          where: { id: assemblyStage.id, status: "READY" },
          data: { status: "IN_PROGRESS", startedAt: new Date() },
        });
        if (changed.count !== 1) throw new Error("The assembly stage changed concurrently. Refresh and retry.");
        const actorEmployee = await tx.employee.findFirst({ where: { userId: user.id, branchId: order.branchId, status: "ACTIVE" }, select: { id: true } });
        await tx.opticalOrderWorkflowEvent.create({
          data: {
            organizationId: user.organizationId,
            branchId: order.branchId,
            orderId: order.id,
            stageId: assemblyStage.id,
            actorId: user.id,
            actorEmployeeId: actorEmployee?.id ?? null,
            actorNameSnapshot: user.fullName,
            roleSnapshot: user.roles.join(", "),
            action: "STAGE_STARTED",
            previousStatus: "READY",
            newStatus: "IN_PROGRESS",
            notes: `Laboratory job ${number} created.`,
          },
        });
      }
      await writeCustomerEvent(tx, { organizationId: user.organizationId, customerId: order.customerId, branchId: order.branchId, actorId: user.id, type: "LAB", title: `Laboratory job ${number} created` });
      await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "lab_job.created", entity: "LabJob", entityId: created.id, branchId: order.branchId } });
      return created;
    }, { isolationLevel: "Serializable" });
    revalidatePath("/laboratory");
    revalidatePath("/orders");
    revalidatePath("/customers");
    return { success: `Laboratory job ${job.number} created.` };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2002" || error.code === "P2034")) return { error: "This order already has a laboratory job. Refresh the page." };
    if (error instanceof Error && (
      error.message.startsWith("Order not found") ||
      error.message.startsWith("This order already") ||
      error.message.startsWith("Complete the required documents") ||
      error.message.startsWith("The assembly stage changed")
    )) return { error: error.message };
    throw error;
  }
}

const labTransitions: Record<string, string[]> = {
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

export async function updateLabJobAction(input: {
  jobId: string;
  status: string;
  trackingNumber: string;
  note: string;
  qualityCheck?: LaboratoryQualityCheck;
}) {
  const user = await requirePermission("view_lab_jobs");
  await requirePermission("create_sales");
  const parsed = z.object({
    jobId: z.uuid(),
    status: z.enum(["PREPARING", "SENT", "ACCEPTED", "IN_PRODUCTION", "SHIPPED", "RECEIVED", "QUALITY_CONTROL", "REMAKE", "READY", "CANCELLED"]),
    trackingNumber: z.string().trim().max(100),
    note: z.string().trim().max(500),
    qualityCheck: z.object({
      prescriptionVerified: z.boolean(),
      rightLeftVerified: z.boolean(),
      markingsVerified: z.boolean(),
      edgingAndFitVerified: z.boolean(),
      opticalQualityPassed: z.boolean(),
      physicalQualityPassed: z.boolean(),
      notes: z.string().trim().max(500),
    }).optional(),
  }).safeParse(input);
  if (!parsed.success) return { error: "Select a valid laboratory status." };
  const prisma = getPrisma();
  const job = await prisma.labJob.findFirst({
    where: { id: parsed.data.jobId, organizationId: user.organizationId, branch: user.scopeAllBranches ? {} : { id: { in: user.branchIds } } },
    select: { id: true, number: true, status: true, customerId: true, branchId: true, orderId: true },
  });
  if (!job) return { error: "Laboratory job not found in your branch scope." };
  if (!await hasWorkspaceOrderAssignment(prisma, user, job.orderId ?? "", { stageCodes: ["ASSEMBLY", "FINAL_QUALITY_CONTROL"] })) {
    return { error: "The laboratory step is not assigned to your employee profile." };
  }
  if (!labTransitions[job.status]?.includes(parsed.data.status)) return { error: `Cannot move a laboratory job from ${job.status} to ${parsed.data.status}.` };
  try {
    await prisma.$transaction(async (tx) => {
      const current = await tx.labJob.findFirst({
        where: { id: job.id, organizationId: user.organizationId, branch: user.scopeAllBranches ? {} : { id: { in: user.branchIds } } },
        select: { id: true, number: true, status: true, customerId: true, branchId: true, orderId: true, qualityCheck: true },
      });
      if (!current) throw new Error("Laboratory job not found in your branch scope.");
      if (!labTransitions[current.status]?.includes(parsed.data.status)) throw new Error(`Cannot move a laboratory job from ${current.status} to ${parsed.data.status}.`);
      if (current.orderId) {
        const [requirementCount, outstandingRequirements] = await Promise.all([
          tx.lensProcurementRequirement.count({ where: { opticalOrderId: current.orderId } }),
          tx.lensProcurementRequirement.count({ where: { opticalOrderId: current.orderId, status: { not: "RECEIVED" } } }),
        ]);
        if (requirementCount > 0 && outstandingRequirements > 0 && parsed.data.status !== "CANCELLED") {
          throw new Error("Receive and verify every custom lens before advancing its laboratory job.");
        }
      }
      const needsQualityCheck = ["QUALITY_CONTROL", "READY"].includes(parsed.data.status);
      if (needsQualityCheck && !parsed.data.qualityCheck) throw new Error("Record every laboratory quality check before continuing.");
      if (parsed.data.status === "READY" && !hasPassedLaboratoryQualityCheck(parsed.data.qualityCheck)) {
        throw new Error("All prescription, right/left, marking, fitting, optical and physical checks must pass before the order is ready.");
      }
      if (parsed.data.status === "IN_PRODUCTION" && current.orderId) {
        const order = await tx.opticalOrder.findUnique({ where: { id: current.orderId }, select: { number: true } });
        if (!order) throw new Error("The optical order linked to this laboratory job no longer exists.");
        await consumeOrderReservations(tx, { opticalOrderId: current.orderId, orderNumber: order.number, actorId: user.id });
      }
      if (parsed.data.status === "CANCELLED" && current.orderId) {
        const order = await tx.opticalOrder.findUnique({
          where: { id: current.orderId },
          select: { id: true, number: true, customerId: true, branchId: true, status: true, saleId: true },
        });
        if (parsed.data.note.length < 5) throw new Error("Provide a clear reason before cancelling the laboratory job.");
        if (!order || !orderStatusTransitions[order.status].includes(OpticalOrderStatus.CANCELLED)) throw new Error("The linked optical order cannot be cancelled from its current status.");
        const [consumedLens, consumedStock] = await Promise.all([
          tx.lensReservation.count({ where: { opticalOrderId: order.id, status: "CONSUMED" } }),
          tx.opticalOrderStockReservation.count({ where: { opticalOrderId: order.id, status: "CONSUMED" } }),
        ]);
        if (consumedLens + consumedStock > 0) throw new Error("Order stock has already been consumed. Complete the documented return or rework process instead of releasing it.");
        const committedProcurement = await tx.lensProcurementRequirement.count({
          where: { opticalOrderId: order.id, OR: [{ purchaseOrderId: { not: null } }, { status: "RECEIVED" }] },
        });
        if (committedProcurement > 0) throw new Error("Supplier procurement is already committed. Resolve the supplier order before cancelling this optical order.");
        await cancelUnpaidOpticalInvoice(tx, {
          saleId: order.saleId,
          organizationId: user.organizationId,
          branchId: order.branchId,
          actorId: user.id,
          reason: parsed.data.note,
        });
        await releaseOrderReservations(tx, order.id);
        await tx.lensProcurementRequirement.updateMany({
          where: { opticalOrderId: order.id, status: { in: ["OPEN", "APPROVED"] } },
          data: { status: "CANCELLED" },
        });
        await tx.opticalOrder.update({ where: { id: order.id }, data: { status: OpticalOrderStatus.CANCELLED } });
        await tx.opticalOrderEvent.create({ data: { orderId: order.id, actorId: user.id, status: OpticalOrderStatus.CANCELLED, description: `Laboratory job ${current.number} cancelled.` } });
        await writeCustomerEvent(tx, { organizationId: user.organizationId, customerId: order.customerId, branchId: order.branchId, actorId: user.id, type: "ORDER", title: `Order ${order.number} cancelled`, description: parsed.data.note });
      }
      await tx.labJob.update({
        where: { id: current.id },
        data: {
          status: parsed.data.status,
          trackingNumber: parsed.data.trackingNumber || null,
          ...(needsQualityCheck && parsed.data.qualityCheck ? { qualityCheck: parsed.data.qualityCheck, qualityCheckedById: user.id, qualityCheckedAt: new Date() } : {}),
        },
      });
      await tx.labJobEvent.create({ data: { jobId: current.id, actorId: user.id, status: parsed.data.status, note: parsed.data.note || null } });
      if (current.orderId && ["QUALITY_CONTROL", "READY"].includes(parsed.data.status)) {
        const finalQualityStage = parsed.data.status === "READY"
          ? await tx.opticalOrderWorkflowStage.findFirst({
              where: { orderId: current.orderId, code: "FINAL_QUALITY_CONTROL" },
              select: { status: true },
            })
          : null;
        const orderStatus = parsed.data.status === "READY" && (!finalQualityStage || finalQualityStage.status === "COMPLETED")
          ? OpticalOrderStatus.READY
          : OpticalOrderStatus.QUALITY_CONTROL;
        await tx.opticalOrder.update({ where: { id: current.orderId }, data: { status: orderStatus } });
        await tx.opticalOrderEvent.create({ data: { orderId: current.orderId, actorId: user.id, status: orderStatus, description: `Laboratory job ${current.number}: ${parsed.data.note || parsed.data.status}.` } });
      }
      await writeCustomerEvent(tx, { organizationId: user.organizationId, customerId: current.customerId, branchId: current.branchId, actorId: user.id, type: "LAB", title: `Lab ${current.number}: ${parsed.data.status.replaceAll("_", " ").toLowerCase()}`, description: parsed.data.note });
      await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "lab_job.status_changed", entity: "LabJob", entityId: current.id, branchId: current.branchId, metadata: { status: parsed.data.status } } });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Laboratory order or stock changed concurrently. Refresh and retry." };
    if (error instanceof Error && (
      error.message.startsWith("Laboratory job not found") ||
      error.message.startsWith("Cannot move a laboratory job") ||
      error.message.startsWith("Reserved stock changed") ||
      error.message.startsWith("Not enough unreserved") ||
      error.message.startsWith("Tracked lot quantities") ||
      error.message.startsWith("Batch stock changed") ||
      error.message.startsWith("Stock changed") ||
      error.message.startsWith("An open fiscal period is required to post optical order inventory cost") ||
      error.message.startsWith("Configure the inventory and cost-of-goods accounts") ||
      error.message.startsWith("The optical order linked") ||
      error.message.startsWith("The linked optical order") ||
      error.message.startsWith("Record every laboratory quality check") ||
      error.message.startsWith("All prescription, right/left") ||
      error.message.startsWith("Order stock has already") ||
      error.message.startsWith("Receive and verify every custom lens") ||
      error.message.startsWith("Supplier procurement is already committed") ||
      error.message.startsWith("Provide a clear reason before cancelling the laboratory job") ||
      error.message.startsWith("Reverse or refund every invoice payment") ||
      error.message.startsWith("Optical invoice totals are inconsistent") ||
      error.message.startsWith("An open fiscal period is required to cancel") ||
      error.message.startsWith("Configure receivable, sales and tax accounts before cancelling") ||
      error.message.startsWith("Customer receivable balance is inconsistent") ||
      error.message.startsWith("Optical invoice changed concurrently") ||
      error.message.startsWith("The optical order invoice was not found") ||
      error.message.startsWith("Stock reservations changed")
    )) return { error: error.message };
    throw error;
  }
  revalidatePath("/laboratory");
  revalidatePath("/orders");
  revalidatePath("/my-workspace");
  revalidatePath("/customers");
  revalidatePath("/invoices");
  revalidatePath("/finance");
  revalidatePath("/accounting");
  revalidatePath("/insurance");
  revalidatePath("/purchasing");
  revalidatePath("/laboratory");
  return { success: `Laboratory job ${job.number} updated.` };
}

export async function createAppointmentAction(input: {
  customerId: string;
  branchId: string;
  employeeId: string;
  type: string;
  startsAt: string;
  endsAt: string;
  notes: string;
}) {
  const user = await requirePermission("manage_appointments");
  const parsed = z.object({
    customerId: z.uuid(),
    branchId: z.uuid(),
    employeeId: z.union([z.uuid(), z.literal("")]),
    type: z.string().trim().min(2).max(80),
    startsAt: z.iso.datetime(),
    endsAt: z.iso.datetime(),
    notes: z.string().trim().max(800),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the appointment details." };
  const startsAt = new Date(parsed.data.startsAt);
  const endsAt = new Date(parsed.data.endsAt);
  if (endsAt <= startsAt) return { error: "Appointment end time must be after its start time." };
  if (startsAt < new Date(Date.now() - 5 * 60 * 1000)) return { error: "Appointments must be scheduled in the future." };
  const prisma = getPrisma();
  const [customer, branch] = await Promise.all([
    prisma.customer.findFirst({ where: { ...scopedCustomer(user, parsed.data.customerId), status: "ACTIVE" }, select: { id: true, fullName: true } }),
    prisma.branch.findFirst({ where: scopedBranch(user, parsed.data.branchId), select: { id: true } }),
  ]);
  if (!customer || !branch) return { error: "Select an active customer and a branch within your access." };
  const employee = parsed.data.employeeId
    ? await prisma.employee.findFirst({ where: { id: parsed.data.employeeId, branchId: branch.id, status: "ACTIVE" }, select: { id: true } })
    : null;
  if (parsed.data.employeeId && !employee) return { error: "Select an active employee at the appointment branch." };
  let appointment: { id: string };
  try {
    appointment = await prisma.$transaction(async (tx) => {
      if (employee) {
        const conflict = await tx.appointment.findFirst({
          where: { organizationId: user.organizationId, employeeId: employee.id, status: { in: ["BOOKED", "CONFIRMED"] }, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } },
          select: { id: true },
        });
        if (conflict) throw new Error("The selected employee already has an appointment during this time.");
      }
      const created = await tx.appointment.create({
        data: {
          organizationId: user.organizationId,
          branchId: branch.id,
          customerId: customer.id,
          employeeId: employee?.id ?? null,
          createdById: user.id,
          type: parsed.data.type,
          startsAt,
          endsAt,
          notes: parsed.data.notes || null,
        },
        select: { id: true },
      });
      await writeCustomerEvent(tx, { organizationId: user.organizationId, customerId: customer.id, branchId: branch.id, actorId: user.id, type: "APPOINTMENT", title: `Appointment booked: ${parsed.data.type}`, description: startsAt.toLocaleString("en") });
      await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "appointment.created", entity: "Appointment", entityId: created.id, branchId: branch.id } });
      return created;
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "The appointment calendar changed concurrently. Refresh and retry." };
    if (error instanceof Error && error.message.startsWith("The selected employee already")) return { error: error.message };
    throw error;
  }
  revalidatePath("/appointments");
  revalidatePath("/customers");
  return { success: `Appointment booked for ${customer.fullName}.`, appointmentId: appointment.id };
}

export async function rescheduleAppointmentAction(input: { appointmentId: string; startsAt: string; endsAt: string; employeeId: string; notes: string }) {
  const user = await requirePermission("manage_appointments");
  const parsed = z.object({
    appointmentId: z.uuid(),
    startsAt: z.iso.datetime(),
    endsAt: z.iso.datetime(),
    employeeId: z.union([z.uuid(), z.literal("")]),
    notes: z.string().trim().max(800),
  }).safeParse(input);
  if (!parsed.success) return { error: "Enter a valid appointment schedule." };
  const startsAt = new Date(parsed.data.startsAt);
  const endsAt = new Date(parsed.data.endsAt);
  if (endsAt <= startsAt || startsAt < new Date(Date.now() - 5 * 60 * 1000)) return { error: "Choose a future time range with an end after its start." };
  const prisma = getPrisma();
  const appointment = await prisma.appointment.findFirst({
    where: { id: parsed.data.appointmentId, organizationId: user.organizationId, status: { in: ["BOOKED", "CONFIRMED"] }, branch: user.scopeAllBranches ? {} : { id: { in: user.branchIds } } },
    select: { id: true, branchId: true, customerId: true, type: true },
  });
  if (!appointment) return { error: "Only a booked appointment in your branch scope can be rescheduled." };
  const employee = parsed.data.employeeId
    ? await prisma.employee.findFirst({ where: { id: parsed.data.employeeId, branchId: appointment.branchId, status: "ACTIVE" }, select: { id: true } })
    : null;
  if (parsed.data.employeeId && !employee) return { error: "Select an active employee at the appointment branch." };
  try {
    await prisma.$transaction(async (tx) => {
      if (employee) {
        const conflict = await tx.appointment.findFirst({
          where: { organizationId: user.organizationId, id: { not: appointment.id }, employeeId: employee.id, status: { in: ["BOOKED", "CONFIRMED"] }, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } },
          select: { id: true },
        });
        if (conflict) throw new Error("The selected employee already has an appointment during this time.");
      }
    await tx.appointment.update({ where: { id: appointment.id }, data: { startsAt, endsAt, employeeId: employee?.id ?? null, notes: parsed.data.notes || null, status: AppointmentStatus.BOOKED } });
    await writeCustomerEvent(tx, { organizationId: user.organizationId, customerId: appointment.customerId, branchId: appointment.branchId, actorId: user.id, type: "APPOINTMENT", title: `Appointment rescheduled: ${appointment.type}`, description: startsAt.toLocaleString("en") });
    await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "appointment.rescheduled", entity: "Appointment", entityId: appointment.id, branchId: appointment.branchId } });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "The appointment calendar changed concurrently. Refresh and retry." };
    if (error instanceof Error && error.message.startsWith("The selected employee already")) return { error: error.message };
    throw error;
  }
  revalidatePath("/appointments");
  revalidatePath("/customers");
  return { success: "Appointment rescheduled." };
}

export async function updateAppointmentStatusAction(input: { appointmentId: string; status: AppointmentStatus }) {
  const user = await requirePermission("manage_appointments");
  const parsed = z.object({ appointmentId: z.uuid(), status: z.nativeEnum(AppointmentStatus) }).safeParse(input);
  if (!parsed.success) return { error: "Choose a valid appointment status." };
  const prisma = getPrisma();
  const appointment = await prisma.appointment.findFirst({
    where: { id: parsed.data.appointmentId, organizationId: user.organizationId, branch: user.scopeAllBranches ? {} : { id: { in: user.branchIds } } },
    select: { id: true, status: true, customerId: true, branchId: true, type: true },
  });
  if (!appointment) return { error: "Appointment not found in your branch scope." };
  const appointmentTransitions: Record<AppointmentStatus, AppointmentStatus[]> = {
    BOOKED: [AppointmentStatus.CONFIRMED, AppointmentStatus.CANCELLED, AppointmentStatus.NO_SHOW],
    CONFIRMED: [AppointmentStatus.COMPLETED, AppointmentStatus.CANCELLED, AppointmentStatus.NO_SHOW],
    COMPLETED: [],
    CANCELLED: [],
    NO_SHOW: [],
  };
  if (!appointmentTransitions[appointment.status].includes(parsed.data.status)) return { error: `Cannot move an appointment from ${appointment.status.toLowerCase()} to ${parsed.data.status.toLowerCase().replaceAll("_", " ")}.` };
  await prisma.$transaction(async (tx) => {
    await tx.appointment.update({ where: { id: appointment.id }, data: { status: parsed.data.status } });
    await writeCustomerEvent(tx, { organizationId: user.organizationId, customerId: appointment.customerId, branchId: appointment.branchId, actorId: user.id, type: "APPOINTMENT", title: `${appointment.type} appointment ${parsed.data.status.toLowerCase().replaceAll("_", " ")}` });
    await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "appointment.status_changed", entity: "Appointment", entityId: appointment.id, branchId: appointment.branchId, metadata: { status: parsed.data.status } } });
  });
  revalidatePath("/appointments");
  revalidatePath("/customers");
  return { success: `Appointment marked ${parsed.data.status.toLowerCase().replaceAll("_", " ")}.` };
}

const returnTransitions: Record<CustomerReturnStatus, CustomerReturnStatus[]> = {
  REQUESTED: ["APPROVED", "REJECTED", "CANCELLED"],
  APPROVED: ["COMPLETED", "CANCELLED"],
  REJECTED: [],
  COMPLETED: [],
  CANCELLED: [],
};

export async function requestCustomerReturnAction(input: {
  saleId: string;
  type: string;
  reason: string;
  refundAmount: string;
  items: { saleItemId: string; quantity: number }[];
}) {
  const user = await requirePermission("manage_returns");
  const parsed = z.object({
    saleId: z.uuid(),
    type: z.enum(["RETURN", "WARRANTY", "REPAIR", "COMPLAINT"]),
    reason: z.string().trim().min(4).max(500),
    refundAmount: z.string().regex(/^\d+(?:\.\d{1,2})?$/),
    items: z.array(z.object({ saleItemId: z.uuid(), quantity: z.number().int().min(1).max(1000) })).min(1).max(30),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the return request." };
  if (new Set(parsed.data.items.map((item) => item.saleItemId)).size !== parsed.data.items.length) return { error: "Each sale item can only appear once per return." };
  const prisma = getPrisma();
  const refundAmount = new Prisma.Decimal(parsed.data.refundAmount).toDecimalPlaces(2);
  const number = `RET-${new Date().getFullYear()}-${randomBytes(4).toString("hex").toUpperCase()}`;
  let recordNumber = number;
  try {
    const result = await prisma.$transaction(async (tx) => {
      const sale = await tx.sale.findFirst({
        where: { id: parsed.data.saleId, organizationId: user.organizationId, status: { notIn: ["VOID"] }, branch: user.scopeAllBranches ? {} : { id: { in: user.branchIds } } },
        include: { items: { select: { id: true, productId: true, quantity: true, unitPrice: true, taxAmount: true, discountAmount: true, descriptionSnapshot: true, skuSnapshot: true, product: { select: { sku: true } }, variant: { select: { sku: true } } } } },
      });
      if (!sale?.customerId) return { error: "Choose a customer sale in your branch scope." };
      const previousReturns = await tx.customerReturn.findMany({
        where: { saleId: sale.id, status: { notIn: ["REJECTED", "CANCELLED"] } },
        include: { items: { select: { saleItemId: true, quantity: true } } },
      });
      const returnedByItem = new Map<string, number>();
      for (const previous of previousReturns) for (const item of previous.items) returnedByItem.set(item.saleItemId, (returnedByItem.get(item.saleItemId) ?? 0) + item.quantity);
      let maxRefund = new Prisma.Decimal(0);
      for (const requested of parsed.data.items) {
        const item = sale.items.find((candidate) => candidate.id === requested.saleItemId);
        if (!item) return { error: "Every return item must belong to the selected sale." };
        const available = item.quantity - (returnedByItem.get(item.id) ?? 0);
        if (requested.quantity > available) {
          const itemLabel = item.variant?.sku ?? item.product?.sku ?? item.skuSnapshot ?? item.descriptionSnapshot ?? "custom service";
          return { error: `Return quantity exceeds the ${available} remaining units of ${itemLabel}.` };
        }
        const perUnitTax = item.taxAmount.div(item.quantity);
        const perUnitDiscount = item.discountAmount.div(item.quantity);
        maxRefund = maxRefund.plus(item.unitPrice.minus(perUnitDiscount).mul(requested.quantity)).plus(perUnitTax.mul(requested.quantity));
      }
      maxRefund = maxRefund.toDecimalPlaces(2);
      if (refundAmount.greaterThan(maxRefund)) return { error: `Refund cannot exceed ${maxRefund.toFixed(2)} MAD for the selected items.` };
      const created = await tx.customerReturn.create({
        data: {
          organizationId: user.organizationId,
          branchId: sale.branchId,
          customerId: sale.customerId,
          saleId: sale.id,
          number,
          type: parsed.data.type,
          reason: parsed.data.reason,
          refundAmount,
          createdById: user.id,
          items: { create: parsed.data.items.map((item) => ({ saleItemId: item.saleItemId, quantity: item.quantity })) },
        },
      });
      await writeCustomerEvent(tx, { organizationId: user.organizationId, customerId: sale.customerId, branchId: sale.branchId, actorId: user.id, type: parsed.data.type, title: `${parsed.data.type.replaceAll("_", " ").toLowerCase()} ${number} requested`, description: parsed.data.reason });
      await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "customer_return.requested", entity: "CustomerReturn", entityId: created.id, branchId: sale.branchId } });
      return { record: created };
    }, { isolationLevel: "Serializable" });
    if ("error" in result) return { error: result.error };
    recordNumber = result.record.number;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Return quantities changed concurrently. Refresh and retry." };
    throw error;
  }
  revalidatePath("/returns");
  revalidatePath("/customers");
  return { success: `Return request ${recordNumber} recorded. Returned products remain out of stock until inspection is complete.` };
}

export async function transitionCustomerReturnAction(input: { returnId: string; status: CustomerReturnStatus; restockItemIds: string[]; note: string; refundMethod?: string; bankAccountId?: string }) {
  const user = await requirePermission("manage_returns");
  const parsed = z.object({
    returnId: z.uuid(),
    status: z.nativeEnum(CustomerReturnStatus),
    restockItemIds: z.array(z.uuid()).max(30),
    note: z.string().trim().max(500),
    refundMethod: z.enum(["CASH", "BANK_TRANSFER", "CUSTOMER_CREDIT"]).optional().default("CASH"),
    bankAccountId: z.union([z.uuid(), z.literal("")]).optional().default(""),
  }).safeParse(input);
  if (!parsed.success) return { error: "Choose a valid return action." };
  if (parsed.data.status === "COMPLETED") await requirePermission("customer_refunds");
  if (new Set(parsed.data.restockItemIds).size !== parsed.data.restockItemIds.length) return { error: "A return line was selected for restocking more than once." };
  const prisma = getPrisma();
  try {
    const record = await prisma.$transaction(async (tx) => {
      const current = await tx.customerReturn.findFirst({
        where: { id: parsed.data.returnId, organizationId: user.organizationId, branch: user.scopeAllBranches ? {} : { id: { in: user.branchIds } } },
        include: {
          sale: { select: { id: true, number: true, subtotal: true, tax: true, total: true, paidAmount: true, balanceAmount: true, currencyCode: true } },
          items: { include: { saleItem: { select: { id: true, productId: true, variantId: true, quantity: true, unitPrice: true, taxAmount: true, discountAmount: true, costSnapshot: true, descriptionSnapshot: true, skuSnapshot: true, product: { select: { sku: true } }, variant: { select: { sku: true } } } } } },
        },
      });
      if (!current) throw new Error("Return request not found in your branch scope.");
      if (!returnTransitions[current.status].includes(parsed.data.status)) throw new Error(`Cannot move a return from ${current.status} to ${parsed.data.status}.`);
      if (parsed.data.status === "COMPLETED" && parsed.data.restockItemIds.some((id) => !current.items.some((item) => item.id === id))) throw new Error("Restock selections must belong to this return.");
      if (parsed.data.status === "COMPLETED" && parsed.data.restockItemIds.some((id) => current.items.find((item) => item.id === id)?.saleItem.productId === null)) {
        throw new Error("Custom service lines cannot be restocked.");
      }
      if (parsed.data.status === "COMPLETED") {
        const payments = await tx.salePayment.aggregate({ where: { saleId: current.saleId }, _sum: { amount: true } });
        const netPaid = payments._sum.amount ?? new Prisma.Decimal(0);
        if (current.refundAmount.greaterThan(netPaid)) throw new Error("Refund exceeds the sale's recorded net payments.");
        const restockedCost = current.items.reduce((sum, item) => parsed.data.restockItemIds.includes(item.id)
          ? sum.plus(item.saleItem.costSnapshot.div(item.saleItem.quantity).mul(item.quantity))
          : sum, new Prisma.Decimal(0)).toDecimalPlaces(2);
        const now = new Date();
        const period = current.refundAmount.greaterThan(0) || restockedCost.greaterThan(0)
          ? await tx.fiscalPeriod.findFirst({
              where: { organizationId: user.organizationId, status: "OPEN", startsAt: { lte: now }, endsAt: { gte: now } },
              select: { id: true },
            })
          : null;
        if ((current.refundAmount.greaterThan(0) || restockedCost.greaterThan(0)) && !period) {
          throw new Error("An open fiscal period is required to post the return credit note.");
        }
        for (const item of current.items) {
          const restock = parsed.data.restockItemIds.includes(item.id);
          await tx.customerReturnItem.update({ where: { id: item.id }, data: { restock, itemCondition: restock ? "SELLABLE" : "NOT_RESTOCKED" } });
          if (!restock) continue;
          if (!item.saleItem.productId) throw new Error("Custom service lines cannot be restocked.");
          const warehouse = await tx.warehouse.findFirst({ where: { branchId: current.branchId, status: "ACTIVE" }, orderBy: { code: "asc" }, select: { id: true } });
          if (!warehouse) throw new Error("Create an active warehouse before restocking returned items.");
          let balance = await tx.inventoryBalance.findFirst({
            where: { branchId: current.branchId, warehouseId: warehouse.id, productId: item.saleItem.productId, variantId: item.saleItem.variantId },
            select: { id: true, onHand: true, version: true },
          });
          if (!balance) balance = await tx.inventoryBalance.create({
            data: { branchId: current.branchId, warehouseId: warehouse.id, productId: item.saleItem.productId, variantId: item.saleItem.variantId },
            select: { id: true, onHand: true, version: true },
          });
          const changed = await tx.inventoryBalance.updateMany({
            where: { id: balance.id, version: balance.version },
            data: { onHand: { increment: item.quantity }, version: { increment: 1 } },
          });
          if (changed.count !== 1) throw new Error("Inventory changed during return restocking. Refresh and retry.");
          await tx.inventoryMovement.create({
            data: { balanceId: balance.id, quantity: item.quantity, previous: balance.onHand, next: balance.onHand + item.quantity, type: "RETURN", reference: current.number, reason: "Inspected returned item marked sellable", actorId: user.id },
          });
        }
        if (current.refundAmount.greaterThan(0)) {
          let requestedTotal = new Prisma.Decimal(0);
          let requestedTax = new Prisma.Decimal(0);
          for (const item of current.items) {
            const taxPerReturnedUnit = item.saleItem.taxAmount.div(item.saleItem.quantity);
            requestedTax = requestedTax.plus(taxPerReturnedUnit.mul(item.quantity));
            const discountPerReturnedUnit = item.saleItem.discountAmount.div(item.saleItem.quantity);
            requestedTotal = requestedTotal.plus(item.saleItem.unitPrice.minus(discountPerReturnedUnit).mul(item.quantity)).plus(taxPerReturnedUnit.mul(item.quantity));
          }
          const taxCredit = requestedTotal.greaterThan(0)
            ? Prisma.Decimal.min(current.refundAmount, current.sale.tax, requestedTax.mul(current.refundAmount).div(requestedTotal).toDecimalPlaces(2))
            : new Prisma.Decimal(0);
          const netCredit = current.refundAmount.minus(taxCredit).toDecimalPlaces(2);
          const refundMethod = parsed.data.refundMethod;
          if (refundMethod === "BANK_TRANSFER" && !parsed.data.bankAccountId) throw new Error("Select the bank account used for the refund.");
          if (refundMethod !== "BANK_TRANSFER" && parsed.data.bankAccountId) throw new Error("Choose a bank account only for bank-transfer refunds.");
          const bankAccount = refundMethod === "BANK_TRANSFER"
            ? await tx.bankAccount.findFirst({
                where: {
                  id: parsed.data.bankAccountId,
                  organizationId: user.organizationId,
                  isActive: true,
                  currencyCode: current.sale.currencyCode,
                  OR: [{ branchId: null }, { branchId: current.branchId }],
                },
                select: { id: true },
              })
            : null;
          if (refundMethod === "BANK_TRANSFER" && !bankAccount) throw new Error("Select an active bank account for this branch and invoice currency.");
          const cashSession = refundMethod === "CASH"
            ? await tx.cashSession.findFirst({
                where: { organizationId: user.organizationId, branchId: current.branchId, status: "OPEN" },
                orderBy: { openedAt: "desc" },
                select: { id: true },
              })
            : null;
          if (refundMethod === "CASH" && !cashSession) throw new Error("Open this branch's cash register before issuing a cash refund.");
          const newTotal = current.sale.total.minus(current.refundAmount).toDecimalPlaces(2);
          const newPaid = current.sale.paidAmount.minus(current.refundAmount).toDecimalPlaces(2);
          const newSubtotal = current.sale.subtotal.minus(netCredit).toDecimalPlaces(2);
          const newTax = current.sale.tax.minus(taxCredit).toDecimalPlaces(2);
          if (newTotal.lessThan(0) || newPaid.lessThan(0) || newSubtotal.lessThan(0) || newTax.lessThan(0)) throw new Error("Credit note exceeds the current invoice totals.");
          const payment = await tx.salePayment.create({
            data: {
              saleId: current.saleId,
              method: refundMethod === "CUSTOMER_CREDIT" ? "CUSTOMER_CREDIT_REFUND" : refundMethod,
              amount: current.refundAmount.negated(),
              reference: `REFUND-${current.number}`,
              notes: parsed.data.note || current.reason,
              recordedById: user.id,
              bankAccountId: bankAccount?.id ?? null,
            },
          });
          await tx.sale.update({
            where: { id: current.saleId },
            data: {
              total: newTotal,
              subtotal: newSubtotal,
              tax: newTax,
              paidAmount: newPaid,
              balanceAmount: current.sale.balanceAmount,
              status: newTotal.isZero() ? "REFUNDED" : "PARTIALLY_REFUNDED",
            },
          });
          if (cashSession) {
            await tx.cashMovement.create({
              data: {
                sessionId: cashSession.id,
                actorId: user.id,
                type: CashMovementType.EXPENSE,
                amount: current.refundAmount,
                reference: `REFUND-${current.number}`,
                description: `Refund for return ${current.number}`,
                createdAt: now,
              },
            });
          }
          if (bankAccount) {
            await tx.bankTransaction.create({
              data: {
                organizationId: user.organizationId,
                branchId: current.branchId,
                bankAccountId: bankAccount.id,
                actorId: user.id,
                salePaymentId: payment.id,
                type: "CUSTOMER_REFUND",
                amount: current.refundAmount.negated(),
                reference: `REFUND-${current.number}`,
                description: `Refund for return ${current.number}`,
                occurredAt: now,
              },
            });
          }
          if (refundMethod === "CUSTOMER_CREDIT") {
            await tx.customerCredit.create({
              data: {
                organizationId: user.organizationId,
                branchId: current.branchId,
                customerId: current.customerId,
                recordedById: user.id,
                idempotencyKey: randomUUID(),
                amount: current.refundAmount,
                balance: current.refundAmount,
                currencyCode: current.sale.currencyCode,
                method: "CUSTOMER_CREDIT_REFUND",
                reference: `CN-${current.number}`,
                notes: parsed.data.note || current.reason,
                receivedAt: now,
              },
            });
            await tx.customer.update({ where: { id: current.customerId }, data: { creditBalance: { increment: current.refundAmount } } });
          }
          const creditNote = await tx.creditNote.create({
            data: {
              organizationId: user.organizationId,
              branchId: current.branchId,
              customerId: current.customerId,
              saleId: current.saleId,
              returnId: current.id,
              createdById: user.id,
              number: `CN-${new Date().getFullYear()}-${randomBytes(4).toString("hex").toUpperCase()}`,
              subtotal: netCredit,
              tax: taxCredit,
              total: current.refundAmount,
            },
          });
          const contraAccountCode = refundMethod === "CUSTOMER_CREDIT" ? "2200" : refundMethod === "CASH" ? "1000" : "1010";
          const codes = [...new Set(["4200", contraAccountCode, ...(taxCredit.greaterThan(0) ? ["2100"] : []), ...(restockedCost.greaterThan(0) ? ["1200", "5000"] : [])])];
          const accounts = await tx.account.findMany({
            where: { organizationId: user.organizationId, code: { in: codes }, isActive: true },
            select: { id: true, code: true },
          });
          const accountByCode = new Map(accounts.map((account) => [account.code, account.id]));
          if (codes.some((code) => !accountByCode.has(code))) throw new Error("Configure sales returns, tax and cash/bank accounts before posting a credit note.");
          const lines: { accountId: string; debit: Prisma.Decimal; credit: Prisma.Decimal }[] = [
            { accountId: accountByCode.get("4200")!, debit: netCredit, credit: new Prisma.Decimal(0) },
            { accountId: accountByCode.get(contraAccountCode)!, debit: new Prisma.Decimal(0), credit: current.refundAmount },
          ];
          if (taxCredit.greaterThan(0)) lines.push({ accountId: accountByCode.get("2100")!, debit: taxCredit, credit: new Prisma.Decimal(0) });
          if (restockedCost.greaterThan(0)) {
            lines.push({ accountId: accountByCode.get("1200")!, debit: restockedCost, credit: new Prisma.Decimal(0) });
            lines.push({ accountId: accountByCode.get("5000")!, debit: new Prisma.Decimal(0), credit: restockedCost });
          }
          if (!period) throw new Error("An open fiscal period is required to post the return credit note.");
          await tx.journalEntry.create({
            data: {
              organizationId: user.organizationId,
              branchId: current.branchId,
              periodId: period.id,
              createdById: user.id,
              postedById: user.id,
              number: `JE-${creditNote.number}`,
              entryDate: now,
              description: `Credit note ${creditNote.number} for ${current.sale.number}`,
              status: JournalEntryStatus.POSTED,
              sourceType: "CREDIT_NOTE",
              sourceId: creditNote.id,
              postedAt: now,
              lines: { create: lines },
            },
          });
          await tx.auditLog.create({
            data: {
              organizationId: user.organizationId,
              actorId: user.id,
              action: "sale.credit_note_issued",
              entity: "CreditNote",
              entityId: creditNote.id,
              branchId: current.branchId,
              metadata: { returnId: current.id, saleId: current.saleId, total: current.refundAmount.toFixed(2), tax: taxCredit.toFixed(2), refundMethod },
            },
          });
        }
        if (current.refundAmount.isZero() && restockedCost.greaterThan(0) && period) {
          const accounts = await tx.account.findMany({
            where: { organizationId: user.organizationId, code: { in: ["1200", "5000"] }, isActive: true },
            select: { id: true, code: true },
          });
          const accountByCode = new Map(accounts.map((account) => [account.code, account.id]));
          if (!accountByCode.has("1200") || !accountByCode.has("5000")) throw new Error("Configure inventory and cost-of-goods accounts before restocking returned goods.");
          await tx.journalEntry.create({
            data: {
              organizationId: user.organizationId,
              branchId: current.branchId,
              periodId: period.id,
              createdById: user.id,
              postedById: user.id,
              number: `JE-RET-${current.id}`,
              entryDate: now,
              description: `Inventory cost restored for return ${current.number}`,
              status: JournalEntryStatus.POSTED,
              sourceType: "RETURN_RESTOCK",
              sourceId: current.id,
              postedAt: now,
              lines: {
                create: [
                  { accountId: accountByCode.get("1200")!, debit: restockedCost },
                  { accountId: accountByCode.get("5000")!, credit: restockedCost },
                ],
              },
            },
          });
        }
      }
      await tx.customerReturn.update({
        where: { id: current.id },
        data: {
          status: parsed.data.status,
          reviewedById: user.id,
          reviewedAt: ["APPROVED", "REJECTED"].includes(parsed.data.status) ? new Date() : current.reviewedAt,
          completedAt: parsed.data.status === "COMPLETED" ? new Date() : null,
          resolution: parsed.data.note || null,
        },
      });
      await writeCustomerEvent(tx, { organizationId: user.organizationId, customerId: current.customerId, branchId: current.branchId, actorId: user.id, type: "RETURN", title: `${current.type.replaceAll("_", " ").toLowerCase()} ${current.number} ${parsed.data.status.toLowerCase()}`, description: parsed.data.note || current.reason });
      await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "customer_return.status_changed", entity: "CustomerReturn", entityId: current.id, branchId: current.branchId, metadata: { status: parsed.data.status, restockedLines: parsed.data.restockItemIds.length } } });
      return current;
    }, { isolationLevel: "Serializable" });
    revalidatePath("/returns");
    revalidatePath("/customers");
    revalidatePath("/inventory");
    revalidatePath("/pos");
    revalidatePath("/invoices");
    revalidatePath("/accounting");
    revalidatePath("/finance");
    return { success: `Return ${record.number} marked ${parsed.data.status.toLowerCase()}.` };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Stock or return details changed concurrently. Refresh and retry." };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { error: "A refund for this return was already recorded." };
    if (error instanceof Error && (
      error.message.startsWith("Return request") ||
      error.message.startsWith("Cannot move") ||
      error.message.startsWith("Restock selections") ||
      error.message.startsWith("Custom service lines") ||
      error.message.startsWith("Refund exceeds") ||
      error.message.startsWith("Create an active warehouse") ||
      error.message.startsWith("Inventory changed") ||
      error.message.startsWith("Select the bank account") ||
      error.message.startsWith("Choose a bank account") ||
      error.message.startsWith("Select an active bank") ||
      error.message.startsWith("Open this branch") ||
      error.message.startsWith("An open fiscal period") ||
      error.message.startsWith("Credit note exceeds") ||
      error.message.startsWith("Configure sales returns") ||
      error.message.startsWith("Configure inventory and cost")
    )) return { error: error.message };
    throw error;
  }
}

export async function createInsuranceClaimRequestAction(input: {
  customerId: string;
  saleId: string;
  insurerName: string;
  policyNumber: string;
  memberNumber: string;
  notes: string;
}) {
  const user = await requirePermission("create_insurance_requests");
  const parsed = z.object({
    customerId: z.uuid(),
    saleId: z.uuid(),
    insurerName: z.string().trim().min(2).max(160),
    policyNumber: z.string().trim().max(100),
    memberNumber: z.string().trim().max(100),
    notes: z.string().trim().max(500),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the insurance request." };
  const prisma = getPrisma();
  const sale = await prisma.sale.findFirst({
    where: { id: parsed.data.saleId, organizationId: user.organizationId, customerId: parsed.data.customerId, branch: user.scopeAllBranches ? {} : { id: { in: user.branchIds } } },
    select: { id: true, branchId: true, number: true, customerId: true },
  });
  if (!sale) return { error: "Select a sale for this customer within your branch scope." };
  const number = `INS-${new Date().getFullYear()}-${randomBytes(4).toString("hex").toUpperCase()}`;
  const request = await prisma.$transaction(async (tx) => {
    const created = await tx.insuranceClaimRequest.create({
      data: {
        organizationId: user.organizationId,
        branchId: sale.branchId,
        customerId: sale.customerId!,
        saleId: sale.id,
        createdById: user.id,
        number,
        insurerName: parsed.data.insurerName,
        policyNumber: parsed.data.policyNumber || null,
        memberNumber: parsed.data.memberNumber || null,
        notes: parsed.data.notes || null,
      },
    });
    await writeCustomerEvent(tx, { organizationId: user.organizationId, customerId: sale.customerId!, branchId: sale.branchId, actorId: user.id, type: "INSURANCE", title: `Insurance paperwork requested: ${number}`, description: `For sale ${sale.number} · ${parsed.data.insurerName}.` });
    await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "insurance_claim.requested", entity: "InsuranceClaimRequest", entityId: created.id, branchId: sale.branchId } });
    return created;
  });
  revalidatePath("/customers");
  revalidatePath("/insurance");
  return { success: `Insurance paperwork request ${request.number} recorded.` };
}

export async function createOpticalOrderInsuranceRequestAction(input: {
  orderId: string;
  insurerName: string;
  policyNumber: string;
  memberNumber: string;
  notes: string;
}) {
  const user = await requirePermission("create_insurance_requests");
  const parsed = z.object({
    orderId: z.uuid(),
    insurerName: z.string().trim().min(2).max(160),
    policyNumber: z.string().trim().max(100),
    memberNumber: z.string().trim().max(100),
    notes: z.string().trim().max(500),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the insurance request." };
  const prisma = getPrisma();
  const order = await prisma.opticalOrder.findFirst({
    where: {
      id: parsed.data.orderId,
      organizationId: user.organizationId,
      status: { notIn: ["CANCELLED", "DELIVERED"] },
      branch: user.scopeAllBranches ? {} : { id: { in: user.branchIds } },
    },
    select: { id: true, number: true, branchId: true, customerId: true },
  });
  if (!order) return { error: "Optical order not found in your branch scope or is already closed." };
  if (!await hasWorkspaceOrderAssignment(prisma, user, order.id, { stageCodes: ["INSURANCE_PROCESSING"] })) {
    return { error: "The insurance-processing step is not assigned to your employee profile." };
  }
  const number = `INS-${new Date().getFullYear()}-${randomBytes(4).toString("hex").toUpperCase()}`;
  try {
    const request = await prisma.$transaction(async (tx) => {
      const stage = await tx.opticalOrderWorkflowStage.findFirst({
        where: { orderId: order.id, code: "INSURANCE_PROCESSING", status: { notIn: ["COMPLETED", "SKIPPED"] } },
        select: { id: true },
      });
      if (!stage) throw new Error("The insurance workflow stage is not open for a new request.");
      const existing = await tx.insuranceClaimRequest.findUnique({ where: { opticalOrderId: order.id }, select: { id: true } });
      if (existing) throw new Error("An insurance request is already linked to this order. Update its existing request instead.");
      const created = await tx.insuranceClaimRequest.create({
        data: {
          organizationId: user.organizationId,
          branchId: order.branchId,
          customerId: order.customerId,
          opticalOrderId: order.id,
          createdById: user.id,
          number,
          insurerName: parsed.data.insurerName,
          policyNumber: parsed.data.policyNumber || null,
          memberNumber: parsed.data.memberNumber || null,
          notes: parsed.data.notes || null,
        },
      });
      const orderCustomer = await tx.customer.findUnique({ where: { id: order.customerId }, select: { fullName: true } });
      await recordAutomaticInsuranceTax(tx, {
        organizationId: user.organizationId,
        branchId: order.branchId,
        orderId: order.id,
        orderNumber: order.number,
        customerName: orderCustomer?.fullName ?? "Customer",
        actorId: user.id,
      });
      await writeCustomerEvent(tx, {
        organizationId: user.organizationId,
        customerId: order.customerId,
        branchId: order.branchId,
        actorId: user.id,
        type: "INSURANCE",
        title: `Insurance request ${number} linked to optical order ${order.number}`,
        description: parsed.data.insurerName,
      });
      await tx.auditLog.create({
        data: {
          organizationId: user.organizationId,
          actorId: user.id,
          action: "insurance_claim.optical_order_requested",
          entity: "InsuranceClaimRequest",
          entityId: created.id,
          branchId: order.branchId,
          metadata: { opticalOrderId: order.id, number },
        },
      });
      return created;
    }, { isolationLevel: "Serializable" });
    revalidatePath("/orders");
    revalidatePath("/insurance");
    revalidatePath("/customers");
    revalidatePath("/finance");
    revalidatePath("/accounting");
    return { success: `Insurance request ${request.number} linked to order ${order.number}.` };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { error: "An insurance request was linked to this order concurrently. Refresh and use the existing request." };
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return { error: "Insurance request details changed concurrently. Refresh and retry." };
    }
    if (error instanceof Error && (error.message.startsWith("The insurance workflow stage") || error.message.startsWith("An insurance request is already linked"))) {
      return { error: error.message };
    }
    throw error;
  }
}

export async function updateInsuranceClaimRequestAction(input: { requestId: string; status: InsuranceRequestStatus; claimReference: string; notes: string }) {
  const user = await requirePermission("manage_insurance_requests");
  const parsed = z.object({
    requestId: z.uuid(),
    status: z.nativeEnum(InsuranceRequestStatus),
    claimReference: z.string().trim().max(100),
    notes: z.string().trim().max(500),
  }).safeParse(input);
  if (!parsed.success) return { error: "Choose a valid insurance paperwork status." };
  const prisma = getPrisma();
  const request = await prisma.insuranceClaimRequest.findFirst({
    where: { id: parsed.data.requestId, organizationId: user.organizationId, branch: user.scopeAllBranches ? {} : { id: { in: user.branchIds } } },
    select: { id: true, number: true, status: true, customerId: true, branchId: true, opticalOrderId: true },
  });
  if (!request) return { error: "Insurance request not found in your branch scope." };
  if (!await hasWorkspaceOrderAssignment(prisma, user, request.opticalOrderId ?? "", { stageCodes: ["INSURANCE_PROCESSING"] })) {
    return { error: "The insurance-processing step is not assigned to your employee profile." };
  }
  if (!canUpdateInsuranceRequestStatus(request.status, parsed.data.status)) return { error: `Cannot move an insurance request from ${request.status.toLowerCase()} to ${parsed.data.status.toLowerCase().replaceAll("_", " ")}.` };
  await prisma.$transaction(async (tx) => {
    await tx.insuranceClaimRequest.update({
      where: { id: request.id },
      data: { status: parsed.data.status, claimReference: parsed.data.claimReference || null, notes: parsed.data.notes || null, completedAt: parsed.data.status === "COMPLETED" ? new Date() : null },
    });
    await writeCustomerEvent(tx, { organizationId: user.organizationId, customerId: request.customerId, branchId: request.branchId, actorId: user.id, type: "INSURANCE", title: `Insurance request ${request.number} ${parsed.data.status.toLowerCase().replaceAll("_", " ")}`, description: parsed.data.claimReference || parsed.data.notes });
    await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "insurance_claim.updated", entity: "InsuranceClaimRequest", entityId: request.id, branchId: request.branchId, metadata: { status: parsed.data.status } } });
  });
  revalidatePath("/customers");
  revalidatePath("/insurance");
  return { success: `Insurance request ${request.number} updated.` };
}
