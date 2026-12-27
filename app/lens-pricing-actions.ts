"use server";

import { LensPricingCategory, Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAnyPermission, requirePermission } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";
import { calculateLensOrderPrice, findLensPricingRuleConflict, redactLensPricingForStaff } from "@/lib/lens-pricing";
import { loadActiveLensPricingRules } from "@/lib/lens-pricing-matrices";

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
  const rules = (await loadActiveLensPricingRules(prisma, user.organizationId, new Date(), true))
    .filter((rule) =>
      (!input?.supplierId || rule.supplierId === input.supplierId || rule.supplierId === null)
      && (!input?.productId || rule.productId === input.productId || rule.productId === null));
  return {
    canSeeCost,
    rules: rules.map((r) => ({
      id: r.id,
      supplierId: r.supplierId,
      supplierName: r.supplierName,
      productId: r.productId,
      productLabel: r.productLabel,
      category: r.category,
      code: r.code,
      label: r.label,
      minValue: r.minValue?.toString() ?? "",
      maxValue: r.maxValue?.toString() ?? "",
      costAmount: canSeeCost ? new Prisma.Decimal(r.costAmount).toFixed(2) : null,
      sellingAmount: new Prisma.Decimal(r.sellingAmount).toFixed(2),
      perEye: r.perEye,
      isActive: r.isActive,
      priority: r.priority,
      versionId: r.versionId,
      versionNumber: r.versionNumber,
    })),
  };
}

export async function getLensPricingMatrixVersionAction(versionId: string) {
  const user = await requirePermission("manage_prices");
  const parsed = z.uuid().safeParse(versionId);
  if (!parsed.success) return { error: "Invalid pricing version ID." };
  const prisma = getPrisma();
  const version = await prisma.lensPricingMatrixVersion.findFirst({
    where: { id: parsed.data, matrix: { organizationId: user.organizationId } },
    include: {
      matrix: {
        include: {
          product: { select: { sku: true, name: true } },
          supplier: { select: { name: true } },
        },
      },
      rules: {
        orderBy: [{ category: "asc" }, { priority: "desc" }, { minValue: "asc" }, { label: "asc" }],
        include: {
          product: { select: { sku: true, name: true } },
          supplier: { select: { name: true } },
        },
      },
    },
  });
  if (!version) return { error: "Pricing version not found." };
  return {
    version: {
      id: version.id,
      matrixName: version.matrix.name,
      number: version.version,
      status: version.status,
      currencyCode: version.currencyCode,
      effectiveFrom: version.effectiveFrom.toISOString(),
      effectiveTo: version.effectiveTo?.toISOString() ?? null,
    },
    rules: version.rules.map((rule) => ({
      id: rule.id,
      supplierId: rule.supplierId,
      supplierName: rule.supplier?.name ?? null,
      productId: rule.productId,
      productLabel: rule.product ? `${rule.product.sku} · ${rule.product.name}` : null,
      category: rule.category,
      code: rule.code,
      label: rule.label,
      minValue: rule.minValue?.toString() ?? "",
      maxValue: rule.maxValue?.toString() ?? "",
      costAmount: rule.costAmount.toFixed(2),
      sellingAmount: rule.sellingAmount.toFixed(2),
      perEye: rule.perEye,
      isActive: rule.isActive,
      priority: rule.priority,
      versionId: version.id,
      versionNumber: version.version,
    })),
  };
}

function pricingScopeKey(productId: string | null, supplierId: string | null): string {
  if (productId) return `PRODUCT:${productId}`;
  if (supplierId) return `SUPPLIER:${supplierId}`;
  return "GLOBAL";
}

