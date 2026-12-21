"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";

const dateInput = z.iso.datetime().or(z.iso.date()).transform((value) => new Date(value));
const amountInput = z.string().trim().regex(/^\d{1,10}(?:\.\d{1,2})?$/).transform((value) => new Prisma.Decimal(value));

async function visibleBranch(user: Awaited<ReturnType<typeof requirePermission>>, branchId: string) {
  const prisma = getPrisma();
  return prisma.branch.findFirst({
    where: {
      id: branchId,
      organizationId: user.organizationId,
      status: { in: ["ACTIVE", "INACTIVE"] },
      ...(user.scopeAllBranches ? {} : { userAccess: { some: { userId: user.id } } }),
    },
    select: { id: true },
  });
}

function requireDateOrder(startsAt: Date, endsAt: Date) {
  return startsAt < endsAt;
}

export async function createBudgetAction(input: {
  branchId: string; title: string; department: string; periodStart: string; periodEnd: string; amount: string;
}) {
  const user = await requirePermission("manage_budgets");
  const parsed = z.object({
    branchId: z.uuid(), title: z.string().trim().min(2).max(120), department: z.string().trim().max(80),
    periodStart: dateInput, periodEnd: dateInput, amount: amountInput,
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the budget details." };
  if (!requireDateOrder(parsed.data.periodStart, parsed.data.periodEnd)) return { error: "The budget end date must be after its start date." };
  if (parsed.data.amount.lessThanOrEqualTo(0)) return { error: "Budget amount must be greater than zero." };
  if (!await visibleBranch(user, parsed.data.branchId)) return { error: "Choose an active branch in your authorized scope." };

  const prisma = getPrisma();
  const rules = await prisma.workflowRule.findMany({
    where: {
      organizationId: user.organizationId, entityType: "BUDGET", isActive: true,
      OR: [{ branchId: parsed.data.branchId }, { branchId: null }],
    },
    orderBy: { thresholdAmount: "desc" },
  });
  const branchRules = rules.filter((candidate) => candidate.branchId === parsed.data.branchId);
  const rulesForBranch = branchRules.length ? branchRules : rules.filter((candidate) => candidate.branchId === null);
  const rule = rulesForBranch.find((candidate) => parsed.data.amount.greaterThanOrEqualTo(candidate.thresholdAmount)) ?? null;
  const requiresApproval = rule !== null || rules.length === 0;
  await prisma.$transaction(async (tx) => {
    const budget = await tx.budget.create({
      data: {
        organizationId: user.organizationId, branchId: parsed.data.branchId, title: parsed.data.title,
        department: parsed.data.department || null, periodStart: parsed.data.periodStart, periodEnd: parsed.data.periodEnd,
        plannedAmount: parsed.data.amount, status: requiresApproval ? "PENDING_APPROVAL" : "APPROVED",
        createdById: user.id, ...(!requiresApproval ? { reviewedById: user.id, reviewedAt: new Date(), reviewNote: "Auto-approved under configured workflow threshold." } : {}),
      },
    });
    if (requiresApproval) {
      await tx.workflowRequest.create({
        data: {
          organizationId: user.organizationId, branchId: parsed.data.branchId, ruleId: rule?.id ?? null,
          entityType: "BUDGET", entityId: budget.id, title: `Budget: ${budget.title}`, amount: budget.plannedAmount,
          approverPermission: rule?.approverPermission ?? "approve_budgets", requestedById: user.id,
        },
      });
    }
    await tx.auditLog.create({ data: {
      organizationId: user.organizationId, actorId: user.id, action: "budget.created",
      entity: "Budget", entityId: budget.id, branchId: budget.branchId,
      metadata: { amount: budget.plannedAmount.toString(), status: budget.status },
    } });
  });
  revalidatePath("/budgets");
  revalidatePath("/workflow-center");
  return { success: requiresApproval ? "Budget submitted for approval." : "Budget created and auto-approved by the configured rule." };
}

export async function recordBudgetSpendAction(input: { budgetId: string; category: string; description: string; amount: string }) {
  const user = await requirePermission("manage_budgets");
  await requirePermission("manage_payments");
  const parsed = z.object({
    budgetId: z.uuid(), category: z.string().trim().min(2).max(80),
    description: z.string().trim().min(3).max(250), amount: amountInput,
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the expenditure details." };
  if (parsed.data.amount.lessThanOrEqualTo(0)) return { error: "Expenditure must be greater than zero." };
  const prisma = getPrisma();
  let routedForApproval = false;
  try {
    await prisma.$transaction(async (tx) => {
      const budget = await tx.budget.findFirst({
        where: { id: parsed.data.budgetId, organizationId: user.organizationId, status: "APPROVED", ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}) },
      });
      if (!budget) throw new Error("Only an approved budget in your branch scope can record expenses.");
      const [actual, pending] = await Promise.all([
        tx.financeEntry.aggregate({
          where: { organizationId: user.organizationId, branchId: budget.branchId, sourceType: "BUDGET_SPEND", sourceId: budget.id, type: "EXPENSE" },
          _sum: { amount: true },
        }),
        tx.workflowRequest.aggregate({
          where: { organizationId: user.organizationId, entityType: "BUDGET_SPEND", entityId: budget.id, status: "PENDING" },
          _sum: { amount: true },
        }),
      ]);
      const remaining = budget.plannedAmount
        .minus(new Prisma.Decimal(actual._sum.amount ?? 0))
        .minus(new Prisma.Decimal(pending._sum.amount ?? 0));
      if (parsed.data.amount.greaterThan(remaining)) {
        const rules = await tx.workflowRule.findMany({
          where: {
            organizationId: user.organizationId, entityType: "BUDGET_SPEND", isActive: true,
            thresholdAmount: { lte: parsed.data.amount }, OR: [{ branchId: budget.branchId }, { branchId: null }],
          },
          orderBy: { thresholdAmount: "desc" },
        });
        const scopedRules = rules.filter((rule) => rule.branchId === budget.branchId);
        const rule = (scopedRules.length ? scopedRules : rules.filter((entry) => entry.branchId === null))[0];
        await tx.workflowRequest.create({ data: {
          organizationId: user.organizationId, branchId: budget.branchId, ruleId: rule?.id ?? null, entityType: "BUDGET_SPEND",
          entityId: budget.id, title: parsed.data.description, amount: parsed.data.amount,
          approverPermission: rule?.approverPermission ?? "approve_budgets", requestedById: user.id,
        } });
        await tx.auditLog.create({ data: {
          organizationId: user.organizationId, actorId: user.id, action: "budget.overrun_requested",
          entity: "Budget", entityId: budget.id, branchId: budget.branchId,
          metadata: { amount: parsed.data.amount.toString(), category: parsed.data.category },
        } });
        routedForApproval = true;
        return;
      }
      await tx.financeEntry.create({ data: {
        organizationId: user.organizationId, branchId: budget.branchId, recordedById: user.id,
        type: "EXPENSE", category: parsed.data.category, description: parsed.data.description,
        amount: parsed.data.amount, method: "BUDGET", reference: budget.id,
        sourceType: "BUDGET_SPEND", sourceId: budget.id, incurredAt: new Date(),
      } });
      await tx.auditLog.create({ data: {
        organizationId: user.organizationId, actorId: user.id, action: "budget.expenditure_recorded",
        entity: "Budget", entityId: budget.id, branchId: budget.branchId,
        metadata: { amount: parsed.data.amount.toString(), category: parsed.data.category },
      } });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Error && error.message === "Only an approved budget in your branch scope can record expenses.") return { error: error.message };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Budget spending changed concurrently. Refresh and retry." };
    throw error;
  }
  if (routedForApproval) {
    revalidatePath("/workflow-center");
    return { success: "Budget is fully allocated; additional spending was routed for approval." };
  }
  revalidatePath("/budgets");
  revalidatePath("/finance");
  return { success: "Expenditure recorded against the approved budget." };
}

export async function createSalesTargetAction(input: {
  branchId: string; employeeId: string; title: string; periodStart: string; periodEnd: string;
  revenueTarget: string; salesCountTarget: string; commissionRate: string;
}) {
  const user = await requirePermission("manage_targets_commissions");
  const parsed = z.object({
    branchId: z.uuid(), employeeId: z.union([z.uuid(), z.literal("")]), title: z.string().trim().min(2).max(120),
    periodStart: dateInput, periodEnd: dateInput, revenueTarget: amountInput,
    salesCountTarget: z.coerce.number().int().min(0).max(1000000),
    commissionRate: z.string().trim().regex(/^\d{1,2}(?:\.\d{1,2})?$/).transform(Number),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the target details." };
  if (!requireDateOrder(parsed.data.periodStart, parsed.data.periodEnd)) return { error: "The target end date must be after its start date." };
  if (parsed.data.revenueTarget.lessThan(0) || parsed.data.commissionRate > 100) return { error: "Target and commission values are outside the allowed range." };
  if (!await visibleBranch(user, parsed.data.branchId)) return { error: "Choose an active branch in your authorized scope." };
  if (parsed.data.employeeId) {
    const employee = await getPrisma().employee.findFirst({
      where: { id: parsed.data.employeeId, branchId: parsed.data.branchId, status: "ACTIVE", branch: { organizationId: user.organizationId } },
      select: { id: true },
    });
    if (!employee) return { error: "Choose an active employee assigned to this branch." };
  }
  await getPrisma().salesTarget.create({ data: {
    organizationId: user.organizationId, branchId: parsed.data.branchId, employeeId: parsed.data.employeeId || null,
    title: parsed.data.title, periodStart: parsed.data.periodStart, periodEnd: parsed.data.periodEnd,
    revenueTarget: parsed.data.revenueTarget, salesCountTarget: parsed.data.salesCountTarget,
    commissionRate: new Prisma.Decimal(parsed.data.commissionRate), createdById: user.id,
  } });
  revalidatePath("/targets-commissions");
  return { success: "Sales target and commission rate saved." };
}

export async function createCommissionPayoutAction(targetId: string) {
  const user = await requirePermission("manage_targets_commissions");
  const parsed = z.uuid().safeParse(targetId);
  if (!parsed.success) return { error: "Invalid sales target." };
  const prisma = getPrisma();
  const target = await prisma.salesTarget.findFirst({
    where: { id: parsed.data, organizationId: user.organizationId, employeeId: { not: null }, ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}) },
  });
  if (!target?.employeeId) return { error: "Commission payouts require an employee-specific target in your authorized scope." };
  const [sales, existing] = await Promise.all([
    prisma.sale.aggregate({
      where: {
        organizationId: user.organizationId, branchId: target.branchId, salesEmployeeId: target.employeeId,
        status: { not: "VOID" }, createdAt: { gte: target.periodStart, lte: target.periodEnd },
      },
      _sum: { total: true }, _count: { _all: true },
    }),
    prisma.commissionPayout.findUnique({ where: { targetId: target.id }, select: { id: true } }),
  ]);
  if (existing) return { error: "A payout has already been generated for this target." };
  const salesRevenue = new Prisma.Decimal(sales._sum.total ?? 0);
  const amount = salesRevenue.mul(target.commissionRate).div(100).toDecimalPlaces(2);
  if (amount.lessThanOrEqualTo(0)) return { error: "No commission has accrued for this target period." };
  try {
    await prisma.commissionPayout.create({ data: {
      organizationId: user.organizationId, branchId: target.branchId, targetId: target.id,
      employeeId: target.employeeId, amount, salesRevenue, salesCount: sales._count._all, createdById: user.id,
    } });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { error: "A payout was generated concurrently for this target." };
    throw error;
  }
  revalidatePath("/targets-commissions");
  return { success: `Commission payout of ${amount.toFixed(2)} MAD submitted for approval.` };
}

export async function reviewCommissionPayoutAction(input: { payoutId: string; decision: string }) {
  const user = await requirePermission("approve_commissions");
  const parsed = z.object({ payoutId: z.uuid(), decision: z.enum(["APPROVED", "REJECTED"]) }).safeParse(input);
  if (!parsed.success) return { error: "Choose a valid payout decision." };
  const prisma = getPrisma();
  const result = await prisma.commissionPayout.updateMany({
    where: {
      id: parsed.data.payoutId, organizationId: user.organizationId, status: "PENDING_APPROVAL",
      ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}),
    },
    data: { status: parsed.data.decision, reviewedById: user.id, reviewedAt: new Date() },
  });
  if (result.count !== 1) return { error: "Pending commission payout not found or already reviewed." };
  await prisma.auditLog.create({ data: {
    organizationId: user.organizationId, actorId: user.id, action: `commission_payout.${parsed.data.decision.toLocaleLowerCase()}`,
    entity: "CommissionPayout", entityId: parsed.data.payoutId,
  } });
  revalidatePath("/targets-commissions");
  return { success: `Commission payout ${parsed.data.decision.toLocaleLowerCase()}.` };
}

export async function payCommissionPayoutAction(payoutId: string) {
  const user = await requirePermission("pay_commissions");
  await requirePermission("manage_payments");
  const parsed = z.uuid().safeParse(payoutId);
  if (!parsed.success) return { error: "Invalid commission payout." };
  const prisma = getPrisma();
  const payout = await prisma.commissionPayout.findFirst({
    where: { id: parsed.data, organizationId: user.organizationId, status: "APPROVED", ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}) },
  });
  if (!payout) return { error: "Only an approved payout in your authorized scope can be paid." };
  try {
    await prisma.$transaction(async (tx) => {
      const updated = await tx.commissionPayout.updateMany({
        where: { id: payout.id, organizationId: user.organizationId, status: "APPROVED" },
        data: { status: "PAID", paidById: user.id, paidAt: new Date() },
      });
      if (updated.count !== 1) throw new Error("Payout has already been processed.");
      await tx.financeEntry.create({ data: {
        organizationId: user.organizationId, branchId: payout.branchId, recordedById: user.id,
        type: "EXPENSE", category: "Sales commission", description: `Commission payout for ${payout.salesCount} sales`,
        amount: payout.amount, method: "COMMISSION", reference: payout.id,
        sourceType: "COMMISSION_PAYOUT", sourceId: payout.id, incurredAt: new Date(),
      } });
      await tx.auditLog.create({ data: {
        organizationId: user.organizationId, actorId: user.id, action: "commission_payout.paid",
        entity: "CommissionPayout", entityId: payout.id, branchId: payout.branchId,
        metadata: { amount: payout.amount.toString() },
      } });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Error && error.message === "Payout has already been processed.") return { error: error.message };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Payout state changed concurrently. Refresh and retry." };
    throw error;
  }
  revalidatePath("/targets-commissions");
  revalidatePath("/finance");
  return { success: `Paid ${payout.amount.toFixed(2)} MAD commission.` };
}

