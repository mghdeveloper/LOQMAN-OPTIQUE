"use server";

import { LensPricingCategory, Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAnyPermission, requirePermission } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";
import { calculateLensOrderPrice, redactLensPricingForStaff } from "@/lib/lens-pricing";

const ruleSchema = z.object({
  id: z.uuid().optional(),
  supplierId: z.union([z.uuid(), z.literal("")]).optional(),
  productId: z.union([z.uuid(), z.literal("")]).optional(),
  category: z.nativeEnum(LensPricingCategory),
  code: z.string().trim().min(1).max(60).transform((v) => v.toUpperCase().replace(/[^A-Z0-9_.-]/g, "_")),
  label: z.string().trim().min(1).max(120),
  minValue: z.union([z.literal(""), z.coerce.number().finite().min(-30).max(30)]).optional(),
  maxValue: z.union([z.literal(""), z.coerce.number().finite().min(-30).max(30)]).optional(),
  costAmount: z.string().trim().regex(/^\d+(?:\.\d{1,2})?$/, "Enter a valid non-negative cost."),
  sellingAmount: z.string().trim().regex(/^\d+(?:\.\d{1,2})?$/, "Enter a valid non-negative selling price."),
  perEye: z.boolean().default(true),
  isActive: z.boolean().default(true),
  priority: z.coerce.number().int().min(0).max(1000).default(0),
}).superRefine((data, ctx) => {
  if (["SPH_RANGE", "CYL_RANGE", "ADD_RANGE"].includes(data.category)) {
    if (data.minValue === "" || data.minValue === undefined || data.maxValue === "" || data.maxValue === undefined) {
      ctx.addIssue({ code: "custom", message: "Range rules require both minimum and maximum values." });
    } else if (Number(data.minValue) > Number(data.maxValue)) {
      ctx.addIssue({ code: "custom", message: "Range minimum must be less than or equal to maximum." });
    }
  }
});

export async function listLensPricingRulesAction(input?: { supplierId?: string; productId?: string }) {
  const user = await requireAnyPermission([
    "view_products", "manage_products", "manage_prices", "create_sales", "view_orders", "workflow_step_intake",
  ]);
  const prisma = getPrisma();
  const canSeeCost = user.roles.includes("Super Administrator")
    || user.permissions.has("manage_prices")
    || user.permissions.has("view_finances");
  const rules = await prisma.lensPricingRule.findMany({
    where: {
      organizationId: user.organizationId,
      ...(input?.supplierId ? { OR: [{ supplierId: input.supplierId }, { supplierId: null }] } : {}),
      ...(input?.productId ? { OR: [{ productId: input.productId }, { productId: null }] } : {}),
    },
    include: {
      supplier: { select: { name: true } },
      product: { select: { sku: true, name: true } },
    },
    orderBy: [{ category: "asc" }, { priority: "desc" }, { minValue: "asc" }, { label: "asc" }],
  });
  return {
    canSeeCost,
    rules: rules.map((r) => ({
      id: r.id,
      supplierId: r.supplierId,
      supplierName: r.supplier?.name ?? null,
      productId: r.productId,
      productLabel: r.product ? `${r.product.sku} · ${r.product.name}` : null,
      category: r.category,
      code: r.code,
      label: r.label,
      minValue: r.minValue?.toString() ?? "",
      maxValue: r.maxValue?.toString() ?? "",
      costAmount: canSeeCost ? r.costAmount.toFixed(2) : null,
      sellingAmount: r.sellingAmount.toFixed(2),
      perEye: r.perEye,
      isActive: r.isActive,
      priority: r.priority,
    })),
  };
}