async function createPublishedRuleVersion(
  tx: Prisma.TransactionClient,
  input: {
    organizationId: string;
    actorId: string;
    productId: string | null;
    supplierId: string | null;
    payload?: Omit<Prisma.LensPricingRuleUncheckedCreateInput, "organizationId" | "versionId" | "createdById">;
    replaceRuleId?: string;
    removeRuleId?: string;
  },
) {
  const now = new Date();
  const scopeKey = pricingScopeKey(input.productId, input.supplierId);
  const matrixSupplierId = input.productId ? null : input.supplierId;
  const [product, supplier, organization] = await Promise.all([
    input.productId
      ? tx.product.findFirst({ where: { id: input.productId, organizationId: input.organizationId }, select: { sku: true, name: true } })
      : null,
    input.supplierId
      ? tx.supplier.findFirst({ where: { id: input.supplierId, organizationId: input.organizationId }, select: { name: true } })
      : null,
    tx.organization.findUnique({ where: { id: input.organizationId }, select: { baseCurrencyCode: true } }),
  ]);
  if (!organization) throw new Error("Organization not found while publishing lens pricing.");
  if (input.productId && !product) throw new Error("Selected product was not found in this organization.");
  if (input.supplierId && !supplier) throw new Error("Selected supplier was not found in this organization.");

  const matrix = await tx.lensPricingMatrix.upsert({
    where: { organizationId_scopeKey: { organizationId: input.organizationId, scopeKey } },
    create: {
      organizationId: input.organizationId,
      productId: input.productId,
      supplierId: matrixSupplierId,
      scopeKey,
      name: product
        ? `${product.sku} · ${product.name}`
        : supplier ? `${supplier.name} lens pricing` : "Global lens pricing",
      createdById: input.actorId,
      updatedAt: now,
    },
    update: { isActive: true, updatedAt: now },
    select: { id: true },
  });
  const activeVersions = await tx.lensPricingMatrixVersion.findMany({
    where: {
      matrixId: matrix.id,
      status: "PUBLISHED",
      effectiveFrom: { lte: now },
      OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
    },
    include: { rules: true },
  });
  if (activeVersions.length > 1) throw new Error("This pricing matrix has overlapping published versions. Resolve the version dates before editing it.");
  const current = activeVersions[0] ?? null;
  if (input.replaceRuleId || input.removeRuleId) {
    const targetId = input.replaceRuleId ?? input.removeRuleId;
    if (!current?.rules.some((rule) => rule.id === targetId)) {
      throw new Error("The selected pricing rule is not in the current published matrix version.");
    }
  }
  if (input.payload) {
    const conflict = findLensPricingRuleConflict(
      (current?.rules ?? []).filter((rule) => rule.id !== input.replaceRuleId && rule.id !== input.removeRuleId),
      {
      id: "candidate",
      supplierId: input.payload.supplierId ?? input.supplierId,
      productId: input.payload.productId ?? input.productId,
      category: input.payload.category,
      code: input.payload.code,
      label: input.payload.label,
      minValue: input.payload.minValue == null ? null : String(input.payload.minValue),
      maxValue: input.payload.maxValue == null ? null : String(input.payload.maxValue),
      costAmount: String(input.payload.costAmount),
      sellingAmount: String(input.payload.sellingAmount),
      perEye: input.payload.perEye ?? true,
      isActive: input.payload.isActive ?? true,
      priority: input.payload.priority ?? 0,
      },
    );
    if (conflict) throw new Error(`PRICING_RULE_CONFLICT:${conflict}`);
  }
  const maxVersion = await tx.lensPricingMatrixVersion.aggregate({
    where: { matrixId: matrix.id },
    _max: { version: true },
  });
  const nextVersion = (maxVersion._max.version ?? 0) + 1;
  const version = await tx.lensPricingMatrixVersion.create({
    data: {
      matrixId: matrix.id,
      version: nextVersion,
      status: "PUBLISHED",
      currencyCode: organization.baseCurrencyCode,
      effectiveFrom: now,
      createdById: input.actorId,
      publishedAt: now,
    },
    select: { id: true },
  });
  if (current) {
    await tx.lensPricingMatrixVersion.update({ where: { id: current.id }, data: { effectiveTo: now } });
    const retainedRules = current.rules.filter((rule) => rule.id !== input.replaceRuleId && rule.id !== input.removeRuleId);
    if (retainedRules.length) {
      await tx.lensPricingRule.createMany({
        data: retainedRules.map((rule) => ({
          organizationId: input.organizationId,
          versionId: version.id,
          supplierId: rule.supplierId,
          productId: rule.productId,
          category: rule.category,
          code: rule.code,
          label: rule.label,
          minValue: rule.minValue,
          maxValue: rule.maxValue,
          costAmount: rule.costAmount,
          sellingAmount: rule.sellingAmount,
          perEye: rule.perEye,
          isActive: rule.isActive,
          priority: rule.priority,
          createdById: input.actorId,
          createdAt: now,
          updatedAt: now,
        })),
      });
    }
  }

  const changedRule = input.payload
    ? await tx.lensPricingRule.create({
        data: {
          organizationId: input.organizationId,
          versionId: version.id,
          supplierId: input.supplierId,
          productId: input.productId,
          createdById: input.actorId,
          ...input.payload,
        },
        select: { id: true },
      })
    : null;
  await tx.auditLog.create({
    data: {
      organizationId: input.organizationId,
      actorId: input.actorId,
      action: "lens_pricing_matrix.version_published",
      entity: "LensPricingMatrixVersion",
      entityId: version.id,
      metadata: {
        matrixId: matrix.id,
        version: nextVersion,
        previousVersionId: current?.id ?? null,
        changedRuleId: changedRule?.id ?? input.removeRuleId ?? input.replaceRuleId ?? null,
        currencyCode: organization.baseCurrencyCode,
      },
    },
  });
  return { matrixId: matrix.id, versionId: version.id, version: nextVersion, ruleId: changedRule?.id ?? null };
}