export async function createCampaignAction(input: {
  name: string; description: string; channel: string; audienceSegment: string; budgetAmount: string; startsAt: string; endsAt: string;
}) {
  const user = await requirePermission("manage_marketing_loyalty");
  const parsed = z.object({
    name: z.string().trim().min(2).max(120), description: z.string().trim().max(1000), channel: z.enum(["IN_STORE", "EMAIL", "SMS", "SOCIAL", "MULTI_CHANNEL"]),
    audienceSegment: z.enum(["ALL_CUSTOMERS", "NEW_CUSTOMERS", "RETURNING_CUSTOMERS", "LOYAL_CUSTOMERS"]),
    budgetAmount: amountInput, startsAt: dateInput, endsAt: dateInput,
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review campaign details." };
  if (!requireDateOrder(parsed.data.startsAt, parsed.data.endsAt) || parsed.data.budgetAmount.lessThan(0)) return { error: "Enter a valid campaign period and non-negative budget." };
  await getPrisma().marketingCampaign.create({ data: {
    organizationId: user.organizationId, name: parsed.data.name, description: parsed.data.description || null,
    channel: parsed.data.channel, audienceSegment: parsed.data.audienceSegment,
    budgetAmount: parsed.data.budgetAmount, startsAt: parsed.data.startsAt, endsAt: parsed.data.endsAt,
    status: "DRAFT", createdById: user.id,
  } });
  revalidatePath("/marketing-loyalty");
  return { success: "Campaign saved as draft." };
}

export async function updateCampaignStatusAction(input: { campaignId: string; status: string }) {
  const user = await requirePermission("manage_marketing_loyalty");
  const parsed = z.object({
    campaignId: z.uuid(), status: z.enum(["DRAFT", "SCHEDULED", "ACTIVE", "PAUSED", "COMPLETED", "CANCELLED"]),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Choose a valid campaign status." };
  const prisma = getPrisma();
  const campaign = await prisma.marketingCampaign.findFirst({
    where: { id: parsed.data.campaignId, organizationId: user.organizationId },
    select: { id: true, status: true, startsAt: true, endsAt: true },
  });
  if (!campaign) return { error: "Campaign not found in this organization." };
  if (parsed.data.status === "ACTIVE" && (campaign.startsAt > new Date() || campaign.endsAt < new Date())) return { error: "Only campaigns inside their configured date range can be activated." };
  await prisma.marketingCampaign.update({ where: { id: campaign.id }, data: { status: parsed.data.status } });
  revalidatePath("/marketing-loyalty");
  revalidatePath("/pos");
  return { success: `Campaign ${parsed.data.status.toLocaleLowerCase()}.` };
}

export async function validateMarketingCouponAction(input: { code: string; branchId: string; subtotal: string }) {
  const user = await requirePermission("create_sales");
  const parsed = z.object({
    code: z.string().trim().min(3).max(30).transform((value) => value.toUpperCase()),
    branchId: z.uuid(), subtotal: amountInput,
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Enter a valid coupon code." };
  if (parsed.data.subtotal.lessThanOrEqualTo(0)) return { error: "Add products before applying a coupon." };
  if (!await visibleBranch(user, parsed.data.branchId)) return { error: "Choose a branch in your authorized scope." };
  const now = new Date();
  const coupon = await getPrisma().marketingCoupon.findFirst({
    where: {
      organizationId: user.organizationId, code: parsed.data.code, status: "ACTIVE",
      startsAt: { lte: now }, endsAt: { gte: now },
    },
  });
  if (!coupon) return { error: "Coupon is invalid, expired or fully redeemed." };
  if (coupon.usageLimit !== null && coupon.redeemedCount >= coupon.usageLimit) return { error: "Coupon redemption limit has been reached." };
  if (coupon.campaignId) {
    const campaign = await getPrisma().marketingCampaign.findFirst({
      where: { id: coupon.campaignId, organizationId: user.organizationId, status: "ACTIVE", startsAt: { lte: now }, endsAt: { gte: now } },
      select: { id: true },
    });
    if (!campaign) return { error: "The linked campaign is not active." };
  }
  const discount = coupon.discountType === "PERCENT"
    ? parsed.data.subtotal.mul(coupon.discountValue).div(100).toDecimalPlaces(2)
    : Prisma.Decimal.min(parsed.data.subtotal, coupon.discountValue);
  return { success: "Coupon applied.", code: coupon.code, discountAmount: discount.toFixed(2) };
}

export async function createMarketingCouponAction(input: {
  campaignId: string; code: string; discountType: string; discountValue: string;
  usageLimit: string; startsAt: string; endsAt: string;
}) {
  const user = await requirePermission("manage_marketing_loyalty");
  const parsed = z.object({
    campaignId: z.union([z.uuid(), z.literal("")]), code: z.string().trim().min(3).max(30).transform((value) => value.toUpperCase()),
    discountType: z.enum(["PERCENT", "FIXED"]), discountValue: amountInput,
    usageLimit: z.union([z.literal(""), z.coerce.number().int().min(1).max(1000000)]),
    startsAt: dateInput, endsAt: dateInput,
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review coupon details." };
  if (!requireDateOrder(parsed.data.startsAt, parsed.data.endsAt) || parsed.data.discountValue.lessThanOrEqualTo(0)) return { error: "Enter a positive discount and a valid coupon period." };
  if (parsed.data.discountType === "PERCENT" && parsed.data.discountValue.greaterThan(100)) return { error: "Percentage discounts cannot exceed 100%." };
  if (parsed.data.campaignId) {
    const campaign = await getPrisma().marketingCampaign.findFirst({ where: { id: parsed.data.campaignId, organizationId: user.organizationId } });
    if (!campaign) return { error: "Choose a campaign in this organization." };
  }
  try {
    await getPrisma().marketingCoupon.create({ data: {
      organizationId: user.organizationId, campaignId: parsed.data.campaignId || null, code: parsed.data.code,
      discountType: parsed.data.discountType, discountValue: parsed.data.discountValue,
      usageLimit: parsed.data.usageLimit === "" ? null : parsed.data.usageLimit,
      startsAt: parsed.data.startsAt, endsAt: parsed.data.endsAt, createdById: user.id,
    } });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { error: "That coupon code already exists in this organization." };
    throw error;
  }
  revalidatePath("/marketing-loyalty");
  revalidatePath("/pos");
  return { success: "Coupon created and available for POS use during its active dates." };
}

export async function adjustLoyaltyPointsAction(input: { customerId: string; branchId: string; points: string; type: string; description: string }) {
  const user = await requirePermission("manage_marketing_loyalty");
  const parsed = z.object({
    customerId: z.uuid(), branchId: z.uuid(), points: z.coerce.number().int().min(1).max(1000000),
    type: z.enum(["EARN", "REDEEM", "ADJUSTMENT"]), description: z.string().trim().min(3).max(250),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the loyalty adjustment." };
  if (!await visibleBranch(user, parsed.data.branchId)) return { error: "Choose a branch in your authorized scope." };
  const prisma = getPrisma();
  const customer = await prisma.customer.findFirst({
    where: {
      id: parsed.data.customerId, organizationId: user.organizationId,
      AND: [
        { OR: [
          { registeredBranchId: parsed.data.branchId },
          { sales: { some: { branchId: parsed.data.branchId } } },
        ] },
        ...(!user.scopeAllBranches ? [{ OR: [
          { registeredBranchId: { in: user.branchIds } },
          { sales: { some: { branchId: { in: user.branchIds } } } },
        ] }] : []),
      ],
    },
    select: { id: true },
  });
  if (!customer) return { error: "Customer is not available in your authorized scope." };
  const points = parsed.data.type === "REDEEM" ? -parsed.data.points : parsed.data.points;
  try {
    await prisma.$transaction(async (tx) => {
      const updated = await tx.customer.updateMany({
        where: { id: customer.id, organizationId: user.organizationId, ...(points < 0 ? { loyaltyPoints: { gte: Math.abs(points) } } : {}) },
        data: { loyaltyPoints: { increment: points } },
      });
      if (updated.count !== 1) throw new Error("Customer has insufficient loyalty points.");
      await tx.loyaltyLedgerEntry.create({ data: {
        organizationId: user.organizationId, customerId: customer.id, branchId: parsed.data.branchId,
        points, type: parsed.data.type, description: parsed.data.description, createdById: user.id,
      } });
      await tx.auditLog.create({ data: {
        organizationId: user.organizationId, actorId: user.id, action: "loyalty.points_adjusted",
        entity: "Customer", entityId: customer.id, branchId: parsed.data.branchId, metadata: { points, type: parsed.data.type },
      } });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Error && error.message === "Customer has insufficient loyalty points.") return { error: error.message };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Customer points changed concurrently. Refresh and retry." };
    throw error;
  }
  revalidatePath("/marketing-loyalty");
  revalidatePath("/customers");
  return { success: parsed.data.type === "REDEEM" ? "Loyalty points redeemed." : "Loyalty points recorded." };
}

export async function createShipmentAction(input: {
  branchId: string; carrier: string; trackingNumber: string; referenceType: string;
  referenceId: string; recipientName: string; recipientPhone: string; destination: string;
  transportCost: string; expectedAt: string; notes: string;
}) {
  const user = await requirePermission("manage_logistics");
  const parsed = z.object({
    branchId: z.uuid(), carrier: z.string().trim().min(2).max(100), trackingNumber: z.string().trim().max(100),
    referenceType: z.enum(["", "SALE", "TRANSFER", "PURCHASE_ORDER"]), referenceId: z.string().trim().max(100),
    recipientName: z.string().trim().min(2).max(120), recipientPhone: z.string().trim().max(40),
    destination: z.string().trim().min(3).max(500), transportCost: amountInput,
    expectedAt: z.union([dateInput, z.literal("")]), notes: z.string().trim().max(1000),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review shipment details." };
  if (!await visibleBranch(user, parsed.data.branchId)) return { error: "Choose a branch in your authorized scope." };
  if (parsed.data.transportCost.lessThan(0)) return { error: "Transport cost cannot be negative." };
  if (parsed.data.referenceType && !parsed.data.referenceId) return { error: "Choose a linked order or transfer." };
  const prisma = getPrisma();
  if (parsed.data.referenceType === "SALE" && !await prisma.sale.findFirst({ where: { id: parsed.data.referenceId, organizationId: user.organizationId, branchId: parsed.data.branchId } })) return { error: "Sale was not found in the selected branch." };
  if (parsed.data.referenceType === "TRANSFER" && !await prisma.stockTransfer.findFirst({ where: { id: parsed.data.referenceId, organizationId: user.organizationId, OR: [{ sourceBranchId: parsed.data.branchId }, { destinationBranchId: parsed.data.branchId }] } })) return { error: "Transfer was not found in the selected branch." };
  if (parsed.data.referenceType === "PURCHASE_ORDER" && !await prisma.purchaseOrder.findFirst({ where: { id: parsed.data.referenceId, organizationId: user.organizationId, branchId: parsed.data.branchId } })) return { error: "Purchase order was not found in the selected branch." };
  await prisma.$transaction(async (tx) => {
    const shipment = await tx.shipment.create({ data: {
      organizationId: user.organizationId, branchId: parsed.data.branchId, carrier: parsed.data.carrier,
      trackingNumber: parsed.data.trackingNumber || null, referenceType: parsed.data.referenceType || null,
      referenceId: parsed.data.referenceType ? parsed.data.referenceId : null,
      recipientName: parsed.data.recipientName, recipientPhone: parsed.data.recipientPhone || null,
      destination: parsed.data.destination, transportCost: parsed.data.transportCost,
      expectedAt: parsed.data.expectedAt || null, notes: parsed.data.notes || null, createdById: user.id,
    } });
    await tx.shipmentEvent.create({ data: { shipmentId: shipment.id, status: shipment.status, note: "Shipment registered.", actorId: user.id } });
    await tx.auditLog.create({ data: {
      organizationId: user.organizationId, actorId: user.id, action: "shipment.created",
      entity: "Shipment", entityId: shipment.id, branchId: shipment.branchId,
    } });
  });
  revalidatePath("/logistics");
  return { success: "Shipment recorded." };
}

export async function updateShipmentStatusAction(input: { shipmentId: string; status: string; trackingNumber: string; notes: string }) {
  const user = await requirePermission("manage_logistics");
  const parsed = z.object({
    shipmentId: z.uuid(), status: z.enum(["PREPARING", "DISPATCHED", "IN_TRANSIT", "DELIVERED", "FAILED", "RETURNED"]),
    trackingNumber: z.string().trim().max(100), notes: z.string().trim().max(1000),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review shipment update." };
  const prisma = getPrisma();
  const shipment = await prisma.shipment.findFirst({
    where: { id: parsed.data.shipmentId, organizationId: user.organizationId, ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}) },
    select: { id: true, status: true },
  });
  if (!shipment) return { error: "Shipment not found in your authorized scope." };
  const transitions: Record<string, string[]> = {
    PREPARING: ["DISPATCHED", "FAILED"], DISPATCHED: ["IN_TRANSIT", "DELIVERED", "FAILED"],
    IN_TRANSIT: ["DELIVERED", "FAILED", "RETURNED"], FAILED: ["PREPARING", "RETURNED"], DELIVERED: [], RETURNED: [],
  };
  if (shipment.status !== parsed.data.status && !transitions[shipment.status]?.includes(parsed.data.status)) return { error: `Cannot change shipment from ${shipment.status} to ${parsed.data.status}.` };
  await prisma.$transaction(async (tx) => {
    await tx.shipment.update({ where: { id: shipment.id }, data: {
      status: parsed.data.status, trackingNumber: parsed.data.trackingNumber || null,
      notes: parsed.data.notes || null,
      ...(parsed.data.status === "DISPATCHED" && !["DISPATCHED", "IN_TRANSIT", "DELIVERED"].includes(shipment.status) ? { shippedAt: new Date() } : {}),
      ...(parsed.data.status === "DELIVERED" ? { deliveredAt: new Date() } : {}),
    } });
    if (shipment.status !== parsed.data.status) {
      await tx.shipmentEvent.create({ data: { shipmentId: shipment.id, status: parsed.data.status, note: parsed.data.notes || null, actorId: user.id } });
    }
    await tx.auditLog.create({ data: {
      organizationId: user.organizationId, actorId: user.id, action: "shipment.status_updated",
      entity: "Shipment", entityId: shipment.id, metadata: { from: shipment.status, to: parsed.data.status },
    } });
  });
  revalidatePath("/logistics");
  return { success: "Shipment status updated." };
}

export async function createWorkflowRuleAction(input: {
  name: string; entityType: string; thresholdAmount: string; approverPermission: string; branchId: string;
}) {
  const user = await requirePermission("manage_workflows");
  const parsed = z.object({
    name: z.string().trim().min(2).max(120), entityType: z.enum(["BUDGET", "BUDGET_SPEND", "PURCHASE_ORDER", "STOCK_TRANSFER", "FINANCE_ENTRY", "FINANCIAL_TRANSFER", "CASH_SESSION_CLOSE", "EXPENSE", "OTHER"]),
    thresholdAmount: amountInput, approverPermission: z.enum(["approve_budgets", "approve_purchase_orders", "approve_stock_transfers", "approve_finance_entries", "manage_payments"]),
    branchId: z.union([z.uuid(), z.literal("")]),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review workflow rule details." };
  if (parsed.data.thresholdAmount.lessThan(0)) return { error: "Approval threshold cannot be negative." };
  if (parsed.data.branchId && !await visibleBranch(user, parsed.data.branchId)) return { error: "Choose a branch in your authorized scope." };
  await getPrisma().workflowRule.create({ data: {
    organizationId: user.organizationId, name: parsed.data.name, entityType: parsed.data.entityType,
    thresholdAmount: parsed.data.thresholdAmount, approverPermission: parsed.data.approverPermission,
    branchId: parsed.data.branchId || null, createdById: user.id,
  } });
  revalidatePath("/workflow-center");
  return { success: "Approval rule created." };
}

export async function createWorkflowRequestAction(input: {
  branchId: string; entityType: string; title: string; amount: string; approverPermission: string;
}) {
  const user = await requirePermission("view_workflows");
  const parsed = z.object({
    branchId: z.union([z.uuid(), z.literal("")]), entityType: z.enum(["BUDGET", "BUDGET_SPEND", "PURCHASE_ORDER", "STOCK_TRANSFER", "FINANCE_ENTRY", "FINANCIAL_TRANSFER", "CASH_SESSION_CLOSE", "EXPENSE", "OTHER"]),
    title: z.string().trim().min(3).max(160), amount: amountInput,
    approverPermission: z.enum(["approve_budgets", "approve_purchase_orders", "approve_stock_transfers", "approve_finance_entries", "manage_payments"]),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review approval request." };
  if (parsed.data.amount.lessThan(0)) return { error: "Request amount cannot be negative." };
  if (parsed.data.branchId && !await visibleBranch(user, parsed.data.branchId)) return { error: "Choose a branch in your authorized scope." };
  await getPrisma().workflowRequest.create({ data: {
    organizationId: user.organizationId, branchId: parsed.data.branchId || null, entityType: parsed.data.entityType,
    title: parsed.data.title, amount: parsed.data.amount, approverPermission: parsed.data.approverPermission,
    requestedById: user.id,
  } });
  revalidatePath("/workflow-center");
  return { success: "Approval request submitted." };
}

export async function reviewWorkflowRequestAction(input: { requestId: string; decision: string; note: string }) {
  const user = await requirePermission("view_workflows");
  const parsed = z.object({ requestId: z.uuid(), decision: z.enum(["APPROVED", "REJECTED"]), note: z.string().trim().max(500) }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the approval decision." };
  const prisma = getPrisma();
  const request = await prisma.workflowRequest.findFirst({
    where: {
      id: parsed.data.requestId, organizationId: user.organizationId, status: "PENDING",
      ...(user.scopeAllBranches ? {} : { OR: [{ branchId: { in: user.branchIds } }, { branchId: null }] }),
    },
  });
  if (!request) return { error: "Pending approval was not found in your authorized scope." };
  if (request.requestedById === user.id) return { error: "You cannot approve your own request." };
  await requirePermission(request.approverPermission);
  try {
    await prisma.$transaction(async (tx) => {
      const changed = await tx.workflowRequest.updateMany({
        where: { id: request.id, organizationId: user.organizationId, status: "PENDING" },
        data: { status: parsed.data.decision, decidedById: user.id, decidedAt: new Date(), decisionNote: parsed.data.note || null },
      });
      if (changed.count !== 1) throw new Error("This request was already reviewed. Refresh the list.");
      if (request.entityType === "BUDGET" && request.entityId) {
        await tx.budget.updateMany({
          where: { id: request.entityId, organizationId: user.organizationId, status: "PENDING_APPROVAL" },
          data: { status: parsed.data.decision, reviewedById: user.id, reviewedAt: new Date(), reviewNote: parsed.data.note || null },
        });
      }
      if (request.entityType === "FINANCE_ENTRY" && request.entityId) {
        const financeEntryChanged = await tx.financeEntry.updateMany({
          where: { id: request.entityId, organizationId: user.organizationId, status: "PENDING_APPROVAL" },
          data: {
            status: parsed.data.decision === "APPROVED" ? "APPROVED" : "REJECTED",
            ...(parsed.data.decision === "APPROVED" ? { approvedById: user.id, approvedAt: new Date() } : {}),
          },
        });
        if (financeEntryChanged.count !== 1) throw new Error("Finance entry is no longer awaiting approval.");
      }
      if (request.entityType === "CASH_SESSION_CLOSE" && request.entityId) {
        const session = await tx.cashSession.findFirst({
          where: { id: request.entityId, organizationId: user.organizationId, status: "PENDING_APPROVAL" },
          select: { id: true, branchId: true, expectedBalance: true, countedBalance: true, registerName: true },
        });
        if (!session) throw new Error("Cash register close is no longer awaiting approval.");
        const updated = await tx.cashSession.updateMany({
          where: { id: session.id, organizationId: user.organizationId, status: "PENDING_APPROVAL" },
          data: parsed.data.decision === "APPROVED"
            ? { status: "CLOSED", closedAt: new Date(), closedById: request.requestedById }
            : { status: "OPEN", expectedBalance: null, countedBalance: null, difference: null, closedAt: null, closedById: null },
        });
        if (updated.count !== 1) throw new Error("Cash register close changed while being reviewed.");
        if (parsed.data.decision === "APPROVED") {
          await tx.cashMovement.create({
            data: {
              sessionId: session.id,
              actorId: user.id,
              type: "CLOSING",
              amount: new Prisma.Decimal(0),
              description: `Approved close · expected ${session.expectedBalance?.toFixed(2) ?? "0.00"}, counted ${session.countedBalance?.toFixed(2) ?? "0.00"}.`,
            },
          });
        }
      }
      if (request.entityType === "FINANCIAL_TRANSFER" && request.entityId) {
        const transferChanged = await tx.financeTransfer.updateMany({
          where: { id: request.entityId, organizationId: user.organizationId, status: "PENDING_APPROVAL" },
          data: {
            status: parsed.data.decision === "APPROVED" ? "APPROVED" : "REJECTED",
            ...(parsed.data.decision === "APPROVED" ? { approvedById: user.id, approvedAt: new Date() } : {}),
          },
        });
        if (transferChanged.count !== 1) throw new Error("Financial transfer is no longer awaiting approval.");
      }
      if (request.entityType === "BUDGET_SPEND" && parsed.data.decision === "APPROVED" && request.branchId) {
        await tx.financeEntry.create({ data: {
          organizationId: user.organizationId, branchId: request.branchId, recordedById: user.id,
          type: "EXPENSE", category: "Budget expenditure", description: request.title,
          amount: request.amount, method: "BUDGET", reference: request.entityId,
          sourceType: "BUDGET_SPEND", sourceId: request.entityId, incurredAt: new Date(),
        } });
      }
      await tx.auditLog.create({ data: {
        organizationId: user.organizationId, actorId: user.id, action: `workflow.${parsed.data.decision.toLocaleLowerCase()}`,
        entity: request.entityType, entityId: request.entityId, branchId: request.branchId,
        metadata: { requestId: request.id, decisionNote: parsed.data.note || null },
      } });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Error && error.message === "This request was already reviewed. Refresh the list.") return { error: error.message };
    if (error instanceof Error && ["Finance entry is no longer awaiting approval.", "Cash register close is no longer awaiting approval.", "Cash register close changed while being reviewed.", "Financial transfer is no longer awaiting approval."].includes(error.message)) return { error: error.message };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Request state changed concurrently. Refresh the list." };
    throw error;
  }
  revalidatePath("/workflow-center");
  revalidatePath("/budgets");
  revalidatePath("/finance");
  return { success: `Request ${parsed.data.decision.toLocaleLowerCase()}.` };
}

export async function createSupportTicketAction(input: {
  branchId: string; customerId: string; subject: string; description: string; category: string; priority: string;
}) {
  const user = await requirePermission("manage_customer_support");
  const parsed = z.object({
    branchId: z.uuid(), customerId: z.union([z.uuid(), z.literal("")]),
    subject: z.string().trim().min(3).max(160), description: z.string().trim().min(5).max(4000),
    category: z.enum(["COMPLAINT", "PRODUCT", "DELIVERY", "PAYMENT", "SERVICE", "OTHER"]),
    priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review support ticket details." };
  if (!await visibleBranch(user, parsed.data.branchId)) return { error: "Choose a branch in your authorized scope." };
  if (parsed.data.customerId) {
    const customer = await getPrisma().customer.findFirst({
      where: {
        id: parsed.data.customerId, organizationId: user.organizationId,
        OR: [
          { registeredBranchId: parsed.data.branchId },
          { sales: { some: { branchId: parsed.data.branchId } } },
        ],
      },
      select: { id: true },
    });
    if (!customer) return { error: "Choose a customer in this organization." };
  }
  const ticketNumber = `SUP-${Date.now().toString(36).toUpperCase()}`;
  const ticket = await getPrisma().supportTicket.create({ data: {
    organizationId: user.organizationId, branchId: parsed.data.branchId, customerId: parsed.data.customerId || null,
    ticketNumber, subject: parsed.data.subject, description: parsed.data.description,
    category: parsed.data.category, priority: parsed.data.priority, createdById: user.id,
  } });
  revalidatePath("/customer-support");
  return { success: `Ticket ${ticket.ticketNumber} created.` };
}

export async function updateSupportTicketAction(input: {
  ticketId: string; status: string; assignedToId: string; resolution: string; satisfaction: string;
}) {
  const user = await requirePermission("manage_customer_support");
  const parsed = z.object({
    ticketId: z.uuid(), status: z.enum(["OPEN", "IN_PROGRESS", "WAITING_CUSTOMER", "RESOLVED", "CLOSED"]),
    assignedToId: z.union([z.uuid(), z.literal("")]), resolution: z.string().trim().max(2000),
    satisfaction: z.union([z.literal(""), z.coerce.number().int().min(1).max(5)]),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review ticket update." };
  const prisma = getPrisma();
  const ticket = await prisma.supportTicket.findFirst({
    where: { id: parsed.data.ticketId, organizationId: user.organizationId, ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}) },
    select: { id: true, status: true, branchId: true },
  });
  if (!ticket) return { error: "Ticket not found in your authorized scope." };
  if (parsed.data.assignedToId) {
    const assignee = await prisma.employee.findFirst({
      where: { userId: parsed.data.assignedToId, branchId: ticket.branchId, status: "ACTIVE", branch: { organizationId: user.organizationId } },
      select: { id: true },
    });
    if (!assignee) return { error: "Assignee must be an active user assigned to this branch." };
  }
  await prisma.supportTicket.update({ where: { id: ticket.id }, data: {
    status: parsed.data.status, assignedToId: parsed.data.assignedToId || null,
    resolution: parsed.data.resolution || null,
    satisfaction: parsed.data.satisfaction === "" ? undefined : parsed.data.satisfaction,
    resolvedAt: ["RESOLVED", "CLOSED"].includes(parsed.data.status) ? new Date() : null,
  } });
  revalidatePath("/customer-support");
  return { success: "Ticket updated." };
}

export async function addSupportTicketMessageAction(input: { ticketId: string; message: string; isInternal: boolean }) {
  const user = await requirePermission("manage_customer_support");
  const parsed = z.object({ ticketId: z.uuid(), message: z.string().trim().min(1).max(4000), isInternal: z.boolean() }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Message cannot be empty." };
  const ticket = await getPrisma().supportTicket.findFirst({
    where: { id: parsed.data.ticketId, organizationId: user.organizationId, ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}) },
    select: { id: true },
  });
  if (!ticket) return { error: "Ticket not found in your authorized scope." };
  await getPrisma().supportTicketMessage.create({ data: {
    ticketId: ticket.id, authorId: user.id, message: parsed.data.message, isInternal: parsed.data.isInternal,
  } });
  revalidatePath("/customer-support");
  return { success: "Reply added." };
}

export async function createWarehouseLocationAction(input: {
  branchId: string; warehouseId: string; code: string; name: string; kind: string; capacityUnits: string;
}) {
  const user = await requirePermission("manage_warehouses");
  const parsed = z.object({
    branchId: z.uuid(), warehouseId: z.uuid(),
    code: z.string().trim().min(1).max(30).transform((value) => value.toUpperCase()),
    name: z.string().trim().min(2).max(120), kind: z.enum(["ZONE", "AISLE", "SHELF", "BIN", "RECEIVING", "DISPATCH"]),
    capacityUnits: z.union([z.literal(""), z.coerce.number().int().min(1).max(100000000)]),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review location details." };
  if (!await visibleBranch(user, parsed.data.branchId)) return { error: "Choose a branch in your authorized scope." };
  const warehouse = await getPrisma().warehouse.findFirst({
    where: { id: parsed.data.warehouseId, branchId: parsed.data.branchId, status: "ACTIVE", branch: { organizationId: user.organizationId } },
    select: { id: true },
  });
  if (!warehouse) return { error: "Choose an active warehouse in the selected branch." };
  try {
    await getPrisma().warehouseLocation.create({ data: {
      organizationId: user.organizationId, branchId: parsed.data.branchId, warehouseId: warehouse.id,
      code: parsed.data.code, name: parsed.data.name, kind: parsed.data.kind,
      capacityUnits: parsed.data.capacityUnits === "" ? null : parsed.data.capacityUnits,
    } });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { error: "That location code already exists in this warehouse." };
    throw error;
  }
  revalidatePath("/warehouses");
  return { success: "Warehouse location created." };
}

export async function updateWarehouseLocationAction(input: { locationId: string; capacityUnits: string; isActive: boolean }) {
  const user = await requirePermission("manage_warehouses");
  const parsed = z.object({
    locationId: z.uuid(), capacityUnits: z.union([z.literal(""), z.coerce.number().int().min(1).max(100000000)]),
    isActive: z.boolean(),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review location settings." };
  const prisma = getPrisma();
  const location = await prisma.warehouseLocation.findFirst({
    where: { id: parsed.data.locationId, organizationId: user.organizationId, ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}) },
    select: { id: true, isActive: true },
  });
  if (!location) return { error: "Location not found in your authorized scope." };
  const usage = await prisma.inventoryLocationBalance.aggregate({ where: { locationId: location.id }, _sum: { quantity: true } });
  const used = usage._sum.quantity ?? 0;
  const capacity = parsed.data.capacityUnits === "" ? null : parsed.data.capacityUnits;
  if (capacity !== null && capacity < used) return { error: "Capacity cannot be lower than the quantity currently stored." };
  if (!parsed.data.isActive && used > 0) return { error: "Move all stock out before deactivating this location." };
  await prisma.warehouseLocation.update({ where: { id: location.id }, data: { capacityUnits: capacity, isActive: parsed.data.isActive } });
  await prisma.auditLog.create({ data: {
    organizationId: user.organizationId, actorId: user.id, action: "warehouse_location.updated",
    entity: "WarehouseLocation", entityId: location.id, metadata: { capacityUnits: capacity, isActive: parsed.data.isActive },
  } });
  revalidatePath("/warehouses");
  return { success: "Location settings updated." };
}

export async function moveInventoryLocationStockAction(input: {
  branchId: string; warehouseId: string; inventoryBalanceId: string; fromLocationId: string;
  toLocationId: string; quantity: string; reason: string;
}) {
  const user = await requirePermission("manage_warehouses");
  const parsed = z.object({
    branchId: z.uuid(), warehouseId: z.uuid(), inventoryBalanceId: z.uuid(),
    fromLocationId: z.union([z.uuid(), z.literal("")]), toLocationId: z.uuid(),
    quantity: z.coerce.number().int().min(1).max(100000), reason: z.string().trim().max(250),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the stock location movement." };
  if (parsed.data.fromLocationId && parsed.data.fromLocationId === parsed.data.toLocationId) return { error: "Choose a different destination location." };
  if (!await visibleBranch(user, parsed.data.branchId)) return { error: "Choose a branch in your authorized scope." };
  const prisma = getPrisma();
  const balance = await prisma.inventoryBalance.findFirst({
    where: { id: parsed.data.inventoryBalanceId, branchId: parsed.data.branchId, warehouseId: parsed.data.warehouseId, branch: { organizationId: user.organizationId } },
    select: { id: true, onHand: true, product: { select: { sku: true, name: true } }, variant: { select: { sku: true } } },
  });
  if (!balance) return { error: "Inventory balance was not found in the selected warehouse." };
  const locations = await prisma.warehouseLocation.findMany({
    where: { id: { in: [parsed.data.toLocationId, ...(parsed.data.fromLocationId ? [parsed.data.fromLocationId] : [])] }, warehouseId: parsed.data.warehouseId, branchId: parsed.data.branchId, organizationId: user.organizationId, isActive: true },
    select: { id: true, capacityUnits: true },
  });
  if (locations.length !== (parsed.data.fromLocationId ? 2 : 1)) return { error: "Choose active source and destination locations in this warehouse." };
  const destination = locations.find(({ id }) => id === parsed.data.toLocationId);
  if (!destination) return { error: "Choose an active destination location." };
  try {
    await prisma.$transaction(async (tx) => {
      const [allocation, destinationStock] = await Promise.all([
        tx.inventoryLocationBalance.aggregate({ where: { inventoryBalanceId: balance.id }, _sum: { quantity: true } }),
        tx.inventoryLocationBalance.findUnique({ where: { locationId_inventoryBalanceId: { locationId: destination.id, inventoryBalanceId: balance.id } }, select: { id: true, quantity: true } }),
      ]);
      const allocated = allocation._sum.quantity ?? 0;
      if (!parsed.data.fromLocationId && parsed.data.quantity > balance.onHand - allocated) throw new Error("There is not enough unallocated on-hand stock to put away.");
      if (parsed.data.fromLocationId) {
        const source = await tx.inventoryLocationBalance.findUnique({
          where: { locationId_inventoryBalanceId: { locationId: parsed.data.fromLocationId, inventoryBalanceId: balance.id } },
          select: { id: true, quantity: true },
        });
        if (!source || source.quantity < parsed.data.quantity) throw new Error("The source location does not contain enough stock.");
        await tx.inventoryLocationBalance.update({ where: { id: source.id }, data: { quantity: { decrement: parsed.data.quantity } } });
      }
      const destinationQuantity = (destinationStock?.quantity ?? 0) + parsed.data.quantity;
      const locationTotal = await tx.inventoryLocationBalance.aggregate({ where: { locationId: destination.id }, _sum: { quantity: true } });
      const totalAfterMove = (locationTotal._sum.quantity ?? 0) + parsed.data.quantity;
      if (destination.capacityUnits !== null && totalAfterMove > destination.capacityUnits) throw new Error("The destination location capacity would be exceeded.");
      await tx.inventoryLocationBalance.upsert({
        where: { locationId_inventoryBalanceId: { locationId: destination.id, inventoryBalanceId: balance.id } },
        create: { locationId: destination.id, inventoryBalanceId: balance.id, quantity: destinationQuantity },
        update: { quantity: { increment: parsed.data.quantity } },
      });
      await tx.warehouseLocationMovement.create({ data: {
        organizationId: user.organizationId, branchId: parsed.data.branchId, warehouseId: parsed.data.warehouseId,
        inventoryBalanceId: balance.id, fromLocationId: parsed.data.fromLocationId || null,
        toLocationId: destination.id, quantity: parsed.data.quantity,
        type: parsed.data.fromLocationId ? "RELOCATE" : "PUTAWAY", reason: parsed.data.reason || null, actorId: user.id,
      } });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Error && [
      "There is not enough unallocated on-hand stock to put away.",
      "The source location does not contain enough stock.",
      "The destination location capacity would be exceeded.",
    ].includes(error.message)) return { error: error.message };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Inventory location stock changed concurrently. Refresh and retry." };
    throw error;
  }
  revalidatePath("/warehouses");
  revalidatePath("/inventory");
  return { success: `Moved ${parsed.data.quantity} units of ${balance.variant?.sku ?? balance.product.sku}.` };
}
