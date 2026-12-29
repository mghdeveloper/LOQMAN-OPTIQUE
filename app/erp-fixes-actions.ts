"use server";

import { FinanceEntryStatus, FinanceEntryType, PayrollRunStatus, Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAnyPermission, requirePermission } from "@/lib/auth";
import { computePayrollEntryNetPay } from "@/lib/commission-math";
import { getPrisma } from "@/lib/prisma";

const amountSchema = z.string().trim()
  .regex(/^\d+(?:\.\d{1,2})?$/, "Enter a valid non-negative amount.")
  .refine((value) => Number(value) <= 999999999999.99, "Enter an amount within the supported limit.");

export async function resolvePendingSaleItemDetailsAction(input: {
  saleItemId: string;
  description: string;
  unitCost: string;
  supplierId: string;
  category: string;
}) {
  const user = await requireAnyPermission(["view_finances", "manage_prices", "manage_accounting"]);
  const parsed = z.object({
    saleItemId: z.uuid(),
    description: z.string().trim().min(2).max(200),
    unitCost: amountSchema,
    supplierId: z.union([z.uuid(), z.literal("")]),
    category: z.string().trim().min(2).max(80),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the pending line details." };

  const prisma = getPrisma();
  const item = await prisma.saleItem.findFirst({
    where: {
      id: parsed.data.saleItemId,
      sale: {
        organizationId: user.organizationId,
        status: { notIn: ["VOID", "CANCELLED", "REFUNDED"] },
        ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}),
      },
    },
    include: { sale: { select: { id: true, branchId: true, number: true, manualCostTotal: true, opticalOrder: { select: { id: true } } } } },
  });
  if (!item) return { error: "Invoice line not found in your branch scope." };
  if (item.sale.manualCostTotal !== null) return { error: "This invoice is using total-cost mode. Switch to per-item costs before recording a line cost." };

  if (parsed.data.supplierId) {
    const supplier = await prisma.supplier.findFirst({
      where: { id: parsed.data.supplierId, organizationId: user.organizationId },
      select: { id: true },
    });
    if (!supplier) return { error: "Selected supplier was not found in this organization." };
  }

  const nextUnitCost = new Prisma.Decimal(parsed.data.unitCost).toDecimalPlaces(2);
  const nextCostSnapshot = nextUnitCost.mul(item.quantity).toDecimalPlaces(2);
  const costDelta = nextCostSnapshot.minus(item.costSnapshot).toDecimalPlaces(2);

  const updated = await prisma.$transaction(async (tx) => {
    const currentSale = await tx.sale.findFirst({
      where: { id: item.saleId, organizationId: user.organizationId, manualCostTotal: null },
      select: { id: true },
    });
    if (!currentSale) return false;
    await tx.saleItem.update({
      where: { id: item.id },
      data: {
        ...(item.isCustomPending ? { descriptionSnapshot: parsed.data.description } : {}),
        unitCostSnapshot: nextUnitCost,
        costSnapshot: nextCostSnapshot,
        isCustomPending: false,
        pendingSupplierId: parsed.data.supplierId || null,
        pendingCategory: parsed.data.category,
        pendingResolvedAt: new Date(),
        pendingResolvedById: user.id,
      },
    });
    if (item.sale.opticalOrder) {
      const orderItems = await tx.opticalOrderItem.findMany({
        where: {
          orderId: item.sale.opticalOrder.id,
          productId: item.productId,
          variantId: item.variantId,
          description: item.descriptionSnapshot ?? undefined,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          ...(item.isCustomPending ? { isCustomPending: true } : {}),
        },
        select: { id: true },
      });
      const orderItem = orderItems.length === 1 ? orderItems[0] : null;
      if (!orderItem) throw new Error("The linked optical order line could not be matched uniquely.");
      await tx.opticalOrderItem.update({
        where: { id: orderItem.id },
        data: {
          unitCostSnapshot: nextUnitCost,
          costSnapshot: nextCostSnapshot,
          isCustomPending: false,
          pendingSupplierId: parsed.data.supplierId || null,
          pendingCategory: parsed.data.category,
          pendingResolvedAt: new Date(),
          pendingResolvedById: user.id,
        },
      });
      const labJob = await tx.labJob.findFirst({
        where: { orderId: item.sale.opticalOrder.id },
        select: { id: true },
      });
      if (labJob && !costDelta.isZero()) {
        await tx.labJob.update({
          where: { id: labJob.id },
          data: { cost: { increment: costDelta } },
        });
      }
    }
    if (!costDelta.isZero()) {
      await tx.sale.update({
        where: { id: item.saleId },
        data: { costAmount: { increment: costDelta } },
      });
    }
    await tx.auditLog.create({
      data: {
        organizationId: user.organizationId,
        actorId: user.id,
        action: item.isCustomPending ? "sale_item.pending_details_resolved" : "sale_item.cost_recorded",
        entity: "SaleItem",
        entityId: item.id,
        branchId: item.sale.branchId,
        metadata: {
          saleId: item.saleId,
          saleNumber: item.sale.number,
          previousCost: item.costSnapshot.toFixed(2),
          newCost: nextCostSnapshot.toFixed(2),
          supplierId: parsed.data.supplierId || null,
          category: parsed.data.category,
        },
      },
    });
    return true;
  }, { isolationLevel: "Serializable" }).catch((error: unknown) => {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return false;
    throw error;
  });
  if (!updated) return { error: "Invoice cost mode changed while saving. Refresh and retry." };

  revalidatePath(`/invoices/${item.saleId}`);
  revalidatePath("/invoices");
  revalidatePath("/finance");
  revalidatePath("/reports");
  return { success: "Item cost recorded and invoice earnings updated." };
}