export async function saveLensPricingRuleAction(input: z.input<typeof ruleSchema>) {
  const user = await requirePermission("manage_prices");
  const parsed = ruleSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the lens pricing rule." };
  const data = parsed.data;
  const prisma = getPrisma();

  if (data.supplierId) {
    const supplier = await prisma.supplier.findFirst({ where: { id: data.supplierId, organizationId: user.organizationId }, select: { id: true } });
    if (!supplier) return { error: "Selected supplier was not found in this organization." };
  }
  if (data.productId) {
    const product = await prisma.product.findFirst({ where: { id: data.productId, organizationId: user.organizationId }, select: { id: true } });
    if (!product) return { error: "Selected product was not found in this organization." };
  }

  const isRange = ["SPH_RANGE", "CYL_RANGE", "ADD_RANGE"].includes(data.category);
  const payload = {
    supplierId: data.supplierId || null,
    productId: data.productId || null,
    category: data.category,
    code: data.code,
    label: data.label,
    minValue: isRange && data.minValue !== "" && data.minValue !== undefined ? new Prisma.Decimal(data.minValue) : null,
    maxValue: isRange && data.maxValue !== "" && data.maxValue !== undefined ? new Prisma.Decimal(data.maxValue) : null,
    costAmount: new Prisma.Decimal(data.costAmount).toDecimalPlaces(2),
    sellingAmount: new Prisma.Decimal(data.sellingAmount).toDecimalPlaces(2),
    perEye: data.perEye,
    isActive: data.isActive,
    priority: data.priority,
  };

  if (data.id) {
    const existing = await prisma.lensPricingRule.findFirst({ where: { id: data.id, organizationId: user.organizationId }, select: { id: true } });
    if (!existing) return { error: "Pricing rule not found." };
    await prisma.$transaction(async (tx) => {
      await tx.lensPricingRule.update({ where: { id: existing.id }, data: payload });
      await tx.auditLog.create({
        data: { organizationId: user.organizationId, actorId: user.id, action: "lens_pricing_rule.updated", entity: "LensPricingRule", entityId: existing.id, metadata: { category: data.category, code: data.code, cost: data.costAmount, selling: data.sellingAmount } },
      });
    });
  } else {
    await prisma.$transaction(async (tx) => {
      const created = await tx.lensPricingRule.create({
        data: { organizationId: user.organizationId, createdById: user.id, ...payload },
        select: { id: true },
      });
      await tx.auditLog.create({
        data: { organizationId: user.organizationId, actorId: user.id, action: "lens_pricing_rule.created", entity: "LensPricingRule", entityId: created.id, metadata: { category: data.category, code: data.code, cost: data.costAmount, selling: data.sellingAmount } },
      });
    });
  }

  revalidatePath("/products");
  revalidatePath("/pos");
  revalidatePath("/my-workspace");
  return { success: `Lens pricing rule "${data.label}" saved.` };
}

export async function deleteLensPricingRuleAction(ruleId: string) {
  const user = await requirePermission("manage_prices");
  const parsed = z.uuid().safeParse(ruleId);
  if (!parsed.success) return { error: "Invalid rule ID." };
  const prisma = getPrisma();
  const existing = await prisma.lensPricingRule.findFirst({ where: { id: parsed.data, organizationId: user.organizationId }, select: { id: true, label: true } });
  if (!existing) return { error: "Pricing rule not found." };
  await prisma.$transaction(async (tx) => {
    await tx.lensPricingRule.delete({ where: { id: existing.id } });
    await tx.auditLog.create({
      data: { organizationId: user.organizationId, actorId: user.id, action: "lens_pricing_rule.deleted", entity: "LensPricingRule", entityId: existing.id, metadata: { label: existing.label } },
    });
  });
  revalidatePath("/products");
  return { success: `Deleted rule "${existing.label}".` };
}

const priceRequestSchema = z.object({
  prescriptionId: z.uuid(),
  productId: z.uuid().optional(),
  supplierId: z.uuid().optional(),
  baseTypeCode: z.string().trim().min(1).max(60),
  materialCode: z.string().trim().max(60).optional(),
  indexCode: z.string().trim().max(60).optional(),
  coatingCodes: z.array(z.string().trim().max(60)).max(20).optional(),
  tintCode: z.string().trim().max(60).optional(),
  customOptionCodes: z.array(z.string().trim().max(60)).max(20).optional(),
  fittingFeeCode: z.string().trim().max(60).optional(),
  discountAmount: z.string().trim().regex(/^\d+(?:\.\d{1,2})?$/).optional(),
  taxRate: z.string().trim().regex(/^\d+(?:\.\d{1,2})?$/).optional(),
});

