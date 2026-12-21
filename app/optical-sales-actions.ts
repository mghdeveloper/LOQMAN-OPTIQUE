"use server";

import { randomBytes, randomUUID } from "node:crypto";
import { AppointmentStatus, BranchOnboardingStatus, CashMovementType, CustomerReturnStatus, InsuranceRequestStatus, JournalEntryStatus, OpticalOrderStatus, Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";
import { customLensReceiptMismatches, matchLensAvailability, type LensMatchResult, type LensVariantCandidate, type PrescriptionEye } from "@/lib/lens-fulfillment";
import { reserveOrderInventory } from "@/lib/lens-reservations";
import { decrementInventoryWithBatches } from "@/lib/inventory-batches";
import { hasPassedLaboratoryQualityCheck, type LaboratoryQualityCheck } from "@/lib/laboratory-qc";
import { canUpdateInsuranceRequestStatus } from "@/lib/insurance-request-workflow";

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

const isPrescriptionExpired = (expiresAt: Date | null) =>
  expiresAt !== null && expiresAt < new Date(new Date().toISOString().slice(0, 10));

function jsonRecord(value: Prisma.JsonValue | null | undefined): Prisma.JsonObject | null {
  return value !== null && value !== undefined && typeof value === "object" && !Array.isArray(value) ? value : null;
}

function jsonNumber(record: Prisma.JsonObject | null, key: string): number | null {
  const value = record?.[key];
  if (typeof value !== "string" && typeof value !== "number") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export async function createCustomerForPosAction(input: { branchId: string; fullName: string; phone: string; email: string }) {
  const user = await requirePermission("create_sales");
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
    if ("eye" in reservation) {
      await tx.lensReservation.update({ where: { id: reservation.id }, data: { status: "CONSUMED", consumedAt: new Date(), consumedCost } });
    } else {
      await tx.opticalOrderStockReservation.update({ where: { id: reservation.id }, data: { status: "CONSUMED", consumedAt: new Date(), consumedCost } });
    }
  }
}

export async function createPrescriptionLensOrderAction(input: {
  idempotencyKey: string;
  branchId: string;
  customerId: string;
  prescriptionId: string;
  lensFamilyId: string;
  frameProductId: string;
  frameVariantId: string;
  frameMeasurements: string;
  fittingMeasurements: string;
  minimumDiameter: string;
  professionalReviewConfirmed: boolean;
  deposit: string;
  depositMethod: string;
  notes: string;
}) {
  const user = await requirePermission("create_sales");
  await requirePermission("view_prescriptions");
  const parsed = z.object({
    idempotencyKey: z.uuid(),
    branchId: z.uuid(),
    customerId: z.uuid(),
    prescriptionId: z.uuid(),
    lensFamilyId: z.uuid(),
    frameProductId: z.union([z.uuid(), z.literal("")]),
    frameVariantId: z.union([z.uuid(), z.literal("")]),
    frameMeasurements: z.string().trim().max(800),
    fittingMeasurements: z.string().trim().max(800),
    minimumDiameter: z.string().regex(/^\d+(?:\.\d{1,2})?$/).refine((value) => Number(value) > 0),
    professionalReviewConfirmed: z.boolean(),
    deposit: z.string().regex(/^\d+(?:\.\d{1,2})?$/),
    depositMethod: z.enum(["CASH", "CARD", "BANK_TRANSFER", "DIGITAL"]),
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

      const lensLines = lensMatch.match.options.length
        ? lensMatch.match.options.map((option) => ({
          productId: familyRecord.id,
          variantId: option.variantId,
          description: `${lensMatch.family.name} · ${option.eye === "PAIR" ? "individually specified OD/OS pair" : option.eye === "RIGHT" ? "right eye (OD)" : "left eye (OS)"} · ${option.sku}`,
          quantity: option.quantity,
          unitPrice: new Prisma.Decimal(option.unitPrice || familyRecord.retailPrice.toString()),
          unitCost: new Prisma.Decimal(option.unitCost || familyRecord.purchaseCost.toString()),
          eye: option.eye,
        }))
        : (["RIGHT", "LEFT"] as const).map((eye) => ({
          productId: familyRecord.id,
          variantId: null,
          description: `${lensMatch.family.name} · ${eye === "RIGHT" ? "right eye (OD)" : "left eye (OS)"} · custom manufacture`,
          quantity: 1,
          unitPrice: familyRecord.retailPrice,
          unitCost: familyRecord.purchaseCost,
          eye,
        }));
      const processingFee = lensMatch.match.fulfillment === "FINISHED_STOCK"
        ? new Prisma.Decimal(0)
        : new Prisma.Decimal(lensMatch.family.processingFee ?? "0");
      const processingCost = lensMatch.match.fulfillment === "FINISHED_STOCK"
        ? new Prisma.Decimal(0)
        : new Prisma.Decimal(lensMatch.family.processingCost ?? "0");
      const items = [
        ...(frame && frameVariant ? [{
          productId: frame.id,
          variantId: frameVariant.id,
          description: `${frameVariant.sku} · ${frame.name}`,
          quantity: 1,
          unitPrice: frameVariant.retailPrice ?? frame.retailPrice,
          unitCostSnapshot: frameVariant.purchaseCost ?? frame.purchaseCost,
          costSnapshot: frameVariant.purchaseCost ?? frame.purchaseCost,
        }] : frame ? [{
          productId: frame.id,
          variantId: null,
          description: `${frame.sku} · ${frame.name}`,
          quantity: 1,
          unitPrice: frame.retailPrice,
          unitCostSnapshot: frame.purchaseCost,
          costSnapshot: frame.purchaseCost,
        }] : []),
        ...lensLines.map((line) => ({
          productId: line.productId,
          variantId: line.variantId,
          description: line.description,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          unitCostSnapshot: line.unitCost,
          costSnapshot: line.unitCost.mul(line.quantity),
        })),
        ...(processingFee.greaterThan(0) ? [{
          productId: null,
          variantId: null,
          description: "Lens laboratory processing and fitting",
          quantity: 1,
          unitPrice: processingFee,
          unitCostSnapshot: processingCost,
          costSnapshot: processingCost,
        }] : []),
      ];
      const total = items.reduce((sum, item) => sum.plus(item.unitPrice.mul(item.quantity)), new Prisma.Decimal(0)).toDecimalPlaces(2);
      const deposit = new Prisma.Decimal(parsed.data.deposit).toDecimalPlaces(2);
      if (deposit.greaterThan(total)) throw new Error("Deposit cannot exceed the optical order total.");
      const configuredLeadDays = lensMatch.match.fulfillment === "CUSTOM_MADE" ? lensMatch.family.supplierLeadTimeDays : null;
      const expectedAt = configuredLeadDays === null ? null : new Date(Date.now() + configuredLeadDays * 86400000);
      const orderStatus = lensMatch.match.fulfillment === "CUSTOM_MADE" ? OpticalOrderStatus.WAITING_FOR_LENSES : OpticalOrderStatus.IN_LABORATORY;
      const details: Prisma.InputJsonValue = {
        source: lensMatch.match.fulfillment,
        right,
        left,
        family: { id: lensMatch.family.id, sku: lensMatch.family.sku, name: lensMatch.family.name, manufacturer: lensMatch.family.manufacturer, specifications: lensMatch.family.specifications },
        options: lensMatch.match.options,
        frame: frame ? { id: frame.id, sku: frame.sku, name: frame.name, variantId: frameVariant?.id ?? null } : null,
        frameMeasurements: parsed.data.frameMeasurements,
        fittingMeasurements: parsed.data.fittingMeasurements,
        minimumDiameter: parsed.data.minimumDiameter,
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
          items: { create: items },
          events: { create: { actorId: user.id, status: orderStatus, description: "Prescription lens order confirmed after professional review and stock matching." } },
        },
      });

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
            expectedCost: familyRecord.purchaseCost,
            expectedLeadTimeDays: configuredLeadDays,
            expectedAt,
            createdById: user.id,
          })),
        });
      }
      if (deposit.greaterThan(0)) await tx.opticalOrderPayment.create({ data: { orderId: created.id, amount: deposit, method: parsed.data.depositMethod, actorId: user.id } });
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
  attachmentUrl: z.union([z.url().refine((url) => new URL(url).protocol === "https:"), z.literal("")]).optional(),
  notes: z.string().trim().max(1000).optional(),
  od: eyeSchema,
  os: eyeSchema,
});