export async function recordManualInvoiceCostTotalAction(input: { saleId: string; costTotal: string }) {
  const user = await requireAnyPermission(["view_finances", "manage_prices", "manage_accounting"]);
  const parsed = z.object({
    saleId: z.uuid(),
    costTotal: amountSchema.refine((value) => Number(value) <= 999999999999.99, "Enter a cost within the supported invoice limit."),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Enter a valid invoice cost." };

  const prisma = getPrisma();
  const sale = await prisma.sale.findFirst({
    where: {
      id: parsed.data.saleId,
      organizationId: user.organizationId,
      ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}),
      status: { notIn: ["VOID", "CANCELLED", "REFUNDED"] },
    },
    select: { id: true, number: true, branchId: true, manualCostTotal: true, currencyCode: true },
  });
  if (!sale) return { error: "Invoice not found in your branch scope or is no longer active." };

  const costTotal = new Prisma.Decimal(parsed.data.costTotal).toDecimalPlaces(2);
  const updated = await prisma.$transaction(async (tx) => {
    const currentSale = await tx.sale.findFirst({
      where: { id: sale.id, organizationId: user.organizationId, status: { notIn: ["VOID", "CANCELLED", "REFUNDED"] } },
      select: { manualCostTotal: true, number: true, branchId: true, currencyCode: true },
    });
    if (!currentSale) return false;
    await tx.sale.update({ where: { id: sale.id }, data: { manualCostTotal: costTotal } });
    await tx.auditLog.create({
      data: {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "sale.invoice_total_cost_recorded",
        entity: "Sale",
        entityId: sale.id,
        branchId: currentSale.branchId,
        metadata: {
          saleNumber: currentSale.number,
          currencyCode: currentSale.currencyCode,
          previousCostTotal: currentSale.manualCostTotal?.toFixed(2) ?? null,
          costTotal: costTotal.toFixed(2),
          entryMode: "INVOICE_TOTAL",
        },
      },
    });
    return true;
  }, { isolationLevel: "Serializable" }).catch((error: unknown) => {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return false;
    throw error;
  });
  if (!updated) return { error: "The invoice changed while saving its total cost. Refresh and retry." };

  revalidatePath(`/invoices/${sale.id}`);
  revalidatePath("/invoices");
  revalidatePath("/dashboard");
  revalidatePath("/finance");
  revalidatePath("/reports");
  return { success: "Invoice total cost saved. Earnings now use this recorded total." };
}