export async function saveLensPricingRuleAction(input: z.input<typeof ruleSchema>) {
  const user = await requirePermission("manage_prices");
  const parsed = ruleSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the lens pricing rule." };
  const data = parsed.data;
  const prisma = getPrisma();
  if (data.supplierId) {
    const supplier = await prisma.supplier.findFirst({ where: { id: data.supplierId, organizationId: user.organizationId, status: "ACTIVE" }, select: { id: true } });
    if (!supplier) return { error: "Choose an active supplier in this organization." };
  }
  if (data.productId) {
    const product = await prisma.product.findFirst({
      where: { id: data.productId, organizationId: user.organizationId, status: "ACTIVE", productType: "OPHTHALMIC_LENS" },
      select: { id: true },
    });
    if (!product) return { error: "Choose an active ophthalmic lens product in this organization." };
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

  const existing = data.id
    ? await prisma.lensPricingRule.findFirst({
        where: { id: data.id, organizationId: user.organizationId },
        select: {
          productId: true,
          supplierId: true,
          version: { select: { matrix: { select: { productId: true, supplierId: true } } } },
        },
      })
    : null;
  if (data.id && !existing) return { error: "Pricing rule not found." };
  if (existing && (existing.productId !== (data.productId || null) || existing.supplierId !== (data.supplierId || null))) {
    return { error: "A published rule cannot be moved to another product or supplier. Add a new rule in the target matrix instead." };
  }
  try {
    await prisma.$transaction(async (tx) => {
      await createPublishedRuleVersion(tx, {
        organizationId: user.organizationId,
        actorId: user.id,
        productId: data.productId || null,
        supplierId: data.supplierId || null,
        payload,
        replaceRuleId: data.id,
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("PRICING_RULE_CONFLICT:")) {
      return { error: error.message.slice("PRICING_RULE_CONFLICT:".length) };
    }
    if (error instanceof Error && error.message.includes("current published matrix version")) {
      return { error: "That pricing rule is no longer in the current version. Refresh the page and try again." };
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code)) {
      return { error: "Another pricing change was published at the same time. Refresh the matrix and try again." };
    }
    throw error;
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
  const existing = await prisma.lensPricingRule.findFirst({
    where: { id: parsed.data, organizationId: user.organizationId },
    select: { id: true, label: true, version: { select: { matrix: { select: { productId: true, supplierId: true } } } } },
  });
  if (!existing) return { error: "Pricing rule not found." };
  try {
    await prisma.$transaction(async (tx) => {
      await createPublishedRuleVersion(tx, {
        organizationId: user.organizationId,
        actorId: user.id,
        productId: existing.version.matrix.productId,
        supplierId: existing.version.matrix.supplierId,
        removeRuleId: existing.id,
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (error instanceof Error && error.message.includes("current published matrix version")) {
      return { error: "That pricing rule is no longer in the current version. Refresh the page and try again." };
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code)) {
      return { error: "Another pricing change was published at the same time. Refresh the matrix and try again." };
    }
    throw error;
  }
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
  const organization = await prisma.organization.findUnique({
    where: { id: user.organizationId },
    select: { baseCurrencyCode: true },
  });
  if (!organization) return { error: "Organization not found while calculating the lens price." };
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
  const effectiveTaxRate = parsed.data.taxRate ?? product?.taxRate.toString();
  if (effectiveTaxRate === undefined) return { error: "Select a lens product or provide its configured tax rate before calculating tax." };

  const effectiveSupplierId = parsed.data.supplierId || product?.supplierId || null;
  const rules = await loadActiveLensPricingRules(prisma, user.organizationId);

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
      currencyCode: organization.baseCurrencyCode,
      discountAmount: parsed.data.discountAmount ?? "0",
      taxRate: effectiveTaxRate,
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