export async function createCustomerPrescriptionAction(input: z.input<typeof prescriptionInput>) {
  const user = await requirePermission("view_prescriptions");
  await requirePermission("edit_customers");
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
    attachmentUrl: z.union([z.url().refine((url) => new URL(url).protocol === "https:"), z.literal("")]),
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
}).superRefine((item, context) => {
  if (item.variantId && !item.productId) context.addIssue({ code: "custom", message: "Choose a base product for each variant." });
  if (!item.productId && !item.unitPrice) context.addIssue({ code: "custom", message: "Enter a price for custom service lines." });
});

export async function createOpticalOrderAction(input: {
  customerId: string;
  branchId: string;
  assignedEmployeeId: string;
  prescriptionId: string;
  expectedAt: string;
  notes: string;
  deposit: string;
  depositMethod: string;
  items: z.input<typeof orderLineSchema>[];
}) {
  const user = await requirePermission("create_sales");
  const parsed = z.object({
    customerId: z.uuid(),
    branchId: z.uuid(),
    assignedEmployeeId: z.union([z.uuid(), z.literal("")]),
    prescriptionId: z.union([z.uuid(), z.literal("")]),
    expectedAt: z.union([z.iso.date(), z.literal("")]),
    notes: z.string().trim().max(1000),
    deposit: z.string().regex(/^\d+(?:\.\d{1,2})?$/),
    depositMethod: z.enum(["CASH", "CARD", "BANK_TRANSFER", "DIGITAL"]),
    items: z.array(orderLineSchema).min(1).max(30),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the order details." };
  if (parsed.data.prescriptionId) await requirePermission("view_prescriptions");
  const prisma = getPrisma();
  const [customer, branch] = await Promise.all([
  prisma.customer.findFirst({ where: { ...scopedCustomer(user, parsed.data.customerId), status: "ACTIVE" }, select: { id: true, fullName: true } }),
    prisma.branch.findFirst({ where: scopedBranch(user, parsed.data.branchId), select: { id: true } }),
  ]);
  if (!customer || !branch) return { error: "Select an active customer and a branch within your access." };
  const employee = parsed.data.assignedEmployeeId
    ? await prisma.employee.findFirst({ where: { id: parsed.data.assignedEmployeeId, branchId: branch.id, status: "ACTIVE" }, select: { id: true } })
    : null;
  if (parsed.data.assignedEmployeeId && !employee) return { error: "Select an active employee at the order branch." };
  let prescription: { id: string; od: Prisma.JsonValue; os: Prisma.JsonValue; pd: Prisma.Decimal | null; date: Date } | null = null;
  if (parsed.data.prescriptionId) {
    prescription = await prisma.customerPrescription.findFirst({
      where: {
        id: parsed.data.prescriptionId,
        customerId: customer.id,
        status: { in: ["ACTIVE", "EXPIRED"] },
        ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}),
      },
      select: { id: true, od: true, os: true, pd: true, date: true },
    });
    if (!prescription) return { error: "Select a current prescription belonging to this customer." };
  }
  const productIds = [...new Set(parsed.data.items.flatMap((item) => item.productId ? [item.productId] : []))];
  const products = productIds.length ? await prisma.product.findMany({
    where: { id: { in: productIds }, organizationId: user.organizationId, status: "ACTIVE" },
    select: { id: true, sku: true, name: true, retailPrice: true, variants: { where: { status: "ACTIVE" }, select: { id: true, sku: true, color: true, size: true, retailPrice: true } } },
  }) : [];
  if (products.length !== productIds.length) return { error: "One or more selected catalog products are unavailable." };
  const productsById = new Map(products.map((product) => [product.id, product]));
  const mappedLines = parsed.data.items.map((item) => {
    const product = item.productId ? productsById.get(item.productId) : null;
    const variant = item.variantId ? product?.variants.find((candidate) => candidate.id === item.variantId) : null;
    if (item.variantId && !variant) return null;
    const unitPrice = product ? variant?.retailPrice ?? product.retailPrice : new Prisma.Decimal(item.unitPrice ?? "0");
    const description = product ? `${variant?.sku ?? product.sku} · ${product.name}` : item.description;
    return { productId: product?.id ?? null, variantId: variant?.id ?? null, description, quantity: item.quantity, unitPrice };
  });
  if (mappedLines.some((line) => line === null)) return { error: "A selected variant does not belong to its product." };
  const lines = mappedLines.filter((line): line is NonNullable<typeof line> => line !== null);
  const total = lines.reduce((sum, line) => sum.plus(line.unitPrice.mul(line.quantity)), new Prisma.Decimal(0)).toDecimalPlaces(2);
  const deposit = new Prisma.Decimal(parsed.data.deposit).toDecimalPlaces(2);
  if (deposit.greaterThan(total)) return { error: "Deposit cannot exceed the order total." };
  const number = `ORD-${new Date().getFullYear()}-${randomBytes(4).toString("hex").toUpperCase()}`;
  const order = await prisma.$transaction(async (tx) => {
    const created = await tx.opticalOrder.create({
      data: {
        organizationId: user.organizationId,
        branchId: branch.id,
        customerId: customer.id,
        createdById: user.id,
        assignedEmployeeId: employee?.id ?? null,
        prescriptionId: prescription?.id ?? null,
        number,
        total,
        deposit,
        paidAmount: deposit,
        prescriptionSnapshot: prescription ? { od: prescription.od as Prisma.InputJsonValue, os: prescription.os as Prisma.InputJsonValue, pd: prescription.pd?.toString() ?? null, date: prescription.date.toISOString() } : Prisma.JsonNull,
        expectedAt: parsed.data.expectedAt ? new Date(`${parsed.data.expectedAt}T00:00:00.000Z`) : null,
        notes: parsed.data.notes || null,
        items: { create: lines },
        events: { create: { actorId: user.id, status: "NEW", description: "Order created." } },
      },
    });
    if (deposit.greaterThan(0)) await tx.opticalOrderPayment.create({ data: { orderId: created.id, amount: deposit, method: parsed.data.depositMethod, actorId: user.id } });
    await writeCustomerEvent(tx, { organizationId: user.organizationId, customerId: customer.id, branchId: branch.id, actorId: user.id, type: "ORDER", title: `Optical order ${number} created`, description: `Order total ${total.toFixed(2)} MAD.` });
    await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "optical_order.created", entity: "OpticalOrder", entityId: created.id, branchId: branch.id } });
    return created;
  }, { isolationLevel: "Serializable" });
  revalidatePath("/orders");
  revalidatePath("/customers");
  return { success: `Order ${order.number} created.`, orderId: order.id };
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
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Enter a valid supplier quotation." };
  const prisma = getPrisma();
  const requirement = await prisma.lensProcurementRequirement.findFirst({
    where: { id: parsed.data.requirementId, organizationId: user.organizationId, status: "OPEN" },
    include: { opticalOrder: { select: { id: true, branchId: true, status: true } }, supplier: { select: { id: true, status: true } } },
  });
  if (!requirement) return { error: "This lens procurement requirement is no longer open." };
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
    return { success: `Purchase order ${result.number} submitted for independent approval.`, purchaseOrderId: result.id };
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
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Enter the received lens specifications." };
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
      if (!user.scopeAllBranches && !user.branchIds.includes(requirement.opticalOrder.branchId)) throw new Error("You do not have access to this order's branch.");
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
        return { accepted: false as const, error: mismatches.join(" ") };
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
      return { accepted: true as const, purchaseOrderNumber: requirement.purchaseOrder.number, orderNumber: requirement.opticalOrder.number };
    }, { isolationLevel: "Serializable" });
    revalidatePath("/purchasing");
    revalidatePath("/orders");
    revalidatePath("/laboratory");
    revalidatePath("/suppliers");
    if (!result.accepted) return { error: result.error };
    return { success: `Verified custom lens receipt against ${result.purchaseOrderNumber} for customer order ${result.orderNumber}.` };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Lens receipt or purchase order changed concurrently. Refresh and retry." };
    if (error instanceof Error && (
      error.message.startsWith("Lens purchase order") ||
      error.message.startsWith("You do not have access") ||
      error.message.startsWith("Custom lens procurement must be tied") ||
      error.message.startsWith("The lens supplier") ||
      error.message.startsWith("The purchase order has no outstanding") ||
      error.message.startsWith("The customer order is missing") ||
      error.message.startsWith("This lens requirement changed while recording") ||
      error.message.startsWith("This lens requirement was received") ||
      error.message.startsWith("The customer order is missing its matching") ||
      error.message.startsWith("The optical order is no longer waiting") ||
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
  READY: ["CUSTOMER_NOTIFIED", "DELIVERED"],
  CUSTOMER_NOTIFIED: ["DELIVERED"],
  DELIVERED: [],
  CANCELLED: [],
};

export async function transitionOpticalOrderAction(input: { orderId: string; status: OpticalOrderStatus; note: string }) {
  const user = await requirePermission("create_sales");
  const parsed = z.object({ orderId: z.uuid(), status: z.nativeEnum(OpticalOrderStatus), note: z.string().trim().max(300) }).safeParse(input);
  if (!parsed.success) return { error: "Select a valid order status." };
  const prisma = getPrisma();
  let orderNumber = "";
  try {
    orderNumber = await prisma.$transaction(async (tx) => {
      const order = await tx.opticalOrder.findFirst({
        where: { id: parsed.data.orderId, organizationId: user.organizationId, branch: user.scopeAllBranches ? {} : { id: { in: user.branchIds } } },
        select: { id: true, number: true, customerId: true, branchId: true, status: true },
      });
      if (!order) throw new Error("Order not found in your branch scope.");
      if (!orderStatusTransitions[order.status].includes(parsed.data.status)) throw new Error(`Cannot move an order from ${order.status.replaceAll("_", " ")} to ${parsed.data.status.replaceAll("_", " ")}.`);
      if (parsed.data.status === "IN_LABORATORY") {
        const outstandingLenses = await tx.lensProcurementRequirement.count({
          where: { opticalOrderId: order.id, status: { not: "RECEIVED" } },
        });
        if (outstandingLenses > 0) throw new Error("Receive and verify every custom lens before moving the order into the laboratory.");
      }
      if (parsed.data.status === "CANCELLED") {
        const [consumedLens, consumedStock] = await Promise.all([
          tx.lensReservation.count({ where: { opticalOrderId: order.id, status: "CONSUMED" } }),
          tx.opticalOrderStockReservation.count({ where: { opticalOrderId: order.id, status: "CONSUMED" } }),
        ]);
        if (consumedLens + consumedStock > 0) throw new Error("Order stock has already been consumed. Complete the documented return or rework process instead of releasing it.");
        const committedProcurement = await tx.lensProcurementRequirement.count({
          where: { opticalOrderId: order.id, OR: [{ purchaseOrderId: { not: null } }, { status: "RECEIVED" }] },
        });
        if (committedProcurement > 0) throw new Error("Supplier procurement is already committed. Resolve the supplier order before cancelling this optical order.");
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
      error.message.startsWith("Receive and verify every custom lens") ||
      error.message.startsWith("Order stock has already") ||
      error.message.startsWith("Supplier procurement is already committed") ||
      error.message.startsWith("Stock reservations changed")
    )) return { error: error.message };
    throw error;
  }
  revalidatePath("/orders");
  revalidatePath("/customers");
  revalidatePath("/inventory");
  return { success: `Order ${orderNumber} updated.` };
}

export async function recordOpticalOrderPaymentAction(input: { orderId: string; amount: string; method: string; reference: string }) {
  const user = await requirePermission("create_sales");
  const parsed = z.object({
    orderId: z.uuid(),
    amount: z.string().regex(/^\d+(?:\.\d{1,2})?$/),
    method: z.enum(["CASH", "CARD", "BANK_TRANSFER", "DIGITAL"]),
    reference: z.string().trim().max(100),
  }).safeParse(input);
  if (!parsed.success) return { error: "Enter valid payment details." };
  const amount = new Prisma.Decimal(parsed.data.amount);
  if (!amount.greaterThan(0)) return { error: "Payment must be greater than zero." };
  const prisma = getPrisma();
  try {
    await prisma.$transaction(async (tx) => {
      const order = await tx.opticalOrder.findFirst({
        where: { id: parsed.data.orderId, organizationId: user.organizationId, branch: user.scopeAllBranches ? {} : { id: { in: user.branchIds } } },
        select: { id: true, number: true, customerId: true, branchId: true, total: true, paidAmount: true, status: true },
      });
      if (!order || ["DELIVERED", "CANCELLED"].includes(order.status)) throw new Error("Order is unavailable for payment.");
      if (amount.greaterThan(order.total.minus(order.paidAmount))) throw new Error("Payment exceeds the order's remaining balance.");
      await tx.opticalOrderPayment.create({ data: { orderId: order.id, amount, method: parsed.data.method, reference: parsed.data.reference || null, actorId: user.id } });
      await tx.opticalOrder.update({ where: { id: order.id }, data: { paidAmount: { increment: amount } } });
      await writeCustomerEvent(tx, { organizationId: user.organizationId, customerId: order.customerId, branchId: order.branchId, actorId: user.id, type: "PAYMENT", title: `Payment recorded for ${order.number}`, description: `${amount.toFixed(2)} MAD by ${parsed.data.method}.` });
      await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "optical_order.payment_recorded", entity: "OpticalOrder", entityId: order.id, branchId: order.branchId, metadata: { amount: amount.toFixed(2), method: parsed.data.method } } });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Order balance changed concurrently. Refresh and retry." };
    if (error instanceof Error && (error.message.startsWith("Order is unavailable") || error.message.startsWith("Payment exceeds"))) return { error: error.message };
    throw error;
  }
  revalidatePath("/orders");
  revalidatePath("/customers");
  return { success: `Payment of ${amount.toFixed(2)} MAD recorded.` };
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
      if (order.labJobs.length) throw new Error("This order already has a laboratory job.");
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
    if (error instanceof Error && (error.message.startsWith("Order not found") || error.message.startsWith("This order already"))) return { error: error.message };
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
          select: { id: true, number: true, customerId: true, branchId: true, status: true },
        });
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
        const orderStatus = parsed.data.status === "READY" ? OpticalOrderStatus.READY : OpticalOrderStatus.QUALITY_CONTROL;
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
      error.message.startsWith("The optical order linked") ||
      error.message.startsWith("The linked optical order") ||
      error.message.startsWith("Record every laboratory quality check") ||
      error.message.startsWith("All prescription, right/left") ||
      error.message.startsWith("Order stock has already") ||
      error.message.startsWith("Receive and verify every custom lens") ||
      error.message.startsWith("Supplier procurement is already committed") ||
      error.message.startsWith("Stock reservations changed")
    )) return { error: error.message };
    throw error;
  }
  revalidatePath("/laboratory");
  revalidatePath("/orders");
  revalidatePath("/customers");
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
        include: { items: { select: { id: true, quantity: true, unitPrice: true, taxAmount: true, discountAmount: true, product: { select: { sku: true } }, variant: { select: { sku: true } } } } },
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
        if (requested.quantity > available) return { error: `Return quantity exceeds the ${available} remaining units of ${item.variant?.sku ?? item.product.sku}.` };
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
          items: { include: { saleItem: { select: { id: true, productId: true, variantId: true, quantity: true, unitPrice: true, taxAmount: true, discountAmount: true, costSnapshot: true, product: { select: { sku: true } }, variant: { select: { sku: true } } } } } },
        },
      });
      if (!current) throw new Error("Return request not found in your branch scope.");
      if (!returnTransitions[current.status].includes(parsed.data.status)) throw new Error(`Cannot move a return from ${current.status} to ${parsed.data.status}.`);
      if (parsed.data.status === "COMPLETED" && parsed.data.restockItemIds.some((id) => !current.items.some((item) => item.id === id))) throw new Error("Restock selections must belong to this return.");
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
    select: { id: true, number: true, status: true, customerId: true, branchId: true },
  });
  if (!request) return { error: "Insurance request not found in your branch scope." };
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