export async function clearManualInvoiceCostTotalAction(input: { saleId: string }) {
  const user = await requireAnyPermission(["view_finances", "manage_prices", "manage_accounting"]);
  const parsed = z.object({ saleId: z.uuid() }).safeParse(input);
  if (!parsed.success) return { error: "Select a valid invoice." };

  const prisma = getPrisma();
  const sale = await prisma.sale.findFirst({
    where: {
      id: parsed.data.saleId,
      organizationId: user.organizationId,
      ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}),
      status: { notIn: ["VOID", "CANCELLED", "REFUNDED"] },
    },
    select: { id: true, number: true, branchId: true, manualCostTotal: true },
  });
  if (!sale) return { error: "Invoice not found in your branch scope or is no longer active." };
  if (sale.manualCostTotal === null) return { success: "This invoice is already using per-item cost details." };

  const cleared = await prisma.$transaction(async (tx) => {
    const currentSale = await tx.sale.findFirst({
      where: { id: sale.id, organizationId: user.organizationId, manualCostTotal: { not: null }, status: { notIn: ["VOID", "CANCELLED", "REFUNDED"] } },
      select: { manualCostTotal: true, number: true, branchId: true },
    });
    if (!currentSale || currentSale.manualCostTotal === null) return false;
    await tx.sale.update({ where: { id: sale.id }, data: { manualCostTotal: null } });
    await tx.auditLog.create({
      data: {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "sale.invoice_total_cost_cleared",
        entity: "Sale",
        entityId: sale.id,
        branchId: currentSale.branchId,
        metadata: { saleNumber: currentSale.number, previousCostTotal: currentSale.manualCostTotal.toFixed(2), entryMode: "PER_ITEM" },
      },
    });
    return true;
  }, { isolationLevel: "Serializable" }).catch((error: unknown) => {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return false;
    throw error;
  });
  if (!cleared) return { error: "The invoice changed while switching cost mode. Refresh and retry." };

  revalidatePath(`/invoices/${sale.id}`);
  revalidatePath("/invoices");
  revalidatePath("/dashboard");
  revalidatePath("/finance");
  revalidatePath("/reports");
  return { success: "Invoice total cost cleared. Earnings will use item costs and remain pending for unresolved lines." };
}