export async function priceLensOrderAction(input: z.input<typeof priceRequestSchema>) {
  const user = await requireAnyPermission(["create_sales", "view_orders", "workflow_step_intake", "manage_prices"]);
  const parsed = priceRequestSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check prescription and lens options." };

  const prisma = getPrisma();
  const prescription = await prisma.customerPrescription.findFirst({
    where: {
      id: parsed.data.prescriptionId,
      status: "ACTIVE",
      customer: { organizationId: user.organizationId },
      ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}),
    },
    select: { id: true, od: true, os: true },
  });
  if (!prescription) return { error: "Active prescription not found in your branch scope." };

  let product: { id: string; supplierId: string | null; taxRate: Prisma.Decimal } | null = null;
  if (parsed.data.productId) {
    product = await prisma.product.findFirst({
      where: { id: parsed.data.productId, organizationId: user.organizationId, status: "ACTIVE" },
      select: { id: true, supplierId: true, taxRate: true },
    });
    if (!product) return { error: "Selected lens product was not found." };
  }

  const effectiveSupplierId = parsed.data.supplierId || product?.supplierId || null;
  const rules = await prisma.lensPricingRule.findMany({
    where: { organizationId: user.organizationId, isActive: true },
  });

  const od = (prescription.od && typeof prescription.od === "object" && !Array.isArray(prescription.od) ? prescription.od : {}) as Record<string, unknown>;
  const os = (prescription.os && typeof prescription.os === "object" && !Array.isArray(prescription.os) ? prescription.os : {}) as Record<string, unknown>;

  const result = calculateLensOrderPrice({
    rules: rules.map((r) => ({
      id: r.id,
      supplierId: r.supplierId,
      productId: r.productId,
      category: r.category,
      code: r.code,
      label: r.label,
      minValue: r.minValue,
      maxValue: r.maxValue,
      costAmount: r.costAmount,
      sellingAmount: r.sellingAmount,
      perEye: r.perEye,
      isActive: r.isActive,
      priority: r.priority,
    })),
    right: {
      sph: String(od.sph ?? ""),
      cyl: String(od.cyl ?? "0"),
      axis: od.axis !== undefined && od.axis !== null ? String(od.axis) : null,
      add: od.add !== undefined && od.add !== null ? String(od.add) : null,
    },
    left: {
      sph: String(os.sph ?? ""),
      cyl: String(os.cyl ?? "0"),
      axis: os.axis !== undefined && os.axis !== null ? String(os.axis) : null,
      add: os.add !== undefined && os.add !== null ? String(os.add) : null,
    },
    selection: {
      baseTypeCode: parsed.data.baseTypeCode,
      materialCode: parsed.data.materialCode || null,
      indexCode: parsed.data.indexCode || null,
      coatingCodes: parsed.data.coatingCodes ?? [],
      tintCode: parsed.data.tintCode || null,
      customOptionCodes: parsed.data.customOptionCodes ?? [],
      fittingFeeCode: parsed.data.fittingFeeCode || null,
      supplierId: effectiveSupplierId,
      productId: product?.id ?? null,
      discountAmount: parsed.data.discountAmount ?? "0",
      taxRate: parsed.data.taxRate ?? product?.taxRate.toString() ?? "20",
    },
  });

  if (!result.ok) {
    return { error: result.error, missingCategory: result.missingCategory, eye: result.eye };
  }

  const canSeeCostProfit = user.roles.includes("Super Administrator")
    || user.permissions.has("view_finances")
    || user.permissions.has("manage_prices")
    || user.permissions.has("manage_accounting");

  return {
    canSeeCostProfit,
    breakdown: canSeeCostProfit ? result.breakdown : redactLensPricingForStaff(result.breakdown),
  };
}