export async function linkPendingSaleItemProductAction(input: { saleItemId: string; productId: string }) {
  const user = await requireAnyPermission(["manage_products", "manage_inventory", "manage_optical_workflow"]);
  const parsed = z.object({ saleItemId: z.uuid(), productId: z.uuid() }).safeParse(input);
  if (!parsed.success) return { error: "Select a valid catalog product for this invoice line." };

  const prisma = getPrisma();
  const item = await prisma.saleItem.findFirst({
    where: {
      id: parsed.data.saleItemId,
      sale: {
        organizationId: user.organizationId,
        ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}),
      },
    },
    include: { sale: { select: { id: true, branchId: true, number: true, opticalOrder: { select: { id: true } } } } },
  });
  if (!item || item.pendingCategory !== "UNREGISTERED_PRODUCT" || item.productId) {
    return { error: "This invoice line is not awaiting catalog linking." };
  }
  const snapshot = item.pricingSnapshot;
  const expectedType = snapshot && typeof snapshot === "object" && !Array.isArray(snapshot) && "productType" in snapshot
    ? snapshot.productType
    : null;
  const expectedTaxRate = snapshot && typeof snapshot === "object" && !Array.isArray(snapshot) && "taxRate" in snapshot
    ? snapshot.taxRate
    : null;
  if ((expectedType !== "OPTICAL_FRAME" && expectedType !== "SUNGLASSES" && expectedType !== "OPTICAL_ACCESSORY")
    || typeof expectedTaxRate !== "string") {
    return { error: "The invoice line is missing its expected product type. Ask an administrator to review it." };
  }
  const product = await prisma.product.findFirst({
    where: { id: parsed.data.productId, organizationId: user.organizationId, status: "ACTIVE", productType: expectedType },
    select: { id: true, sku: true, productType: true, taxRate: true },
  });
  if (!product) return { error: "Choose an active catalog product with the same type as this invoice line." };
  if (!product.taxRate.equals(new Prisma.Decimal(expectedTaxRate))) {
    return { error: "The catalog product tax rate differs from the rate charged on this sale. Correct the catalog tax rate before linking it." };
  }

  const linked = await prisma.$transaction(async (tx) => {
    const updated = await tx.saleItem.updateMany({
      where: { id: item.id, saleId: item.saleId, productId: null, pendingCategory: "UNREGISTERED_PRODUCT" },
      data: { productId: product.id, skuSnapshot: product.sku },
    });
    if (updated.count !== 1) return false;
    if (item.sale.opticalOrder) {
      const candidates = await tx.opticalOrderItem.findMany({
        where: {
          orderId: item.sale.opticalOrder.id,
          productId: null,
          description: item.descriptionSnapshot ?? undefined,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          isCustomPending: true,
        },
        select: { id: true, pricingSnapshot: true },
      });
      const matchingTypedItem = candidates.find((candidate) => {
        const orderSnapshot = candidate.pricingSnapshot;
        return orderSnapshot && typeof orderSnapshot === "object" && !Array.isArray(orderSnapshot)
          && "productType" in orderSnapshot && orderSnapshot.productType === expectedType;
      });
      const orderItem = matchingTypedItem ?? (candidates.length === 1 ? candidates[0] : null);
      if (!orderItem) throw new Error("The linked optical order line is no longer pending.");
      await tx.opticalOrderItem.update({
        where: { id: orderItem.id },
        data: { productId: product.id },
      });
    }
    await tx.auditLog.create({
      data: {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "sale_item.catalog_product_linked",
        entity: "SaleItem",
        entityId: item.id,
        branchId: item.sale.branchId,
        metadata: { saleId: item.saleId, saleNumber: item.sale.number, productId: product.id, productSku: product.sku },
      },
    });
    return true;
  });
  if (!linked) return { error: "This invoice line changed while it was being linked. Refresh and retry." };

  revalidatePath(`/invoices/${item.saleId}`);
  revalidatePath("/invoices");
  revalidatePath("/products");
  return { success: "Catalog product linked. Supplier cost remains pending until it is recorded." };
}

export async function updateSaleAttributionAction(input: {
  saleId: string;
  employeeId: string;
  reason: string;
}) {
  const user = await requirePermission("reassign_attribution");
  const parsed = z.object({
    saleId: z.uuid(),
    employeeId: z.uuid(),
    reason: z.string().trim().min(4, "Provide a reason for changing attribution.").max(300),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the attribution details." };

  const prisma = getPrisma();
  const [sale, employee] = await Promise.all([
    prisma.sale.findFirst({
      where: {
        id: parsed.data.saleId,
        organizationId: user.organizationId,
        ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}),
      },
      select: { id: true, number: true, branchId: true, salesEmployeeId: true },
    }),
    prisma.employee.findFirst({
      where: { id: parsed.data.employeeId, status: "ACTIVE", branch: { organizationId: user.organizationId } },
      select: { id: true, fullName: true, employeeNumber: true, user: { select: { fullName: true } } },
    }),
  ]);
  if (!sale) return { error: "Sale not found in your branch scope." };
  if (!employee) return { error: "Choose an active employee in this organization." };

  await prisma.$transaction(async (tx) => {
    await tx.sale.update({ where: { id: sale.id }, data: { salesEmployeeId: employee.id } });
    await tx.auditLog.create({
      data: {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "sale.attribution_changed",
        entity: "Sale",
        entityId: sale.id,
        branchId: sale.branchId,
        metadata: {
          saleNumber: sale.number,
          previousEmployeeId: sale.salesEmployeeId,
          newEmployeeId: employee.id,
          newEmployeeName: employee.user?.fullName ?? employee.fullName ?? employee.employeeNumber,
          reason: parsed.data.reason,
        },
      },
    });
  });

  revalidatePath(`/invoices/${sale.id}`);
  revalidatePath("/invoices");
  revalidatePath("/targets-commissions");
  revalidatePath("/audit-center");
  return { success: `Sale attribution updated to ${employee.user?.fullName ?? employee.fullName ?? employee.employeeNumber}.` };
}

export async function updateOpticalOrderAttributionAction(input: {
  orderId: string;
  employeeId: string;
  reason: string;
}) {
  const user = await requirePermission("reassign_attribution");
  const parsed = z.object({
    orderId: z.uuid(),
    employeeId: z.uuid(),
    reason: z.string().trim().min(4, "Provide a reason for changing attribution.").max(300),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the attribution details." };

  const prisma = getPrisma();
  const [order, employee] = await Promise.all([
    prisma.opticalOrder.findFirst({
      where: {
        id: parsed.data.orderId,
        organizationId: user.organizationId,
        ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}),
      },
      select: { id: true, number: true, branchId: true, assignedEmployeeId: true },
    }),
    prisma.employee.findFirst({
      where: { id: parsed.data.employeeId, status: "ACTIVE", branch: { organizationId: user.organizationId } },
      select: { id: true, fullName: true, employeeNumber: true, user: { select: { fullName: true } } },
    }),
  ]);
  if (!order) return { error: "Order not found in your branch scope." };
  if (!employee) return { error: "Choose an active employee in this organization." };

  await prisma.$transaction(async (tx) => {
    await tx.opticalOrder.update({ where: { id: order.id }, data: { assignedEmployeeId: employee.id } });
    await tx.auditLog.create({
      data: {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "optical_order.attribution_changed",
        entity: "OpticalOrder",
        entityId: order.id,
        branchId: order.branchId,
        metadata: {
          orderNumber: order.number,
          previousEmployeeId: order.assignedEmployeeId,
          newEmployeeId: employee.id,
          newEmployeeName: employee.user?.fullName ?? employee.fullName ?? employee.employeeNumber,
          reason: parsed.data.reason,
        },
      },
    });
  });

  revalidatePath("/orders");
  revalidatePath("/audit-center");
  return { success: `Order attribution updated.` };
}

export async function createPayrollRunAction(input: {
  label: string;
  periodStart: string;
  periodEnd: string;
  branchId?: string;
  notes?: string;
}) {
  const user = await requirePermission("manage_accounting");
  const parsed = z.object({
    label: z.string().trim().min(2).max(120),
    periodStart: z.iso.date(),
    periodEnd: z.iso.date(),
    branchId: z.union([z.uuid(), z.literal("")]).optional(),
    notes: z.string().trim().max(500).optional(),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review payroll run details." };
  if (parsed.data.periodEnd < parsed.data.periodStart) return { error: "Period end date must be on or after start date." };

  const prisma = getPrisma();
  const [org, employees, openAdjustments] = await Promise.all([
    prisma.organization.findUnique({ where: { id: user.organizationId }, select: { baseCurrencyCode: true } }),
    prisma.employee.findMany({
      where: {
        status: "ACTIVE",
        branch: {
          organizationId: user.organizationId,
          ...(parsed.data.branchId ? { id: parsed.data.branchId } : !user.scopeAllBranches ? { id: { in: user.branchIds } } : {}),
        },
      },
      include: { user: { select: { fullName: true } } },
      orderBy: { employeeNumber: "asc" },
    }),
    prisma.commissionAdjustment.findMany({
      where: { organizationId: user.organizationId, settledRunId: null },
    }),
  ]);
  if (!org) return { error: "Organization not found." };
  if (!employees.length) return { error: "No active employees found for this payroll run." };

  const adjustmentsByEmployee = new Map<string, Prisma.Decimal>();
  for (const adj of openAdjustments) {
    adjustmentsByEmployee.set(adj.employeeId, (adjustmentsByEmployee.get(adj.employeeId) ?? new Prisma.Decimal(0)).plus(adj.amount));
  }

  const run = await prisma.$transaction(async (tx) => {
    const entriesData = employees.map((emp) => {
      const baseSalary = new Prisma.Decimal(emp.salary ?? 0).toDecimalPlaces(2);
      const commissionAmount = (adjustmentsByEmployee.get(emp.id) ?? new Prisma.Decimal(0)).toDecimalPlaces(2);
      const bonusAmount = new Prisma.Decimal(0);
      const deductionAmount = new Prisma.Decimal(0);
      const netPay = computePayrollEntryNetPay({ baseSalary, bonusAmount, commissionAmount, deductionAmount });
      return {
        employeeId: emp.id,
        employeeNameSnapshot: emp.user?.fullName ?? emp.fullName ?? emp.employeeNumber,
        baseSalary,
        bonusAmount,
        commissionAmount,
        deductionAmount,
        netPay,
      };
    });
    const totalGross = entriesData.reduce((s, e) => s.plus(e.baseSalary).plus(e.bonusAmount).plus(e.commissionAmount), new Prisma.Decimal(0)).toDecimalPlaces(2);
    const totalNet = entriesData.reduce((s, e) => s.plus(e.netPay), new Prisma.Decimal(0)).toDecimalPlaces(2);

    const created = await tx.payrollRun.create({
      data: {
        organizationId: user.organizationId,
        branchId: parsed.data.branchId || null,
        label: parsed.data.label,
        periodStart: new Date(`${parsed.data.periodStart}T00:00:00.000Z`),
        periodEnd: new Date(`${parsed.data.periodEnd}T23:59:59.999Z`),
        currencyCode: org.baseCurrencyCode,
        totalGross,
        totalNet,
        notes: parsed.data.notes || null,
        createdById: user.id,
        entries: { create: entriesData },
      },
      select: { id: true, label: true },
    });

    await tx.auditLog.create({
      data: {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "payroll_run.created",
        entity: "PayrollRun",
        entityId: created.id,
        metadata: { label: created.label, employeeCount: entriesData.length, totalNet: totalNet.toFixed(2) },
      },
    });
    return created;
  });

  revalidatePath("/accounting");
  return { success: `Draft payroll run "${run.label}" created.` };
}

export async function updatePayrollEntryAction(input: {
  entryId: string;
  baseSalary: string;
  bonusAmount: string;
  commissionAmount: string;
  deductionAmount: string;
  notes: string;
}) {
  const user = await requirePermission("manage_accounting");
  const parsed = z.object({
    entryId: z.uuid(),
    baseSalary: amountSchema,
    bonusAmount: amountSchema,
    commissionAmount: z.string().trim().regex(/^-?\d+(?:\.\d{1,2})?$/, "Enter a valid commission amount (negative allowed for reversals)."),
    deductionAmount: amountSchema,
    notes: z.string().trim().max(300),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review payroll entry values." };

  const prisma = getPrisma();
  const entry = await prisma.payrollEntry.findFirst({
    where: { id: parsed.data.entryId, payrollRun: { organizationId: user.organizationId, status: PayrollRunStatus.DRAFT } },
    include: { payrollRun: { select: { id: true } } },
  });
  if (!entry) return { error: "Only draft payroll entries can be edited." };

  const netPay = computePayrollEntryNetPay({
    baseSalary: parsed.data.baseSalary,
    bonusAmount: parsed.data.bonusAmount,
    commissionAmount: parsed.data.commissionAmount,
    deductionAmount: parsed.data.deductionAmount,
  });

  await prisma.$transaction(async (tx) => {
    await tx.payrollEntry.update({
      where: { id: entry.id },
      data: {
        baseSalary: new Prisma.Decimal(parsed.data.baseSalary),
        bonusAmount: new Prisma.Decimal(parsed.data.bonusAmount),
        commissionAmount: new Prisma.Decimal(parsed.data.commissionAmount),
        deductionAmount: new Prisma.Decimal(parsed.data.deductionAmount),
        netPay,
        notes: parsed.data.notes || null,
      },
    });
    const allEntries = await tx.payrollEntry.findMany({ where: { payrollRunId: entry.payrollRun.id } });
    const totalGross = allEntries.reduce((s, e) => s.plus(e.baseSalary).plus(e.bonusAmount).plus(e.commissionAmount), new Prisma.Decimal(0)).toDecimalPlaces(2);
    const totalNet = allEntries.reduce((s, e) => s.plus(e.netPay), new Prisma.Decimal(0)).toDecimalPlaces(2);
    await tx.payrollRun.update({ where: { id: entry.payrollRun.id }, data: { totalGross, totalNet } });
    await tx.auditLog.create({
      data: {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "payroll_entry.updated",
        entity: "PayrollEntry",
        entityId: entry.id,
        metadata: { netPay: netPay.toFixed(2), baseSalary: parsed.data.baseSalary, bonusAmount: parsed.data.bonusAmount, commissionAmount: parsed.data.commissionAmount, deductionAmount: parsed.data.deductionAmount },
      },
    });
  });

  revalidatePath("/accounting");
  return { success: "Payroll entry updated." };
}

export async function approvePayrollRunAction(runId: string) {
  const user = await requirePermission("manage_accounting");
  const parsed = z.uuid().safeParse(runId);
  if (!parsed.success) return { error: "Invalid payroll run ID." };
  const prisma = getPrisma();
  const updated = await prisma.payrollRun.updateMany({
    where: { id: parsed.data, organizationId: user.organizationId, status: PayrollRunStatus.DRAFT },
    data: { status: PayrollRunStatus.APPROVED, approvedById: user.id, approvedAt: new Date() },
  });
  if (updated.count !== 1) return { error: "Draft payroll run not found." };
  await prisma.auditLog.create({
    data: { organizationId: user.organizationId, actorId: user.id, action: "payroll_run.approved", entity: "PayrollRun", entityId: parsed.data },
  });
  revalidatePath("/accounting");
  return { success: "Payroll run approved." };
}

export async function payPayrollRunAction(runId: string) {
  const user = await requirePermission("manage_accounting");
  await requirePermission("manage_payments");
  const parsed = z.uuid().safeParse(runId);
  if (!parsed.success) return { error: "Invalid payroll run ID." };
  const prisma = getPrisma();
  const run = await prisma.payrollRun.findFirst({
    where: { id: parsed.data, organizationId: user.organizationId, status: PayrollRunStatus.APPROVED },
    include: { entries: true },
  });
  if (!run) return { error: "Only an approved payroll run can be marked paid." };

  const branchId = run.branchId ?? (await prisma.branch.findFirst({
    where: { organizationId: user.organizationId, status: "ACTIVE" },
    orderBy: [{ isMainHub: "desc" }, { name: "asc" }],
    select: { id: true },
  }))?.id;
  if (!branchId) return { error: "No active branch found to record the payroll finance expense." };

  const now = new Date();
  await prisma.$transaction(async (tx) => {
    const fin = await tx.financeEntry.create({
      data: {
        organizationId: user.organizationId,
        branchId,
        recordedById: user.id,
        approvedById: user.id,
        approvedAt: now,
        paidById: user.id,
        paidAt: now,
        type: FinanceEntryType.EXPENSE,
        category: "PAYROLL",
        description: `Payroll run: ${run.label} (${run.entries.length} staff)`,
        amount: run.totalNet,
        method: "BANK_TRANSFER",
        reference: `PAYROLL-${run.id.slice(0, 8)}`,
        sourceType: "PAYROLL_RUN",
        sourceId: run.id,
        status: FinanceEntryStatus.PAID,
        incurredAt: now,
      },
      select: { id: true },
    });
    await tx.payrollRun.update({
      where: { id: run.id },
      data: { status: PayrollRunStatus.PAID, paidById: user.id, paidAt: now, financeEntryId: fin.id },
    });
    await tx.commissionAdjustment.updateMany({
      where: {
        organizationId: user.organizationId,
        settledRunId: null,
        employeeId: { in: run.entries.map((e) => e.employeeId) },
      },
      data: { settledRunId: run.id },
    });
    await tx.auditLog.create({
      data: {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "payroll_run.paid",
        entity: "PayrollRun",
        entityId: run.id,
        branchId,
        metadata: { totalNet: run.totalNet.toFixed(2), financeEntryId: fin.id },
      },
    });
  });

  revalidatePath("/accounting");
  revalidatePath("/finance");
  return { success: `Payroll run "${run.label}" paid and posted to Finance.` };
}
